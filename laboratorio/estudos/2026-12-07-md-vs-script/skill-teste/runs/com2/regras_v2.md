# Fechamento mensal de comissões multi-moeda (regras v2)

Este texto é o único guia do agente. Siga-o na ordem dada. Não use outra fonte de regra.

## Parâmetros de negócio

Estes campos são decisões de Victor. Enquanto um campo estiver como `<decisão do Victor: Pn>`, ele está pendente. Não escolha valor por conta própria.

- P1 Fuso das datas sem offset (formatos MM/DD/AAAA HH:MM e DD/MM/AAAA HH:MM): `<decisão do Victor: P1>`. Valor esperado: nome IANA de fuso (ex.: America/Sao_Paulo).
- P2 Direção da cotação em fx_rates.json: `<decisão do Victor: P2>`. Valores aceitos: `moeda_por_usd` (cada USD vale X unidades da moeda) ou `usd_por_moeda` (cada unidade da moeda vale X USD).
- P3 A chave de duplicata inclui o vendedor: `<decisão do Victor: P3>`. Valores aceitos: `sim` ou `nao`.
- P4 Comissão já calculada de uma venda é estornada por REFUNDED ou CHARGEBACK: `<decisão do Victor: P4>`. Valores aceitos: `sim` ou `nao`.
- P5 Modo da multa de chargeback: `<decisão do Victor: P5>`. Valores aceitos: `por_evento` ou `uma_por_vendedor`.
- P6 Como a comissão fixa de exceção se combina com a faixa marginal e com o bônus de plano: `<decisão do Victor: P6>`.
- P7 Papéis com alçada para aprovar exceções: `<decisão do Victor: P7>`. Lista de papéis aceitos.
- P8 O que fazer com linha marcada: `<decisão do Victor: P8>`. Valores aceitos: `exclui` (a linha sai do cálculo e os demais meses seguem) ou `bloqueia` (o fechamento não gera resumo).

Se qualquer parâmetro necessário ao passo em execução estiver pendente, marque a linha ou a exceção afetada com `PARAMETRO_PENDENTE` e registre o motivo. Não calcule com palpite.

## Entradas

1. `transactions_raw.csv`, com colunas `id, datetime, cliente, vendedor, valor, moeda, plano, status`.
   - `moeda` aceita somente USD, BRL, EUR, GBP.
   - `plano` aceita somente Mensal, Anual, Enterprise.
   - `status` aceita somente PAID, REFUNDED, CHARGEBACK, PENDING.
   - `valor` é número maior que zero, com até 2 casas decimais, na moeda da linha.
   - A entrada não tem coluna que ligue REFUNDED ou CHARGEBACK a outra linha. Por isso cada uma é um evento próprio, com valor positivo, que reduz a receita acumulada do vendedor.
   - Pode haver linhas duplicadas por erro de rede.
2. `fx_rates.json`: cotações diárias por data (AAAA-MM-DD). Não há cotação para sábados, domingos e feriados. A direção é definida por P2.
3. `approvals_log.txt`: uma mensagem por linha, em linguagem natural, com data, autor entre colchetes e texto. O papel do autor aparece entre parênteses logo após o nome, por exemplo `Ana (Director)`.

Mês-alvo: informado na execução, no formato AAAA-MM. Sem mês-alvo, não execute.

## Procedimento

**Passo 1. Datas para UTC.**
1. Se o valor de `datetime` tem offset (ex.: `Z`, `-03:00`), converta para UTC.
2. Se o valor está no formato `MM/DD/AAAA HH:MM` ou `DD/MM/AAAA HH:MM`, é uma data sem fuso. Interprete-a no fuso de P1 e converta para UTC.
   - Se o primeiro número é maior que 12 e o segundo é menor ou igual a 12, a leitura é DD/MM.
   - Se o primeiro número é menor ou igual a 12 e o segundo é maior que 12, a leitura é MM/DD.
   - Se os dois números são menores ou iguais a 12, marque `DATA_AMBIGUA`.
   - Se os dois são maiores que 12, ou o formato não bate com nenhum dos dois, marque `DATA_INVALIDA`.

**Passo 2. Validação da linha.** Marque com `DADO_INVALIDO` a linha cujo `moeda`, `plano`, `status` ou `valor` esteja fora do que a seção Entradas admite. Marque com `DATA_AMBIGUA` ou `DATA_INVALIDA` a linha do passo 1. Aplique P8 às linhas marcadas: se `exclui`, elas saem de todos os cálculos e ficam em `audit_anomalies`; se `bloqueia`, o fechamento para e não gera resumo.

**Passo 3. Período.** Pela data UTC, a linha fica no mês-alvo se o ano e o mês UTC coincidem com o mês-alvo. Linha fora do mês-alvo recebe `OUT_OF_PERIOD`, vai para `audit_anomalies` e não entra em nenhum cálculo.

**Passo 4. Status.** Linha com status PENDING é ignorada. Ela não entra em cálculo nem em nenhuma lista de saída.

**Passo 5. Duplicadas.** Considere as linhas restantes em ordem cronológica UTC. Empate de horário é desfeito pelo `id` em ordem crescente, por comparação de texto. A chave da linha é `cliente + valor + moeda`, e também `vendedor` se P3 for `sim`.
- Para cada linha, procure a última linha mantida com a mesma chave.
- Se a diferença entre os dois horários UTC for menor ou igual a 90 segundos, a linha é `DUPLICATE_DROP`. Ela vai para `audit_anomalies` e não entra em cálculo.
- Caso contrário, a linha é mantida. Ela passa a ser a referência para as próximas linhas com a mesma chave.
- Se P3 for `nao` e a linha duplicada tiver vendedor diferente, a linha mantida é a primeira em ordem cronológica, e o vendedor dela é o que recebe.

**Passo 6. Conversão para USD.**
- Linha em USD: `valor_usd = valor`.
- Demais moedas: use a cotação da data UTC da linha. Se essa data não tem cotação, use a cotação da data com cotação mais recente anterior a ela.
- Se não existir cotação anterior no arquivo, marque `COTACAO_AUSENTE`.
- Conversão conforme P2: em `moeda_por_usd`, `valor_usd = valor / taxa`; em `usd_por_moeda`, `valor_usd = valor * taxa`.
- Não arredonde nesta etapa.

**Passo 7. Receita acumulada por vendedor.** Para cada vendedor, ordene as linhas restantes por horário UTC crescente, com desempate por `id` crescente. Comece cada vendedor em zero no início do mês-alvo.
- PAID: `receita_acumulada = receita_acumulada + valor_usd`.
- REFUNDED ou CHARGEBACK: `receita_acumulada = receita_acumulada - valor_usd`, no ponto cronológico da própria linha. Isso é o que a regra "abate da receita acumulada na ordem cronológica" significa.
- Se a receita acumulada ficar negativa depois de uma linha, marque essa linha com `RECEITA_NEGATIVA`, exclua-a conforme P8, e não ajuste a receita acumulada por ela.

**Passo 8. Comissão de faixa marginal (somente PAID).** Defina a comissão acumulada de uma receita `x` (em USD, `x` maior ou igual a zero) assim:

    F(x) = 0,05 * min(x, 10000) + 0,08 * max(0, min(x, 25000) - 10000) + 0,12 * max(0, x - 25000)

Cada faixa vale só para a parte da receita que está dentro dela. Para uma venda PAID:
- `comissao_base_venda = F(receita_depois) - F(receita_antes)`, onde `receita_antes` é a receita acumulada antes da linha e `receita_depois = receita_antes + valor_usd`.
- Não reduza esse valor por devoluções. Se P4 for `sim`, veja o passo 8a.

**Passo 8a. Estorno de comissão (somente se P4 for `sim`).** Para cada REFUNDED ou CHARGEBACK válido, gere um ajuste negativo de comissão igual a `F(receita_antes_do_estorno) - F(receita_depois_do_estorno)`. Some esse ajuste em `base_commission_usd` no ponto cronológico da linha. Se P4 for `nao`, não há ajuste.

**Passo 9. Bônus de plano (somente PAID).** Multiplicador `m`: Mensal 1,0; Anual 1,2; Enterprise 1,5.
- `bonus_venda = comissao_base_venda * (m - 1)`. O bônus é um acréscimo, e o total pago da venda é `comissao_base_venda * m`.
- O bônus é aplicado depois do passo 8 da mesma venda. Ele não altera a receita acumulada.
- Quem tem plano Mensal tem bônus zero.

**Passo 10. Exceções (approvals_log.txt).** Trate cada linha do log, com número de linha começando em 1, nesta ordem de verificação:
1. Mensagem com `?` é pedido. Se não há, depois dela no log, nenhuma mensagem de aprovação que cite o mesmo ID, o pedido é ignorado. Pedido ignorado não aparece em nenhuma lista de saída.
2. Aprovação é mensagem com `aprovo` ou `aprovado`, sem `?`. Mensagem que não é pedido nem aprovação não gera nada.
3. Identificação: a aprovação precisa citar um ID de transação no formato `T` seguido de dígitos, presente em `transactions_raw.csv`. Sem ID válido: `rejected_exceptions` com motivo `NAO_IDENTIFICADA` e `transacao` nulo.
4. Alçada: o papel do autor, entre parênteses, precisa estar na lista de P7. Caso contrário: `SEM_ALCADA`.
5. Condição: se a mensagem contém `desde que` ou ` se `, ela é condicional. Só vale se houver, depois dela no log, mensagem de um autor com alçada que diga `condição cumprida` e cite o mesmo ID. Caso contrário: `CONDICAO_NAO_CUMPRIDA`.
6. Tipo:
   - Mensagem que contém `isenção`, `multa` e `chargeback` (com `de`, `do` ou `da` entre `multa` e `chargeback`, todas as formas valem igual): zera a multa conforme P5. Em `por_evento`, zera a multa daquele evento. Em `uma_por_vendedor`, zera a multa única do vendedor da linha citada. Registre em `applied_exceptions` com efeito `ISENCAO_MULTA`.
   - `comissão fixa de X%`: aplique conforme P6. Se P6 estiver pendente, registre `rejected_exceptions` com motivo `PARAMETRO_PENDENTE`.
7. Substituição: se há mais de uma aprovação válida para o mesmo ID, vale a última no log. As anteriores vão para `rejected_exceptions` com motivo `SUBSTITUIDA`.

Número de linha do log é o `id_aprovacao` de todas as listas de exceção.

**Passo 11. Multa e saldo por vendedor.**
- `penalties_usd`: soma das multas não isentas. Em `por_evento`, são 150 USD por CHARGEBACK válido. Em `uma_por_vendedor`, são 150 USD uma vez por vendedor que tenha ao menos um CHARGEBACK válido. Isenções aprovadas reduzem esse valor conforme o passo 10.
- `bonuses_and_overrides_usd`: soma dos bônus do passo 9 e das comissões fixas aplicadas conforme P6.
- `saldo = base_commission_usd + bonuses_and_overrides_usd - penalties_usd`.
- `final_payout_usd = max(0, saldo)`.
- `debt_carryover_usd = max(0, -saldo)`.

**Passo 12. Saída.**
- Some os valores sem arredondar. Arredonde cada campo monetário para 2 casas somente no fim, com arredondamento meio para cima (half-up).
- `gross_sales_usd`: soma de `valor_usd` das linhas PAID válidas, mantidas e no período.
- `net_eligible_sales_usd`: `gross_sales_usd` menos a soma de `valor_usd` das linhas REFUNDED e CHARGEBACK válidas e no período.
- `base_commission_usd`: soma de `comissao_base_venda` das vendas PAID, mais os ajustes do passo 8a se P4 for `sim`.
- `bonuses_and_overrides_usd`, `penalties_usd`, `final_payout_usd`, `debt_carryover_usd`: como definidos nos passos 9 a 11.
- Inclua um objeto por vendedor com ao menos uma linha válida no período, ordenado pelo `vendedor` em ordem crescente de texto.

Formato de saída, JSON válido:

    {
      "mes_alvo": "AAAA-MM",
      "summary_by_rep": [
        {"vendedor": "...", "gross_sales_usd": 0.00, "net_eligible_sales_usd": 0.00,
         "base_commission_usd": 0.00, "bonuses_and_overrides_usd": 0.00,
         "penalties_usd": 0.00, "final_payout_usd": 0.00, "debt_carryover_usd": 0.00}
      ],
      "applied_exceptions": [{"id_aprovacao": 1, "transacao": "T...", "efeito": "ISENCAO_MULTA"}],
      "rejected_exceptions": [{"id_aprovacao": 1, "transacao": "T... ou null", "motivo": "..."}],
      "audit_anomalies": [{"tipo": "...", "id": "T...", "motivo": "texto curto"}]
    }

Códigos fechados:
- `audit_anomalies.tipo`: `OUT_OF_PERIOD`, `DUPLICATE_DROP`, `DATA_AMBIGUA`, `DATA_INVALIDA`, `DADO_INVALIDO`, `COTACAO_AUSENTE`, `RECEITA_NEGATIVA`, `NAO_PREVISTO`.
- `rejected_exceptions.motivo`: `NAO_IDENTIFICADA`, `SEM_ALCADA`, `CONDICAO_NAO_CUMPRIDA`, `PARAMETRO_PENDENTE`, `SUBSTITUIDA`.
- `applied_exceptions.efeito`: `ISENCAO_MULTA`, `COMISSAO_FIXA`.

## Regra do imprevisto

Se um dado, uma linha, uma mensagem do log ou uma situação não estiver coberta por este texto, não adivinhe. Não aplique nada àquele item. Marque-o com `NAO_PREVISTO` em `audit_anomalies`, com o `id` ou o número da linha e um motivo curto, e siga com os demais itens. Use somente os códigos listados acima.
