#!/usr/bin/env python3
"""Fechamento de comissoes de marco/2026 (conforme GUIA.md, incluindo a secao 7)."""
import csv
import json
import os
import re
from datetime import datetime, timezone
from decimal import Decimal as D, ROUND_HALF_UP, getcontext
from zoneinfo import ZoneInfo

getcontext().prec = 60
BASE = os.path.dirname(os.path.abspath(__file__))
DADOS = os.path.join(BASE, "dados")

INI = datetime(2026, 3, 1, tzinfo=timezone.utc)
FIM = datetime(2026, 4, 1, tzinfo=timezone.utc)
MOEDAS = {"USD", "BRL", "EUR", "GBP", "MXN"}          # secao 7: MXN aceita
PLANOS = {"Mensal": D("1.0"), "Anual": D("1.2"), "Enterprise": D("1.5")}
STATUS = {"PAID", "PENDING", "REFUNDED", "CHARGEBACK"}
FONTES = {"iso", "gw_us", "gw_br"}
OBRIG = ["tx_id", "source", "timestamp", "client", "rep_id", "amount", "currency", "plan", "status"]
MULTA_CB = D("200.00")                                  # secao 7: 200,00
CENT = D("0.01")


def F(x):
    """Comissao acumulada; faixa acima de 50000 vem da secao 7."""
    if x <= 0:
        return D(0)
    if x <= 10000:
        return D("0.05") * x
    if x <= 25000:
        return D(500) + D("0.08") * (x - 10000)
    if x <= 50000:
        return D(1700) + D("0.12") * (x - 25000)
    return D(4700) + D("0.15") * (x - 50000)


def parse_amount(s, fonte):
    if fonte == "gw_br":
        if not re.fullmatch(r"\d{1,3}(\.\d{3})*,\d{2}", s):
            raise ValueError("amount br invalido: " + s)
        s = s.replace(".", "").replace(",", ".")
    elif not re.fullmatch(r"\d+(\.\d+)?", s):
        raise ValueError("amount invalido: " + s)
    return D(s)


def parse_ts(fonte, s):
    if fonte == "iso":
        t = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if t.tzinfo is None:
            raise ValueError("sem offset")
    elif fonte == "gw_us":
        t = datetime.strptime(s, "%m/%d/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/New_York"))
    else:
        t = datetime.strptime(s, "%d/%m/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/Sao_Paulo"))
    return t.astimezone(timezone.utc)


def q(x):
    return x.quantize(CENT, rounding=ROUND_HALF_UP)


class Raw(str):
    """Numero ja formatado com 2 casas, escrito literalmente."""


def to_json(o, lvl=0):
    pad = "  " * (lvl + 1)
    end = "  " * lvl
    if isinstance(o, dict):
        if not o:
            return "{}"
        return "{\n" + ",\n".join(pad + json.dumps(k, ensure_ascii=False) + ": " + to_json(v, lvl + 1)
                                  for k, v in o.items()) + "\n" + end + "}"
    if isinstance(o, list):
        if not o:
            return "[]"
        return "[\n" + ",\n".join(pad + to_json(v, lvl + 1) for v in o) + "\n" + end + "]"
    if isinstance(o, Raw):
        return str(o)
    return json.dumps(o, ensure_ascii=False)


# ---------------------------------------------------------------- cambio
FX = json.load(open(os.path.join(DADOS, "fx_rates.json"), encoding="utf-8"), parse_float=D)
FX_DATAS = sorted(FX)


def taxa(moeda, data_iso):
    if moeda == "USD":
        return D(1)
    k = [d for d in FX_DATAS if d <= data_iso][-1]   # data anterior mais proxima
    return FX[k][moeda]


# ---------------------------------------------------------------- (a) leitura
with open(os.path.join(DADOS, "transactions_raw.csv"), encoding="utf-8-sig", newline="") as fh:
    linhas = list(csv.DictReader(fh))

anomalias = {}
validas = []
for L in linhas:
    L = {k: (v or "").strip() for k, v in L.items()}
    tid = L["tx_id"]
    ok = all(L[k] for k in OBRIG)
    if L["status"] in ("REFUNDED", "CHARGEBACK") and not L["ref_tx"]:
        ok = False
    ok = ok and L["currency"] in MOEDAS and L["plan"] in PLANOS and L["status"] in STATUS and L["source"] in FONTES
    if ok:
        try:
            ts = parse_ts(L["source"], L["timestamp"])
            amt = parse_amount(L["amount"], L["source"])
        except ValueError:
            ok = False
    if not ok:
        anomalias[tid] = "STRUCTURAL_ERROR"
        continue
    validas.append(dict(tx=tid, ts=ts, cli=L["client"], rep=L["rep_id"], amt=amt, mo=L["currency"],
                        plano=L["plan"], st=L["status"], ref=L["ref_tx"] or None, fonte=L["source"]))

# ---------------------------------------------------------------- (b) periodo
no_periodo = []
for r in validas:
    if INI <= r["ts"] < FIM:
        no_periodo.append(r)
    else:
        anomalias[r["tx"]] = "OUT_OF_PERIOD"

# ---------------------------------------------------------------- (c) duplicidade
no_periodo.sort(key=lambda r: (r["ts"], r["tx"]))
mantidas = []
for r in no_periodo:
    dup = any(k["cli"] == r["cli"] and k["amt"] == r["amt"] and k["mo"] == r["mo"] and k["st"] == r["st"]
              and abs((r["ts"] - k["ts"]).total_seconds()) <= 90 for k in mantidas)
    if dup:
        anomalias[r["tx"]] = "DUPLICATE_DROP"
    else:
        mantidas.append(r)

for r in mantidas:
    r["usd"] = r["amt"] * taxa(r["mo"], r["ts"].date().isoformat())

by_tx = {r["tx"]: r for r in mantidas}


def venda_cliente(cli):
    c = [r for r in mantidas if r["cli"] == cli and r["st"] == "PAID"]
    assert len(c) == 1, (cli, c)
    return c[0]["tx"]


# ---------------------------------------------------------------- excecoes (decisao por conversa, secao 5)
# Cada conversa foi lida em approvals_log.txt; a condicao e a alcada sao verificadas abaixo.
override = {}          # tx_id -> taxa
waived = set()         # tx_id de chargeback com multa isenta
bonus = {}             # rep_id -> USD
applied = []
rejected = []

# MSG-01: Diretor aprova 15% fixo (cliente Acme Corp -> venda mantida)
t = venda_cliente("Acme Corp")
override[t] = D("0.15")
applied.append({"msg_id": "MSG-01", "type": "RATE_OVERRIDE", "target": t, "value": Raw("0.15"),
                "justification": "Diretor (Vendas Globais) aprovou 15% fixo no deal Acme Corp."})

# MSG-02: VP aprova isencao da multa do chargeback TX-2007
assert "TX-2007" in by_tx and by_tx["TX-2007"]["st"] == "CHARGEBACK"
waived.add("TX-2007")
applied.append({"msg_id": "MSG-02", "type": "WAIVE_CHARGEBACK_FINE", "target": "TX-2007", "value": None,
                "justification": "VP Revenue aprovou isencao da multa do chargeback TX-2007 apos confirmacao financeira."})

# MSG-03: Diretor aprova bonus de 500 se Rio Verde fechar no plano Anual (condicao verificada)
cond3 = [r for r in mantidas if r["cli"] == "Rio Verde" and r["st"] == "PAID" and r["plano"] == "Anual"]
assert cond3, "condicao MSG-03 nao cumprida"
bonus["R03"] = bonus.get("R03", D(0)) + D(500)
applied.append({"msg_id": "MSG-03", "type": "FIXED_BONUS", "target": "R03", "value": Raw("500.00"),
                "justification": "Diretor aprovou bonus de US$ 500 ao vendedor; condicao cumprida (Rio Verde PAID no plano Anual)."})

# MSG-04: VP aprova bonus de 400 se Solaris fechar no plano Anual (condicao verificada: plano Mensal)
cond4 = [r for r in mantidas if r["cli"] == "Solaris Inc" and r["st"] == "PAID" and r["plano"] == "Anual"]
assert not cond4
rejected.append({"msg_id": "MSG-04", "reason": "CONDITION_NOT_MET"})

# MSG-05: so Sales Coordinator aprovou (sem alcada)
rejected.append({"msg_id": "MSG-05", "reason": "NO_AUTHORITY"})

# MSG-06: sem resposta
rejected.append({"msg_id": "MSG-06", "reason": "NO_RESPONSE"})

# MSG-07: Diretor nega
rejected.append({"msg_id": "MSG-07", "reason": "DENIED"})

# MSG-08: Coordinator encaminhou; VP aprova 10% fixo (Mistral SARL -> venda mantida)
t = venda_cliente("Mistral SARL")
override[t] = D("0.10")
applied.append({"msg_id": "MSG-08", "type": "RATE_OVERRIDE", "target": t, "value": Raw("0.10"),
                "justification": "VP Revenue aprovou 10% fixo no contrato Mistral SARL, apos encaminhamento do coordenador."})

# MSG-09: Gerente de Vendas aprova bonus (cargo sem VP/Director)
rejected.append({"msg_id": "MSG-09", "reason": "NO_AUTHORITY"})

# MSG-10: Diretor aprovou e depois revogou; a ultima resposta de Diretor nega
rejected.append({"msg_id": "MSG-10", "reason": "DENIED"})

# MSG-11 e lembrete (sem pedido de excecao): fora das listas.

# MSG-12: VP nega isencao de multa do chargeback TX-4002
rejected.append({"msg_id": "MSG-12", "reason": "DENIED"})

applied.sort(key=lambda e: e["msg_id"])
rejected.sort(key=lambda e: e["msg_id"])

# ---------------------------------------------------------------- comissao por vendedor
reps = sorted({r["rep"] for r in mantidas})
summary = []
for rep in reps:
    ev = sorted([r for r in mantidas if r["rep"] == rep and r["st"] != "PENDING"],
                key=lambda r: (r["ts"], r["tx"]))
    cum = D(0)
    comm, tier = {}, {}
    penalties = D(0)
    estornado = D(0)
    for e in ev:
        if e["st"] == "PAID":
            v = e["usd"]
            tt = F(cum + v) - F(cum)
            cum += v
            c = override[e["tx"]] * v if e["tx"] in override else tt * PLANOS[e["plano"]]
            comm[e["tx"]] = c
            tier[e["tx"]] = tt
        else:
            s = by_tx[e["ref"]]
            assert s["rep"] == rep and s["st"] == "PAID" and s["tx"] in comm, e
            cum -= s["usd"]
            estornado += s["usd"]
            penalties += comm[s["tx"]]
            if e["st"] == "CHARGEBACK" and e["tx"] not in waived:
                penalties += MULTA_CB
    vendas = [r for r in mantidas if r["rep"] == rep and r["st"] == "PAID"]
    estornos_mantidos = [r for r in mantidas if r["rep"] == rep and r["st"] in ("REFUNDED", "CHARGEBACK")]
    gross = sum((r["usd"] for r in vendas), D(0))
    net = gross - sum((by_tx[r["ref"]]["usd"] for r in estornos_mantidos), D(0))
    base = sum(tier.values(), D(0))
    bon = sum((comm[t] - tier[t] for t in comm), D(0)) + bonus.get(rep, D(0))
    total = base + bon - penalties
    summary.append({
        "rep_id": rep,
        "gross_sales_usd": gross, "net_eligible_sales_usd": net,
        "base_commission_usd": base, "bonuses_and_overrides_usd": bon,
        "penalties_usd": penalties,
        "final_payout_usd": max(D(0), total), "debt_carryover_usd": max(D(0), -total),
        "_total": total,
    })

summary.sort(key=lambda s: (-s["final_payout_usd"], s["rep_id"]))

anom_list = [{"tx_id": k, "code": v} for k, v in sorted(anomalias.items())]

saida = {
    "summary_by_rep": [
        {k: (Raw(format(q(v), ".2f")) if not isinstance(v, str) else v) for k, v in s.items() if k != "_total"}
        for s in summary
    ],
    "applied_exceptions": applied,
    "rejected_exceptions": rejected,
    "audit_anomalies": anom_list,
}
for e in saida["summary_by_rep"]:
    for k in list(e):
        if k != "rep_id":
            e[k] = Raw(str(e[k]))

with open(os.path.join(BASE, "resultado.json"), "w", encoding="utf-8") as fh:
    fh.write(to_json(saida) + "\n")

# ---------------------------------------------------------------- conferencia (impressa)
print("MANTIDAS:", len(mantidas), "ANOMALIAS:", anom_list)
for r in mantidas:
    print(r["tx"], r["rep"], r["st"], r["plano"], r["ts"].isoformat(), r["mo"], r["amt"], r["usd"].quantize(CENT))
print()
for s in summary:
    print(s["rep_id"], {k: str(q(v)) if isinstance(v, D) else v for k, v in s.items() if k != "rep_id"})
