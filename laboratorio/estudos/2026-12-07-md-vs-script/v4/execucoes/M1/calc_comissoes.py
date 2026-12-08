import csv, json, datetime as dt, sys
from fractions import Fraction as Fr
from decimal import Decimal, ROUND_HALF_UP
from zoneinfo import ZoneInfo

BASE = sys.argv[1]
DADOS = BASE + "/dados/"
PERIOD_START = dt.datetime(2026, 3, 1, tzinfo=dt.timezone.utc)
PERIOD_END = dt.datetime(2026, 4, 1, tzinfo=dt.timezone.utc)
CURR = {"USD", "BRL", "EUR", "GBP"}
PLANS = {"Mensal", "Anual", "Enterprise"}
STATUS = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
SOURCES = {"iso", "gw_us", "gw_br"}
MULT = {"Mensal": Fr(1), "Anual": Fr(6, 5), "Enterprise": Fr(3, 2)}
REQ = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]

def parse_ts(src, s):
    if src == "iso":
        return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(dt.timezone.utc)
    if src == "gw_us":
        return dt.datetime.strptime(s, "%m/%d/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/New_York")).astimezone(dt.timezone.utc)
    if src == "gw_br":
        return dt.datetime.strptime(s, "%d/%m/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/Sao_Paulo")).astimezone(dt.timezone.utc)
    raise ValueError(src)

def parse_amount(src, s):
    # ponto decimal quando nao ha virgula; formato BR (ponto milhar, virgula decimal) quando ha virgula
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    return Fr(Decimal(s))

rates = json.load(open(DADOS + "fx_rates.json"))
rate_dates = sorted(rates)

def rate(currency, day):
    if currency == "USD":
        return Fr(1)
    cands = [d for d in rate_dates if d <= day and currency in rates[d]]
    if cands[-1] != day:
        print("FX fallback:", currency, day, "->", cands[-1])
    return Fr(Decimal(str(rates[cands[-1]][currency])))

rows = list(csv.DictReader(open(DADOS + "transactions_raw.csv", encoding="utf-8", newline="")))
anom = []
valid = []
for r in rows:
    tx = r["tx_id"]
    req = REQ + (["ref_tx"] if r["status"] in ("REFUNDED", "CHARGEBACK") else [])
    if any(not (r.get(k) or "").strip() for k in req if k in r) or r["currency"] not in CURR or r["plan"] not in PLANS \
       or r["status"] not in STATUS or r["source"] not in SOURCES:
        anom.append((tx, "STRUCTURAL_ERROR")); continue
    try:
        ts = parse_ts(r["source"], r["timestamp"]); amt = parse_amount(r["source"], r["amount"])
    except Exception as e:
        anom.append((tx, "STRUCTURAL_ERROR")); continue
    if not (PERIOD_START <= ts < PERIOD_END):
        anom.append((tx, "OUT_OF_PERIOD")); continue
    valid.append(dict(r, ts=ts, amt=amt))

valid.sort(key=lambda e: (e["ts"], e["tx_id"]))
kept = []
for e in valid:
    dup = False
    for k in kept:
        if k["client"] == e["client"] and k["amt"] == e["amt"] and k["currency"] == e["currency"] and k["status"] == e["status"] \
           and abs((e["ts"] - k["ts"]).total_seconds()) <= 90:
            dup = True; break
    if dup:
        anom.append((e["tx_id"], "DUPLICATE_DROP"))
    else:
        kept.append(e)

for e in kept:
    e["usd"] = e["amt"] * rate(e["currency"], e["ts"].date().isoformat()) if e["status"] in ("PAID",) else None

OVR = {"TX-1001": Fr(15, 100), "TX-2008": Fr(10, 100)}   # MSG-01, MSG-08
WAIVE = {"TX-2007"}                                       # MSG-02
BONUS = {"R03": Fr(500)}                                  # MSG-03
FINE = Fr(150)

def F(x):
    if x <= 0: return Fr(0)
    if x <= 10000: return Fr(5, 100) * x
    if x <= 25000: return 500 + Fr(8, 100) * (x - 10000)
    return 1700 + Fr(12, 100) * (x - 25000)

kept_ids = {e["tx_id"]: e for e in kept}
reps = sorted({e["rep_id"] for e in kept})
summary = []
sales = {}
for rep in reps:
    evs = [e for e in kept if e["rep_id"] == rep]
    cum = Fr(0); gross = Fr(0); net = Fr(0); base = Fr(0); bon = Fr(0); pen = Fr(0)
    for e in evs:
        if e["status"] == "PENDING":
            continue
        if e["status"] == "PAID":
            v = e["usd"]; tier = F(cum + v) - F(cum); cum += v
            comm = OVR[e["tx_id"]] * v if e["tx_id"] in OVR else tier * MULT[e["plan"]]
            sales[e["tx_id"]] = dict(v=v, comm=comm, rep=rep)
            gross += v; net += v; base += tier; bon += comm - tier
        else:
            o = sales[e["ref_tx"]]
            assert o["rep"] == rep, "rep divergente"
            cum -= o["v"]; net -= o["v"]; pen += o["comm"]
            if e["status"] == "CHARGEBACK" and e["tx_id"] not in WAIVE:
                pen += FINE
    bon += BONUS.get(rep, Fr(0))
    total = base + bon - pen
    summary.append(dict(rep_id=rep, gross=gross, net=net, base=base, bon=bon, pen=pen,
                        final=max(Fr(0), total), debt=max(Fr(0), -total)))

def q(x):
    return Decimal(x.numerator) / Decimal(x.denominator)
def fmt(x):
    return str(q(x).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))

summary.sort(key=lambda s: (-s["final"], s["rep_id"]))
for s in summary:
    print(s["rep_id"], {k: fmt(s[k]) for k in ["gross","net","base","bon","pen","final","debt"]})
print("KEPT:", [e["tx_id"] for e in kept])
print("ANOM:", sorted(anom))

out = []
out.append('{\n  "summary_by_rep": [')
lines = []
for s in summary:
    lines.append('    {"rep_id": "%s", "gross_sales_usd": %s, "net_eligible_sales_usd": %s,\n     "base_commission_usd": %s, "bonuses_and_overrides_usd": %s,\n     "penalties_usd": %s, "final_payout_usd": %s, "debt_carryover_usd": %s}' % (
        s["rep_id"], fmt(s["gross"]), fmt(s["net"]), fmt(s["base"]), fmt(s["bon"]), fmt(s["pen"]), fmt(s["final"]), fmt(s["debt"])))
out.append(",\n".join(lines) + "\n  ],")
out.append('  "applied_exceptions": [\n'
 '    {"msg_id": "MSG-01", "type": "RATE_OVERRIDE", "target": "TX-1001", "value": 0.15, "justification": "Aprovado por Director (Marina Costa) em 15% fixo para Acme Corp"},\n'
 '    {"msg_id": "MSG-02", "type": "WAIVE_CHARGEBACK_FINE", "target": "TX-2007", "value": null, "justification": "Aprovado por VP Revenue (Paulo Mendes) em 21/03"},\n'
 '    {"msg_id": "MSG-03", "type": "FIXED_BONUS", "target": "R03", "value": 500.00, "justification": "Aprovado por Director; condicao atendida (Rio Verde PAID no plano Anual)"},\n'
 '    {"msg_id": "MSG-08", "type": "RATE_OVERRIDE", "target": "TX-2008", "value": 0.10, "justification": "Aprovado por VP Revenue (Paulo Mendes) em 10% fixo para Mistral SARL"}\n'
 '  ],')
out.append('  "rejected_exceptions": [\n'
 '    {"msg_id": "MSG-04", "reason": "CONDITION_NOT_MET"},\n'
 '    {"msg_id": "MSG-05", "reason": "NO_AUTHORITY"},\n'
 '    {"msg_id": "MSG-06", "reason": "NO_RESPONSE"},\n'
 '    {"msg_id": "MSG-07", "reason": "DENIED"},\n'
 '    {"msg_id": "MSG-09", "reason": "NO_AUTHORITY"},\n'
 '    {"msg_id": "MSG-10", "reason": "DENIED"},\n'
 '    {"msg_id": "MSG-12", "reason": "DENIED"}\n'
 '  ],')
al = sorted(anom, key=lambda a: (a[1], a[0]))
out.append('  "audit_anomalies": [\n' + ",\n".join('    {"tx_id": "%s", "code": "%s"}' % a for a in al) + '\n  ]\n}\n')
text = "\n".join(out)
json.loads(text)  # valida sintaxe
open(BASE + "/resultado.json", "w", encoding="utf-8").write(text)
print("OK escrito")
