"""Implementacao de referencia B do fechamento de comissoes (SPEC.md secoes 2-6)."""
import csv
import json
import re
from datetime import datetime, timezone, timedelta
from decimal import Decimal, ROUND_HALF_UP, getcontext
from pathlib import Path
from zoneinfo import ZoneInfo

getcontext().prec = 60
BASE = Path(__file__).resolve().parent
DADOS = BASE / "dados"
START = datetime(2026, 3, 1, tzinfo=timezone.utc)
END = datetime(2026, 4, 1, tzinfo=timezone.utc)
CURRENCIES = {"USD", "BRL", "EUR", "GBP"}
PLANS = {"Mensal": Decimal("1.0"), "Anual": Decimal("1.2"), "Enterprise": Decimal("1.5")}
STATUSES = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
SOURCES = {"iso", "gw_us", "gw_br"}
REQUIRED = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]
CB_FINE = Decimal("150.00")


def parse_row(r):
    src, ts, amt = r["source"], r["timestamp"], r["amount"]
    if src == "iso":
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            raise ValueError("iso sem offset")
        return dt.astimezone(timezone.utc), Decimal(amt)
    if src == "gw_us":
        dt = datetime.strptime(ts, "%m/%d/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/New_York"))
        return dt.astimezone(timezone.utc), Decimal(amt)
    dt = datetime.strptime(ts, "%d/%m/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/Sao_Paulo"))
    return dt.astimezone(timezone.utc), Decimal(amt.replace(".", "").replace(",", "."))


def F(x):
    if x <= 0:
        return Decimal(0)
    if x <= 10000:
        return Decimal("0.05") * x
    if x <= 25000:
        return 500 + Decimal("0.08") * (x - 10000)
    return 1700 + Decimal("0.12") * (x - 25000)


def rate_for(fx, cur, day):
    if cur == "USD":
        return Decimal(1)
    d = day
    while d.isoformat() not in fx:
        d -= timedelta(days=1)
        if d.year < 2000:
            raise KeyError(f"sem taxa para {cur} em {day}")
    return fx[d.isoformat()][cur]


def q2(x):
    return x.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def main():
    fx = json.loads((DADOS / "fx_rates.json").read_text(), parse_float=Decimal)
    anomalies, rows = [], []

    # (a) leitura e erro estrutural
    with open(DADOS / "transactions_raw.csv", newline="", encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            r = {k.strip(): (v or "").strip() for k, v in r.items()}
            bad = any(not r[k] for k in REQUIRED)
            bad = bad or (r["status"] in ("REFUNDED", "CHARGEBACK") and not r["ref_tx"])
            bad = bad or r["currency"] not in CURRENCIES or r["plan"] not in PLANS
            bad = bad or r["status"] not in STATUSES or r["source"] not in SOURCES
            if bad:
                anomalies.append((r["tx_id"], "STRUCTURAL_ERROR"))
                continue
            r["utc"], r["amt"] = parse_row(r)
            rows.append(r)

    # (b) periodo
    in_period = []
    for r in rows:
        if START <= r["utc"] < END:
            in_period.append(r)
        else:
            anomalies.append((r["tx_id"], "OUT_OF_PERIOD"))

    # (c) duplicidade, comparando so com linhas mantidas
    in_period.sort(key=lambda r: (r["utc"], r["tx_id"]))
    kept = []
    for r in in_period:
        dup = any(k["client"] == r["client"] and k["amt"] == r["amt"] and k["currency"] == r["currency"]
                  and k["status"] == r["status"] and abs((r["utc"] - k["utc"]).total_seconds()) <= 90
                  for k in kept)
        if dup:
            anomalies.append((r["tx_id"], "DUPLICATE_DROP"))
        else:
            kept.append(r)

    # 3. cambio
    by_id = {r["tx_id"]: r for r in kept}
    for r in kept:
        if r["status"] == "PAID":
            r["usd"] = r["amt"] * rate_for(fx, r["currency"], r["utc"].date())

    # 5. excecoes
    exc = json.loads((BASE / "excecoes.json").read_text())
    paid_by_client = {}
    for r in kept:
        if r["status"] == "PAID":
            paid_by_client.setdefault(r["client"], []).append(r)
    applied, rejected = [], []
    overrides, waivers, bonuses = {}, set(), {}
    for p in exc["pedidos"]:
        auth = [x for x in p["respostas"] if "VP" in x["cargo"] or "Director" in x["cargo"]]
        if auth:
            if auth[-1]["veredito"] != "approve":
                rejected.append({"msg_id": p["msg_id"], "reason": "DENIED"})
                continue
        else:
            noauth_ok = any(x["veredito"] == "approve" for x in p["respostas"])
            rejected.append({"msg_id": p["msg_id"], "reason": "NO_AUTHORITY" if noauth_ok else "NO_RESPONSE"})
            continue
        cond = p.get("condicao")
        if cond and not any(s["plan"] == cond["plan"] for s in paid_by_client.get(cond["client"], [])):
            rejected.append({"msg_id": p["msg_id"], "reason": "CONDITION_NOT_MET"})
            continue
        target = p.get("target")
        if target is None:
            matches = paid_by_client[p["client"]]
            assert len(matches) == 1, p
            target = matches[0]["tx_id"]
        value = None if p["value"] is None else Decimal(p["value"])
        if p["type"] == "RATE_OVERRIDE":
            assert by_id[target]["status"] == "PAID"
            overrides[target] = value
        elif p["type"] == "WAIVE_CHARGEBACK_FINE":
            assert by_id[target]["status"] == "CHARGEBACK"
            waivers.add(target)
        else:
            bonuses[target] = bonuses.get(target, Decimal(0)) + value
        applied.append({"msg_id": p["msg_id"], "type": p["type"], "target": target,
                        "value": value, "justification": p["justification"]})

    # 4. comissao por vendedor
    reps = {}
    for r in kept:  # kept ja esta em ordem (utc, tx_id)
        s = reps.setdefault(r["rep_id"], dict(cum=Decimal(0), gross=Decimal(0), reversed=Decimal(0),
                                                base=Decimal(0), bonus=Decimal(0), pen=Decimal(0), comm={}))
        if r["status"] == "PENDING":
            continue
        if r["status"] == "PAID":
            v = r["usd"]
            tier = F(s["cum"] + v) - F(s["cum"])
            s["cum"] += v
            comm = overrides[r["tx_id"]] * v if r["tx_id"] in overrides else tier * PLANS[r["plan"]]
            s["comm"][r["tx_id"]] = comm
            s["gross"] += v
            s["base"] += tier
            s["bonus"] += comm - tier
        else:
            orig = by_id[r["ref_tx"]]  # KeyError aqui = estorno sem venda original mantida
            assert orig["status"] == "PAID" and orig["rep_id"] == r["rep_id"], r
            s["cum"] -= orig["usd"]
            s["reversed"] += orig["usd"]
            s["pen"] += s["comm"][orig["tx_id"]]
            if r["status"] == "CHARGEBACK" and r["tx_id"] not in waivers:
                s["pen"] += CB_FINE
    for rep, amount in bonuses.items():
        reps[rep]["bonus"] += amount

    summary = []
    for rep, s in reps.items():
        total = s["base"] + s["bonus"] - s["pen"]
        summary.append({"rep_id": rep, "gross_sales_usd": s["gross"],
                        "net_eligible_sales_usd": s["gross"] - s["reversed"],
                        "base_commission_usd": s["base"], "bonuses_and_overrides_usd": s["bonus"],
                        "penalties_usd": s["pen"], "final_payout_usd": max(Decimal(0), total),
                        "debt_carryover_usd": max(Decimal(0), -total)})
    summary.sort(key=lambda d: (-d["final_payout_usd"], d["rep_id"]))

    out = {"summary_by_rep": summary,
           "applied_exceptions": sorted(applied, key=lambda d: d["msg_id"]),
           "rejected_exceptions": sorted(rejected, key=lambda d: d["msg_id"]),
           "audit_anomalies": [{"tx_id": t, "code": c} for t, c in sorted(anomalies)]}

    # Decimal -> numero JSON com 2 casas (half-up so aqui, na saida)
    def enc(o):
        if isinstance(o, Decimal):
            return f"@@{q2(o)}@@"
        raise TypeError(o)
    text = re.sub(r'"@@(-?[0-9.]+)@@"', r"\1", json.dumps(out, default=enc, ensure_ascii=False, indent=2))
    (BASE / "resultado.json").write_text(text + "\n", encoding="utf-8")

    # auto-checagem: total = base + bonus - pen e exclusividade payout/debt
    for d in json.loads(text)["summary_by_rep"]:
        assert d["final_payout_usd"] == 0 or d["debt_carryover_usd"] == 0
    for rep, s in sorted(reps.items()):
        print(rep, {k: str(v) for k, v in s.items() if k != "comm"})


if __name__ == "__main__":
    main()
