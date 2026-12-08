"""Fechamento de comissoes marco/2026 conforme SPEC.md (secoes 2-6, com a secao 7)."""
import csv
import json
import os
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
DADOS = os.path.join(HERE, "dados")

CURRENCIES = {"USD", "BRL", "EUR", "GBP", "MXN"}  # 7.1: MXN aceito
PLANS = {"Mensal": Decimal("1.0"), "Anual": Decimal("1.2"), "Enterprise": Decimal("1.5")}
STATUSES = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
SOURCES = {"iso", "gw_us", "gw_br"}
CHARGEBACK_FINE = Decimal("200.00")  # 7.3
START = datetime(2026, 3, 1, tzinfo=timezone.utc)
END = datetime(2026, 4, 1, tzinfo=timezone.utc)
REQUIRED = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]


def F(x):
    if x <= 0:
        return Decimal(0)
    if x <= 10000:
        return Decimal("0.05") * x
    if x <= 25000:
        return 500 + Decimal("0.08") * (x - 10000)
    if x <= 50000:
        return 1700 + Decimal("0.12") * (x - 25000)
    return 4700 + Decimal("0.15") * (x - 50000)  # 7.2


def parse_ts(source, s):
    if source == "iso":
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            raise ValueError("iso sem offset")
    elif source == "gw_us":
        dt = datetime.strptime(s, "%m/%d/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/New_York"))
    else:
        dt = datetime.strptime(s, "%d/%m/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/Sao_Paulo"))
    return dt.astimezone(timezone.utc)


def parse_amount(source, s):
    if source == "gw_br":
        s = s.replace(".", "").replace(",", ".")
    return Decimal(s)


def load():
    with open(os.path.join(DADOS, "transactions_raw.csv"), newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    with open(os.path.join(DADOS, "fx_rates.json"), encoding="utf-8") as f:
        fx = json.load(f, parse_float=Decimal)
    return rows, fx


def rate(fx, currency, day):
    if currency == "USD":
        return Decimal(1)
    dates = [d for d in fx if d <= day]
    return Decimal(fx[max(dates)][currency])


def process(rows, fx):
    anomalies = []
    valid = []
    # (a) leitura e erro estrutural
    for r in rows:
        r = {k: (v or "").strip() for k, v in r.items()}
        bad = any(not r[k] for k in REQUIRED)
        bad = bad or r["currency"] not in CURRENCIES or r["plan"] not in PLANS
        bad = bad or r["status"] not in STATUSES or r["source"] not in SOURCES
        bad = bad or (r["status"] in ("REFUNDED", "CHARGEBACK") and not r["ref_tx"])
        if not bad:
            try:
                r["ts"] = parse_ts(r["source"], r["timestamp"])
                r["amt"] = parse_amount(r["source"], r["amount"])
            except Exception:
                bad = True
        if bad:
            anomalies.append((r["tx_id"], "STRUCTURAL_ERROR"))
            continue
        valid.append(r)
    # (b) periodo
    in_period = []
    for r in valid:
        if START <= r["ts"] < END:
            in_period.append(r)
        else:
            anomalies.append((r["tx_id"], "OUT_OF_PERIOD"))
    # (c) duplicidade, comparando so com mantidas
    in_period.sort(key=lambda r: (r["ts"], r["tx_id"]))
    kept = []
    for r in in_period:
        dup = any(
            k["client"] == r["client"] and k["amt"] == r["amt"] and k["currency"] == r["currency"]
            and k["status"] == r["status"] and abs((r["ts"] - k["ts"]).total_seconds()) <= 90
            for k in kept
        )
        if dup:
            anomalies.append((r["tx_id"], "DUPLICATE_DROP"))
        else:
            kept.append(r)
    for r in kept:
        r["usd"] = r["amt"] * rate(fx, r["currency"], r["ts"].date().isoformat())
    return kept, anomalies


# Secao 5: classificacao manual das conversas de approvals_log.txt (MSG-11 e aviso, fica fora).
# alvo por cliente e resolvido no fechamento; condicao avaliada no codigo.
CONVERSATIONS = [
    # msg, tipo, alvo (tx_id | ("client", nome) | rep_id), valor, decisao da ultima VP/Director (None = nenhuma),
    # alguem sem alcada aprovou?, condicao (cliente, plano) ou None, justificativa
    ("MSG-01", "RATE_OVERRIDE", ("client", "Acme Corp"), Decimal("0.15"), "APPROVE", False, None,
     "Director Marina Costa aprovou 15% fixo no deal da Acme Corp"),
    ("MSG-02", "WAIVE_CHARGEBACK_FINE", "TX-2007", None, "APPROVE", False, None,
     "VP Paulo Mendes isentou a multa do chargeback TX-2007"),
    ("MSG-03", "FIXED_BONUS", "R03", Decimal("500"), "APPROVE", False, ("Rio Verde", "Anual"),
     "Director aprovou US$ 500 condicionado a Rio Verde no Anual; TX-3005 Anual cumpre"),
    ("MSG-04", "FIXED_BONUS", "R03", Decimal("400"), "APPROVE", False, ("Solaris Inc", "Anual"), ""),
    ("MSG-05", "RATE_OVERRIDE", ("client", "Umbra Studio"), Decimal("0.20"), None, True, None, ""),
    ("MSG-06", "FIXED_BONUS", "R01", Decimal("300"), None, False, None, ""),
    ("MSG-07", "RATE_OVERRIDE", ("client", "Lumen Edu"), Decimal("0.12"), "DENY", False, None, ""),
    ("MSG-08", "RATE_OVERRIDE", ("client", "Mistral SARL"), Decimal("0.10"), "APPROVE", True, None,
     "VP Paulo Mendes aprovou 10% fixo na Mistral SARL (ultima resposta com alcada)"),
    ("MSG-09", "FIXED_BONUS", "R03", Decimal("250"), None, True, None, ""),
    ("MSG-10", "RATE_OVERRIDE", ("client", "Gamma Plc"), Decimal("0.14"), "DENY", False, None, ""),
    ("MSG-12", "WAIVE_CHARGEBACK_FINE", "TX-4002", None, "DENY", False, None, ""),
]


def decide(kept):
    def paid_of(client, plan=None):
        return [r for r in kept if r["status"] == "PAID" and r["client"] == client and (plan is None or r["plan"] == plan)]

    applied, rejected = [], []
    for msg, typ, target, value, vp, low_ok, cond, just in CONVERSATIONS:
        if vp == "DENY":
            rejected.append({"msg_id": msg, "reason": "DENIED"})
            continue
        if vp is None:
            rejected.append({"msg_id": msg, "reason": "NO_AUTHORITY" if low_ok else "NO_RESPONSE"})
            continue
        if cond and not paid_of(*cond):
            rejected.append({"msg_id": msg, "reason": "CONDITION_NOT_MET"})
            continue
        if isinstance(target, tuple):
            sales = paid_of(target[1])
            assert len(sales) == 1, (msg, sales)
            target = sales[0]["tx_id"]
        applied.append({"msg_id": msg, "type": typ, "target": target, "value": value, "justification": just})
    return applied, rejected


def commissions(kept, applied):
    overrides = {a["target"]: a["value"] for a in applied if a["type"] == "RATE_OVERRIDE"}
    waived = {a["target"] for a in applied if a["type"] == "WAIVE_CHARGEBACK_FINE"}
    bonus = {}
    for a in applied:
        if a["type"] == "FIXED_BONUS":
            bonus[a["target"]] = bonus.get(a["target"], 0) + a["value"]
    by_id = {r["tx_id"]: r for r in kept}
    reps = {}
    for r in sorted(kept, key=lambda r: (r["ts"], r["tx_id"])):
        s = reps.setdefault(r["rep_id"], dict(cum=Decimal(0), gross=Decimal(0), reversed=Decimal(0),
                                               base=Decimal(0), bon=Decimal(0), pen=Decimal(0), comm={}))
        if r["status"] == "PAID":
            v = r["usd"]
            tier = F(s["cum"] + v) - F(s["cum"])
            s["cum"] += v
            c = overrides[r["tx_id"]] * v if r["tx_id"] in overrides else tier * PLANS[r["plan"]]
            s["comm"][r["tx_id"]] = c
            s["gross"] += v
            s["base"] += tier
            s["bon"] += c - tier
        elif r["status"] in ("REFUNDED", "CHARGEBACK"):
            orig = by_id[r["ref_tx"]]  # deve ser venda PAID mantida
            assert orig["status"] == "PAID" and orig["tx_id"] in s["comm"], r["tx_id"]
            s["cum"] -= orig["usd"]
            s["reversed"] += orig["usd"]
            s["pen"] += s["comm"][orig["tx_id"]]
            if r["status"] == "CHARGEBACK" and r["tx_id"] not in waived:
                s["pen"] += CHARGEBACK_FINE
        # PENDING: ignorado, mas o vendedor entra no resumo
    q = lambda d: d.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    out = []
    for rep, s in reps.items():
        bon = s["bon"] + bonus.get(rep, 0)
        total = s["base"] + bon - s["pen"]
        out.append({
            "rep_id": rep, "gross_sales_usd": q(s["gross"]), "net_eligible_sales_usd": q(s["gross"] - s["reversed"]),
            "base_commission_usd": q(s["base"]), "bonuses_and_overrides_usd": q(bon), "penalties_usd": q(s["pen"]),
            "final_payout_usd": q(max(Decimal(0), total)), "debt_carryover_usd": q(max(Decimal(0), -total)),
        })
    out.sort(key=lambda d: (-d["final_payout_usd"], d["rep_id"]))
    return out


def dump(obj):
    # Decimal com 2 casas como numero JSON literal
    def conv(o):
        if isinstance(o, Decimal):
            return "@@%s@@" % o.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if isinstance(o, dict):
            return {k: conv(v) for k, v in o.items()}
        if isinstance(o, list):
            return [conv(v) for v in o]
        return o
    return json.dumps(conv(obj), ensure_ascii=False, indent=2).replace('"@@', "").replace('@@"', "")


def main():
    rows, fx = load()
    kept, anomalies = process(rows, fx)
    applied, rejected = decide(kept)
    result = {
        "summary_by_rep": commissions(kept, applied),
        "applied_exceptions": applied,
        "rejected_exceptions": rejected,
        "audit_anomalies": [{"tx_id": t, "code": c} for t, c in sorted(anomalies)],
    }
    with open(os.path.join(HERE, "resultado.json"), "w", encoding="utf-8") as f:
        f.write(dump(result) + "\n")


def _selftest():
    assert F(Decimal(10000)) == 500 and F(Decimal(25000)) == 1700 and F(Decimal(50000)) == 4700
    assert F(Decimal(60000)) == 6200
    assert parse_amount("gw_br", "12.500,00") == Decimal("12500.00")
    assert parse_ts("gw_us", "03/14/2026 10:00:00").hour == 14  # EDT apos 08/03
    assert parse_ts("gw_br", "28/02/2026 23:30:00") == datetime(2026, 3, 1, 2, 30, tzinfo=timezone.utc)


if __name__ == "__main__":
    _selftest()
    main()
