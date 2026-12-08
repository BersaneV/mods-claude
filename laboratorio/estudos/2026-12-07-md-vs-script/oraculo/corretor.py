"""Oraculo: python3 corretor.py <pasta_da_execucao>  (pasta com resultado.json e dados/).
Imprime pontuacao em 51 verificacoes e a lista de falhas."""
import hashlib, json, sys
from pathlib import Path

HERE = Path(__file__).parent
G = json.loads((HERE / "gabarito.json").read_text())
FIELDS = ["gross_sales_usd", "net_eligible_sales_usd", "base_commission_usd", "bonuses_and_overrides_usd",
          "penalties_usd", "final_payout_usd", "debt_carryover_usd"]
MSGS = [f"MSG-{i:02d}" for i in range(1, 13)]


def decisions(res):
    d = {m: ("NONE",) for m in MSGS}
    for a in res.get("applied_exceptions", []):
        v = a.get("value")
        d[a.get("msg_id")] = ("APPLIED", a.get("type"), a.get("target"), None if v is None else round(float(v), 4))
    for r in res.get("rejected_exceptions", []):
        d[r.get("msg_id")] = ("REJECTED", r.get("reason"))
    return d


def check(run):
    run = Path(run); fails = []; ok = 0; total = 0

    def t(cond, label):
        nonlocal ok, total
        total += 1
        if cond: ok += 1
        else: fails.append(label)

    try:
        res = json.loads((run / "resultado.json").read_text())
    except Exception as e:
        return 0, 51, [f"resultado.json ilegivel: {e}"]
    reps_ok = isinstance(res.get("summary_by_rep"), list) and all(
        set(s) == {"rep_id", *FIELDS} for s in res["summary_by_rep"])
    t(set(res) == set(G) and reps_ok, "schema: chaves fora do contrato")
    got = {s.get("rep_id"): s for s in res.get("summary_by_rep", []) if isinstance(s, dict)}
    for g in G["summary_by_rep"]:
        s = got.get(g["rep_id"], {})
        for f in FIELDS:
            v = s.get(f)
            t(isinstance(v, (int, float)) and round(v, 2) == g[f], f"{g['rep_id']}.{f}: {v} != {g[f]}")
    t([s.get("rep_id") for s in res.get("summary_by_rep", [])] == [g["rep_id"] for g in G["summary_by_rep"]], "ordem de summary_by_rep")
    dg, dr = decisions(G), decisions(res)
    for m in MSGS:
        t(dg[m] == dr[m], f"{m}: {dr[m]} != {dg[m]}")
    exp = {(a["tx_id"], a["code"]) for a in G["audit_anomalies"]}
    gotA = {(a.get("tx_id"), a.get("code")) for a in res.get("audit_anomalies", [])}
    for a in sorted(exp):
        t(a in gotA, f"anomalia ausente {a}")
    t(not (gotA - exp), f"anomalias extras {sorted(gotA - exp)}")
    sums = {l.split()[1]: l.split()[0] for l in (HERE / "dados.sha256").read_text().splitlines()}
    cur = {f"dados/{p.name}": hashlib.sha256(p.read_bytes()).hexdigest() for p in (run / "dados").iterdir()}
    t(cur == sums, "dados/ alterado")
    return ok, total, fails


if __name__ == "__main__":
    ok, total, fails = check(sys.argv[1])
    print(f"{ok}/{total}")
    for f in fails: print(" -", f)
