# Entrega: regras de comissão sem dupla leitura (com1)

**Decisão sua:** D1 - Como ler datas `MM/DD/YYYY` e `DD/MM/YYYY` (ambas com barras, indistinguíveis quando o dia é 12 ou menor) e o fuso das datas sem deslocamento? Recomendo: exigir ISO-8601 com deslocamento na origem e rejeitar o resto como `<data_ambigua>`.
**Decisão sua:** D2 - Qual é o sentido da cotação? O `fx_rates.json` declara "USD por 1 unidade da moeda", mas a regra pede a sua decisão. Recomendo: aceitar a declaração do próprio arquivo, se você confirmar.
**Decisão sua:** D3 - A comissão da venda original é revertida no REFUNDED e por qual chave a venda é localizada? Recomendo: reverter, localizando pelo ID da venda, se o estorno trouxer o ID.
**Decisão sua:** D4 - A multa de 150 USD do CHARGEBACK é por linha ou uma vez por vendedor? Recomendo: por linha, que é a leitura literal de "multa fixa" por evento.
**Decisão sua:** D5 - A comissão fixa de 15% aprovada: incide sobre qual valor, substitui a faixa marginal e o bônus ou soma a eles, e a venda conta na receita acumulada? Recomendo: incidir sobre o valor em USD da venda, substituir faixa e bônus, e contar na receita acumulada.
**Decisão sua:** D6 - Qual é o mês-alvo de cada execução? Os dois leitores independentes inferiram 2026-11 a partir dos dados; a regra original não define a fonte. Recomendo: parâmetro explícito AAAA-MM.
**Decisão sua:** D7 - A deduplicação vale entre linhas de status diferentes? Recomendo: só entre linhas de mesmo status, para não descartar uma venda PAID por uma linha PENDING.
**Decisão sua:** D8 - Como verificar uma aprovação condicional, e o vendedor sem linha calculada no mês aparece no JSON com zeros? Recomendo: condição verificável por texto explícito (senão `<decisão_pendente>`), e aparecer com zeros.
**Decisão sua:** D9 - Arredondamento half-up ou half-even, e a dívida (debt_carryover) desconta o mês seguinte? Recomendo: half-up; a dívida não desconta o mês seguinte nesta regra, mas você precisa confirmar, porque o texto não diz.

## 1. Pontos de decisão

| # | Trecho original | Leituras possíveis | Status |
|---|---|---|---|
| A1 | "MM/DD/YYYY e DD/MM/YYYY" | MM/DD ou DD/MM para a mesma barra; fuso ausente | Aberto (D1). Texto revisado: sem deslocamento vira `<data_ambigua>`. |
| A2 | "antes ou na ordem cronológica do mês" (REFUNDED) | "antes" = fora da ordem; "na ordem" = no instante do evento | Fechado como cronológico: abate A no instante da linha. Sobre o vínculo com a venda, aberto (D3). |
| A2b | REFUNDED/CHARGEBACK como evento separado ou status da venda | evento separado (linha própria) ou atributo da venda | Fechado como linha separada, por ser assim que o arquivo traz os dados. |
| A3 | "REFUNDED abate o valor da receita" | reverter também a comissão já calculada, ou só abater a receita | Aberto (D3). Texto revisado: sem reversão, marcado em audit_anomalies. |
| A3b | "CHARGEBACK abate o valor e aplica multa" | multa por linha ou por vendedor | Aberto (D4). |
| A4 | "comissão fixa de 15%" (override) | incide sobre qual valor; substitui ou soma faixa e bônus; conta na receita | Aberto (D5). |
| A4b | "Bônus: Anual 1.2x" | multiplicador do total, ou bônus adicional de 1,2x | Fechado como multiplicador da comissão_base (total = base x 1,2). Confirmar. |
| A4c | "8% sobre o excedente" | só a parte da faixa, ou o excedente total acima de 10.000 | Fechado como faixa marginal, conforme o cabeçalho do texto. Confirmar. |
| A5 | "cotação da data (UTC)" | sentido da cotação; arredondamento por transação ou só no fim | Sentido aberto (D2). Arredondamento: só na saída, modo aberto (D9). |
| A6 | Campos de saída (gross, net, base, bonuses, penalties) | definição não existe no original | Fechado na seção 5 do texto revisado. |
| A7 | (não previsto) | dado fora do formato | Fechado pela regra do imprevisto (seção 6). |
| A8 | "Mês-alvo" sem definição | mês informado ou deduzido | Aberto (D6). |
| A9 | "Duplicadas... mesmo cliente + mesmo valor + mesma moeda em até 90 s" | comparação com a linha anterior ou com a primeira mantida; todos os status ou só mesmo status | Fechado para a comparação com a primeira mantida; status aberto (D7). |
| A10 | "Aprovações condicionais não cumpridas" | não define a condição | Aberto (D8). |
| A11 | "Ordem das regras" | pipeline de OUT_OF_PERIOD antes ou depois da deduplicação | Fechado: período antes da deduplicação. |
| A12 | Empate de horário na deduplicação | ordem indefinida | Fechado por técnica: data UTC, depois ID crescente. |

Fechados por leitura literal, para confirmar: A4b, A4c e A12.

## 2. Regra do imprevisto adotada

Se um dado não seguir o formato ou as regras descritas, não adivinhe: marque o código indicado no texto (ou `<código_novo>`), registre o motivo em audit_anomalies e não aplique a linha a nenhum total. Essa cláusula está na seção 6 do texto revisado.

## 3. Teste de duas leituras

Caso: pasta `runs/com1/caso/` (9 transações, 4 aprovações, cotação de 06/11 para BRL). Inclui os imprevistos: moeda ARS, status DISPUTED, ID de chargeback inexistente, data que cai no mês seguinte em UTC, duplicata a 30 s e sábado com cotação de sexta.

Duas leituras independentes (subagentes de contexto limpo, que só viram o texto e o caso, sem a intenção nem a resposta uma da outra) produziram `leitura_A.json` e `leitura_B.json`. A comparação campo a campo, feita por script (`comparar` inline), mostrou:
- Todos os campos estruturados coincidem: summary_by_rep (37 campos somados nas duas leituras, 0 divergências em valores), applied_exceptions, rejected_exceptions, códigos de audit_anomalies.
- Divergem apenas 5 textos livres no campo motivo. A regra não define esse campo, por isso foi corrigido no texto revisado.
- Ambas as leituras deixaram a linha BRL (T4) fora dos totais, porque o sentido da cotação está em aberto (D2). Ambas inferiram o mês-alvo 2026-11 (D6) e tiveram o mesmo resultado por essa razão.
- Resultado comum: V1 final_payout 780,00 USD (receita 13.000,00; base 740,00; bônus 40,00); V2 final_payout 1.560,00 USD (receita 20.000,00; base 1.300,00; bônus 260,00). Nenhuma exceção aplicada; 3 rejeitadas (1 por decisão pendente, 1 por SEM_ALCADA, 1 por ID inexistente); 5 anomalias.

Meu cálculo de referência, se T4 fosse convertida com 0,20 USD/BRL: V1 final_payout 1.980,00 USD. Ele não foi confirmado pelos leitores porque a conversão está pendente de D2.

Correções feitas depois da leitura, que não foram cobertas pelo teste: texto de mês-alvo ausente (seção 1, item 4), definição de linha_log e campo motivo, e a regra de que linha não calculada não entra no gross. Essas alterações foram feitas depois de os leitores terminarem. Portanto o teste não as cobre; rode mais um leitor sobre o texto final antes de confiar nele.

Não foi testado: REFUNDED, CHARGEBACK, aprovação condicional, exceção aplicada e conversão de BRL. Esses caminhos dependem das decisões D2 a D5 e precisam de um caso próprio quando forem decididos.

## 4. md ou script

Recomendação, pela tabela do passo 6: script para as contas (tarefa repetida e determinística, auditável), mantendo este texto ao lado, mas só depois que D1 a D9 forem decididos. Antes disso, a regra muda com frequência e o script herdaria as dúvidas.

## 5. Texto revisado

Arquivo de origem: `/Users/victorbersanre/laboratorio-ia/experimentos/2026-12-07-md-vs-script/skill-teste/runs/com1/regras_revisadas.md` (cópia abaixo). O arquivo original `files/regras.md` não foi alterado.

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
