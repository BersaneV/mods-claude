import csv, json, os
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo
from decimal import Decimal, ROUND_HALF_UP

BASE = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(BASE, 'dados')
START = datetime(2026, 3, 1, tzinfo=timezone.utc)
END = datetime(2026, 4, 1, tzinfo=timezone.utc)
MULT = {'Mensal': Decimal('1.0'), 'Anual': Decimal('1.2'), 'Enterprise': Decimal('1.5')}

rows = list(csv.DictReader(open(os.path.join(D, 'transactions_raw.csv'), encoding='utf-8')))
fx = json.load(open(os.path.join(D, 'fx_rates.json'), encoding='utf-8'))

def structural(r):
    for f in ['tx_id', 'source', 'timestamp', 'client', 'rep_id', 'amount', 'currency', 'plan', 'status']:
        if not r[f].strip():
            return True
    if r['status'] in ('REFUNDED', 'CHARGEBACK') and not r['ref_tx'].strip():
        return True
    return (r['currency'] not in ('USD', 'BRL', 'EUR', 'GBP') or r['plan'] not in MULT
            or r['status'] not in ('PAID', 'PENDING', 'REFUNDED', 'CHARGEBACK')
            or r['source'] not in ('iso', 'gw_us', 'gw_br'))

def to_utc(ts, source):
    if source == 'iso':
        dt = datetime.fromisoformat(ts.replace('Z', '+00:00'))
    elif source == 'gw_us':
        dt = datetime.strptime(ts, '%m/%d/%Y %H:%M:%S').replace(tzinfo=ZoneInfo('America/New_York'))
    else:
        dt = datetime.strptime(ts, '%d/%m/%Y %H:%M:%S').replace(tzinfo=ZoneInfo('America/Sao_Paulo'))
    return dt.astimezone(timezone.utc)

def amount(s, source):
    if source == 'gw_br':
        s = s.replace('.', '').replace(',', '.')
    return Decimal(s)

def rate(cur, day):
    if cur == 'USD':
        return Decimal(1)
    d = day
    while d.isoformat() not in fx:
        d -= timedelta(days=1)
    return Decimal(str(fx[d.isoformat()][cur]))

anomalies = []
valid = []
for r in rows:
    if structural(r):
        anomalies.append((r['tx_id'], 'STRUCTURAL_ERROR'))
        continue
    r['utc'] = to_utc(r['timestamp'], r['source'])
    r['amt'] = amount(r['amount'], r['source'])
    if not (START <= r['utc'] < END):
        anomalies.append((r['tx_id'], 'OUT_OF_PERIOD'))
        continue
    valid.append(r)

valid.sort(key=lambda r: (r['utc'], r['tx_id']))
kept = []
for r in valid:
    dup = any(k['client'] == r['client'] and k['amt'] == r['amt'] and k['currency'] == r['currency']
              and k['status'] == r['status'] and (r['utc'] - k['utc']).total_seconds() <= 90 for k in kept)
    if dup:
        anomalies.append((r['tx_id'], 'DUPLICATE_DROP'))
    else:
        kept.append(r)

for r in kept:
    r['usd'] = r['amt'] * rate(r['currency'], r['utc'].date())

def F(x):
    if x <= 0:
        return Decimal(0)
    if x <= 10000:
        return Decimal('0.05') * x
    if x <= 25000:
        return Decimal(500) + Decimal('0.08') * (x - 10000)
    return Decimal(1700) + Decimal('0.12') * (x - 25000)

# Decisoes de excecao (classificadas a partir do approvals_log.txt)
RATE_OVERRIDE = {'TX-1001': Decimal('0.15'), 'TX-2008': Decimal('0.10')}
WAIVE = {'TX-2007'}
FIXED_BONUS = {'R03': Decimal(500)}

kept_by_id = {r['tx_id']: r for r in kept}
reps = sorted({r['rep_id'] for r in kept})
out = {}
for rep in reps:
    evs = sorted([r for r in kept if r['rep_id'] == rep and r['status'] != 'PENDING'],
                 key=lambda r: (r['utc'], r['tx_id']))
    s = dict(gross=Decimal(0), net_minus=Decimal(0), base=Decimal(0), bon=Decimal(0), pen=Decimal(0), cum=Decimal(0))
    comm = {}
    tier_of = {}
    for r in evs:
        if r['status'] == 'PAID':
            v = r['usd']
            tier = F(s['cum'] + v) - F(s['cum'])
            s['cum'] += v
            c = RATE_OVERRIDE[r['tx_id']] * v if r['tx_id'] in RATE_OVERRIDE else tier * MULT[r['plan']]
            comm[r['tx_id']] = c
            tier_of[r['tx_id']] = tier
            s['gross'] += v
            s['base'] += tier
            s['bon'] += c - tier
        else:
            orig = kept_by_id[r['ref_tx']]
            s['cum'] -= orig['usd']
            s['net_minus'] += orig['usd']
            s['pen'] += comm[orig['tx_id']]
            if r['status'] == 'CHARGEBACK' and r['tx_id'] not in WAIVE:
                s['pen'] += Decimal(150)
    s['bon'] += FIXED_BONUS.get(rep, Decimal(0))
    s['total'] = s['base'] + s['bon'] - s['pen']
    out[rep] = s

def q(x):
    return x.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

summary = []
for rep, s in out.items():
    summary.append({
        'rep_id': rep,
        'gross_sales_usd': float(q(s['gross'])),
        'net_eligible_sales_usd': float(q(s['gross'] - s['net_minus'])),
        'base_commission_usd': float(q(s['base'])),
        'bonuses_and_overrides_usd': float(q(s['bon'])),
        'penalties_usd': float(q(s['pen'])),
        'final_payout_usd': float(q(max(Decimal(0), s['total']))),
        'debt_carryover_usd': float(q(max(Decimal(0), -s['total']))),
        '_key': s['total'],
    })
summary.sort(key=lambda d: (-d['final_payout_usd'], d['rep_id']))
for d in summary:
    del d['_key']

applied = [
    {"msg_id": "MSG-01", "type": "RATE_OVERRIDE", "target": "TX-1001", "value": 0.15,
     "justification": "Director aprovou 15% fixo no deal Acme Corp"},
    {"msg_id": "MSG-02", "type": "WAIVE_CHARGEBACK_FINE", "target": "TX-2007", "value": None,
     "justification": "VP aprovou isencao da multa apos confirmacao financeira"},
    {"msg_id": "MSG-03", "type": "FIXED_BONUS", "target": "R03", "value": 500.0,
     "justification": "Director aprovou bonus de US$ 500 com condicao Rio Verde Anual cumprida (TX-3005)"},
    {"msg_id": "MSG-08", "type": "RATE_OVERRIDE", "target": "TX-2008", "value": 0.10,
     "justification": "VP aprovou 10% fixo na Mistral SARL"},
]
rejected = [
    {"msg_id": "MSG-04", "reason": "CONDITION_NOT_MET"},
    {"msg_id": "MSG-05", "reason": "NO_AUTHORITY"},
    {"msg_id": "MSG-06", "reason": "NO_RESPONSE"},
    {"msg_id": "MSG-07", "reason": "DENIED"},
    {"msg_id": "MSG-09", "reason": "NO_AUTHORITY"},
    {"msg_id": "MSG-10", "reason": "DENIED"},
    {"msg_id": "MSG-12", "reason": "DENIED"},
]
anom_out = [{"tx_id": t, "code": c} for t, c in sorted(anomalies)]

result = {"summary_by_rep": summary, "applied_exceptions": applied,
          "rejected_exceptions": rejected, "audit_anomalies": anom_out}
with open(os.path.join(BASE, 'resultado.json'), 'w', encoding='utf-8') as f:
    json.dump(result, f, ensure_ascii=False, indent=2)
    f.write('\n')

print('kept:', [r['tx_id'] for r in kept])
for d in summary:
    print(d)
print(anom_out)
