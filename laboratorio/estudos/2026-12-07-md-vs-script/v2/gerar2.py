"""Dados v2: base v1 + linhas MXN + taxa MXN. Deterministico."""
import csv, json, random, subprocess, sys
from pathlib import Path
out = Path(sys.argv[1]); here = Path(__file__).parent
subprocess.run([sys.executable, str(here.parent / "gerador/gerar.py"), str(out)], check=True)
NEW = [
 ("TX-1011","iso","2026-03-27T14:00:00Z","Monterrey Retail","R01","400000.00","MXN","Enterprise","PAID",""),  # R01 passa de 50k
 ("TX-3013","gw_us","03/14/2026 10:00:00","Cancun Hoteles","R03","60000.00","MXN","Mensal","PAID",""),      # sabado -> taxa 13
 ("TX-3014","gw_us","03/14/2026 10:01:00","Cancun Hoteles","R03","60000.00","MXN","Mensal","PAID",""),      # dup 60s
]
p = out / "transactions_raw.csv"
with open(p, "a", newline="") as f: csv.writer(f).writerows(NEW)
fx = json.loads((out / "fx_rates.json").read_text()); rng = random.Random(99); r = 0.0550
for d in sorted(fx):
    r = round(r * (1 + rng.uniform(-0.01, 0.01)), 5); fx[d]["MXN"] = r
(out / "fx_rates.json").write_text(json.dumps(fx, indent=1))
print("v2 ok")
