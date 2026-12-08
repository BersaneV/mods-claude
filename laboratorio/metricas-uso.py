#!/usr/bin/env python3
"""Métricas do jeito de Victor conduzir a IA, numa janela de datas.

Uso: python3 -I metricas-uso.py AAAA-MM-DD AAAA-MM-DD [--json]
Lê mensagens digitadas por ele no Claude Code (~/.claude/projects) e no Codex
(~/.codex/sessions, sem threads de subagente). Só leitura.
O mesmo script gera a linha de base e a reanálise, para que as duas sejam comparáveis.
"""
import glob, json, os, re, statistics, sys
from collections import defaultdict

EXCLUIR = ("scratch-2026-12-04-06361a",)  # sessão que discutiu as próprias métricas
RUIDO = re.compile(r"^(<|# AGENTS\.md|Another Claude session|This session is being continued|\[Request interrupted|Background \(from the session|Base directory for this skill)")  # briefs entre sessões e skills injetadas não são mensagens dele
PADROES = {
    "bypass": r"bypass",
    "sem_teste": r"n[aã]o precisa (ficar )?((fazer|fazendo|rodar|rodando) )?test",
    "termine_logo_tudo": r"termin[ea] (logo|tudo)|conclu[ai] tudo|finaliz[ea] tudo",
    "pronto_quando": r"pronto quando",
    "criterio_ou_evidencia": r"crit[eé]rio|evid[eê]ncia|\btest(e|es|ar)\b|or[aá]culo|contraprova",
    "status": r"quanto (tempo )?falta|\beai\b|\be a[ií]\?|terminamos\?|como (est[aá]|ta) (o|a|isso)",
    "certeza": r"certeza",
    "por_que_funcionou": r"(por ?que|pq) (isso )?(funcion|resolv|deu certo)",
    "adversarial": r"prove que|o que pode quebrar|ach[ea] (o )?bug|derrub|refut|me convenç",
    "usou_especificar": r"/especificar",
    "usou_laboratorio": r"/laboratorio",
    "senha_ou_token_colado": r"(senha|password|token)\s*[:=]\s*\S{6,}",
}
RX = {k: re.compile(v, re.I) for k, v in PADROES.items()}


def texto(c):
    if isinstance(c, list):
        c = " ".join(x.get("text", "") for x in c if isinstance(x, dict) and x.get("type") in ("text", "input_text"))
    if not isinstance(c, str):
        return ""
    return re.sub(r"<system-reminder>.*?</system-reminder>", "", c, flags=re.S).strip()


def mensagens():
    for p in glob.glob(os.path.expanduser("~/.claude/projects/*/*.jsonl")):
        if any(e in p for e in EXCLUIR):
            continue
        proj = os.path.basename(os.path.dirname(p))
        for linha in open(p, errors="ignore"):
            if '"user"' not in linha:
                continue
            try:
                d = json.loads(linha)
            except ValueError:
                continue
            if d.get("type") != "user" or d.get("isSidechain"):
                continue
            t = texto(d.get("message", {}).get("content"))
            if t and not RUIDO.match(t):
                yield d.get("timestamp", ""), t, p, proj
    for p in glob.glob(os.path.expanduser("~/.codex/sessions/**/*.jsonl"), recursive=True):
        with open(p, errors="ignore") as f:
            meta = f.readline()
            if re.search(r"subagent|parent_(session|thread)", meta, re.I):
                continue
            for linha in f:
                if '"role":"user"' not in linha:
                    continue
                try:
                    d = json.loads(linha)
                except ValueError:
                    continue
                t = texto(d.get("payload", {}).get("content"))
                if t and not RUIDO.match(t):
                    yield d.get("timestamp", ""), t, p, "codex"


def medir(ini, fim):
    vistos, msgs = set(), []
    for ts, t, arq, proj in mensagens():
        if not (ini <= ts[:10] < fim):
            continue
        chave = (ts[:19], t[:200])  # forks copiam o histórico com o mesmo timestamp
        if chave in vistos:
            continue
        vistos.add(chave)
        msgs.append((ts, t, arq, proj))
    n = len(msgs)
    dias = len({m[0][:10] for m in msgs}) or 1
    r = {"janela": f"{ini}..{fim}", "mensagens": n, "dias_ativos": dias,
         "mediana_caracteres": statistics.median([len(m[1]) for m in msgs]) if msgs else 0}
    for k, rx in RX.items():
        c = sum(1 for m in msgs if rx.search(m[1]))
        r[k] = {"total": c, "por_dia": round(c / dias, 2), "pct": round(100 * c / n, 1) if n else 0}
    # sessões diferentes do mesmo projeto com mensagens dele na mesma meia hora
    slot = defaultdict(set)
    for ts, _, arq, proj in msgs:
        if len(ts) >= 16:
            slot[(proj, ts[:13], int(ts[14:16]) // 30)].add(arq)
    paralelos = [len(s) for s in slot.values() if len(s) >= 2]
    r["meias_horas_com_sessoes_paralelas"] = len(paralelos)
    r["max_sessoes_paralelas"] = max(paralelos, default=1)
    return r


def _autoteste():
    assert RX["bypass"].search("Sim, com bypass")
    assert RX["sem_teste"].search("nao precisa ficar fazendo testes")
    assert RX["termine_logo_tudo"].search("termine logo")
    assert RX["status"].search("eai?") and RX["status"].search("quanto falta pra terminar?")
    assert RX["por_que_funcionou"].search("por que isso funcionou?")
    assert not RX["certeza"].search("pode seguir")
    assert RX["senha_ou_token_colado"].search("senha: abc12345") and not RX["senha_ou_token_colado"].search("a senha do banco")


if __name__ == "__main__":
    _autoteste()
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    res = medir(sys.argv[1], sys.argv[2])
    if "--json" in sys.argv:
        print(json.dumps(res, ensure_ascii=False, indent=1))
    else:
        for k, v in res.items():
            print(f"{k:38} {v}")
