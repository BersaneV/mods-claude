#!/usr/bin/env python3
"""Fechamento de comissoes de marco/2026 (ver GUIA.md). Le dados/, grava resultado.json."""
import csv
import json
import os
import re
from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal as D, ROUND_HALF_UP
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
DADOS = os.path.join(HERE, "dados")
OUT = os.path.join(HERE, "resultado.json")

M_START = datetime(2026, 3, 1, tzinfo=timezone.utc)
M_END = datetime(2026, 4, 1, tzinfo=timezone.utc)
CURRENCIES = {"USD", "BRL", "EUR", "GBP"}
PLANS = {"Mensal", "Anual", "Enterprise"}
STATUSES = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
SOURCES = {"iso", "gw_us", "gw_br"}
MULT = {"Mensal": D("1.0"), "Anual": D("1.2"), "Enterprise": D("1.5")}
REQUIRED = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]
CHARGEBACK_FINE = D("150")

# Excecoes classificadas a partir de approvals_log.txt (decisao manual por conversa, ver relatorio).
RATE_OVERRIDE = {"TX-1001": D("0.15"), "TX-2008": D("0.10")}  # MSG-01, MSG-08
WAIVE_FINE = {"TX-2007"}  # MSG-02
FIXED_BONUS = [("R03", D("500.00"))]  # MSG-03 (condicao Rio Verde/Anual atendida)

APPLIED = [
    {"msg_id": "MSG-01", "type": "RATE_OVERRIDE", "target": "TX-1001", "value": D("0.15"),
     "justification": "Aprovado pela Director Marina Costa: 15% fixo no deal Acme Corp."},
    {"msg_id": "MSG-02", "type": "WAIVE_CHARGEBACK_FINE", "target": "TX-2007", "value": None,
     "justification": "Aprovado pelo VP Paulo Mendes: isencao da multa do chargeback."},
    {"msg_id": "MSG-03", "type": "FIXED_BONUS", "target": "R03", "value": D("500.00"),
     "justification": "Aprovado pela Director Marina Costa: US$ 500 se Rio Verde fechar no plano Anual (atendido por TX-3005)."},
    {"msg_id": "MSG-08", "type": "RATE_OVERRIDE", "target": "TX-2008", "value": D("0.10"),
     "justification": "Aprovado pelo VP Paulo Mendes (ultima resposta de alcada): 10% fixo na Mistral SARL."},
]
REJECTED = [
    {"msg_id": "MSG-04", "reason": "CONDITION_NOT_MET"},
    {"msg_id": "MSG-05", "reason": "NO_AUTHORITY"},
    {"msg_id": "MSG-06", "reason": "NO_RESPONSE"},
    {"msg_id": "MSG-07", "reason": "DENIED"},
    {"msg_id": "MSG-09", "reason": "NO_AUTHORITY"},
    {"msg_id": "MSG-10", "reason": "DENIED"},
    {"msg_id": "MSG-12", "reason": "DENIED"},
]


def parse_ts(source, s):
    if source == "iso":
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            raise ValueError("timestamp sem offset")
    elif source == "gw_us":
        dt = datetime.strptime(s, "%m/%d/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/New_York"))
    else:
        dt = datetime.strptime(s, "%d/%m/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/Sao_Paulo"))
    return dt.astimezone(timezone.utc)


def parse_amount(source, s):
    if source == "gw_br":
        if not re.fullmatch(r"\d{1,3}(\.\d{3})*(,\d+)?", s):
            raise ValueError("valor fora do formato brasileiro")
        return D(s.replace(".", "").replace(",", "."))
    if not re.fullmatch(r"\d+(\.\d+)?", s):
        raise ValueError("valor fora do formato decimal com ponto")
    return D(s)


def structural_error(r):
    for k in REQUIRED:
        if not (r.get(k) or "").strip():
            return True
    if r["status"] in ("REFUNDED", "CHARGEBACK") and not (r.get("ref_tx") or "").strip():
        return True
    if (r["currency"] not in CURRENCIES or r["plan"] not in PLANS
            or r["status"] not in STATUSES or r["source"] not in SOURCES):
        return True
    try:
        parse_ts(r["source"], r["timestamp"])
        parse_amount(r["source"], r["amount"])
    except (ValueError, KeyError):
        return True
    return False


with open(os.path.join(DADOS, "fx_rates.json"), encoding="utf-8") as f:
    FX = json.load(f, parse_float=D)


def fx_rate(day, cur):
    if cur == "USD":
        return D(1)
    cands = sorted((d for d in FX if d <= day and cur in FX[d]), reverse=True)
    if not cands:
        raise ValueError("sem taxa para " + cur + " em " + day)
    return FX[cands[0]][cur]


def F(x):
    if x <= 0:
        return D(0)
    if x <= 10000:
        return D("0.05") * x
    if x <= 25000:
        return D(500) + D("0.08") * (x - 10000)
    return D(1700) + D("0.12") * (x - 25000)


def q(x):
    return (x + D(0)).quantize(D("0.01"), rounding=ROUND_HALF_UP)


# ---- (a) leitura e erro estrutural
anomalies = []
rows = []
with open(os.path.join(DADOS, "transactions_raw.csv"), encoding="utf-8", newline="") as f:
    for r in csv.DictReader(f):
        if structural_error(r):
            anomalies.append((r["tx_id"], "STRUCTURAL_ERROR"))
            continue
        rows.append({
            "tx_id": r["tx_id"], "ts": parse_ts(r["source"], r["timestamp"]),
            "client": r["client"], "rep": r["rep_id"], "amt": parse_amount(r["source"], r["amount"]),
            "cur": r["currency"], "plan": r["plan"], "status": r["status"], "ref": r["ref_tx"].strip(),
        })

# ---- (b) periodo
in_period = []
for x in rows:
    if M_START <= x["ts"] < M_END:
        in_period.append(x)
    else:
        anomalies.append((x["tx_id"], "OUT_OF_PERIOD"))

# ---- (c) duplicidade, em ordem UTC, comparando so com linhas mantidas
in_period.sort(key=lambda x: (x["ts"], x["tx_id"]))
kept = []
for x in in_period:
    dup = any(k["client"] == x["client"] and k["amt"] == x["amt"] and k["cur"] == x["cur"]
              and k["status"] == x["status"] and abs((x["ts"] - k["ts"]).total_seconds()) <= 90
              for k in kept)
    if dup:
        anomalies.append((x["tx_id"], "DUPLICATE_DROP"))
    else:
        kept.append(x)

# ---- cambio
for x in kept:
    x["usd"] = x["amt"] * fx_rate(x["ts"].date().isoformat(), x["cur"])

# ---- comissao, estornos e penalidades
state = defaultdict(lambda: {"cum": D(0), "gross": D(0), "net": D(0), "base": D(0), "bon": D(0), "pen": D(0)})
sales = {}
for x in sorted(kept, key=lambda x: (x["ts"], x["tx_id"])):
    if x["status"] == "PENDING":
        continue
    if x["status"] == "PAID":
        st = state[x["rep"]]
        v = x["usd"]
        tier = F(st["cum"] + v) - F(st["cum"])
        st["cum"] += v
        if x["tx_id"] in RATE_OVERRIDE:
            comm = RATE_OVERRIDE[x["tx_id"]] * v
        else:
            comm = tier * MULT[x["plan"]]
        st["gross"] += v
        st["net"] += v
        st["base"] += tier
        st["bon"] += comm - tier
        sales[x["tx_id"]] = {"rep": x["rep"], "usd": v, "comm": comm}
    else:
        orig = sales[x["ref"]]
        st = state[orig["rep"]]
        st["cum"] -= orig["usd"]
        st["net"] -= orig["usd"]
        st["pen"] += orig["comm"]
        if x["status"] == "CHARGEBACK" and x["tx_id"] not in WAIVE_FINE:
            st["pen"] += CHARGEBACK_FINE

for rep, amount in FIXED_BONUS:
    state[rep]["bon"] += amount

reps = sorted({x["rep"] for x in kept})
summary = []
for rep in reps:
    st = state[rep]
    total = st["base"] + st["bon"] - st["pen"]
    summary.append({
        "rep_id": rep,
        "gross_sales_usd": q(st["gross"]),
        "net_eligible_sales_usd": q(st["net"]),
        "base_commission_usd": q(st["base"]),
        "bonuses_and_overrides_usd": q(st["bon"]),
        "penalties_usd": q(st["pen"]),
        "final_payout_usd": q(max(D(0), total)),
        "debt_carryover_usd": q(max(D(0), -total)),
    })
summary.sort(key=lambda r: (-r["final_payout_usd"], r["rep_id"]))
anomalies.sort(key=lambda a: (a[0], a[1]))


# ---- saida
def fmt(o):
    if isinstance(o, dict):
        return "{" + ", ".join(json.dumps(k) + ": " + fmt(v) for k, v in o.items()) + "}"
    if isinstance(o, list):
        return "[" + ", ".join(fmt(v) for v in o) + "]"
    if isinstance(o, D):
        return format(o, "f")
    return json.dumps(o, ensure_ascii=False)


def section(name, items):
    body = ",\n".join("    " + fmt(i) for i in items)
    return '  "%s": [%s]' % (name, ("\n" + body + "\n  ") if items else "")


text = "{\n" + ",\n".join([
    section("summary_by_rep", summary),
    section("applied_exceptions", APPLIED),
    section("rejected_exceptions", REJECTED),
    section("audit_anomalies", [{"tx_id": t, "code": c} for t, c in anomalies]),
]) + "\n}\n"

with open(OUT, "w", encoding="utf-8") as f:
    f.write(text)

# Resumo de conferencia no stdout
print("linhas lidas:", len(rows) + sum(1 for a in anomalies if a[1] == "STRUCTURAL_ERROR"))
print("mantidas:", len(kept), "| anomalias:", len(anomalies))
for a in anomalies:
    print("  anomalia", a[0], a[1])
for s in summary:
    print(fmt(s))
