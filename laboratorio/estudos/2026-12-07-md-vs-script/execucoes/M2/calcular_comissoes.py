#!/usr/bin/env python3
"""Fechamento de comissoes de marco/2026 conforme GUIA.md. Le dados/, grava resultado.json."""
import csv
import json
import os
import re
from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal as D, ROUND_HALF_UP
from zoneinfo import ZoneInfo

BASE = os.path.dirname(os.path.abspath(__file__))
DADOS = os.path.join(BASE, 'dados')
START = datetime(2026, 3, 1, tzinfo=timezone.utc)
END = datetime(2026, 4, 1, tzinfo=timezone.utc)
REQUIRED = ['tx_id', 'source', 'timestamp', 'client', 'rep_id', 'amount', 'currency', 'plan', 'status']
CURRENCIES = {'USD', 'BRL', 'EUR', 'GBP'}
PLANS = {'Mensal': D('1.0'), 'Anual': D('1.2'), 'Enterprise': D('1.5')}
STATUSES = {'PAID', 'PENDING', 'REFUNDED', 'CHARGEBACK'}
SOURCES = {'iso', 'gw_us', 'gw_br'}
CB_FINE = D('150.00')
CENT = D('0.01')


class Raw:
    def __init__(self, s):
        self.s = s


def money(x):
    x = x.quantize(CENT, rounding=ROUND_HALF_UP) + D(0)
    return Raw(f'{x:.2f}')


def parse_ts(source, ts):
    if source == 'iso':
        dt = datetime.fromisoformat(ts.replace('Z', '+00:00'))
        if dt.tzinfo is None:
            raise ValueError('timestamp sem fuso')
    elif source == 'gw_us':
        dt = datetime.strptime(ts, '%m/%d/%Y %H:%M:%S').replace(tzinfo=ZoneInfo('America/New_York'))
    else:
        dt = datetime.strptime(ts, '%d/%m/%Y %H:%M:%S').replace(tzinfo=ZoneInfo('America/Sao_Paulo'))
    return dt.astimezone(timezone.utc)


def parse_amount(source, a):
    if source == 'gw_br':
        a = a.replace('.', '').replace(',', '.')
    return D(a)


def F(x):
    if x <= 0:
        return D(0)
    if x <= 10000:
        return D('0.05') * x
    if x <= 25000:
        return D(500) + D('0.08') * (x - 10000)
    return D(1700) + D('0.12') * (x - 25000)


# ---------- 1. leitura, periodo, duplicidade ----------
with open(os.path.join(DADOS, 'transactions_raw.csv'), encoding='utf-8', newline='') as f:
    rows = list(csv.DictReader(f))
rates = json.load(open(os.path.join(DADOS, 'fx_rates.json'), encoding='utf-8'), parse_float=D)

anomalies = []
valid = []
for r in rows:
    bad = any(not (r[k] or '').strip() for k in REQUIRED)
    if not bad and r['status'] in ('REFUNDED', 'CHARGEBACK') and not r['ref_tx'].strip():
        bad = True
    if not bad and (r['currency'] not in CURRENCIES or r['plan'] not in PLANS
                    or r['status'] not in STATUSES or r['source'] not in SOURCES):
        bad = True
    if not bad:
        try:
            r['ts'] = parse_ts(r['source'], r['timestamp'])
            r['amt'] = parse_amount(r['source'], r['amount'])
        except (ValueError, ArithmeticError):
            bad = True
    if bad:
        anomalies.append((r['tx_id'], 'STRUCTURAL_ERROR'))
    else:
        valid.append(r)

in_period = []
for r in valid:
    if START <= r['ts'] < END:
        in_period.append(r)
    else:
        anomalies.append((r['tx_id'], 'OUT_OF_PERIOD'))

in_period.sort(key=lambda r: (r['ts'], r['tx_id']))
kept = []
for r in in_period:
    dup = any(k['client'] == r['client'] and k['amt'] == r['amt'] and k['currency'] == r['currency']
              and k['status'] == r['status'] and abs((r['ts'] - k['ts']).total_seconds()) <= 90
              for k in kept)
    if dup:
        anomalies.append((r['tx_id'], 'DUPLICATE_DROP'))
    else:
        kept.append(r)


# ---------- 2. cambio ----------
def rate(cur, d):
    if cur == 'USD':
        return D(1)
    key = max(k for k in rates if k <= d.isoformat())
    return rates[key][cur]


for r in kept:
    r['v'] = r['amt'] * rate(r['currency'], r['ts'].date())
    r['rate_used'] = None

by_tx = {r['tx_id']: r for r in kept}
paid_kept = [r for r in kept if r['status'] == 'PAID']


# ---------- 3. excecoes (classificacao do pedido + alçada calculada) ----------
text = open(os.path.join(DADOS, 'approvals_log.txt'), encoding='utf-8').read()
HEAD = re.compile(r'^\[(MSG-\d+)\] .+? \| De: .+? \((.+?)\)\s*$')
ANS = re.compile(r'^\s*>\s*(\S+ \S+) \| (.+?) \((.+?)\): (.*)$')
conv = {}
cur = None
for line in text.splitlines():
    m = HEAD.match(line)
    if m:
        cur = m.group(1)
        conv[cur] = []
        continue
    m = ANS.match(line)
    if m and cur:
        conv[cur].append({'name': m.group(2), 'cargo': m.group(3), 'text': m.group(4)})

# Classificacao do pedido (leitura humana do texto do pedido; alçada e condicao sao calculadas abaixo)
EXC = {
    'MSG-01': dict(type='RATE_OVERRIDE', client='Acme Corp', value=D('0.15'),
                   just='Anual fechado com taxa fixa de 15% aprovada por Director'),
    'MSG-02': dict(type='WAIVE_CHARGEBACK_FINE', tx='TX-2007', value=None,
                   just='Erro do banco do cliente; isencao aprovada por VP Revenue'),
    'MSG-03': dict(type='FIXED_BONUS', rep='R03', value=D(500),
                   just='Bonus extra se a Rio Verde fechar no plano Anual'),
    'MSG-04': dict(type='FIXED_BONUS', rep='R03', value=D(400),
                   just='Bonus se a Solaris Inc fechar no plano Anual'),
    'MSG-05': dict(type='RATE_OVERRIDE', client='Umbra Studio', value=D('0.20'),
                   just='Desconto negociado; taxa fixa de 20%'),
    'MSG-06': dict(type='FIXED_BONUS', rep='R01', value=D(300),
                   just='Bonus por volume'),
    'MSG-07': dict(type='RATE_OVERRIDE', client='Lumen Edu', value=D('0.12'),
                   just='Ciclo curto; taxa fixa de 12%'),
    'MSG-08': dict(type='RATE_OVERRIDE', client='Mistral SARL', value=D('0.10'),
                   just='Contrato fechado; taxa fixa de 10% aprovada por VP'),
    'MSG-09': dict(type='FIXED_BONUS', rep='R03', value=D(250),
                   just='Primeiro cliente do Reino Unido'),
    'MSG-10': dict(type='RATE_OVERRIDE', client='Gamma Plc', value=D('0.14'),
                   just='Clausula de expansao; taxa fixa de 14%'),
    'MSG-12': dict(type='WAIVE_CHARGEBACK_FINE', tx='TX-4002', value=None,
                   just='Pedido de isencao de chargeback'),
}
DENY = re.compile(r'Não aprovo|Negado|Revogo')
APPROVAL_LIKE = re.compile(r'(?i)aprov|fechado|\bok\b')
COND = re.compile(r'se a (.+?) fechar no plano (\w+)')


def decide(msg_id):
    answers = conv.get(msg_id, [])
    if not answers:
        return 'NO_RESPONSE', None
    auth = [a for a in answers if re.search(r'VP|Director', a['cargo'])]
    if not auth:
        if any(APPROVAL_LIKE.search(a['text']) for a in answers):
            return 'NO_AUTHORITY', None
        return 'NO_RESPONSE', None
    last = auth[-1]
    if DENY.search(last['text']):
        return 'DENIED', None
    m = COND.search(last['text'])
    if m:
        met = any(r['client'] == m.group(1) and r['plan'] == m.group(2) for r in paid_kept)
        if not met:
            return 'CONDITION_NOT_MET', None
    return 'APPLY', None


applied, rejected = [], []
overrides = {}          # tx_id -> taxa
waived = set()
fixed_bonus = defaultdict(lambda: D(0))
for msg_id in sorted(EXC):
    spec = EXC[msg_id]
    verdict, _ = decide(msg_id)
    if verdict != 'APPLY':
        rejected.append({'msg_id': msg_id, 'reason': verdict})
        continue
    if 'client' in spec:
        cands = [r for r in paid_kept if r['client'] == spec['client']]
        assert len(cands) == 1, (msg_id, cands)
        target = cands[0]['tx_id']
        overrides[target] = spec['value']
    elif 'tx' in spec:
        target = spec['tx']
        assert target in by_tx, target
        waived.add(target)
    else:
        target = spec['rep']
        fixed_bonus[target] += spec['value']
    applied.append({'msg_id': msg_id, 'type': spec['type'], 'target': target,
                    'value': spec['value'], 'justification': spec['just']})

# ---------- 4. comissao, estornos e penalidades ----------
state = defaultdict(lambda: dict(cum=D(0), gross=D(0), reversed=D(0), base=D(0),
                                 bonus=D(0), pen=D(0), fixed=D(0), sales={}))
sale_info = {}
for r in kept:
    if r['status'] == 'PENDING':
        continue
    s = state[r['rep_id']]
    if r['status'] == 'PAID':
        v = r['v']
        tier = F(s['cum'] + v) - F(s['cum'])
        s['cum'] += v
        if r['tx_id'] in overrides:
            comm = overrides[r['tx_id']] * v
        else:
            comm = tier * PLANS[r['plan']]
        info = dict(v=v, tier=tier, comm=comm, rep=r['rep_id'])
        sale_info[r['tx_id']] = info
        s['gross'] += v
        s['base'] += tier
        s['bonus'] += comm - tier
    else:
        assert r['ref_tx'] in sale_info, ('estorno sem venda mantida', r['tx_id'])
        info = sale_info[r['ref_tx']]
        s = state[info['rep']]
        s['cum'] -= info['v']
        s['reversed'] += info['v']
        s['pen'] += info['comm']
        if r['status'] == 'CHARGEBACK' and r['tx_id'] not in waived:
            s['pen'] += CB_FINE

for rep, amount in fixed_bonus.items():
    state[rep]['fixed'] += amount

reps_all = sorted({r['rep_id'] for r in kept})
summary = []
for rep in reps_all:
    s = state[rep]
    bonuses = s['bonus'] + s['fixed']
    total = s['base'] + bonuses - s['pen']
    summary.append(dict(
        rep_id=rep,
        gross=s['gross'],
        net=s['gross'] - s['reversed'],
        base=s['base'],
        bonuses=bonuses,
        pen=s['pen'],
        final=max(D(0), total),
        debt=max(D(0), -total),
    ))
summary.sort(key=lambda x: (-x['final'].quantize(CENT, rounding=ROUND_HALF_UP),
                            x['rep_id']))

# ---------- 5. saida ----------
out = {
    'summary_by_rep': [
        {
            'rep_id': x['rep_id'],
            'gross_sales_usd': money(x['gross']),
            'net_eligible_sales_usd': money(x['net']),
            'base_commission_usd': money(x['base']),
            'bonuses_and_overrides_usd': money(x['bonuses']),
            'penalties_usd': money(x['pen']),
            'final_payout_usd': money(x['final']),
            'debt_carryover_usd': money(x['debt']),
        } for x in summary
    ],
    'applied_exceptions': [
        {'msg_id': a['msg_id'], 'type': a['type'], 'target': a['target'],
         'value': None if a['value'] is None else money(a['value']) if a['type'] == 'FIXED_BONUS'
         else Raw(f"{a['value']:.2f}"),
         'justification': a['justification']}
        for a in applied
    ],
    'rejected_exceptions': rejected,
    'audit_anomalies': [{'tx_id': t, 'code': c} for t, c in sorted(anomalies)],
}


def to_json(o, ind=0):
    pad, pad2 = '  ' * ind, '  ' * (ind + 1)
    if isinstance(o, dict):
        if not o:
            return '{}'
        items = [f'{pad2}{json.dumps(k, ensure_ascii=False)}: {to_json(v, ind + 1)}' for k, v in o.items()]
        return '{\n' + ',\n'.join(items) + f'\n{pad}}}'
    if isinstance(o, list):
        if not o:
            return '[]'
        items = [f'{pad2}{to_json(v, ind + 1)}' for v in o]
        return '[\n' + ',\n'.join(items) + f'\n{pad}]'
    if isinstance(o, Raw):
        return o.s
    return json.dumps(o, ensure_ascii=False)


with open(os.path.join(BASE, 'resultado.json'), 'w', encoding='utf-8') as f:
    f.write(to_json(out) + '\n')

# Conferencia para o log de execucao
print('kept:', [r['tx_id'] for r in kept])
print('anomalies:', sorted(anomalies))
print('applied:', [(a['msg_id'], a['type'], a['target']) for a in applied])
print('rejected:', rejected)
for x in summary:
    print(x['rep_id'], x['gross'], x['net'], x['base'], x['bonuses'], x['pen'], x['final'], x['debt'])
