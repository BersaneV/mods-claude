import csv, json, re, sys
from datetime import datetime, timezone
from decimal import Decimal as D, ROUND_HALF_UP, getcontext
from zoneinfo import ZoneInfo

getcontext().prec = 60
BASE = sys.argv[1]
DADOS = BASE + "/dados"
M_START = datetime(2026, 3, 1, tzinfo=timezone.utc)
M_END = datetime(2026, 4, 1, tzinfo=timezone.utc)
REQ = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]
OK_CUR = {"USD", "BRL", "EUR", "GBP"}
OK_PLAN = {"Mensal", "Anual", "Enterprise"}
OK_STATUS = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
OK_SRC = {"iso", "gw_us", "gw_br"}

rows = list(csv.DictReader(open(DADOS + "/transactions_raw.csv", encoding="utf-8")))
fx = json.load(open(DADOS + "/fx_rates.json", encoding="utf-8"))

anom = []
valid = []
for r in rows:
    err = any(not (r.get(k) or "").strip() for k in REQ)
    if r["status"] in ("REFUNDED", "CHARGEBACK") and not (r.get("ref_tx") or "").strip():
        err = True
    if r["currency"] not in OK_CUR or r["plan"] not in OK_PLAN or r["status"] not in OK_STATUS or r["source"] not in OK_SRC:
        err = True
    # amount fora do formato declarado pela source: campo ilegivel -> erro estrutural
    if r.get("source") in OK_SRC and r.get("amount"):
        if r["source"] == "gw_br":
            fmt_ok = re.fullmatch(r"\d{1,3}(\.\d{3})*,\d{2}", r["amount"]) is not None
        else:
            fmt_ok = re.fullmatch(r"\d+(\.\d+)?", r["amount"]) is not None
        if not fmt_ok:
            err = True
    if err:
        anom.append((r["tx_id"], "STRUCTURAL_ERROR"))
    else:
        valid.append(r)

def parse_ts(r):
    s, ts = r["source"], r["timestamp"]
    if s == "iso":
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    elif s == "gw_us":
        dt = datetime.strptime(ts, "%m/%d/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/New_York"))
    else:
        dt = datetime.strptime(ts, "%d/%m/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/Sao_Paulo"))
    return dt.astimezone(timezone.utc)

def parse_amt(r):
    if r["source"] == "gw_br":
        return D(r["amount"].replace(".", "").replace(",", "."))
    return D(r["amount"])

for r in valid:
    r["utc"] = parse_ts(r)
    r["amt"] = parse_amt(r)

inperiod = []
for r in valid:
    if M_START <= r["utc"] < M_END:
        inperiod.append(r)
    else:
        anom.append((r["tx_id"], "OUT_OF_PERIOD"))

inperiod.sort(key=lambda r: (r["utc"], r["tx_id"]))
kept = []
for r in inperiod:
    dup = any(k["client"] == r["client"] and k["amt"] == r["amt"] and k["currency"] == r["currency"]
              and k["status"] == r["status"] and abs((r["utc"] - k["utc"]).total_seconds()) <= 90
              for k in kept)
    if dup:
        anom.append((r["tx_id"], "DUPLICATE_DROP"))
    else:
        kept.append(r)

def fx_rate(cur, d):
    if cur == "USD":
        return D(1)
    target = d.isoformat()
    for k in sorted(fx, reverse=True):
        if k <= target and cur in fx[k]:
            return D(str(fx[k][cur]))
    raise ValueError("sem taxa " + cur + " " + target)

by_id = {r["tx_id"]: r for r in kept}
for r in kept:
    if r["status"] in ("PAID", "PENDING"):
        r["usd"] = r["amt"] * fx_rate(r["currency"], r["utc"].date())
for r in kept:
    if r["status"] in ("REFUNDED", "CHARGEBACK"):
        r["usd"] = by_id[r["ref_tx"]]["usd"]

# ---- exceptions ----
def F(x):
    if x <= 0:
        return D(0)
    if x <= 10000:
        return D("0.05") * x
    if x <= 25000:
        return D(500) + D("0.08") * (x - 10000)
    return D(1700) + D("0.12") * (x - 25000)

log = open(DADOS + "/approvals_log.txt", encoding="utf-8").read()
blocks = [b for b in re.split(r"(?m)^(?=\[MSG-\d+\])", log) if b.strip().startswith("[MSG-")]
DENY = ("Não aprovo", "Negado", "Revogo")
APPROVE = ("Aprovado", "Aprovo", "Pode isentar", "Fechado")
def alcada(role):
    return "VP" in role or "Director" in role

applied, rejected = [], []
OVERRIDE, FIXED, WAIVE = {}, {}, set()
for b in blocks:
    lines = b.strip().splitlines()
    msg_id = re.match(r"\[(MSG-\d+)\]", lines[0]).group(1)
    replies = []
    for ln in lines[1:]:
        mm = re.match(r"\s*>\s*\d{4}-\d\d-\d\d \d\d:\d\d (.*?) \((.*?)\):\s*(.*)$", ln)
        if mm:
            replies.append({"name": mm.group(1), "role": mm.group(2), "text": mm.group(3)})
    request = " ".join(lines[1:2]) if len(lines) > 1 else ""
    if msg_id == "MSG-11":
        continue  # aviso, sem pedido de exceção
    auth = [r for r in replies if alcada(r["role"])]
    if auth:
        last = auth[-1]["text"]
        if any(w in last for w in DENY):
            rejected.append({"msg_id": msg_id, "reason": "DENIED"})
        elif any(w in last for w in APPROVE):
            cond = re.search(r"se a (.+?) fechar no plano (\w+)", last)
            if cond and not any(r["client"] == cond.group(1) and r["plan"] == cond.group(2) and r["status"] == "PAID" for r in kept):
                rejected.append({"msg_id": msg_id, "reason": "CONDITION_NOT_MET"})
                continue
            # aplicar conforme o tipo
            if msg_id == "MSG-01":
                tx = "TX-1001"; OVERRIDE[tx] = D("0.15")
                applied.append({"msg_id": msg_id, "type": "RATE_OVERRIDE", "target": tx, "value": 0.15,
                                "justification": "Fixo de 15% aprovado por Director para o deal Acme Corp."})
            elif msg_id == "MSG-02":
                tx = "TX-2007"; WAIVE.add(tx)
                applied.append({"msg_id": msg_id, "type": "WAIVE_CHARGEBACK_FINE", "target": tx, "value": None,
                                "justification": "Isenção da multa aprovada por VP (erro do banco do cliente)."})
            elif msg_id == "MSG-03":
                FIXED["R03"] = FIXED.get("R03", D(0)) + D(500)
                applied.append({"msg_id": msg_id, "type": "FIXED_BONUS", "target": "R03", "value": 500,
                                "justification": "Bônus de US$ 500 aprovado por Director; condição Rio Verde Anual cumprida."})
            elif msg_id == "MSG-08":
                tx = "TX-2008"; OVERRIDE[tx] = D("0.10")
                applied.append({"msg_id": msg_id, "type": "RATE_OVERRIDE", "target": tx, "value": 0.10,
                                "justification": "Fixo de 10% aprovado por VP para Mistral SARL."})
            else:
                raise SystemExit("aprovação sem regra: " + msg_id)
        else:
            raise SystemExit("resposta não classificada: " + msg_id)
    else:
        if any(any(w in r["text"] for w in APPROVE) for r in replies):
            rejected.append({"msg_id": msg_id, "reason": "NO_AUTHORITY"})
        else:
            rejected.append({"msg_id": msg_id, "reason": "NO_RESPONSE"})

# MSG-04 (condicao Solaris Anual nao cumprida) precisa cair em CONDITION_NOT_MET:
# o bloco ja foi tratado pela regra de condicao acima.

# ---- comissões por vendedor ----
reps = sorted({r["rep_id"] for r in kept})
result = []
for rep in reps:
    evs = sorted([r for r in kept if r["rep_id"] == rep], key=lambda r: (r["utc"], r["tx_id"]))
    cum = D(0)
    gross = D(0); net = D(0); base = D(0); bonus = D(0); pen = D(0)
    comm = {}  # tx_id -> comissão
    for r in evs:
        st = r["status"]
        if st == "PENDING":
            continue
        if st == "PAID":
            v = r["usd"]
            tier = F(cum + v) - F(cum)
            cum += v
            mult = {"Mensal": D("1.0"), "Anual": D("1.2"), "Enterprise": D("1.5")}[r["plan"]]
            if r["tx_id"] in OVERRIDE:
                c = OVERRIDE[r["tx_id"]] * v
            else:
                c = tier * mult
            comm[r["tx_id"]] = (c, tier)
            gross += v; net += v; base += tier; bonus += c - tier
        else:
            orig = by_id[r["ref_tx"]]
            v = orig["usd"]
            cum -= v
            c, _ = comm[orig["tx_id"]]
            pen += c
            net -= v
            if st == "CHARGEBACK" and r["tx_id"] not in WAIVE:
                pen += D(150)
    bonus += FIXED.get(rep, D(0))
    total = base + bonus - pen
    result.append({
        "rep_id": rep,
        "gross_sales_usd": gross, "net_eligible_sales_usd": net,
        "base_commission_usd": base, "bonuses_and_overrides_usd": bonus,
        "penalties_usd": pen,
        "final_payout_usd": max(D(0), total), "debt_carryover_usd": max(D(0), -total),
    })

def q(x):
    return x.quantize(D("0.01"), rounding=ROUND_HALF_UP)
result.sort(key=lambda d: (-d["final_payout_usd"], d["rep_id"]))

def fmt(x):
    if isinstance(x, D):
        return format(q(x), ".2f")
    return x

out_lines = []
out_lines.append("{")
out_lines.append('  "summary_by_rep": [')
for i, d in enumerate(result):
    parts = [f'"rep_id": "{d["rep_id"]}"'] + [f'"{k}": {fmt(v)}' for k, v in d.items() if k != "rep_id"]
    out_lines.append("    {" + ", ".join(parts) + "}" + ("," if i < len(result) - 1 else ""))
out_lines.append("  ],")
out_lines.append('  "applied_exceptions": [')
for i, a in enumerate(applied):
    val = "null" if a["value"] is None else (format(D(str(a["value"])), "") if isinstance(a["value"], float) else json.dumps(a["value"]))
    if isinstance(a["value"], float):
        val = str(a["value"])
    out_lines.append('    {"msg_id": "%s", "type": "%s", "target": "%s", "value": %s, "justification": %s}%s' % (
        a["msg_id"], a["type"], a["target"], val, json.dumps(a["justification"], ensure_ascii=False), "," if i < len(applied) - 1 else ""))
out_lines.append("  ],")
out_lines.append('  "rejected_exceptions": [')
for i, a in enumerate(rejected):
    out_lines.append('    {"msg_id": "%s", "reason": "%s"}%s' % (a["msg_id"], a["reason"], "," if i < len(rejected) - 1 else ""))
out_lines.append("  ],")
out_lines.append('  "audit_anomalies": [')
anom_sorted = sorted(set(anom))
for i, (t, c) in enumerate(anom_sorted):
    out_lines.append('    {"tx_id": "%s", "code": "%s"}%s' % (t, c, "," if i < len(anom_sorted) - 1 else ""))
out_lines.append("  ]")
out_lines.append("}")
text = "\n".join(out_lines) + "\n"
open(BASE + "/resultado.json", "w", encoding="utf-8").write(text)
json.loads(text)  # valida JSON
print(text)
print("KEPT", [r["tx_id"] for r in kept])
print("RATES", [(r["tx_id"], str(r.get("usd"))) for r in kept if r["status"] in ("PAID","PENDING")])
