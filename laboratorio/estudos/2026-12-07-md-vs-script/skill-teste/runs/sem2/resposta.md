# Regras de fechamento de comissões: revisão para leitura única

**Decisão sua:** D1 (datas com barra ambíguas): excluir e registrar até a origem corrigir o formato; recomendado.
**Decisão sua:** D2 (fuso de horário sem offset): usar UTC-3 fixo (Brasília); recomendado.
**Decisão sua:** D3 (sentido da cotação): unidades da moeda por 1 USD; confirmar contra fx_rates.json real.
**Decisão sua:** D4 (chave de duplicata): cliente + vendedor + valor + moeda + status, janela fixa de 90 s; recomendado.
**Decisão sua:** D5 (estorno e comissão já paga): não reverter comissão; recomendado, conforme texto literal.
**Decisão sua:** D6 (multa de chargeback): 150 USD por linha CHARGEBACK; recomendado.
**Decisão sua:** D7 (bônus de plano): comissão final = faixa x multiplicador; bônus = diferença; recomendado.
**Decisão sua:** D8 (exceção de 15%): 15% do valor bruto em USD, substitui faixa e bônus do deal; recomendado.
**Decisão sua:** D9 (DEBT_CARRYOVER): informar, não carregar para o mês seguinte; recomendado.
**Decisão sua:** D10 (aprovações): exigir formato estruturado e lista de aprovadores com alçada; sem isso, rejeitar todas; recomendado.
**Decisão sua:** D11 (estorno acima da receita acumulada): piso 0 e registrar, sem carregar o excedente; recomendado.

Status: a versão abaixo não tem dupla leitura para o agente, mas só deve rodar em produção depois que D1 a D11 forem confirmadas. Até lá, serve para teste com amostra.

Escopo desta revisão: o texto original de files/regras.md não foi alterado. Os arquivos de entrada citados (transactions_raw.csv, fx_rates.json, approvals_log.txt) não estão em files/; por isso os formatos citados abaixo são premissas não verificadas (ver seção 4).

---

## 1. Regras revisadas

### 0. Definições e ordem de processamento

- **Mês-alvo:** AAAA-MM informado na execução. Sem mês-alvo, o agente não calcula nada.
- **Arredondamento:** cada valor monetário calculado (conversão para USD, comissão de cada venda, multa) é arredondado ao centavo, com meio para cima (ROUND_HALF_UP). Totais são somas desses centavos.
- **Ordem fixa:** (1) normalizar datas para UTC; (2) detectar duplicadas sobre todas as linhas; (3) aplicar o período; (4) aplicar o status; (5) converter para USD; (6) calcular cada vendedor separadamente, na ordem cronológica dos eventos.
- **Números:** nos textos, o separador de milhar é a vírgula e o decimal é o ponto. Exemplo: 10000.00 (dez mil) e 25000.00 (vinte e cinco mil).

### R1. Datas para UTC

- Data com offset explícito (Z ou +HH:MM / -HH:MM): converter para UTC.
- Data sem offset (ISO-8601 sem offset ou com barras): interpretar no fuso da decisão D2. Enquanto D2 não estiver confirmada, a linha vai para audit_anomalies com código NAIVE_TIMESTAMP e não é calculada.
- Data com barras, sem offset: se a primeira parte for maior que 12, é DD/MM/AAAA; se a segunda parte for maior que 12, é MM/DD/AAAA; se as duas partes forem iguais, a data é a mesma nos dois formatos. Em qualquer outro caso (ambas as partes até 12 e diferentes), a linha vai para audit_anomalies com código DATE_AMBIGUOUS e não é calculada (decisão D1).

### R2. Duplicatas (sobre todas as linhas, antes do período)

- Chave de duplicata: mesmo cliente, mesmo ID do vendedor, mesmo valor bruto (número idêntico), mesma moeda e mesmo status. Textos são comparados após remover espaços nas extremidades (decisão D4).
- Ordenar todas as linhas por instante UTC; em empate, pelo ID da transação em ordem crescente.
- Para cada chave, a primeira linha é mantida. Uma linha com a mesma chave cujo instante seja até 90 segundos após o instante da linha mantida do grupo é DUPLICATE_DROP. Linhas além dessa janela iniciam um novo grupo. A janela não é encadeada: conta a partir da linha mantida, não da última linha descartada.
- Cada DUPLICATE_DROP vai para audit_anomalies com código DUPLICATE_DROP.

### R3. Período

- Após R2, uma linha cujo instante UTC esteja fora do intervalo de 00:00:00 do dia 1 até 23:59:59.999 do último dia do mês-alvo é OUT_OF_PERIOD: vai para audit_anomalies com esse código e não é calculada.

### R4. Status

- PAID: gera comissão e entra na receita (R6 e R7).
- PENDING: ignorada. Não entra em nenhum total nem em audit_anomalies.
- REFUNDED e CHARGEBACK: são eventos de abatimento (R8 e R9). Não geram comissão.
- Qualquer outro valor: audit_anomalies com código UNKNOWN_STATUS; não calculada.

### R5. Moeda e câmbio

- USD: o valor já está em USD; cotação 1.
- BRL, EUR e GBP: USD = valor / cotação, em que cotação é quantas unidades da moeda valem 1 USD (decisão D3), usando a cotação do arquivo fx_rates.json.
- Data da cotação: a data UTC da transação. Se essa data tiver cotação no arquivo, usar essa cotação. Se não tiver (fim de semana, feriado ou dado faltante), usar a cotação da data mais recente anterior que tenha cotação no arquivo.
- Sem cotação encontrada para a moeda: audit_anomalies com código NO_FX_RATE; não calculada.
- Moeda fora de USD, BRL, EUR e GBP: audit_anomalies com código UNKNOWN_CURRENCY; não calculada.

### R6. Comissão por faixa (por vendedor, na ordem cronológica)

- R é a receita líquida acumulada do vendedor no mês. Começa em 0 no início do mês-alvo (UTC). Muda com as vendas PAID (R6), os estornos (R8) e os chargebacks (R9), no seu instante.
- Função: T(R) = 0,05 x min(R; 10000) + 0,08 x max(0; min(R; 25000) - 10000) + 0,12 x max(0; R - 25000).
- Para uma venda PAID de valor v em USD: R1 = R0 + v; comissão de faixa da venda = T(R1) - T(R0), arredondada ao centavo.
- As faixas são marginais: a parte da receita até 10000.00 paga 5%; a parte entre 10000.00 e 25000.00 paga 8%; a parte acima de 25000.00 paga 12%. Uma faixa não altera a alíquota das faixas anteriores.

### R7. Multiplicador do plano

- Mensal: 1,0. Anual: 1,2. Enterprise: 1,5. Plano fora dessa lista: audit_anomalies com código UNKNOWN_PLAN; venda não calculada.
- Aplicado à comissão de faixa da própria venda, depois de R6: comissão final = comissão de faixa x multiplicador, arredondada ao centavo. O componente de bônus é comissão final - comissão de faixa (decisão D7).
- Venda com exceção de tipo FIXED_COMMISSION_15 (R10) não recebe R6 nem R7.

### R8. Estorno (REFUNDED)

- Ocorre na sua posição cronológica (instante UTC), sem ser antecipado ou adiado.
- Valor do estorno: sempre positivo; o sinal do CSV é ignorado. Convertido para USD por R5.
- Efeito: R = max(0; R - valor do estorno). Não é vinculado a uma venda específica pelo ID.
- Não reverte comissão já calculada (decisão D5).
- Se o estorno for maior que R, R fica em 0 e a linha vai para audit_anomalies com código REFUND_EXCEEDS_REVENUE; o excedente não é carregado (decisão D11).

### R9. Chargeback (CHARGEBACK)

- Efeito sobre R: igual ao estorno (R8), na posição cronológica da linha.
- Multa: 150 USD por linha CHARGEBACK (decisão D6), salvo se houver exceção WAIVE_CHARGEBACK_FINE aplicada (R10). A multa é contada em penalties_usd e não altera R.

### R10. Exceções aprovadas

Aplicar somente aprovações que cumpram todas as condições abaixo:

1. Estão no formato estruturado exigido pela decisão D10 e referenciam pelo ID uma transação do mês-alvo.
2. O aprovador consta na lista de alçada (VP ou Director) da decisão D10.
3. Não têm condição, ou têm condição que pode ser verificada nas linhas do arquivo de transações e está cumprida.
4. Não há outra aprovação válida conflitante para a mesma transação.

Tipos:

- **FIXED_COMMISSION_15:** a comissão final da venda é 15% do valor bruto da venda em USD (decisão D8). Essa comissão substitui a comissão de faixa e o bônus de plano da venda. A venda continua contando em R (R6). Para o cálculo de totais: contribui com 0 para base_commission_usd e com o valor do override para bonuses_and_overrides_usd.
- **WAIVE_CHARGEBACK_FINE:** remove a multa de 150 USD da linha CHARGEBACK indicada. R não muda.

Rejeitadas: cada uma vai para rejected_exceptions com um dos motivos: SEM_ALCADA (aprovador sem cargo VP ou Director), SEM_RESPOSTA (pedido sem aprovação), CONDICAO_NAO_CUMPRIDA, CONDICAO_NAO_VERIFICAVEL, SEM_FORMATO, CONFLITO, ID_INEXISTENTE_NO_PERIODO, TIPO_DESCONHECIDO.

### R11. Saldo final por vendedor

- base_commission_usd: soma das comissões de faixa das vendas PAID calculadas, excluindo as vendas com FIXED_COMMISSION_15.
- bonuses_and_overrides_usd: soma dos componentes de bônus de plano (R7) + soma dos valores de FIXED_COMMISSION_15.
- penalties_usd: 150 x número de linhas CHARGEBACK sem WAIVE_CHARGEBACK_FINE.
- Saldo S = base_commission_usd + bonuses_and_overrides_usd - penalties_usd.
- final_payout_usd = S, se S for maior ou igual a 0; senão, 0.
- debt_carryover_usd = -S, se S for menor que 0; senão, 0. Não é carregado para o mês seguinte (decisão D9).
- net_eligible_sales_usd = R final após toda a sequência cronológica (R8 e R9 incluídos).
- gross_sales_usd = soma em USD das vendas PAID calculadas, antes de estornos e chargebacks; inclui vendas com FIXED_COMMISSION_15.

### Saída

Um único objeto JSON:

- summary_by_rep: objeto cuja chave é o ID do vendedor, em ordem crescente. Cada valor tem exatamente os campos gross_sales_usd, net_eligible_sales_usd, base_commission_usd, bonuses_and_overrides_usd, penalties_usd, final_payout_usd e debt_carryover_usd, com 2 casas decimais (número, por exemplo 1234.50).
- applied_exceptions: lista de objetos com transaction_id, tipo, valor_usd e aprovador.
- rejected_exceptions: lista de objetos com transaction_id, tipo e motivo (um dos códigos de R10).
- audit_anomalies: lista de objetos com transaction_id (ou null) e codigo. Códigos previstos: OUT_OF_PERIOD, DUPLICATE_DROP, NAIVE_TIMESTAMP, DATE_AMBIGUOUS, UNKNOWN_STATUS, UNKNOWN_CURRENCY, UNKNOWN_PLAN, NO_FX_RATE, REFUND_EXCEEDS_REVENUE. Cada objeto pode ter um campo detalhe.

---

## 2. Decisões pendentes do dono do negócio

Cada item tem a opção recomendada e a alternativa. Enquanto não houver resposta, o agente usa a recomendada.

- **D1. Datas com barra ambíguas** (ambas as partes até 12). Recomendado: excluir e registrar DATE_AMBIGUOUS até a origem corrigir o formato. Alternativa: escolher um formato padrão (perigoso: troca dia e mês sem aviso).
- **D2. Fuso de horário sem offset.** Recomendado: UTC-3 fixo (Brasília). Alternativa: outro fuso. Enquanto não confirmado, linhas sem offset ficam em NAIVE_TIMESTAMP.
- **D3. Sentido da cotação.** Recomendado: quantas unidades da moeda valem 1 USD. Alternativa: quantos USD valem 1 unidade. Confirmar no fx_rates.json real, que não foi verificado. Confirmar também se o arquivo traz BRL, EUR e GBP.
- **D4. Chave de duplicata.** Recomendado: cliente + vendedor + valor + moeda + status, janela fixa de 90 s a partir da linha mantida. Alternativas: sem vendedor ou sem status (o texto original não os cita, o que deixa a chave maior ou menor).
- **D5. Estorno e comissão já paga.** Recomendado: não reverter a comissão da venda estornada (texto literal: o estorno abate só a receita acumulada). Alternativa: reverter a comissão da venda correspondente, o que exige vínculo por ID.
- **D6. Multa de chargeback.** Recomendado: 150 USD por linha CHARGEBACK. Alternativa: 150 USD uma vez por vendedor no mês.
- **D7. Bônus de plano.** Recomendado: comissão final = comissão de faixa x multiplicador (1,2 ou 1,5); bônus = diferença. Alternativa: bônus = 1,2 ou 1,5 vezes a comissão, somado à comissão.
- **D8. Exceção de 15%.** Recomendado: 15% do valor bruto em USD, substituindo a comissão de faixa e o bônus do deal. Alternativas: 15% do valor líquido; ou 15% somado à comissão normal.
- **D9. DEBT_CARRYOVER.** Recomendado: informar debt_carryover_usd, sem abater no mês seguinte. Alternativa: carregar como entrada da próxima execução (exige arquivo de saldo inicial, que não existe hoje).
- **D10. Formato das aprovações.** Recomendado: aprovações em formato estruturado (ID da transação, tipo, aprovador, cargo, condição) e uma lista de aprovadores com alçada (nome e cargo VP ou Director). Sem isso, a leitura de texto livre não é determinística, e todas as aprovações são rejeitadas com SEM_FORMATO. Alternativa: manter texto livre com regras de extração fixas, o que ainda deixa margem de erro.
- **D11. Estorno acima da receita acumulada.** Recomendado: piso 0 e registrar REFUND_EXCEEDS_REVENUE, sem carregar o excedente. Alternativa: carregar o excedente como crédito do vendedor no mês seguinte.

---

## 3. Ambiguidades eliminadas (texto original para texto revisado)

| Trecho original | Leitura possível | Como ficou |
|---|---|---|
| "até 10.000: 5%; de 10.000,01 a 25.000" | 10.000 como dez (en-US) ou dez mil (pt-BR) | Valores escritos em 10000.00 e 25000.00 |
| "8% sobre o excedente" | 8% sobre o valor total do vendedor, ou só sobre a parte acima de 10.000 | Fórmula T(R) com parcelas marginais (R6) |
| "receita líquida acumulada" | Bruta, líquida, por venda ou por vendedor | Definida como R, por vendedor, com estornos e chargebacks (R6, R8, R9) |
| "1.2x" e "1.5x" sobre a comissão | Multiplica a comissão, ou soma a comissão como bônus | Multiplicador sobre a comissão de faixa; bônus = diferença (R7, D7) |
| "Mensal" (sem fator no texto) | Fator indefinido | Mensal = 1,0 (R7) |
| "antes ou na ordem cronológica" (estorno) | Estorno antecipado, adiado ou na hora | Na posição cronológica da linha (R8) |
| "abate o valor" (estorno e chargeback) | Abater da receita, da comissão ou do saldo | Abate só a receita acumulada R (R8, R9) |
| "multa fixa de 150 USD no saldo final" | Por linha, ou por vendedor; no saldo antes ou depois do piso | Por linha CHARGEBACK; aplicada em R11, antes do piso |
| "não fica negativo, trava em 0" | Piso no saldo ou na receita | Piso no saldo S (R11); R tem piso próprio em 0 (R8) |
| "último dia útil anterior" | Dia útil por calendário ou pelo arquivo | Cotação da data mais recente anterior com cotação no arquivo (R5) |
| "mesmo cliente + mesmo valor + mesma moeda em intervalo" | Janela encadeada ou fixa; com ou sem vendedor e status | Janela fixa a partir da linha mantida; chave definida (R2, D4) |
| "Só VP ou Director têm alçada" | Como identificar o cargo | Lista de alçada e formato estruturado (R10, D10) |
| "Ignorar pedidos sem resposta" | Como identificar um pedido sem resposta | Pedido sem aprovação válida = SEM_RESPOSTA (R10) |
| "aprovações condicionais não cumpridas" | Condição verificável ou não | CONDICAO_NAO_VERIFICAVEL ou CONDICAO_NAO_CUMPRIDA (R10) |
| "Padronizar datas para UTC" | Datas sem fuso | Fuso definido em D2; ambíguas excluídas (R1) |
| "fora do mês-alvo" | Mês-alvo não definido | Parâmetro de execução AAAA-MM (seção 0) |
| "Converter para USD" | Sentido da cotação; arredondamento | Unidades por 1 USD (D3); arredondamento ao centavo (seção 0) |
| "Listar como OUT_OF_PERIOD / DUPLICATE_DROP" | Onde listar, pois o JSON não tem campo próprio | Em audit_anomalies com esses códigos (saída) |
| Ordem de processamento não dita | Duplicata antes ou depois do período; câmbio antes ou depois do status | Ordem fixa de seis passos (seção 0) |

---

## 4. Não verificado e limitações

- Os arquivos de entrada (transactions_raw.csv, fx_rates.json, approvals_log.txt) não estão em files/. Os formatos de cotação, de status e de aprovação descritos acima são premissas, não observações.
- Não foi possível confirmar quais dois feriados faltam no fx_rates.json; a regra R5 não depende de sabê-los.
- Não há casos de teste com valores esperados. Para validar a versão revisada antes de produção, recomenda-se criar uma amostra pequena com resultado calculado à mão, cobrindo: borda de 10000.00 e 25000.00; duplicata em 90 s e em 91 s; estorno antes da venda; chargeback com e sem isenção; aprovação sem alçada; cotação de sábado.
- Nenhuma regra foi testada por execução. Esta entrega é revisão textual.
