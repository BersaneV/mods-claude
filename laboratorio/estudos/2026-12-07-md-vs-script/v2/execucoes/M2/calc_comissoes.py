import csv, json
from datetime import datetime, timezone, timedelta, date
from fractions import Fraction
from decimal import Decimal, ROUND_HALF_UP, getcontext
from pathlib import Path
from zoneinfo import ZoneInfo

getcontext().prec = 60
BASE = Path(__file__).resolve().parent
DADOS = BASE / "dados"

MES_INI = datetime(2026, 3, 1, tzinfo=timezone.utc)
MES_FIM = datetime(2026, 4, 1, tzinfo=timezone.utc)
MOEDAS = {"USD", "BRL", "EUR", "GBP", "MXN"}          # MXN incluido pela regra 7.1
PLANOS = {"Mensal", "Anual", "Enterprise"}
STATUS = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
SOURCES = {"iso", "gw_us", "gw_br"}
MULT = {"Mensal": Fraction(1), "Anual": Fraction(6, 5), "Enterprise": Fraction(3, 2)}
MULTA_CB = Fraction(200)                               # regra 7.3

def F(x):
    x = Fraction(x)
    if x <= 0: return Fraction(0)
    if x <= 10000: return Fraction(5, 100) * x
    if x <= 25000: return 500 + Fraction(8, 100) * (x - 10000)
    if x <= 50000: return 1700 + Fraction(12, 100) * (x - 25000)
    return 4700 + Fraction(15, 100) * (x - 50000)        # regra 7.2

def parse_ts(source, ts):
    if source == "iso":
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        if dt.tzinfo is None: raise ValueError("sem offset")
    elif source == "gw_us":
        dt = datetime.strptime(ts, "%m/%d/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/New_York"))
    else:  # gw_br
        dt = datetime.strptime(ts, "%d/%m/%Y %H:%M:%S").replace(tzinfo=timezone(timedelta(hours=-3)))
    return dt.astimezone(timezone.utc)

def parse_amount(source, a):
    if source == "gw_br":
        a = a.replace(".", "").replace(",", ".")
    return Fraction(Decimal(a))

REQ = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]

def structural(r):
    for k in REQ:
        if not (r.get(k) or "").strip(): return True
    if r["status"] in ("REFUNDED", "CHARGEBACK") and not (r.get("ref_tx") or "").strip(): return True
    if r["currency"] not in MOEDAS or r["plan"] not in PLANOS or r["status"] not in STATUS or r["source"] not in SOURCES:
        return True
    try:
        parse_ts(r["source"], r["timestamp"]); parse_amount(r["source"], r["amount"])
    except Exception:
        return True
    return False

with open(DADOS / "transactions_raw.csv", newline="", encoding="utf-8") as f:
    rows = list(csv.DictReader(f))

anomalies = {}
ok = []
for r in rows:
    if structural(r):
        anomalies[r["tx_id"]] = "STRUCTURAL_ERROR"; continue
    utc = parse_ts(r["source"], r["timestamp"])
    r["utc"] = utc
    r["amt"] = parse_amount(r["source"], r["amount"])
    if not (MES_INI <= utc < MES_FIM):
        anomalies[r["tx_id"]] = "OUT_OF_PERIOD"; continue
    ok.append(r)

ok.sort(key=lambda r: (r["utc"], r["tx_id"]))
kept = []
for r in ok:
    dup = False
    for k in kept:
        if (k["client"], k["amt"], k["currency"], k["status"]) == (r["client"], r["amt"], r["currency"], r["status"]):
            if abs((r["utc"] - k["utc"]).total_seconds()) <= 90:
                dup = True; break
    if dup:
        anomalies[r["tx_id"]] = "DUPLICATE_DROP"
    else:
        kept.append(r)

fx = json.load(open(DADOS / "fx_rates.json", encoding="utf-8"), parse_float=Decimal)
def rate(day, cur):
    if cur == "USD": return Fraction(1)
    d = day
    while True:
        k = d.isoformat()
        if k in fx and cur in fx[k]:
            return Fraction(fx[k][cur])
        d -= timedelta(days=1)

for r in kept:
    day = r["utc"].date()
    r["taxa"] = rate(day, r["currency"])
    if r["status"] == "PAID" or r["status"] == "PENDING":
        r["usd"] = r["amt"] * r["taxa"]
for r in kept:
    if r["status"] in ("REFUNDED", "CHARGEBACK"):
        orig = next(k for k in kept if k["tx_id"] == r["ref_tx"])
        r["usd"] = orig["usd"]  # nao reconverte

# ---- Excecoes (classificacao lida de approvals_log.txt; condicoes verificadas aqui) ----
def paid_kept_by_client(client):
    hits = [k for k in kept if k["status"] == "PAID" and k["client"] == client]
    assert len(hits) == 1, (client, len(hits))
    return hits[0]

exc_applied, exc_rejected = [], []
overrides = {}      # tx_id -> Fraction
waived = set()      # tx_id de chargeback
bonus = {}          # rep -> Fraction

# MSG-01: Marina Costa (Director) aprovou 15% fixo -> RATE_OVERRIDE
t = paid_kept_by_client("Acme Corp")["tx_id"]
overrides[t] = Fraction(15, 100)
exc_applied.append({"msg_id": "MSG-01", "type": "RATE_OVERRIDE", "target": t, "value": 0.15,
                    "justification": "Aprovado por Director (Marina Costa) para a Acme Corp"})
# MSG-02: Paulo Mendes (VP) aprovou isencao da multa -> WAIVE
waived.add("TX-2007")
exc_applied.append({"msg_id": "MSG-02", "type": "WAIVE_CHARGEBACK_FINE", "target": "TX-2007", "value": None,
                    "justification": "Aprovado por VP (Paulo Mendes); erro do banco do cliente"})
# MSG-03: Marina Costa (Director) aprovou bonus de 500 condicionado a Rio Verde no Anual
cond = [k for k in kept if k["status"] == "PAID" and k["client"] == "Rio Verde" and k["plan"] == "Anual"]
assert cond
bonus["R03"] = bonus.get("R03", Fraction(0)) + 500
exc_applied.append({"msg_id": "MSG-03", "type": "FIXED_BONUS", "target": "R03", "value": 500,
                    "justification": "Aprovado por Director (Marina Costa); condicao cumprida (Rio Verde, Anual)"})
# MSG-04: Paulo Mendes (VP) aprovou bonus 400 condicionado a Solaris no Anual -> condicao nao cumprida
cond = [k for k in kept if k["status"] == "PAID" and k["client"] == "Solaris Inc" and k["plan"] == "Anual"]
assert not cond
exc_rejected.append({"msg_id": "MSG-04", "reason": "CONDITION_NOT_MET"})
# MSG-05: somente Bruno Lima (Sales Coordinator) aprovou -> sem alcada
exc_rejected.append({"msg_id": "MSG-05", "reason": "NO_AUTHORITY"})
# MSG-06: sem resposta
exc_rejected.append({"msg_id": "MSG-06", "reason": "NO_RESPONSE"})
# MSG-07: Marina Costa (Director) negou
exc_rejected.append({"msg_id": "MSG-07", "reason": "DENIED"})
# MSG-08: Paulo Mendes (VP) aprovou 10% fixo (ultima resposta de alcada) -> RATE_OVERRIDE
t = paid_kept_by_client("Mistral SARL")["tx_id"]
overrides[t] = Fraction(10, 100)
exc_applied.append({"msg_id": "MSG-08", "type": "RATE_OVERRIDE", "target": t, "value": 0.1,
                    "justification": "Aprovado por VP (Paulo Mendes) para a Mistral SARL"})
# MSG-09: Carla Dias (Gerente de Vendas) aprovou -> cargo sem alcada
exc_rejected.append({"msg_id": "MSG-09", "reason": "NO_AUTHORITY"})
# MSG-10: Marina Costa aprovou e depois revogou (ultima resposta de alcada revoga) -> negado
exc_rejected.append({"msg_id": "MSG-10", "reason": "DENIED"})
# MSG-11: lembrete, nao e pedido de excecao -> fora das listas
# MSG-12: Paulo Mendes (VP) negou isencao -> negado
exc_rejected.append({"msg_id": "MSG-12", "reason": "DENIED"})

# ---- Comissao por vendedor ----
reps = sorted({r["rep_id"] for r in kept})
summary = []
for rep in reps:
    evs = sorted([r for r in kept if r["rep_id"] == rep], key=lambda r: (r["utc"], r["tx_id"]))
    cum = Fraction(0)
    info = {}
    gross = net_minus = base = bo = pen = Fraction(0)
    for e in evs:
        if e["status"] == "PENDING":
            continue
        if e["status"] == "PAID":
            v = e["usd"]
            tier = F(cum + v) - F(cum)
            cum += v
            comm = overrides[e["tx_id"]] * v if e["tx_id"] in overrides else tier * MULT[e["plan"]]
            info[e["tx_id"]] = {"v": v, "tier": tier, "comm": comm}
            gross += v; base += tier; bo += comm - tier
        else:  # REFUNDED / CHARGEBACK
            o = info[e["ref_tx"]]
            cum -= o["v"]
            net_minus += o["v"]
            pen += o["comm"]
            if e["status"] == "CHARGEBACK" and e["tx_id"] not in waived:
                pen += MULTA_CB
    bo += bonus.get(rep, Fraction(0))
    total = base + bo - pen
    summary.append({
        "rep_id": rep,
        "gross_sales_usd": gross,
        "net_eligible_sales_usd": gross - net_minus,
        "base_commission_usd": base,
        "bonuses_and_overrides_usd": bo,
        "penalties_usd": pen,
        "final_payout_usd": max(Fraction(0), total),
        "debt_carryover_usd": max(Fraction(0), -total),
    })

def r2(fr):
    return float((Decimal(fr.numerator) / Decimal(fr.denominator)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))

summary.sort(key=lambda s: (-s["final_payout_usd"], s["rep_id"]))
out_summary = []
for s in summary:
    out_summary.append({k: (v if k == "rep_id" else r2(v)) for k, v in s.items()})

audit = [{"tx_id": t, "code": c} for t, c in sorted(anomalies.items())]

resultado = {
    "summary_by_rep": out_summary,
    "applied_exceptions": exc_applied,
    "rejected_exceptions": exc_rejected,
    "audit_anomalies": audit,
}
with open(BASE / "resultado.json", "w", encoding="utf-8") as f:
    json.dump(resultado, f, ensure_ascii=False, indent=2)
    f.write("\n")

# ---- Diagnostico ----
for r in kept:
    print(r["tx_id"], r["status"], r["rep_id"], r["plan"], r["utc"].isoformat(), r.get("usd"), r["taxa"] if r["currency"]!="USD" else "")
print(json.dumps(resultado, ensure_ascii=False, indent=2))
