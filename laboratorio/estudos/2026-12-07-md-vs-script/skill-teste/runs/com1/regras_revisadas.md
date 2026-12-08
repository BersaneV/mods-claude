# Fechamento de comissões multi-moeda (regras para o agente)

Pontos marcados com `<decisão do Victor: ...>` não são decididos. Não calcule o que depende deles; registre conforme a seção 6.

## 1. Entradas

1. `transactions_raw.csv`, colunas: ID, data_hora, cliente, ID_vendedor, valor_bruto, moeda, plano, status.
   - moeda: USD, BRL, EUR ou GBP.
   - plano: Mensal, Anual ou Enterprise.
   - status: PAID, REFUNDED, CHARGEBACK ou PENDING.
   - data_hora: ISO-8601 com deslocamento, por exemplo `2026-11-02T10:00:00-03:00`. Formatos MM/DD/YYYY e DD/MM/YYYY: `<decisão do Victor: qual formato e qual fuso cada origem usa>`.
   - Pode haver linhas duplicadas por erro de rede.
2. `fx_rates.json`: cotações diárias, sem sábados, domingos e dois feriados. Sentido da cotação: `<decisão do Victor: o valor indica USD por 1 unidade da moeda ou unidades da moeda por 1 USD?>`.
3. `approvals_log.txt`: mensagens em texto livre com aprovações de exceções.
4. Mês-alvo: AAAA-MM, informado explicitamente na execução. Se não for informado, marque `<mês_alvo_ausente>` e não calcule nada; não deduza o mês a partir dos dados.

## 2. Ordem de processamento

1. Converta data_hora para UTC. Se data_hora não estiver em ISO-8601 com deslocamento, marque `<data_ambigua>` e não calcule a linha.
2. Se a data UTC da linha estiver fora do mês-alvo (de 00:00:00 UTC do dia 1 a 23:59:59 UTC do último dia), marque OUT_OF_PERIOD e não calcule a linha.
3. Deduplique as linhas restantes. Ordene por data UTC crescente e, em empate, por ID crescente. Uma linha é DUPLICATE_DROP quando já existe uma linha mantida com o mesmo cliente, o mesmo valor_bruto e a mesma moeda, e a diferença entre as duas datas UTC é de no máximo 90 segundos. Compare sempre com a linha mantida, nunca com a linha descartada anterior.
   - `<decisão do Victor: a deduplicação vale entre linhas de qualquer status ou só entre linhas de mesmo status?>` Até decidir, grupos de duplicatas com status diferentes recebem `<decisão_pendente>` e não são calculados.
4. Classifique por status:
   - PAID: entra no cálculo da seção 3.
   - PENDING: ignorada. Não entra em nenhum total nem em audit_anomalies.
   - REFUNDED e CHARGEBACK: entram no cálculo da seção 3.
   - Outro valor: marque `<status_desconhecido>` e não calcule a linha.
5. Converta valor_bruto para USD:
   - USD: taxa 1.
   - BRL, EUR, GBP: use a cotação da data UTC da linha. Se essa data não tiver cotação, use a cotação do dia anterior mais recente que tenha cotação para a mesma moeda. Se não houver, marque `<cotacao_ausente>`.
   - Qualquer outra moeda: marque `<moeda_desconhecida>`.
   - Não arredonde nesta etapa. Uma linha não calculada (por qualquer código desta seção) não entra em nenhum total, inclusive gross_sales_usd.
6. Processe cada vendedor separadamente, com as linhas em ordem cronológica (mesmo critério do passo 3).

## 3. Cálculo por vendedor

Para cada vendedor, comece com A = 0. A é a receita líquida acumulada no mês, em USD.

Venda PAID de valor S (USD):
- a. Faixa marginal: seja A0 = max(A, 0). Some as partes do intervalo [A0, A0 + S] em cada faixa:
  - parte até 10.000: 5%;
  - parte acima de 10.000 até 25.000: 8%;
  - parte acima de 25.000: 12%.
  A soma é a comissao_base da venda.
- b. Bônus de plano, pelo plano da própria linha: Mensal 1,0; Anual 1,2; Enterprise 1,5. comissao_venda = comissao_base × multiplicador. bonus_venda = comissao_venda − comissao_base.
- c. Depois, A = A + S.

REFUNDED de valor S: A = A − S. O texto não diz se a comissão da venda original é revertida nem como a venda original é identificada. `<decisão do Victor: a comissão da venda original é revertida? Se sim, por qual chave a venda original é localizada?>` Até decidir, nenhuma comissão é revertida e a linha recebe `<decisão_pendente>` em audit_anomalies.

CHARGEBACK de valor S: A = A − S. Multa de 150 USD: `<decisão do Victor: a multa é de 150 USD por linha CHARGEBACK ou uma única vez por vendedor?>` Até decidir, a multa não é aplicada e a linha recebe `<decisão_pendente>` em audit_anomalies.

Saldo final de cada vendedor, depois de processar todas as linhas:
- base_commission = soma das comissao_base das vendas PAID.
- bonus = soma dos bonus_venda, mais o efeito das exceções aplicadas (seção 4).
- penalties = soma das multas de chargeback não isentas.
- saldo = base_commission + bonus − penalties.
- final_payout = max(saldo, 0).
- debt_carryover = max(−saldo, 0).

## 4. Exceções (approvals_log.txt)

Leia cada mensagem e identifique: quem aprova, o cargo escrito na mensagem, o ID citado, o tipo de exceção e a condição, se houver.

1. Alçada: só VP ou Director aprovam. Se a mensagem não escrever um cargo VP ou Director, a exceção vai para rejected_exceptions com motivo SEM_ALCADA.
2. Pedido sem resposta de aprovação: não é listado em lugar nenhum.
3. ID citado que não seja uma linha PAID ou CHARGEBACK calculada no mês: rejected_exceptions com motivo ID_NAO_ENCONTRADO.
4. Comissão fixa de 15% para uma venda PAID: `<decisão do Victor: a comissão fixa de 15% incide sobre qual valor (S em USD, ou outro)? Substitui a faixa marginal e o bônus de plano, ou soma a eles? A venda conta na receita acumulada A?>` Até decidir, rejected_exceptions com motivo `<decisão_pendente>`.
5. Isenção de multa de chargeback: remove a multa daquela linha CHARGEBACK. Se a multa ainda não tiver regra decidida (seção 3), a isenção também recebe `<decisão_pendente>`.
6. Aprovação condicional: `<decisão do Victor: como verificar a condição escrita na mensagem?>` Até decidir, rejected_exceptions com motivo `<decisão_pendente>`.

## 5. Saída

JSON com quatro chaves: summary_by_rep, applied_exceptions, rejected_exceptions, audit_anomalies.

- summary_by_rep: uma entrada por vendedor com pelo menos uma linha calculada no mês, em ordem crescente de ID_vendedor. Campos, em USD:
  - gross_sales_usd: soma de S das vendas PAID mantidas, antes de reembolsos e chargebacks.
  - net_eligible_sales_usd: A final do mês.
  - base_commission_usd: base_commission.
  - bonuses_and_overrides_usd: bonus.
  - penalties_usd: penalties.
  - final_payout_usd: final_payout.
  - debt_carryover_usd: debt_carryover.
  - `<decisão do Victor: vendedor sem nenhuma linha calculada aparece com zeros ou fica de fora?>`
- Todos os valores em USD têm 2 casas decimais, arredondadas só nesta saída. `<decisão do Victor: arredondamento half-up ou half-even? Recomendação: half-up.>`
- applied_exceptions: lista de objetos com tipo (FIXED_RATE ou PENALTY_WAIVER), id (ID da venda ou do chargeback), aprovador e linha_log.
- rejected_exceptions: lista de objetos com linha_log (número da linha em approvals_log.txt, a partir de 1) e motivo (SEM_ALCADA, ID_NAO_ENCONTRADO ou `<decisão_pendente>`).
- audit_anomalies: lista de objetos com id, codigo e motivo. Códigos: OUT_OF_PERIOD, DUPLICATE_DROP, `<data_ambigua>`, `<status_desconhecido>`, `<moeda_desconhecida>`, `<cotacao_ausente>`, `<mês_alvo_ausente>`, `<decisão_pendente>`. O campo motivo é texto curto livre, sem valores fixos.

## 6. Regra do imprevisto

Se um dado não seguir o formato ou as regras descritas, não adivinhe. Marque o código indicado no texto ou, se não houver código, `<código_novo>`, registre o motivo em audit_anomalies e não aplique a linha afetada a nenhum total. Não ignore a linha em silêncio.
