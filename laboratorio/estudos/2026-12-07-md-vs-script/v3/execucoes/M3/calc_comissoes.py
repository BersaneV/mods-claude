"""Fechamento de comissoes de marco/2026 (ver GUIA.md). Gera resultado.json nesta pasta."""
import csv
import json
import os
import re
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
DADOS = os.path.join(HERE, "dados")
D = Decimal
START = datetime(2026, 3, 1, tzinfo=timezone.utc)
END = datetime(2026, 4, 1, tzinfo=timezone.utc)
REQ = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]
CURS = {"USD", "BRL", "EUR", "GBP"}
PLANS = {"Mensal", "Anual", "Enterprise"}
STATUSES = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
SOURCES = {"iso", "gw_us", "gw_br"}
MULT = {"Mensal": D("1.0"), "Anual": D("1.2"), "Enterprise": D("1.5")}
RE_BR = re.compile(r"^\d{1,3}(\.\d{3})*,\d{2}$")
RE_DOT = re.compile(r"^\d+(\.\d{1,2})?$")
CHARGEBACK_FINE = D("150.00")


def F(x):
    if x <= 0:
        return D(0)
    if x <= 10000:
        return D("0.05") * x
    if x <= 25000:
        return D(500) + D("0.08") * (x - 10000)
    return D(1700) + D("0.12") * (x - 25000)


def parse_ts(src, ts):
    if src == "iso":
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            raise ValueError("sem fuso")
    elif src == "gw_us":
        dt = datetime.strptime(ts, "%m/%d/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/New_York"))
    else:
        dt = datetime.strptime(ts, "%d/%m/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/Sao_Paulo"))
    return dt.astimezone(timezone.utc)


def parse_amount(src, amt):
    if src == "gw_br":
        if not RE_BR.match(amt):
            raise ValueError("formato BR invalido")
        return D(amt.replace(".", "").replace(",", "."))
    if not RE_DOT.match(amt):
        raise ValueError("formato ponto decimal invalido")
    return D(amt)


# ---------- (a) leitura e erro estrutural ----------
with open(os.path.join(DADOS, "transactions_raw.csv"), newline="", encoding="utf-8") as fh:
    rows = list(csv.DictReader(fh))

audit = []  # (tx_id, code)
valid = []  # linhas lidas com utc e valores
for r in rows:
    tx = r["tx_id"]
    err = any(not (r.get(k) or "").strip() for k in REQ)
    if not err and r["status"] in ("REFUNDED", "CHARGEBACK") and not r["ref_tx"].strip():
        err = True
    if not err and (r["currency"] not in CURS or r["plan"] not in PLANS
                    or r["status"] not in STATUSES or r["source"] not in SOURCES):
        err = True
    utc = amt = None
    if not err:
        try:
            utc = parse_ts(r["source"], r["timestamp"])
            amt = parse_amount(r["source"], r["amount"])
        except (ValueError, KeyError):
            err = True
    if err:
        audit.append((tx, "STRUCTURAL_ERROR"))
        continue
    valid.append({**r, "utc": utc, "amt": amt})

# ---------- (b) periodo ----------
in_period = []
for r in valid:
    if not (START <= r["utc"] < END):
        audit.append((r["tx_id"], "OUT_OF_PERIOD"))
    else:
        in_period.append(r)

# ---------- (c) duplicidade ----------
kept = []
for r in sorted(in_period, key=lambda r: (r["utc"], r["tx_id"])):
    dup = False
    for k in kept:
        same = (k["client"] == r["client"] and k["amt"] == r["amt"]
                and k["currency"] == r["currency"] and k["status"] == r["status"])
        if same and 0 <= (r["utc"] - k["utc"]).total_seconds() <= 90:
            dup = True
            break
    if dup:
        audit.append((r["tx_id"], "DUPLICATE_DROP"))
    else:
        kept.append(r)

# ---------- cambio ----------
fx = json.load(open(os.path.join(DADOS, "fx_rates.json"), encoding="utf-8"))
fx_dates = sorted(fx.keys())


def rate(day, cur):
    if cur == "USD":
        return D(1)
    for d in reversed(fx_dates):
        if d <= day and cur in fx[d]:
            return D(str(fx[d][cur]))
    raise ValueError(f"sem taxa {cur} ate {day}")


for r in kept:
    r["usd"] = r["amt"] * rate(r["utc"].strftime("%Y-%m-%d"), r["currency"])

# ---------- excecoes (decisoes conferidas em approvals_log.txt) ----------
# Dados ja com alvos resolvidos: Acme = TX-1001 (unica PAID mantida), Mistral = TX-2008,
# Rio Verde = TX-3005 (Anual), Solaris = TX-3006 (Mensal).
kept_by_id = {r["tx_id"]: r for r in kept}
paid_kept = [r for r in kept if r["status"] == "PAID"]
rio_ok = any(r["client"] == "Rio Verde" and r["plan"] == "Anual" and r["status"] == "PAID" for r in paid_kept)
sol_ok = any(r["client"] == "Solaris Inc" and r["plan"] == "Anual" and r["status"] == "PAID" for r in paid_kept)
assert rio_ok and not sol_ok

applied = [
    {"msg_id": "MSG-01", "type": "RATE_OVERRIDE", "target": "TX-1001", "value": "0.15",
     "justification": "Director (Vendas Globais) aprovou 15% fixo para Acme Corp"},
    {"msg_id": "MSG-02", "type": "WAIVE_CHARGEBACK_FINE", "target": "TX-2007", "value": None,
     "justification": "VP Revenue aprovou isencao da multa; erro do banco do cliente"},
    {"msg_id": "MSG-03", "type": "FIXED_BONUS", "target": "R03", "value": "500.00",
     "justification": "Director aprovou US$ 500 se Rio Verde fechasse no Anual; condicao cumprida (TX-3005)"},
    {"msg_id": "MSG-08", "type": "RATE_OVERRIDE", "target": "TX-2008", "value": "0.10",
     "justification": "VP Revenue aprovou 10% fixo para Mistral SARL (aprovacao posterior do VP)"},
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
override = {"TX-1001": D("0.15"), "TX-2008": D("0.10")}
waive = {"TX-2007"}
fixed_bonus = {"R03": D("500")}

# ---------- comissao, estornos e penalidades ----------
reps = sorted({r["rep_id"] for r in kept})
acc = {rep: dict(cum=D(0), gross=D(0), net=D(0), base=D(0), bonus=D(0), pen=D(0)) for rep in reps}
sales = {}
events = sorted([r for r in kept if r["status"] in ("PAID", "REFUNDED", "CHARGEBACK")],
                key=lambda r: (r["utc"], r["tx_id"]))
for r in events:
    a = acc[r["rep_id"]]
    v = r["usd"]
    if r["status"] == "PAID":
        tier = F(a["cum"] + v) - F(a["cum"])
        a["cum"] += v
        comm = override[r["tx_id"]] * v if r["tx_id"] in override else tier * MULT[r["plan"]]
        sales[r["tx_id"]] = dict(rep=r["rep_id"], v=v, comm=comm)
        a["gross"] += v
        a["net"] += v
        a["base"] += tier
        a["bonus"] += comm - tier
    else:
        orig = sales[r["ref_tx"]]
        assert orig["rep"] == r["rep_id"]
        a["cum"] -= orig["v"]
        a["net"] -= orig["v"]
        a["pen"] += orig["comm"]
        if r["status"] == "CHARGEBACK" and r["tx_id"] not in waive:
            a["pen"] += CHARGEBACK_FINE

for rep, amt in fixed_bonus.items():
    acc[rep]["bonus"] += amt


def r2(x):
    return x.quantize(D("0.01"), rounding=ROUND_HALF_UP)


summary = []
for rep in reps:
    a = acc[rep]
    total = a["base"] + a["bonus"] - a["pen"]
    summary.append(dict(
        rep_id=rep,
        gross=r2(a["gross"]), net=r2(a["net"]), base=r2(a["base"]), bonus=r2(a["bonus"]),
        pen=r2(a["pen"]), payout=r2(max(D(0), total)), debt=r2(max(D(0), -total)),
    ))
summary.sort(key=lambda s: (-s["payout"], s["rep_id"]))

audit.sort(key=lambda t: t[0])


def n(x):
    return f"{x:.2f}"


def j(s):
    return json.dumps(s, ensure_ascii=False)


out = ["{", '  "summary_by_rep": [']
lines = []
for s in summary:
    lines.append(
        '    {"rep_id": %s, "gross_sales_usd": %s, "net_eligible_sales_usd": %s, '
        '"base_commission_usd": %s, "bonuses_and_overrides_usd": %s, "penalties_usd": %s, '
        '"final_payout_usd": %s, "debt_carryover_usd": %s}'
        % (j(s["rep_id"]), n(s["gross"]), n(s["net"]), n(s["base"]), n(s["bonus"]),
           n(s["pen"]), n(s["payout"]), n(s["debt"])))
out.append(",\n".join(lines))
out.append("  ],")
out.append('  "applied_exceptions": [')
lines = []
for e in applied:
    val = "null" if e["value"] is None else (e["value"] if e["type"] == "RATE_OVERRIDE" else n(D(e["value"])))
    if e["type"] == "RATE_OVERRIDE":
        val = e["value"]
    lines.append('    {"msg_id": %s, "type": %s, "target": %s, "value": %s, "justification": %s}'
                 % (j(e["msg_id"]), j(e["type"]), j(e["target"]), val, j(e["justification"])))
out.append(",\n".join(lines))
out.append("  ],")
out.append('  "rejected_exceptions": [')
out.append(",\n".join('    {"msg_id": %s, "reason": %s}' % (j(e["msg_id"]), j(e["reason"])) for e in rejected))
out.append("  ],")
out.append('  "audit_anomalies": [')
out.append(",\n".join('    {"tx_id": %s, "code": %s}' % (j(t), j(c)) for t, c in audit))
out.append("  ]")
out.append("}")
text = "\n".join(out) + "\n"
json.loads(text)  # valida o JSON gerado
with open(os.path.join(HERE, "resultado.json"), "w", encoding="utf-8") as fh:
    fh.write(text)

print(text)
print("KEPT:", [(r["tx_id"], r["rep_id"], str(r["usd"])) for r in kept])
print("AUDIT:", audit)
