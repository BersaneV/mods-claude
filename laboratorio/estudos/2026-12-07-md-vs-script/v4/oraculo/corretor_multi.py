"""Oraculo da pergunta 4: aceita qualquer uma das 8 variantes aceitaveis (gab_*.json).
Uso: python3 corretor_multi.py <pasta_da_execucao>. Nota = melhor variante (acertos/total)."""
import importlib.util, json, sys
from pathlib import Path

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location("corretor", HERE.parent.parent / "v3/oraculo/corretor.py")
corretor = importlib.util.module_from_spec(spec); spec.loader.exec_module(corretor)  # mesmos dados.sha256 da v3

best = None
for g in sorted(HERE.glob("gab_*.json")):
    corretor.G = json.loads(g.read_text())
    ok, total, fails = corretor.check(sys.argv[1])
    if best is None or ok / total > best[0] / best[1]:
        best = (ok, total, fails, g.stem[4:])
ok, total, fails, name = best
print(f"{ok}/{total} variante={name}")
for f in fails: print(" -", f)
