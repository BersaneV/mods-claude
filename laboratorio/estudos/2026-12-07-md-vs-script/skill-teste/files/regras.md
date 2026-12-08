# Fechamento de comissões multi-moeda (regras para o agente)

Entradas:
1. transactions_raw.csv: ID da transação, data/hora (fusos mistos: ISO-8601, americano MM/DD/YYYY e brasileiro DD/MM/YYYY), cliente, ID do vendedor, valor bruto, moeda (USD, BRL, EUR, GBP), plano (Mensal, Anual, Enterprise), status (PAID, REFUNDED, CHARGEBACK, PENDING). Inclui duplicadas por erro de rede.
2. fx_rates.json: cotações diárias para USD, sem sábados, domingos e dois feriados.
3. approvals_log.txt: mensagens em linguagem natural com aprovações de exceções. Só VP ou Director têm alçada.

Regras:
1. Padronizar datas para UTC. Transações fora do mês-alvo após converter para UTC: descartar e listar como OUT_OF_PERIOD.
2. Duplicadas (mesmo cliente + mesmo valor + mesma moeda em intervalo menor ou igual a 90 segundos): só a primeira conta; as demais são DUPLICATE_DROP.
3. Converter para USD pela cotação da data da transação (UTC). Fim de semana ou feriado: cotação do último dia útil anterior.
4. Só PAID gera comissão. PENDING é ignorada.
5. Faixas marginais sobre a receita líquida acumulada no mês: até 10.000: 5%; de 10.000,01 a 25.000: 8% sobre o excedente; acima de 25.000: 12% sobre o excedente.
6. Bônus de plano: Anual 1.2x e Enterprise 1.5x sobre a comissão da venda, aplicado após definir a faixa marginal na ordem cronológica.
7. REFUNDED abate o valor da receita acumulada do vendedor antes ou na ordem cronológica do mês.
8. CHARGEBACK abate o valor e aplica multa fixa de 150 USD no saldo final; o saldo não fica negativo, trava em 0 e o excedente vira DEBT_CARRYOVER.
9. Aplicar exceções aprovadas no log (ex.: comissão fixa de 15% para um deal; isenção de multa de chargeback). Ignorar pedidos sem resposta, aprovações sem alçada e aprovações condicionais não cumpridas.

Saída: JSON com summary_by_rep (gross_sales_usd, net_eligible_sales_usd, base_commission_usd, bonuses_and_overrides_usd, penalties_usd, final_payout_usd, debt_carryover_usd, 2 casas), applied_exceptions, rejected_exceptions, audit_anomalies.
