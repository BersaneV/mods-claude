"""Fechamento de comissoes marco/2026.

Uso (rodar na pasta que contem dados/):
  python3 fechamento.py fatos                  -> lista vendas mantidas e anomalias (JSON)
  python3 fechamento.py fechar overrides.json  -> grava resultado.json

overrides.json:
  {"applied":  [{"msg_id","type","target","value","justification"}],
   "rejected": [{"msg_id","reason"}]}
"""
import csv, json, os, re, sys
from datetime import datetime, timezone, timedelta
from decimal import Decimal as D, ROUND_HALF_UP
from pathlib import Path
from zoneinfo import ZoneInfo

CUR = {"USD", "BRL", "EUR", "GBP"}
PLAN = {"Mensal": D("1.0"), "Anual": D("1.2"), "Enterprise": D("1.5")}
STATUS = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
SRC = {"iso", "gw_us", "gw_br"}
START = datetime(2026, 3, 1, tzinfo=timezone.utc)
END = datetime(2026, 4, 1, tzinfo=timezone.utc)
FINE = D("150")
BR = re.compile(r"^\d{1,3}(\.\d{3})*,\d{2}$")
DOT = re.compile(r"^\d+(\.\d+)?$")


def parse(r):
    s = r["source"]
    if s == "iso":
        ts = datetime.fromisoformat(r["timestamp"].replace("Z", "+00:00"))
        amt = D(r["amount"])
    elif s == "gw_us":
        ts = datetime.strptime(r["timestamp"], "%m/%d/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/New_York"))
        amt = D(r["amount"])
    else:
        ts = datetime.strptime(r["timestamp"], "%d/%m/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/Sao_Paulo"))
        amt = D(r["amount"].replace(".", "").replace(",", "."))
    return ts.astimezone(timezone.utc), amt


def load(base):
    rows = list(csv.DictReader(open(base / "dados/transactions_raw.csv")))
    fx = json.loads((base / "dados/fx_rates.json").read_text())
    anomalies, kept = [], []
    req = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]
    cand = []
    for r in rows:
        bad = any(not r[k] for k in req) or r["currency"] not in CUR or r["plan"] not in PLAN \
            or r["status"] not in STATUS or r["source"] not in SRC \
            or (r["status"] in ("REFUNDED", "CHARGEBACK") and not r["ref_tx"]) \
            or (r["source"] != "gw_br" and not DOT.match(r["amount"]))
        if bad:
            anomalies.append({"tx_id": r["tx_id"], "code": "STRUCTURAL_ERROR"}); continue
        if r["source"] == "gw_br" and not BR.match(r["amount"]):
            # D1: modo por linha, variaveis D1_<tx_id> = err | dot
            if os.environ.get("D1_" + r["tx_id"], "err") == "err":
                anomalies.append({"tx_id": r["tx_id"], "code": "STRUCTURAL_ERROR"}); continue
            r["ts"] = parse(r)[0]; r["amt"] = D(r["amount"])
        else:
            r["ts"], r["amt"] = parse(r)
        if not (START <= r["ts"] < END):
            anomalies.append({"tx_id": r["tx_id"], "code": "OUT_OF_PERIOD"}); continue
        cand.append(r)
    cand.sort(key=lambda r: (r["ts"], r["tx_id"]))
    for r in cand:
        dup = any(k["client"] == r["client"] and k["amt"] == r["amt"] and k["currency"] == r["currency"]
                  and k["status"] == r["status"] and (r["ts"] - k["ts"]) <= timedelta(seconds=90) for k in kept)
        if dup:
            anomalies.append({"tx_id": r["tx_id"], "code": "DUPLICATE_DROP"}); continue
        kept.append(r)
    dates = sorted(fx)
    if os.environ.get("D2", "prev") == "err":  # D2: linha sem taxa da moeda na data vira erro estrutural
        sem = [r for r in kept if r["currency"] != "USD" and r["ts"].date().isoformat() in fx and r["currency"] not in fx[r["ts"].date().isoformat()]]
        for r in sem: anomalies.append({"tx_id": r["tx_id"], "code": "STRUCTURAL_ERROR"})
        kept = [r for r in kept if r not in sem]
    for r in kept:
        if r["currency"] == "USD":
            r["rate"] = D(1)
        else:
            day = r["ts"].date().isoformat()
            r["fx_date"] = max(d for d in dates if d <= day and r["currency"] in fx[d])
            r["rate"] = D(str(fx[r["fx_date"]][r["currency"]]))
        r["usd"] = r["amt"] * r["rate"]
    return kept, anomalies


def F(x):
    if x <= 0: return D(0)
    if x <= 10000: return D("0.05") * x
    if x <= 25000: return 500 + D("0.08") * (x - 10000)
    return 1700 + D("0.12") * (x - 25000)


def q(x):
    return float(x.quantize(D("0.01"), rounding=ROUND_HALF_UP))


def fechar(base, ov):
    kept, anomalies = load(base)
    applied = ov["applied"]
    rate_ov = {a["target"]: D(str(a["value"])) for a in applied if a["type"] == "RATE_OVERRIDE"}
    waived = {a["target"] for a in applied if a["type"] == "WAIVE_CHARGEBACK_FINE"}
    bonus = {}
    for a in applied:
        if a["type"] == "FIXED_BONUS":
            bonus[a["target"]] = bonus.get(a["target"], D(0)) + D(str(a["value"]))
    by_id = {r["tx_id"]: r for r in kept}
    reps = sorted({r["rep_id"] for r in kept})
    out = []
    for rep in reps:
        cum = gross = refunded = base_c = extra = pen = D(0)
        comm = {}
        for r in (x for x in kept if x["rep_id"] == rep):
            if r["status"] == "PAID":
                v = r["usd"]
                tier = F(cum + v) - F(cum); cum += v
                c = rate_ov[r["tx_id"]] * v if r["tx_id"] in rate_ov else tier * PLAN[r["plan"]]
                comm[r["tx_id"]] = c
                gross += v; base_c += tier; extra += c - tier
            elif r["status"] in ("REFUNDED", "CHARGEBACK"):
                orig = by_id[r["ref_tx"]]
                cum -= orig["usd"]; refunded += orig["usd"]
                pen += comm[orig["tx_id"]]
                if r["status"] == "CHARGEBACK" and r["tx_id"] not in waived:
                    pen += FINE
        extra += bonus.get(rep, D(0))
        total = base_c + extra - pen
        out.append({"rep_id": rep, "gross_sales_usd": q(gross), "net_eligible_sales_usd": q(gross - refunded),
                    "base_commission_usd": q(base_c), "bonuses_and_overrides_usd": q(extra),
                    "penalties_usd": q(pen), "final_payout_usd": q(max(D(0), total)),
                    "debt_carryover_usd": q(max(D(0), -total))})
    out.sort(key=lambda s: (-s["final_payout_usd"], s["rep_id"]))
    return {"summary_by_rep": out, "applied_exceptions": applied,
            "rejected_exceptions": ov["rejected"], "audit_anomalies": anomalies}


if __name__ == "__main__":
    base = Path.cwd()
    if sys.argv[1] == "fatos":
        kept, anomalies = load(base)
        print(json.dumps({"mantidas": [{k: str(r[k]) for k in ("tx_id", "ts", "client", "rep_id", "plan", "status", "ref_tx", "usd")} for r in kept],
                          "audit_anomalies": anomalies}, indent=1, ensure_ascii=False))
    else:
        res = fechar(base, json.loads(Path(sys.argv[2]).read_text()))
        (base / "resultado.json").write_text(json.dumps(res, indent=1, ensure_ascii=False))
        print("resultado.json gravado")
