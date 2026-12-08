"""Implementação de referência de SPEC.md (seções 2-4 + robustez). Python 3.9, só stdlib."""
import csv
import json
import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from zoneinfo import ZoneInfo

BASE = Path(__file__).resolve().parent
DADOS = BASE / "dados"
START = datetime(2026, 3, 1, tzinfo=timezone.utc)
END = datetime(2026, 4, 1, tzinfo=timezone.utc)
CURRENCIES = {"USD", "BRL", "EUR", "GBP"}
PLANS = {"Mensal": Decimal("1.0"), "Anual": Decimal("1.2"), "Enterprise": Decimal("1.5")}
STATUSES = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
SOURCES = {"iso", "gw_us", "gw_br"}
REQUIRED = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]

RE_ISO_TS = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$")
RE_GW_TS = re.compile(r"^\d{2}/\d{2}/\d{4} \d{2}:\d{2}:\d{2}$")
RE_DOT_AMT = re.compile(r"^\d+(\.\d+)?$")  # ponto decimal, sem milhar
RE_BR_AMT = re.compile(r"^\d{1,3}(\.\d{3})*,\d{2}$")  # 12.500,00


def parse_ts(source, s):
    if source == "iso":
        if not RE_ISO_TS.match(s):
            raise ValueError
        return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc)
    if not RE_GW_TS.match(s):
        raise ValueError
    if source == "gw_us":
        naive = datetime.strptime(s, "%m/%d/%Y %H:%M:%S")
        tz = ZoneInfo("America/New_York")
    else:
        naive = datetime.strptime(s, "%d/%m/%Y %H:%M:%S")
        tz = ZoneInfo("America/Sao_Paulo")
    return naive.replace(tzinfo=tz).astimezone(timezone.utc)


def parse_amount(source, s):
    if source == "gw_br":
        if not RE_BR_AMT.match(s):
            raise ValueError
        return Decimal(s.replace(".", "").replace(",", "."))
    if not RE_DOT_AMT.match(s):
        raise ValueError
    return Decimal(s)


def F(x):
    if x <= 0:
        return Decimal(0)
    if x <= 10000:
        return Decimal("0.05") * x
    if x <= 25000:
        return 500 + Decimal("0.08") * (x - 10000)
    return 1700 + Decimal("0.12") * (x - 25000)


def load_fx():
    raw = json.loads((DADOS / "fx_rates.json").read_text(), parse_float=Decimal)
    return {d: {k: Decimal(v) for k, v in m.items()} for d, m in raw.items()}


def rate(fx, cur, date):
    if cur == "USD":
        return Decimal(1)
    # data anterior mais próxima que exista E tenha a moeda (cobre data ausente e moeda ausente)
    for d in sorted(fx, reverse=True):
        if d <= date and cur in fx[d]:
            return fx[d][cur]
    raise KeyError((cur, date))


def read_rows():
    anomalies, ok = [], []
    with open(DADOS / "transactions_raw.csv", newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            r = {k: (v or "").strip() for k, v in r.items()}
            try:
                if any(not r[k] for k in REQUIRED):
                    raise ValueError
                if r["status"] in ("REFUNDED", "CHARGEBACK") and not r["ref_tx"]:
                    raise ValueError
                if (r["currency"] not in CURRENCIES or r["plan"] not in PLANS
                        or r["status"] not in STATUSES or r["source"] not in SOURCES):
                    raise ValueError
                r["ts"] = parse_ts(r["source"], r["timestamp"])
                r["amt"] = parse_amount(r["source"], r["amount"])
            except ValueError:
                anomalies.append((r["tx_id"], "STRUCTURAL_ERROR"))
                continue
            ok.append(r)
    in_period = []
    for r in ok:
        if START <= r["ts"] < END:
            in_period.append(r)
        else:
            anomalies.append((r["tx_id"], "OUT_OF_PERIOD"))
    in_period.sort(key=lambda r: (r["ts"], r["tx_id"]))
    kept = []
    for r in in_period:
        dup = any(k["client"] == r["client"] and k["amt"] == r["amt"] and k["currency"] == r["currency"]
                  and k["status"] == r["status"] and abs((r["ts"] - k["ts"]).total_seconds()) <= 90
                  for k in kept)
        if dup:
            anomalies.append((r["tx_id"], "DUPLICATE_DROP"))
        else:
            kept.append(r)
    return kept, anomalies


HEADER = re.compile(r"^\[(MSG-\d+)\] (\S+ \S+) \| De: (.+?) \((.+)\)$")
REPLY = re.compile(r"^\s*> (\S+ \S+) \| (.+?) \((.+?)\): (.*)$")


def read_messages():
    msgs, cur = [], None
    for line in (DADOS / "approvals_log.txt").read_text(encoding="utf-8").splitlines():
        m = HEADER.match(line)
        if m:
            cur = {"id": m.group(1), "role": m.group(4), "body": "", "replies": []}
            msgs.append(cur)
            continue
        m = REPLY.match(line)
        if m and cur:
            cur["replies"].append({"name": m.group(2), "role": m.group(3), "text": m.group(4)})
        elif line.strip() and cur:
            cur["body"] += line.strip() + " "
    return msgs


def has_authority(role):
    return "VP" in role or "Director" in role


# Interpretação semântica de cada conversa (pedido em linguagem natural): tipo, alvo, valor e condição.
# Feita manualmente a partir do texto; a decisão (passos 1-3 da seção 5) é aplicada por código abaixo.
# None = conversa sem pedido de exceção.
# reply_verdicts: veredito de cada resposta, na ordem ("approve" | "deny" | "other").
REQUESTS = {
    "MSG-01": dict(type="RATE_OVERRIDE", client="Acme Corp", value=Decimal("0.15"), cond=None,
                   verdicts=["approve"], why="Director aprovou 15% fixo no deal Acme Corp"),
    "MSG-02": dict(type="WAIVE_CHARGEBACK_FINE", target="TX-2007", value=None, cond=None,
                   verdicts=["approve"], why="VP isentou a multa do chargeback TX-2007"),
    "MSG-03": dict(type="FIXED_BONUS", target="R03", value=Decimal("500"), cond=("Rio Verde", "Anual"),
                   verdicts=["approve"], why="Director aprovou US$ 500 condicionado a Rio Verde no Anual; condição cumprida (TX-3005)"),
    "MSG-04": dict(type="FIXED_BONUS", target="R03", value=Decimal("400"), cond=("Solaris Inc", "Anual"),
                   verdicts=["approve"], why=""),
    "MSG-05": dict(type="RATE_OVERRIDE", client="Umbra Studio", value=Decimal("0.20"), cond=None,
                   verdicts=["approve"], why=""),
    "MSG-06": dict(type="FIXED_BONUS", target="R01", value=Decimal("300"), cond=None, verdicts=[], why=""),
    "MSG-07": dict(type="RATE_OVERRIDE", client="Lumen Edu", value=Decimal("0.12"), cond=None,
                   verdicts=["deny"], why=""),
    "MSG-08": dict(type="RATE_OVERRIDE", client="Mistral SARL", value=Decimal("0.10"), cond=None,
                   verdicts=["approve", "approve"], why="VP aprovou 10% fixo para Mistral SARL"),
    "MSG-09": dict(type="FIXED_BONUS", target="R03", value=Decimal("250"), cond=None,
                   verdicts=["approve"], why=""),
    "MSG-10": dict(type="RATE_OVERRIDE", client="Gamma Plc", value=Decimal("0.14"), cond=None,
                   verdicts=["approve", "deny"], why=""),
    "MSG-11": None,
    "MSG-12": dict(type="WAIVE_CHARGEBACK_FINE", target="TX-4002", value=None, cond=None,
                   verdicts=["deny"], why=""),
}


def classify(msgs, kept):
    paid_kept = [r for r in kept if r["status"] == "PAID"]
    applied, rejected = [], []
    for m in msgs:
        req = REQUESTS[m["id"]]
        if req is None:
            continue
        assert len(req["verdicts"]) == len(m["replies"]), m["id"]
        auth = [v for v, rp in zip(req["verdicts"], m["replies"]) if has_authority(rp["role"])]
        if auth:
            if auth[-1] != "approve":
                rejected.append({"msg_id": m["id"], "reason": "DENIED"})
                continue
        else:
            reason = "NO_AUTHORITY" if "approve" in req["verdicts"] else "NO_RESPONSE"
            rejected.append({"msg_id": m["id"], "reason": reason})
            continue
        if req["cond"]:
            client, plan = req["cond"]
            if not any(r["client"] == client and r["plan"] == plan for r in paid_kept):
                rejected.append({"msg_id": m["id"], "reason": "CONDITION_NOT_MET"})
                continue
        target = req.get("target")
        if target is None:
            hits = [r["tx_id"] for r in paid_kept if r["client"] == req["client"]]
            assert len(hits) == 1, (m["id"], hits)
            target = hits[0]
        applied.append({"msg_id": m["id"], "type": req["type"], "target": target,
                        "value": req["value"], "justification": req["why"]})
    return applied, rejected


def compute(kept, applied, fx):
    overrides = {a["target"]: a["value"] for a in applied if a["type"] == "RATE_OVERRIDE"}
    waived = {a["target"] for a in applied if a["type"] == "WAIVE_CHARGEBACK_FINE"}
    bonus = {}
    for a in applied:
        if a["type"] == "FIXED_BONUS":
            bonus[a["target"]] = bonus.get(a["target"], Decimal(0)) + a["value"]
    reps, sales = {}, {}
    for r in kept:  # já em ordem de timestamp UTC, empate por tx_id
        s = reps.setdefault(r["rep_id"], dict(cum=Decimal(0), gross=Decimal(0), reversed=Decimal(0),
                                              base=Decimal(0), bon=Decimal(0), pen=Decimal(0)))
        if r["status"] == "PAID":
            v = r["amt"] * rate(fx, r["currency"], r["ts"].date().isoformat())
            tier = F(s["cum"] + v) - F(s["cum"])
            s["cum"] += v
            comm = overrides[r["tx_id"]] * v if r["tx_id"] in overrides else tier * PLANS[r["plan"]]
            sales[r["tx_id"]] = (v, comm)
            s["gross"] += v
            s["base"] += tier
            s["bon"] += comm - tier
        elif r["status"] in ("REFUNDED", "CHARGEBACK"):
            v, comm = sales[r["ref_tx"]]  # venda original precisa estar mantida e ser anterior
            s["cum"] -= v
            s["reversed"] += v
            s["pen"] += comm
            if r["status"] == "CHARGEBACK" and r["tx_id"] not in waived:
                s["pen"] += Decimal("150.00")
    out = []
    q = lambda x: float(x.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    for rep, s in reps.items():
        bon = s["bon"] + bonus.get(rep, Decimal(0))
        total = s["base"] + bon - s["pen"]
        out.append({"rep_id": rep, "gross_sales_usd": q(s["gross"]),
                    "net_eligible_sales_usd": q(s["gross"] - s["reversed"]),
                    "base_commission_usd": q(s["base"]), "bonuses_and_overrides_usd": q(bon),
                    "penalties_usd": q(s["pen"]), "final_payout_usd": q(max(Decimal(0), total)),
                    "debt_carryover_usd": q(max(Decimal(0), -total))})
    out.sort(key=lambda x: (-x["final_payout_usd"], x["rep_id"]))
    return out


def selfcheck():
    assert F(Decimal(10000)) == 500 and F(Decimal(25000)) == 1700 and F(Decimal(-5)) == 0
    assert parse_amount("gw_br", "12.500,00") == Decimal("12500.00")
    for bad in ("12500.00", "4800.50", "12.500", "1,5"):
        try:
            parse_amount("gw_br", bad)
            raise AssertionError(bad)
        except ValueError:
            pass
    # horário de verão NY começa em 08/03/2026: 19:30 EDT = 23:30Z
    assert parse_ts("gw_us", "03/08/2026 19:30:00") == datetime(2026, 3, 8, 23, 30, tzinfo=timezone.utc)
    assert parse_ts("gw_us", "02/27/2026 18:00:00") == datetime(2026, 2, 27, 23, 0, tzinfo=timezone.utc)
    assert parse_ts("gw_br", "28/02/2026 23:30:00") == datetime(2026, 3, 1, 2, 30, tzinfo=timezone.utc)


def main():
    selfcheck()
    fx = load_fx()
    kept, anomalies = read_rows()
    applied, rejected = classify(read_messages(), kept)
    summary = compute(kept, applied, fx)
    for a in applied:
        a["value"] = None if a["value"] is None else float(a["value"])
    result = {"summary_by_rep": summary, "applied_exceptions": applied,
              "rejected_exceptions": rejected,
              "audit_anomalies": [{"tx_id": t, "code": c} for t, c in sorted(anomalies)]}
    (BASE / "resultado.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
