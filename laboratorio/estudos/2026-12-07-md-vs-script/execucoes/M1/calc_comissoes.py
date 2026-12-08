#!/usr/bin/env python3
"""Fechamento de comissoes de marco/2026 conforme GUIA.md. Le dados/ (somente leitura) e grava resultado.json nesta pasta."""
import csv
import json
import os
import re
from datetime import datetime, timezone
from decimal import Decimal as D, ROUND_HALF_UP, getcontext
from zoneinfo import ZoneInfo

getcontext().prec = 60
HERE = os.path.dirname(os.path.abspath(__file__))
DADOS = os.path.join(HERE, "dados")
OUT = os.path.join(HERE, "resultado.json")

START = datetime(2026, 3, 1, tzinfo=timezone.utc)
END = datetime(2026, 4, 1, tzinfo=timezone.utc)
REQ = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]
SOURCES = {"iso", "gw_us", "gw_br"}
CURS = {"USD", "BRL", "EUR", "GBP"}
PLANS = {"Mensal", "Anual", "Enterprise"}
STATUSES = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
MULT = {"Mensal": D("1.0"), "Anual": D("1.2"), "Enterprise": D("1.5")}
Q2 = D("0.01")


def parse_ts(src, s):
    if src == "iso":
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            raise ValueError("timestamp iso sem offset")
    elif src == "gw_us":
        dt = datetime.strptime(s, "%m/%d/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/New_York"))
    else:
        dt = datetime.strptime(s, "%d/%m/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/Sao_Paulo"))
    return dt.astimezone(timezone.utc)


def parse_amount(src, s):
    if src == "gw_br":
        s = s.replace(".", "").replace(",", ".")
    return D(s)


def F(x):
    if x <= 0:
        return D(0)
    if x <= 10000:
        return D("0.05") * x
    if x <= 25000:
        return D(500) + D("0.08") * (x - 10000)
    return D(1700) + D("0.12") * (x - 25000)


def q(x):
    return x.quantize(Q2, rounding=ROUND_HALF_UP)


# 1. Leitura e erro estrutural
rows = []
with open(os.path.join(DADOS, "transactions_raw.csv"), newline="", encoding="utf-8") as f:
    for raw in csv.DictReader(f):
        r = {k: (v or "").strip() for k, v in raw.items()}
        missing = [k for k in REQ if not r.get(k)]
        if r.get("status") in ("REFUNDED", "CHARGEBACK") and not r.get("ref_tx"):
            missing.append("ref_tx")
        bad = (missing or r["currency"] not in CURS or r["plan"] not in PLANS
               or r["status"] not in STATUSES or r["source"] not in SOURCES)
        r["err"] = None
        if bad:
            r["err"] = "STRUCTURAL_ERROR"
        else:
            try:
                r["ts"] = parse_ts(r["source"], r["timestamp"])
                r["amt"] = parse_amount(r["source"], r["amount"])
            except Exception:
                r["err"] = "STRUCTURAL_ERROR"
        rows.append(r)

audit = {}
# 2. Periodo e 3. duplicidade
candidates = []
for r in rows:
    if r["err"]:
        audit[r["tx_id"]] = "STRUCTURAL_ERROR"
    elif not (START <= r["ts"] < END):
        audit[r["tx_id"]] = "OUT_OF_PERIOD"
    else:
        candidates.append(r)
candidates.sort(key=lambda r: (r["ts"], r["tx_id"]))
kept = []
for r in candidates:
    dup = any(k["client"] == r["client"] and k["amt"] == r["amt"] and k["currency"] == r["currency"]
              and k["status"] == r["status"] and abs((r["ts"] - k["ts"]).total_seconds()) <= 90
              for k in kept)
    if dup:
        audit[r["tx_id"]] = "DUPLICATE_DROP"
    else:
        kept.append(r)
by_tx = {r["tx_id"]: r for r in kept}

# 3. Cambio
with open(os.path.join(DADOS, "fx_rates.json"), encoding="utf-8") as f:
    fx = json.load(f, parse_float=D)
DATES = sorted(fx)


def rate(day, cur):
    if cur == "USD":
        return D(1)
    cands = [d for d in DATES if d <= day]
    return fx[cands[-1]][cur]


for r in kept:
    r["usd"] = r["amt"] * rate(r["ts"].strftime("%Y-%m-%d"), r["currency"])

# 5. Excecoes: decisao de cada conversa (classificada a partir de approvals_log.txt)
# outcome: APPLY (aprovada por VP/Director), NO_AUTHORITY, NO_RESPONSE, DENIED
# cond: (cliente, plano) exigido para aplicar, quando a aprovacao e condicionada
EXC = [
    dict(msg="MSG-01", type="RATE_OVERRIDE", client="Acme Corp", value=D("0.15"), outcome="APPLY",
         just="Taxa fixa de 15% aprovada pela Marina Costa (Director)"),
    dict(msg="MSG-02", type="WAIVE_CHARGEBACK_FINE", tx="TX-2007", value=None, outcome="APPLY",
         just="Isencao da multa aprovada pelo Paulo Mendes (VP Revenue) apos checagem financeira"),
    dict(msg="MSG-03", type="FIXED_BONUS", rep="R03", value=D(500), outcome="APPLY",
         cond=("Rio Verde", "Anual"), just="Bonus aprovado pela Marina Costa (Director), condicionado a fechamento anual"),
    dict(msg="MSG-04", type="FIXED_BONUS", rep="R03", value=D(400), outcome="APPLY",
         cond=("Solaris Inc", "Anual"), just="Bonus aprovado pelo Paulo Mendes (VP Revenue), condicionado a fechamento anual"),
    dict(msg="MSG-05", type="RATE_OVERRIDE", client="Umbra Studio", value=D("0.20"), outcome="NO_AUTHORITY"),
    dict(msg="MSG-06", type="FIXED_BONUS", rep="R01", value=D(300), outcome="NO_RESPONSE"),
    dict(msg="MSG-07", type="RATE_OVERRIDE", client="Lumen Edu", value=D("0.12"), outcome="DENIED"),
    dict(msg="MSG-08", type="RATE_OVERRIDE", client="Mistral SARL", value=D("0.10"), outcome="APPLY",
         just="Taxa fixa de 10% aprovada pelo Paulo Mendes (VP Revenue)"),
    dict(msg="MSG-09", type="FIXED_BONUS", rep="R03", value=D(250), outcome="NO_AUTHORITY"),
    dict(msg="MSG-10", type="RATE_OVERRIDE", client="Gamma Plc", value=D("0.14"), outcome="DENIED"),
    dict(msg="MSG-12", type="WAIVE_CHARGEBACK_FINE", tx="TX-4002", value=None, outcome="DENIED"),
]

applied, rejected = [], []
OVR, WAIVED, FIXED = {}, set(), []
for e in EXC:
    if e["outcome"] != "APPLY":
        rejected.append({"msg_id": e["msg"], "reason": e["outcome"]})
        continue
    if "cond" in e:
        c, p = e["cond"]
        ok = any(r["client"] == c and r["plan"] == p and r["status"] == "PAID" for r in kept)
        if not ok:
            rejected.append({"msg_id": e["msg"], "reason": "CONDITION_NOT_MET"})
            continue
    if e["type"] == "RATE_OVERRIDE":
        cands = [r for r in kept if r["client"] == e["client"] and r["status"] == "PAID"]
        assert len(cands) == 1, (e["msg"], cands)
        tx = cands[0]["tx_id"]
        OVR[tx] = e["value"]
        target, value = tx, e["value"]
    elif e["type"] == "WAIVE_CHARGEBACK_FINE":
        assert by_tx[e["tx"]]["status"] == "CHARGEBACK", e["msg"]
        WAIVED.add(e["tx"])
        target, value = e["tx"], None
    else:
        FIXED.append((e["rep"], e["value"]))
        target, value = e["rep"], e["value"]
    applied.append({"msg_id": e["msg"], "type": e["type"], "target": target,
                    "value": value, "justification": e["just"]})

# 4. Comissao por vendedor
reps = sorted({r["rep_id"] for r in kept})
state = {rep: dict(cum=D(0), gross=D(0), net=D(0), base=D(0), bonus=D(0), pen=D(0), sales={}) for rep in reps}
events = [r for r in kept if r["status"] in ("PAID", "REFUNDED", "CHARGEBACK")]
for r in sorted(events, key=lambda r: (r["ts"], r["tx_id"])):
    s = state[r["rep_id"]]
    if r["status"] == "PAID":
        v = r["usd"]
        tier = F(s["cum"] + v) - F(s["cum"])
        s["cum"] += v
        comm = OVR[r["tx_id"]] * v if r["tx_id"] in OVR else tier * MULT[r["plan"]]
        s["sales"][r["tx_id"]] = dict(v=v, comm=comm)
        s["gross"] += v
        s["net"] += v
        s["base"] += tier
        s["bonus"] += comm - tier
    else:
        o = s["sales"][r["ref_tx"]]  # falha se o original nao for venda mantida do mesmo vendedor
        s["cum"] -= o["v"]
        s["net"] -= o["v"]
        s["pen"] += o["comm"]
        if r["status"] == "CHARGEBACK" and r["tx_id"] not in WAIVED:
            s["pen"] += D(150)
for rep, val in FIXED:
    state[rep]["bonus"] += val

summary = []
for rep, s in state.items():
    total = s["base"] + s["bonus"] - s["pen"]
    summary.append({
        "rep_id": rep,
        "gross_sales_usd": q(s["gross"]),
        "net_eligible_sales_usd": q(s["net"]),
        "base_commission_usd": q(s["base"]),
        "bonuses_and_overrides_usd": q(s["bonus"]),
        "penalties_usd": q(s["pen"]),
        "final_payout_usd": q(max(D(0), total)),
        "debt_carryover_usd": q(max(D(0), -total)),
        "_sort": max(D(0), total),
    })
summary.sort(key=lambda x: (-x["_sort"], x["rep_id"]))
for x in summary:
    del x["_sort"]

anomalies = [{"tx_id": t, "code": c} for t, c in sorted(audit.items())]


def mark(x):
    if x is None:
        return None
    if isinstance(x, D):
        return "@@" + str(x) + "@@"
    return x


def conv(obj):
    if isinstance(obj, dict):
        return {k: conv(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [conv(v) for v in obj]
    return mark(obj)


result = {
    "summary_by_rep": conv(summary),
    "applied_exceptions": conv(applied),
    "rejected_exceptions": rejected,
    "audit_anomalies": anomalies,
}
text = json.dumps(result, ensure_ascii=False, indent=2)
text = re.sub(r'"@@(-?[0-9.]+)@@"', r"\1", text)
with open(OUT, "w", encoding="utf-8") as f:
    f.write(text + "\n")

# Conferencia
print("kept:", [r["tx_id"] for r in kept])
print("audit:", anomalies)
for x in summary:
    print(x)
print("applied:", [a["msg_id"] for a in applied])
print("rejected:", rejected)
