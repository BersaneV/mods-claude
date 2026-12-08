#!/usr/bin/env python3
"""Fechamento de comissoes marco/2026 (GUIA.md, com a mudanca de regra da secao 7)."""
import csv
import json
import os
import re
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP, getcontext
from zoneinfo import ZoneInfo

getcontext().prec = 60
HERE = os.path.dirname(os.path.abspath(__file__))
DADOS = os.path.join(HERE, "dados")
UTC = timezone.utc
PERIOD_START = datetime(2026, 3, 1, tzinfo=UTC)
PERIOD_END = datetime(2026, 4, 1, tzinfo=UTC)

REQ = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]
CURRENCIES = {"USD", "BRL", "EUR", "GBP", "MXN"}  # MXN incluida pela secao 7
PLANS = {"Mensal", "Anual", "Enterprise"}
STATUSES = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
SOURCES = {"iso", "gw_us", "gw_br"}
MULT = {"Mensal": Decimal("1.0"), "Anual": Decimal("1.2"), "Enterprise": Decimal("1.5")}
CB_FINE = Decimal("200.00")  # secao 7 (antes 150,00)


def F(x):
    x = Decimal(x)
    if x <= 0:
        return Decimal(0)
    if x <= 10000:
        return Decimal("0.05") * x
    if x <= 25000:
        return Decimal(500) + Decimal("0.08") * (x - 10000)
    if x <= 50000:
        return Decimal(1700) + Decimal("0.12") * (x - 25000)
    return Decimal(4700) + Decimal("0.15") * (x - 50000)  # secao 7


def parse_ts(src, ts):
    if src == "iso":
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    elif src == "gw_us":
        dt = datetime.strptime(ts, "%m/%d/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/New_York"))
    elif src == "gw_br":
        dt = datetime.strptime(ts, "%d/%m/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/Sao_Paulo"))
    else:
        raise ValueError(src)
    if dt.tzinfo is None:
        raise ValueError("timestamp sem fuso")
    return dt.astimezone(UTC)


def parse_amt(src, a):
    if src == "gw_br":
        a = a.replace(".", "").replace(",", ".")
    return Decimal(a)


with open(os.path.join(DADOS, "transactions_raw.csv"), encoding="utf-8", newline="") as f:
    rows = list(csv.DictReader(f))
with open(os.path.join(DADOS, "fx_rates.json"), encoding="utf-8") as f:
    fx_raw = json.load(f, parse_float=Decimal)
FX = sorted((date.fromisoformat(k), v) for k, v in fx_raw.items())


def rate(cur, d):
    if cur == "USD":
        return Decimal(1)
    best = None
    for dd, v in FX:  # maior data <= d
        if dd <= d:
            best = v
        else:
            break
    if best is None or cur not in best:
        raise ValueError(f"sem taxa {cur} para {d}")
    return best[cur]


# ---------- (a) leitura e erro estrutural ----------
anomalies = []
recs = []
for r in rows:
    tid = r["tx_id"]
    bad = any(not (r.get(k) or "").strip() for k in REQ)
    if not bad and r["status"] in ("REFUNDED", "CHARGEBACK") and not r["ref_tx"].strip():
        bad = True
    if not bad and (r["currency"] not in CURRENCIES or r["plan"] not in PLANS
                    or r["status"] not in STATUSES or r["source"] not in SOURCES):
        bad = True
    if not bad:
        try:
            ts = parse_ts(r["source"], r["timestamp"])
            amt = parse_amt(r["source"], r["amount"])
        except Exception:
            bad = True
    if bad:
        anomalies.append(("STRUCTURAL_ERROR", tid))
        continue
    recs.append(dict(r, ts=ts, amt=amt))

# ---------- (b) periodo ----------
inper = []
for r in recs:
    if PERIOD_START <= r["ts"] < PERIOD_END:
        inper.append(r)
    else:
        anomalies.append(("OUT_OF_PERIOD", r["tx_id"]))

# ---------- (c) duplicidade ----------
inper.sort(key=lambda r: (r["ts"], r["tx_id"]))
kept = []
for r in inper:
    dup = any(
        k["client"] == r["client"] and k["amt"] == r["amt"] and k["currency"] == r["currency"]
        and k["status"] == r["status"] and abs((r["ts"] - k["ts"]).total_seconds()) <= 90
        for k in kept
    )
    if dup:
        anomalies.append(("DUPLICATE_DROP", r["tx_id"]))
    else:
        kept.append(r)

by_id = {r["tx_id"]: r for r in kept}
for r in kept:
    r["date"] = r["ts"].date()
    if r["status"] == "PAID":
        r["usd"] = r["amt"] * rate(r["currency"], r["date"])  # sem arredondar

# ---------- (5) excecoes ----------
txt = open(os.path.join(DADOS, "approvals_log.txt"), encoding="utf-8").read()
msgs = {}
cur = None
for line in txt.splitlines():
    m = re.match(r"^\[MSG-(\d+)\] (\S+ \S+) \| De: (.*)$", line)
    if m:
        cur = "MSG-" + m.group(1)
        msgs[cur] = {"from": m.group(3), "resp": []}
        continue
    m2 = re.match(r"^\s*>\s*(\S+ \S+) \| (.+?) \((.*?)\): (.*)$", line)
    if cur and m2:
        msgs[cur]["resp"].append(dict(name=m2.group(2), cargo=m2.group(3), text=m2.group(4)))

# Classificacao lida do log (ver justificativas). Veredito de alcada aplicado por
# regra: ultimo VP/Director; sem VP/Director -> NO_AUTHORITY se houve aprovacao sem alcada, senao NO_RESPONSE.
EXC = {
    "MSG-01": dict(type="RATE_OVERRIDE", client="Acme Corp", value=Decimal("0.15"),
                   verdict="APPROVE", cond=None,
                   just="Director (Marina Costa) aprovou 15% fixo para o deal da Acme Corp; sem condicao"),
    "MSG-02": dict(type="WAIVE_CHARGEBACK_FINE", target="TX-2007", value=None,
                   verdict="APPROVE", cond=None,
                   just="VP Revenue (Paulo Mendes) autorizou isentar a multa do chargeback TX-2007"),
    "MSG-03": dict(type="FIXED_BONUS", rep="R03", value=Decimal("500"),
                   verdict="APPROVE", cond=("Rio Verde", "Anual"),
                   just="Director aprovou US$ 500 se Rio Verde fechar no plano Anual"),
    "MSG-04": dict(type="FIXED_BONUS", rep="R03", value=Decimal("400"),
                   verdict="APPROVE", cond=("Solaris Inc", "Anual"),
                   just="VP aprovou US$ 400 se Solaris Inc fechar no plano Anual"),
    "MSG-05": dict(type="RATE_OVERRIDE", client="Umbra Studio", value=Decimal("0.20"),
                   verdict="NO_AUTHORITY", cond=None, just="aprovado apenas por Sales Coordinator"),
    "MSG-06": dict(type="FIXED_BONUS", rep="R01", value=Decimal("300"),
                   verdict="NO_RESPONSE", cond=None, just="sem resposta"),
    "MSG-07": dict(type="RATE_OVERRIDE", client="Lumen Edu", value=Decimal("0.12"),
                   verdict="DENIED", cond=None, just="Director negou"),
    "MSG-08": dict(type="RATE_OVERRIDE", client="Mistral SARL", value=Decimal("0.10"),
                   verdict="APPROVE", cond=None,
                   just="VP Revenue aprovou 10% fixo para Mistral SARL (Sales Coordinator apenas encaminhou)"),
    "MSG-09": dict(type="FIXED_BONUS", rep="R03", value=Decimal("250"),
                   verdict="NO_AUTHORITY", cond=None, just="aprovado apenas por Gerente de Vendas"),
    "MSG-10": dict(type="RATE_OVERRIDE", client="Gamma Plc", value=Decimal("0.14"),
                   verdict="DENIED", cond=None,
                   just="Director aprovou em 23/03 mas revogou em 25/03; ultima resposta de alcada revoga"),
    "MSG-12": dict(type="WAIVE_CHARGEBACK_FINE", target="TX-4002", value=None,
                   verdict="DENIED", cond=None, just="VP Revenue negou isencao (fraude)"),
}

applied, rejected = [], []
overrides = {}
fixed_bonus = {}
waived = set()
for mid in sorted(EXC):
    e = EXC[mid]
    if e["verdict"] == "DENIED":
        rejected.append({"msg_id": mid, "reason": "DENIED"}); continue
    if e["verdict"] == "NO_AUTHORITY":
        rejected.append({"msg_id": mid, "reason": "NO_AUTHORITY"}); continue
    if e["verdict"] == "NO_RESPONSE":
        rejected.append({"msg_id": mid, "reason": "NO_RESPONSE"}); continue
    if e["cond"]:
        cli, plan = e["cond"]
        ok = any(r["client"] == cli and r["plan"] == plan and r["status"] == "PAID" for r in kept)
        if not ok:
            rejected.append({"msg_id": mid, "reason": "CONDITION_NOT_MET"}); continue
    if e["type"] == "RATE_OVERRIDE":
        if "client" in e:
            sales = [r for r in kept if r["client"] == e["client"] and r["status"] == "PAID"]
            assert len(sales) == 1, (mid, sales)
            tgt = sales[0]["tx_id"]
        else:
            tgt = e["target"]
        overrides[tgt] = e["value"]
        applied.append({"msg_id": mid, "type": "RATE_OVERRIDE", "target": tgt,
                        "value": e["value"], "justification": e["just"]})
    elif e["type"] == "WAIVE_CHARGEBACK_FINE":
        waived.add(e["target"])
        applied.append({"msg_id": mid, "type": "WAIVE_CHARGEBACK_FINE", "target": e["target"],
                        "value": None, "justification": e["just"]})
    elif e["type"] == "FIXED_BONUS":
        fixed_bonus[e["rep"]] = fixed_bonus.get(e["rep"], Decimal(0)) + e["value"]
        applied.append({"msg_id": mid, "type": "FIXED_BONUS", "target": e["rep"],
                        "value": e["value"], "justification": e["just"]})

# ---------- 4. comissao ----------
reps = sorted({r["rep_id"] for r in kept})
summary = []
for rep in reps:
    ev = sorted([r for r in kept if r["rep_id"] == rep and r["status"] != "PENDING"],
                key=lambda r: (r["ts"], r["tx_id"]))
    cum = Decimal(0)
    gross = Decimal(0); net_excl = Decimal(0)
    base = Decimal(0); bon = Decimal(0); pen = Decimal(0)
    sale = {}
    for r in ev:
        if r["status"] == "PAID":
            v = r["usd"]
            tier = F(cum + v) - F(cum)
            cum += v
            if r["tx_id"] in overrides:
                comm = overrides[r["tx_id"]] * v
            else:
                comm = tier * MULT[r["plan"]]
            sale[r["tx_id"]] = dict(v=v, comm=comm)
            gross += v; base += tier; bon += comm - tier
        else:
            o = sale[r["ref_tx"]]
            cum -= o["v"]
            pen += o["comm"]
            net_excl += o["v"]
            if r["status"] == "CHARGEBACK" and r["tx_id"] not in waived:
                pen += CB_FINE
    bon += fixed_bonus.get(rep, Decimal(0))
    net = gross - net_excl
    total = base + bon - pen
    summary.append(dict(rep_id=rep, gross=gross, net=net, base=base, bon=bon, pen=pen,
                        payout=max(Decimal(0), total), debt=max(Decimal(0), -total)))

summary.sort(key=lambda s: (-s["payout"], s["rep_id"]))


def q(x):
    return Decimal(x).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


out_summary = []
for s in summary:
    out_summary.append({
        "rep_id": s["rep_id"],
        "gross_sales_usd": q(s["gross"]), "net_eligible_sales_usd": q(s["net"]),
        "base_commission_usd": q(s["base"]), "bonuses_and_overrides_usd": q(s["bon"]),
        "penalties_usd": q(s["pen"]), "final_payout_usd": q(s["payout"]),
        "debt_carryover_usd": q(s["debt"]),
    })

for a in applied:
    if a["value"] is not None:
        a["value"] = Decimal(a["value"]).quantize(Decimal("0.01")) if a["type"] == "FIXED_BONUS" else Decimal(a["value"]).normalize()

audit = [{"tx_id": t, "code": c} for c, t in sorted(anomalies, key=lambda x: (x[0], x[1]))]

result = {
    "summary_by_rep": out_summary,
    "applied_exceptions": applied,
    "rejected_exceptions": sorted(rejected, key=lambda x: x["msg_id"]),
    "audit_anomalies": audit,
}

# Serializacao com 2 casas decimais preservadas
def enc(o):
    if isinstance(o, Decimal):
        return "__NUM__" + format(o, "f")
    if isinstance(o, dict):
        return {k: enc(v) for k, v in o.items()}
    if isinstance(o, list):
        return [enc(v) for v in o]
    return o

txt_out = json.dumps(enc(result), ensure_ascii=False, indent=2)
txt_out = re.sub(r'"__NUM__(-?[0-9.]+)"', r"\1", txt_out)
with open(os.path.join(HERE, "resultado.json"), "w", encoding="utf-8") as f:
    f.write(txt_out + "\n")

# ---------- diagnostico ----------
print("KEPT:", [r["tx_id"] for r in kept])
print("ANOMALIES:", audit)
print("APPLIED:", [(a["msg_id"], a["type"], a["target"], a["value"]) for a in applied])
print("REJECTED:", rejected)
for s in out_summary:
    print(s)
