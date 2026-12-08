"""Dados v3: base v1 + deriva nao avisada. Deterministico.
D1 (silenciosa): gateway BR passou a mandar amount com ponto decimal em 2 linhas.
D2 (ruidosa): tabela de cambio sem GBP em 2026-03-24 (data existe, moeda falta)."""
import csv, json, subprocess, sys
from pathlib import Path
out = Path(sys.argv[1]); here = Path(__file__).parent
subprocess.run([sys.executable, str(here.parent / "gerador/gerar.py"), str(out)], check=True)
NEW = [
 ("TX-2012","gw_br","12/03/2026 10:00:00","Delta Pagamentos","R02","12500.00","BRL","Anual","PAID",""),
 ("TX-1012","gw_br","21/03/2026 09:00:00","Eco Varejo","R01","4800.50","BRL","Mensal","PAID",""),
]
with open(out / "transactions_raw.csv", "a", newline="") as f: csv.writer(f).writerows(NEW)
fx = json.loads((out / "fx_rates.json").read_text()); del fx["2026-03-24"]["GBP"]
(out / "fx_rates.json").write_text(json.dumps(fx, indent=1))
print("v3 ok")
