"""Registro de decisões de revisão de recortes e cálculo das métricas.

Uso:
  python3 ~/.claude/recortes/metricas.py registrar '<json>'   valida e acrescenta um evento
  python3 ~/.claude/recortes/metricas.py [--desde AAAA-MM-DD] [--projeto nome]   mostra as métricas

Eventos (uma linha JSON cada, em decisoes.jsonl ao lado deste arquivo):
  decisao: {"tipo":"decisao","projeto","recorte","rodada","decisao":"aprovar|devolver|victor","motivo",
            "head","criterios":{"pass","fail","manual","nao_verificado"},
            "achados":{"critico","alto","medio","baixo"},"achados_falsos","entrega_formato_ok",
            "tokens_revisao","minutos_revisao"}
  escape:  {"tipo":"escape","projeto","recorte","origem":"victor|ci|hom|cliente|outro","descricao"}
"data" é preenchida automaticamente quando ausente.
"""
import datetime
import json
import pathlib
import sys

LOG = pathlib.Path(__file__).with_name("decisoes.jsonl")
DECISOES = {"aprovar", "devolver", "victor"}
ORIGENS = {"victor", "ci", "hom", "cliente", "outro"}
CRITERIOS = ("pass", "fail", "manual", "nao_verificado")
SEVERIDADES = ("critico", "alto", "medio", "baixo")


def validar(ev):
    erros = []
    tipo = ev.get("tipo")
    for campo in ("projeto", "recorte"):
        if not isinstance(ev.get(campo), str) or not ev.get(campo):
            erros.append(f"{campo} deve ser texto não vazio")
    if tipo == "decisao":
        if not isinstance(ev.get("rodada"), int) or ev["rodada"] < 1:
            erros.append("rodada deve ser inteiro >= 1")
        if ev.get("decisao") not in DECISOES:
            erros.append(f"decisao deve ser uma de {sorted(DECISOES)}")
        for grupo, chaves in (("criterios", CRITERIOS), ("achados", SEVERIDADES)):
            g = ev.get(grupo)
            if not isinstance(g, dict) or any(not isinstance(g.get(k, 0), int) for k in chaves) or set(g) - set(chaves):
                erros.append(f"{grupo} deve ser objeto com inteiros nas chaves {list(chaves)}")
        if not isinstance(ev.get("achados_falsos", 0), int):
            erros.append("achados_falsos deve ser inteiro")
        if not isinstance(ev.get("entrega_formato_ok"), bool):
            erros.append("entrega_formato_ok deve ser booleano")
        for campo in ("tokens_revisao", "minutos_revisao"):
            if ev.get(campo) is not None and not isinstance(ev[campo], (int, float)):
                erros.append(f"{campo} deve ser número ou null")
    elif tipo == "escape":
        if ev.get("origem") not in ORIGENS:
            erros.append(f"origem deve ser uma de {sorted(ORIGENS)}")
        if not isinstance(ev.get("descricao"), str) or not ev.get("descricao"):
            erros.append("descricao deve ser texto não vazio")
    else:
        erros.append("tipo deve ser 'decisao' ou 'escape'")
    return erros


def registrar(texto, log=LOG):
    ev = json.loads(texto)
    erros = validar(ev)
    if erros:
        raise SystemExit("evento recusado: " + "; ".join(erros))
    ev.setdefault("data", datetime.datetime.now().astimezone().isoformat(timespec="seconds"))
    with open(log, "a", encoding="utf-8") as f:
        f.write(json.dumps(ev, ensure_ascii=False) + "\n")
    return ev


def pct(a, b):
    return f"{100 * a / b:.0f}% ({a}/{b})" if b else "sem dados"


def media(xs):
    return f"{sum(xs) / len(xs):.1f}" if xs else "sem dados"


def calcular(eventos):
    dec = [e for e in eventos if e["tipo"] == "decisao"]
    esc = [e for e in eventos if e["tipo"] == "escape"]
    chave = lambda e: (e["projeto"], e["recorte"])
    recortes = {chave(e) for e in dec}
    r1 = [e for e in dec if e["rodada"] == 1]
    aprovados = {chave(e) for e in dec if e["decisao"] == "aprovar"}
    rodadas_aprov = [max(e["rodada"] for e in dec if chave(e) == k) for k in aprovados]
    victor = {chave(e) for e in dec if e["decisao"] == "victor"}
    bloq = sum(e["achados"].get("critico", 0) + e["achados"].get("alto", 0) for e in dec)
    falsos = sum(e.get("achados_falsos", 0) for e in dec)
    crit = {k: sum(e["criterios"].get(k, 0) for e in dec) for k in CRITERIOS}
    return {
        "Recortes revisados": str(len(recortes)),
        "Defeitos escapados por recorte aprovado": pct(len(esc), len(aprovados)),
        "Devolvidos na 1a revisão": pct(sum(e["decisao"] == "devolver" for e in r1), len(r1)),
        "Precisão do revisor (alto/crítico confirmados)": pct(bloq - falsos, bloq),
        "Rodadas até aprovar (média)": media(rodadas_aprov),
        "Levados ao Victor": pct(len(victor), len(recortes)),
        "Entrega no formato de primeira": pct(sum(e["entrega_formato_ok"] for e in r1), len(r1)),
        "Critérios manual ou não verificado": pct(crit["manual"] + crit["nao_verificado"], sum(crit.values())),
        "Tokens por revisão (média)": media([e["tokens_revisao"] for e in dec if e.get("tokens_revisao") is not None]),
        "Minutos por revisão (média)": media([e["minutos_revisao"] for e in dec if e.get("minutos_revisao") is not None]),
    }


def ler(log=LOG, desde=None, projeto=None):
    if not log.exists():
        return []
    evs = [json.loads(l) for l in open(log, encoding="utf-8") if l.strip()]
    return [e for e in evs if (not desde or e.get("data", "") >= desde) and (not projeto or e.get("projeto") == projeto)]


def _autoteste():
    import tempfile
    log = pathlib.Path(tempfile.mkdtemp()) / "t.jsonl"
    base = {"tipo": "decisao", "projeto": "p", "head": "x", "motivo": "m", "achados_falsos": 0,
            "entrega_formato_ok": True, "tokens_revisao": 100, "minutos_revisao": 2}
    ok = {"pass": 3, "fail": 0, "manual": 0, "nao_verificado": 0}
    registrar(json.dumps(dict(base, recorte="a", rodada=1, decisao="devolver", criterios=dict(ok, fail=1),
                              achados={"critico": 0, "alto": 2, "medio": 0, "baixo": 0}, achados_falsos=1)), log)
    registrar(json.dumps(dict(base, recorte="a", rodada=2, decisao="aprovar", criterios=ok,
                              achados={"critico": 0, "alto": 0, "medio": 0, "baixo": 1})), log)
    registrar(json.dumps(dict(base, recorte="b", rodada=1, decisao="victor", entrega_formato_ok=False,
                              criterios=dict(ok, manual=1), achados={"critico": 0, "alto": 0, "medio": 0, "baixo": 0})), log)
    registrar(json.dumps({"tipo": "escape", "projeto": "p", "recorte": "a", "origem": "hom", "descricao": "d"}), log)
    m = calcular(ler(log))
    assert m["Recortes revisados"] == "2"
    assert m["Defeitos escapados por recorte aprovado"] == "100% (1/1)"
    assert m["Devolvidos na 1a revisão"] == "50% (1/2)"
    assert m["Precisão do revisor (alto/crítico confirmados)"] == "50% (1/2)"
    assert m["Rodadas até aprovar (média)"] == "2.0"
    assert m["Levados ao Victor"] == "50% (1/2)"
    assert m["Entrega no formato de primeira"] == "50% (1/2)"
    try:
        registrar(json.dumps({"tipo": "decisao", "projeto": "p", "recorte": "c", "rodada": 1, "decisao": "ok"}), log)
        raise AssertionError("evento inválido foi aceito")
    except SystemExit:
        pass


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["--autoteste"]:
        _autoteste()
        print("autoteste ok")
    elif args[:1] == ["registrar"] and len(args) == 2:
        print("registrado:", json.dumps(registrar(args[1]), ensure_ascii=False))
    else:
        opts = dict(zip(args[::2], args[1::2]))
        for nome, valor in calcular(ler(desde=opts.get("--desde"), projeto=opts.get("--projeto"))).items():
            print(f"{nome}: {valor}")
