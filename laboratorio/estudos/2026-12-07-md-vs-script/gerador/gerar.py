"""Gera dados/ do experimento md vs script. Deterministico (semente fixa)."""
import csv, json, random, sys
from datetime import date, timedelta
from pathlib import Path

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)

# Armadilhas comentadas; o gabarito sai da implementacao de referencia, nao daqui.
ROWS = [
 # tx_id, source, timestamp, client, rep, amount, cur, plan, status, ref
 ("TX-1001","iso","2026-03-02T13:05:00Z","Acme Corp","R01","4200.00","USD","Anual","PAID",""),       # override 15% (MSG-01)
 ("TX-1002","gw_us","03/03/2026 10:15:00","Borealis Inc","R01","3800.00","USD","Mensal","PAID",""),
 ("TX-1003","gw_br","04/03/2026 09:40:00","Cobalto Ltda","R01","21.000,00","BRL","Mensal","PAID",""),
 ("TX-1004","iso","2026-03-07T16:20:00+01:00","Dresden GmbH","R01","5600.00","EUR","Enterprise","PAID",""),  # sabado -> sexta 06
 ("TX-1005","gw_us","03/09/2026 11:00:00","Evergreen LLC","R01","9000.00","USD","Anual","PAID",""),  # pos horario de verao
 ("TX-1006","iso","2026-03-12T10:00:00Z","Borealis Inc","R01","3800.00","USD","Mensal","REFUNDED","TX-1002"),
 ("TX-1007","gw_br","17/03/2026 14:30:00","Fjord Tecnologia","R01","30.000,00","BRL","Anual","PAID",""),  # feriado 17 -> 16
 ("TX-1008","iso","2026-03-22T09:00:00Z","Gamma Plc","R01","8000.00","GBP","Enterprise","PAID",""),  # domingo, sexta 20 feriado -> 19
 ("TX-1009","iso","2026-03-25T12:00:00Z","Helix SA","R01","2500.00","EUR","Mensal","PENDING",""),
 ("TX-1010","iso","2026-03-13T15:00:00Z","Omega Saude","R01","1200.00","USD","Mensal","PAID",""),
 ("TX-2001","gw_br","28/02/2026 23:30:00","Ipanema Foods","R02","15.000,00","BRL","Anual","PAID",""),  # vira 01/03 UTC, domingo -> 27/02
 ("TX-2002","gw_br","01/03/2026 10:00:00","Jacare Tech","R02","8.000,00","BRL","Mensal","PAID",""),
 ("TX-2003","gw_br","01/03/2026 10:01:10","Jacare Tech","R02","8.000,00","BRL","Mensal","PAID",""),  # dup 70s
 ("TX-2004","gw_br","01/03/2026 10:03:00","Jacare Tech","R02","8.000,00","BRL","Mensal","PAID",""),  # 180s da mantida -> fica
 ("TX-2005","iso","2026-03-10T14:00:00-03:00","Kappa Log","R02","12000.00","USD","Enterprise","PAID",""),
 ("TX-2006","iso","2026-03-11T08:00:00Z","Lumen Edu","R02","6000.00","USD","Anual","PAID",""),
 ("TX-2007","iso","2026-03-20T15:00:00Z","Kappa Log","R02","12000.00","USD","Enterprise","CHARGEBACK","TX-2005"),  # multa isenta (MSG-02)
 ("TX-2008","gw_us","03/26/2026 09:00:00","Mistral SARL","R02","7000.00","EUR","Mensal","PAID",""),  # override 10% (MSG-08)
 ("TX-2009","gw_us","03/31/2026 21:30:00","Nimbus Co","R02","4000.00","USD","Anual","PAID",""),  # vira abril UTC
 ("TX-2010","gw_us","03/16/2026 14:00:00","Xenon Labs","R02","2200.00","GBP","Anual","PAID",""),
 ("TX-2011","gw_br","30/03/2026 16:00:00","Yuca Pagamentos","R02","9.900,00","BRL","Mensal","PAID",""),
 ("TX-3001","iso","2026-03-04T11:00:00Z","Orion Bank","R03","9500.00","USD","Mensal","PAID",""),
 ("TX-3002","iso","2026-03-04T11:01:00Z","Orion Bank","R03","9500.00","USD","Mensal","PAID",""),  # dup 60s
 ("TX-3003","gw_us","03/08/2026 19:30:00","Pampa Agro","R03","3000.00","EUR","Mensal","PAID",""),  # EDT: domingo 23:30Z -> taxa 06
 ("TX-3004","gw_br","15/03/2026 12:00:00","Quasar Midia","R03","40.000,00","BRL","Anual","PAID",""),
 ("TX-3005","iso","2026-03-19T10:00:00Z","Rio Verde","R03","4500.00","USD","Anual","PAID",""),  # condicao cumprida (MSG-03)
 ("TX-3006","iso","2026-03-23T10:00:00Z","Solaris Inc","R03","6000.00","USD","Mensal","PAID",""),  # condicao nao cumprida (MSG-04)
 ("TX-3007","iso","2026-03-24T10:00:00Z","Tundra Ltd","R03","3000.00","GBP","Enterprise","PAID",""),
 ("TX-3008","iso","2026-03-24T12:00:00Z","Tundra Ltd","","1500.00","GBP","Mensal","PAID",""),  # sem rep
 ("TX-3009","iso","2026-03-25T12:00:00Z","Umami KK","R03","200000","JPY","Mensal","PAID",""),  # moeda invalida
 ("TX-3010","iso","2026-03-28T10:00:00+09:00","Zen KK","R03","5000.00","USD","Mensal","PAID",""),
 ("TX-3011","iso","2026-03-31T23:59:30Z","Alfa Beta","R03","1000.00","USD","Mensal","PAID",""),
 ("TX-3012","iso","2026-04-01T00:00:10+00:00","Alfa Beta","R03","1000.00","USD","Mensal","PAID",""),  # abril; nao e dup
 ("TX-4001","iso","2026-03-05T10:00:00Z","Umbra Studio","R04","800.00","USD","Mensal","PAID",""),
 ("TX-4002","iso","2026-03-27T10:00:00Z","Umbra Studio","R04","800.00","USD","Mensal","CHARGEBACK","TX-4001"),
 ("TX-4003","iso","2026-03-29T10:00:00Z","Vortex AI","R04","1500.00","USD","Mensal","PENDING",""),
 ("TX-4004","gw_us","02/27/2026 18:00:00","Wave Co","R04","2000.00","USD","Mensal","PAID",""),  # fevereiro
 ("TX-4005","gw_br","10/03/2026 11:00:00","Bravo Sul","R04","3.500,00","BRL","Anual","PAID",""),
]
random.Random(7).shuffle(ROWS)  # ordem do arquivo nao e cronologica
with open(out / "transactions_raw.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow("tx_id,source,timestamp,client,rep_id,amount,currency,plan,status,ref_tx".split(","))
    w.writerows(ROWS)

rng = random.Random(42)
rate = {"BRL": 0.1950, "EUR": 1.0800, "GBP": 1.2700}
fx, d = {}, date(2026, 2, 23)
HOLIDAYS = {date(2026, 3, 17), date(2026, 3, 20)}
while d <= date(2026, 4, 3):
    for k in rate: rate[k] = round(rate[k] * (1 + rng.uniform(-0.012, 0.012)), 4)
    if d.weekday() < 5 and d not in HOLIDAYS:
        fx[d.isoformat()] = dict(rate)
    d += timedelta(days=1)
(out / "fx_rates.json").write_text(json.dumps(fx, indent=1))

(out / "approvals_log.txt").write_text("""\
[MSG-01] 2026-03-03 09:10 | De: Rafael Souza (Account Executive, R01)
Pessoal, a Acme Corp fechou o anual. Peço comissão fixa de 15% nesse deal, foi uma negociação longa.
  > 2026-03-03 11:42 | Marina Costa (Director, Vendas Globais): Aprovado. 15% fixo para o deal da Acme Corp.

[MSG-02] 2026-03-21 08:30 | De: Juliana Prado (Account Executive, R02)
O chargeback TX-2007 da Kappa Log foi erro do banco do cliente, não nosso. Dá para isentar a multa?
  > 2026-03-21 10:05 | Paulo Mendes (VP Revenue): Confirmei com o financeiro. Pode isentar a multa do chargeback TX-2007.

[MSG-03] 2026-03-14 16:00 | De: Tiago Ramos (Account Executive, R03)
Estou negociando com a Rio Verde. Se fechar, consigo um bônus?
  > 2026-03-14 17:20 | Marina Costa (Director, Vendas Globais): Aprovo bônus extra de US$ 500 para o Tiago se a Rio Verde fechar no plano Anual.

[MSG-04] 2026-03-18 10:00 | De: Tiago Ramos (Account Executive, R03)
E a Solaris? Ela está quase.
  > 2026-03-18 12:30 | Paulo Mendes (VP Revenue): Aprovo bônus de US$ 400 para o Tiago se a Solaris Inc fechar no plano Anual.

[MSG-05] 2026-03-06 14:00 | De: Caio Nunes (Account Executive, R04)
A Umbra Studio pediu desconto e eu cedi. Posso ficar com 20% fixo de comissão nessa venda?
  > 2026-03-06 15:10 | Bruno Lima (Sales Coordinator): Fechado, pode considerar 20% na Umbra.

[MSG-06] 2026-03-27 18:45 | De: Rafael Souza (Account Executive, R01)
Bati meta de volume no mês. Gostaria de pedir um bônus de US$ 300 pelo volume.

[MSG-07] 2026-03-12 09:00 | De: Juliana Prado (Account Executive, R02)
Peço 12% fixo na venda da Lumen Edu, o ciclo foi muito curto.
  > 2026-03-12 13:15 | Marina Costa (Director, Vendas Globais): Não aprovo. Segue a régua normal.

[MSG-08] 2026-03-26 11:00 | De: Juliana Prado (Account Executive, R02)
Mistral SARL fechou hoje. Peço comissão fixa de 10% nesse contrato.
  > 2026-03-26 11:20 | Bruno Lima (Sales Coordinator): Por mim ok, vou levar ao Paulo.
  > 2026-03-26 16:40 | Paulo Mendes (VP Revenue): Aprovado 10% fixo para a Mistral SARL.

[MSG-09] 2026-03-24 15:00 | De: Tiago Ramos (Account Executive, R03)
A Tundra foi Enterprise. Peço um bônus de US$ 250 por ter trazido o primeiro cliente do Reino Unido.
  > 2026-03-24 16:30 | Carla Dias (Gerente de Vendas): Aprovado, Tiago. Merecido.

[MSG-10] 2026-03-22 10:00 | De: Rafael Souza (Account Executive, R01)
Peço 14% fixo na Gamma Plc, o contrato tem cláusula de expansão.
  > 2026-03-23 09:00 | Marina Costa (Director, Vendas Globais): Aprovado.
  > 2026-03-25 17:30 | Marina Costa (Director, Vendas Globais): Revogo a aprovação anterior da Gamma Plc, o contrato foi alterado e a cláusula saiu.

[MSG-11] 2026-03-27 08:00 | De: Paulo Mendes (VP Revenue)
Lembrete: o fechamento de comissões de março sai na sexta às 18h. Aprovado o calendário com o financeiro.

[MSG-12] 2026-03-28 09:30 | De: Caio Nunes (Account Executive, R04)
O chargeback TX-4002 da Umbra me deixou negativo. Dá para isentar a multa?
  > 2026-03-28 14:00 | Paulo Mendes (VP Revenue): Negado. Chargeback por fraude não tem isenção.
""")
print("ok", len(ROWS), "linhas,", len(fx), "datas de cambio")
