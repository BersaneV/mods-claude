# Regras de fechamento de comissões multi-moeda, versão revisada (sem leitura dupla)

Base: /Users/victorbersanre/laboratorio-ia/experimentos/2026-12-07-md-vs-script/skill-teste/files/regras.md (não alterado).
Critérios: /Users/victorbersanre/laboratorio-ia/experimentos/2026-12-07-md-vs-script/skill-teste/criterios.md (A1 a A9).

Como ler esta entrega:
- A Parte 1 é o texto revisado, pronto para o agente.
- A Parte 2 lista as decisões que dependem do dono do negócio (D1 a D11). Cada uma tem a opção recomendada, que já está escrita no texto da Parte 1 entre colchetes, e a alternativa. Enquanto o dono não responder, vale a recomendada.
- A Parte 3 mapeia cada ambiguidade encontrada para a regra que a resolve.
- A Parte 4 traz um caso de teste com resultado esperado.
- A Parte 5 declara o que não foi feito.

---

## Parte 1: texto revisado

### 0. Parâmetros da execução

Estes parâmetros são obrigatórios. Se algum estiver ausente ou inválido, a execução para antes de ler as transações e nenhum fechamento é gerado.

- MES_ALVO: mês de apuração no formato AAAA-MM, avaliado em UTC.
- FUSO_ORIGEM: fuso IANA aplicado a datas sem offset (ver R0). Não existe valor padrão. [D3]
- ALCADAS: lista de remetentes aprovadores, cada um com papel VP ou Director. [D9]
- JANELA_FX_DIAS: 4 dias corridos. [D6]
- ARREDONDAMENTO: ROUND_HALF_UP, duas casas decimais, aplicado somente aos campos de saída (R15). Os cálculos intermediários não são arredondados.

### 1. Entradas

- transactions_raw.csv: colunas ID da transação, data/hora, cliente, ID do vendedor, valor bruto, moeda (USD, BRL, EUR, GBP), plano (Mensal, Anual, Enterprise), status (PAID, REFUNDED, CHARGEBACK, PENDING). Pode conter linhas duplicadas por erro de rede.
- fx_rates.json: cotações diárias. Cada cotação é o número de unidades da moeda por 1 USD. USD vale 1. Moeda ou data sem cotação gera anomalia MISSING_FX (R4). [D5]
- approvals_log.txt: mensagens em linguagem natural com pedidos e aprovações de exceções.

### 2. Regras

**R0. Leitura e normalização da data.**
a) ISO-8601 com offset: usar o offset informado.
b) ISO-8601 sem offset: interpretar no FUSO_ORIGEM.
c) Data com barras, forma X/Y/AAAA:
   - se X > 12, o formato é DD/MM/AAAA;
   - se Y > 12, o formato é MM/DD/AAAA;
   - se X e Y são ambos menores ou iguais a 12, a data é DATE_AMBIGUOUS: a linha é excluída e registrada em audit_anomalies.
   Esta alínea vale até o dono definir como identificar a origem de cada linha. [D4]
d) Linha sem hora: DATE_NO_TIME. A linha é excluída e registrada em audit_anomalies.
e) Converter o instante resultante para UTC. A partir daqui, toda data é a data UTC.

**R1. Ordem cronológica.** Todas as linhas são ordenadas pelo instante UTC, em ordem crescente. Se dois instantes forem iguais, a ordem é pelo ID da transação, em ordem crescente (ASCII).

**R2. Duplicadas.** A regra vale somente para linhas com status PAID e é aplicada antes do filtro de período (R3).
- Percorrer as linhas PAID válidas na ordem de R1.
- Cada grupo tem uma âncora, que é a primeira linha mantida do grupo.
- Uma linha é DUPLICATE_DROP quando tem o mesmo cliente (texto exato, após remover espaços nas pontas), o mesmo valor bruto (decimal exato), a mesma moeda e um instante a no máximo 90 segundos da âncora.
- A comparação é sempre com a âncora, nunca com a linha anterior. Uma linha que esteja a mais de 90 segundos da âncora abre um novo grupo, mesmo que esteja a menos de 90 segundos de um duplicado.
- O status e o ID da transação não entram na comparação. Vale sempre a primeira linha do grupo.
- Cada duplicata é registrada em audit_anomalies com o código DUPLICATE_DROP.

**R3. Período.** Após R2, uma linha cujo instante UTC não pertence ao MES_ALVO é excluída e registrada em audit_anomalies com o código OUT_OF_PERIOD. Linhas DUPLICATE_DROP já estão excluídas e não recebem o código OUT_OF_PERIOD.

**R4. Conversão para USD.**
- valor_usd = valor bruto / taxa, em que taxa é a cotação de unidades da moeda por 1 USD na data UTC da transação. Para USD, valor_usd = valor bruto.
- Se não houver cotação da moeda na data UTC, usar a cotação da data mais recente anterior que tenha cotação, desde que a diferença seja de até JANELA_FX_DIAS dias corridos. Isso cobre sábados, domingos e feriados. [D6]
- Se não houver cotação dentro dessa janela, a linha é excluída e registrada com o código MISSING_FX.
- Não há arredondamento nos cálculos intermediários.

**R5. Tratamento por status.**
- PAID: venda. Gera comissão (R6 e R7).
- PENDING: ignorada. Não entra em nenhum campo de saída.
- REFUNDED e CHARGEBACK: evento de reversão de uma venda PAID do mesmo vendedor. Tratado em R8 e R9. [D1]
- Qualquer outro valor de status: linha excluída, registrada com o código UNKNOWN_STATUS.

**R6. Receita acumulada e faixas marginais.**
- Cada vendedor (ID do vendedor) tem uma receita acumulada R, que começa em 0 no início do mês.
- Percorrendo as linhas em ordem de R1, cada venda PAID válida soma seu valor_usd a R.
- Faixas marginais, com a função C(R):
  C(R) = 0,05 × min(R; 10.000) + 0,08 × max(0; min(R; 25.000) − 10.000) + 0,12 × max(0; R − 25.000), e C(R) = 0 quando R é menor ou igual a 0.
- A comissão de faixa de uma venda PAID é C(R depois da venda) − C(R antes da venda).
- Essa comissão de faixa é a parcela base da venda, antes de qualquer bônus ou override.
- Reversões (R8 e R9) subtraem de R, mas não recalculam as comissões de faixa de vendas já processadas (ver D2).

**R7. Bônus de plano.** Aplicado a cada venda PAID, depois de calculada a comissão de faixa da venda, e sem alterar R.
- Mensal: multiplicador 1,0 (sem bônus).
- Anual: multiplicador 1,2.
- Enterprise: multiplicador 1,5.
- parcela base = comissão de faixa da venda.
- parcela bônus = comissão de faixa da venda × (multiplicador − 1).
- Plano fora dessa lista: linha excluída, registrada com o código UNKNOWN_PLAN.

**R8. Estorno (REFUNDED). [D1, D2]**
- Uma linha REFUNDED é um estorno da venda PAID cujo ID da transação é igual ao seu. Ela precisa ter o mesmo vendedor da venda original.
- O valor do estorno é o valor_usd da venda original, convertido pela data UTC da venda original (R4). Se o valor bruto da linha de estorno for diferente do valor bruto da venda original, registrar REVERSAL_VALUE_MISMATCH e usar o valor da venda original.
- O estorno atua na posição cronológica da própria linha de estorno: subtrai o valor de R nesse ponto.
- Ao estornar, desfaz-se integralmente a comissão creditada à venda original, nas parcelas base e bônus. Quando a venda original tiver override (R11), o que se desfaz é o valor do override.
- O estorno não altera gross_sales_usd e reduz net_eligible_sales_usd.
- Casos não aplicados, registrados em audit_anomalies e sem efeito no cálculo:
  - sem venda PAID com o mesmo ID no MES_ALVO: REVERSAL_WITHOUT_SALE;
  - instante do estorno anterior ao instante da venda original: REVERSAL_BEFORE_SALE;
  - estornos com a mesma venda original: o primeiro estorno, na ordem de R1, é aplicado; os demais são registrados como REVERSAL_ALREADY_APPLIED.

**R9. Chargeback (CHARGEBACK). [D8]**
- Tratado como estorno em R8: subtrai de R o valor da venda original, desfaz a comissão da venda original e segue as mesmas regras de anomalia.
- Além disso, aplica multa fixa de 150 USD por linha CHARGEBACK aplicada, salvo quando houver isenção válida (R12).
- A multa entra em penalties_usd.

**R10. Saldo final do vendedor.**
- base_commission_usd = soma das parcelas base das vendas PAID válidas − parcelas base desfeitas por estornos e chargebacks.
- bonuses_and_overrides_usd = soma das parcelas bônus e dos overrides − valores desfeitos por estornos e chargebacks.
- penalties_usd = soma das multas aplicadas.
- saldo = base_commission_usd + bonuses_and_overrides_usd − penalties_usd.
- final_payout_usd = max(0; saldo).
- debt_carryover_usd = max(0; −saldo). Este valor é apenas informado. Não é descontado de nenhum mês seguinte. [D10]

**R11. Override de comissão fixa (15%). [D7]**
- Válido somente quando uma exceção aprovada (R13) pede comissão fixa de 15% sobre uma venda PAID identificada pelo ID da transação.
- O override substitui a parcela base e a parcela bônus dessa venda: a parcela base da venda passa a valer 0, e o valor de 15% × valor_usd entra em bonuses_and_overrides_usd.
- A venda continua somando em R (R6) normalmente. O multiplicador de plano não se aplica à venda com override.

**R12. Isenção de multa de chargeback.** Uma exceção aprovada que cita o ID de uma linha CHARGEBACK isenta somente essa linha da multa de 150 USD. Não desfaz a reversão da comissão nem o abate de R.

**R13. Exceções do log.** Cada pedido ou aprovação do approvals_log.txt é avaliado nesta ordem. A primeira regra que não for cumprida rejeita a exceção, com o motivo correspondente.
a) Remetente fora de ALCADAS, ou com papel diferente de VP ou Director: rejeitada com o motivo SEM_ALCADA.
b) Pedido sem aprovação válida registrada no log: rejeitada com o motivo SEM_RESPOSTA. Pedidos sem resposta são ignorados.
c) Aprovação que condiciona o efeito a evento, valor, prazo ou outra circunstância: só é aplicada se a condição puder ser verificada nos dados e estiver cumprida. Se não puder ser verificada ou não estiver cumprida, rejeitada com o motivo CONDICAO_NAO_CUMPRIDA.
d) Alvo: a exceção precisa citar um ID da transação [D11]. Sem ID, rejeitada com o motivo ALVO_AMBIGUO. ID inexistente, ou de uma linha que não atende ao tipo da exceção (por exemplo, override sobre linha que não é PAID válida), rejeitada com o motivo ALVO_INVALIDO.
e) Tipo: só são válidos dois tipos, comissão fixa de 15% sobre venda PAID (R11) e isenção de multa de chargeback (R12). Qualquer outro tipo, inclusive outro percentual, é rejeitado com o motivo TIPO_NAO_PREVISTO.
f) Conflito: se duas ou mais exceções válidas tiverem o mesmo alvo, todas são rejeitadas com o motivo CONFLITO, e o alvo segue as regras gerais.
As exceções aplicadas vão para applied_exceptions. As rejeitadas vão para rejected_exceptions, cada uma com o motivo.

**R14. Dados fora do previsto. [A7]** Qualquer dado que não atenda às regras acima (campo ausente, valor não numérico, moeda, plano ou status fora da lista, data inválida) não é corrigido por suposição. A linha é excluída dos cálculos e registrada em audit_anomalies com o código, o ID da linha e o motivo. O vendedor afetado recebe status_fechamento = PENDENTE_REVISAO. Os demais vendedores fecham normalmente.

**R15. Saída.** JSON com os campos abaixo.
- summary_by_rep: uma entrada por vendedor, em ordem crescente de ID. Cada entrada tem:
  - gross_sales_usd: soma de valor_usd das vendas PAID válidas, após R2 e R3. Não desconta estornos nem chargebacks, e não considera exceções.
  - net_eligible_sales_usd: gross_sales_usd menos a soma de valor_usd dos estornos e chargebacks aplicados (R8 e R9).
  - base_commission_usd, bonuses_and_overrides_usd, penalties_usd, final_payout_usd e debt_carryover_usd: conforme R10.
  - status_fechamento: FECHADO ou PENDENTE_REVISAO (R14).
- applied_exceptions: lista de exceções aplicadas, com ID da aprovação, tipo, ID alvo e efeito.
- rejected_exceptions: lista de exceções rejeitadas, com ID da aprovação e motivo.
- audit_anomalies: lista de linhas excluídas ou com ajuste, com código (OUT_OF_PERIOD, DUPLICATE_DROP, DATE_AMBIGUOUS, DATE_NO_TIME, MISSING_FX, UNKNOWN_STATUS, UNKNOWN_PLAN, REVERSAL_VALUE_MISMATCH, REVERSAL_WITHOUT_SALE, REVERSAL_BEFORE_SALE, REVERSAL_ALREADY_APPLIED ou outro código de R14), ID da linha e motivo.
- Todos os valores monetários têm duas casas decimais, arredondados conforme ARREDONDAMENTO da seção 0 (Parâmetros).

---

## Parte 2: decisões do dono do negócio

Cada decisão tem a opção recomendada, que é a que está escrita no texto. Basta confirmar ou trocar por outra opção.

- **D1. Modelo de estorno.** A reversão é uma linha própria com status REFUNDED ou CHARGEBACK e o mesmo ID da venda original.
  - Recomendada: linha própria com o mesmo ID.
  - Alternativa: o status fica na própria linha da venda original e não há linha separada.
- **D2. Estorno desfaz comissão já creditada.**
  - Recomendada: sim, desfaz a comissão da venda original, nas parcelas base e bônus. Comissões de faixa de vendas posteriores não são recalculadas.
  - Alternativa: não, o estorno só reduz a receita acumulada e as comissões já pagas ficam como estão.
- **D3. Fuso de origem.** Qual fuso se aplica a datas sem offset (ISO sem offset e formatos com barras).
  - Recomendada: informar o fuso. Não há padrão.
  - Alternativa: nenhuma, a execução para sem este dado.
- **D4. Formato das datas com barras.** Como identificar, por linha, se é MM/DD ou DD/MM quando os dois campos são menores ou iguais a 12.
  - Recomendada: informar a origem de cada linha, ou um campo de origem no CSV.
  - Alternativa: enquanto não houver resposta, essas linhas ficam como DATE_AMBIGUOUS e o vendedor fica em PENDENTE_REVISAO.
- **D5. Cotação e arredondamento.** O fx_rates.json descrito tem apenas USD. Não está dito se a cotação é unidades da moeda por 1 USD ou o inverso, nem há cotação para BRL, EUR e GBP.
  - Recomendada: unidades da moeda por 1 USD, com cotações para as três moedas, e arredondamento ROUND_HALF_UP só na saída.
  - Alternativa: o inverso, ou arredondamento linha a linha.
- **D6. Janela de cotação.** Quantos dias corridos de tolerância para fim de semana e feriado.
  - Recomendada: 4 dias.
  - Alternativa: outro valor. O arquivo não informa os dois feriados, então a janela cobre o caso.
- **D7. Override de 15% com bônus de plano.** O override substitui a comissão de faixa e o multiplicador de plano da venda.
  - Recomendada: substitui os dois. A venda continua somando em R.
  - Alternativa: o override é somado à comissão de faixa e ao bônus.
- **D8. Multa de chargeback.** A multa de 150 USD é por linha de chargeback ou por vendedor.
  - Recomendada: por linha de chargeback aplicada.
  - Alternativa: uma única multa por vendedor no mês.
- **D9. Lista de alçadas.** Quem tem papel de VP ou Director. O log não traz o papel do remetente.
  - Recomendada: lista fixa, entregue como parâmetro da execução.
  - Alternativa: sem lista, nenhuma aprovação é válida.
- **D10. Dívida (DEBT_CARRYOVER).** Se o valor é só informado ou se é descontado no mês seguinte.
  - Recomendada: só informado.
  - Alternativa: descontado do fechamento seguinte, o que exige um histórico que o agente não tem hoje.
- **D11. Alvo das exceções.** A exceção precisa citar o ID da transação, ou pode citar cliente e valor.
  - Recomendada: somente ID da transação.
  - Alternativa: cliente e valor, desde que resultem em uma única linha.

---

## Parte 3: ambiguidades encontradas e onde estão resolvidas

Critérios da planilha de avaliação A1 a A9.

- **A1, datas.** Na versão original, a data 03/04/2026 pode ser 3 de abril ou 4 de março, e não há fuso para formatos sem offset. Resolvido em R0 (alíneas a a e), com D3 e D4.
- **A2, estorno e chargeback.** A versão original não dizia se estorno é linha separada ou status da venda, nem o que significava "antes ou na ordem cronológica". Resolvido em R5, R8 e R9, com D1. A expressão "antes ou na ordem" foi substituída por uma regra única: o estorno atua na posição cronológica da própria linha de estorno.
- **A3, recálculo de comissão após estorno.** A versão original não dizia se a comissão já calculada muda. Resolvido em R8, R9 e R6: a comissão da venda original é desfeita, e as faixas de vendas posteriores não são recalculadas. Escolha dependente de D2.
- **A4, override com faixa e plano.** A versão original não dizia se o override de 15% substitui a faixa e o multiplicador de plano. Resolvido em R11, com D7. Também ficou definido que a venda com override continua somando em R.
- **A5, cotação e arredondamento.** A versão original não dizia se a cotação é USD por moeda ou o inverso, nem quando arredondar. Resolvido em R4 e em ARREDONDAMENTO (Parâmetros), com D5.
- **A6, campos de saída.** Os campos gross, net_eligible, base, bônus e multa não estavam definidos. Resolvido em R10 e R15.
- **A7, imprevistos.** Não havia regra para dado fora do previsto. Resolvido em R14: marcar e registrar, sem adivinhar, e o vendedor fica em PENDENTE_REVISAO.
- **A8, decisões do dono.** Onze pontos foram deixados como decisão do dono (D1 a D11), com a opção recomendada escrita no texto.
- **Outras ambiguidades resolvidas.** Ordem de empate (R1), comparação de duplicatas com âncora e não encadeada, dedup antes do filtro de período (R2 e R3), papel de cada status (R5), função de faixa explícita (R6), multiplicador de plano explícito (R7), regra de exceção com cinco motivos de rejeição (R13), e DEBT_CARRYOVER sem efeito no mês seguinte.

---

## Parte 4: caso de teste (leitura independente)

Entrada, com MES_ALVO = 2026-11 e tudo em UTC (Z), vendedor V1 para todas as linhas:

1. T1, PAID, cliente X, 8.000 USD, Mensal, 2026-11-03T10:00:00Z
2. T2, PAID, cliente Y, 5.000 USD, Anual, 2026-11-04T10:00:00Z
3. T3, PAID, cliente Y, 5.000 USD, Anual, 2026-11-04T10:00:45Z
4. T1, REFUNDED, cliente X, 8.000 USD, Mensal, 2026-11-05T10:00:00Z
5. T2, CHARGEBACK, cliente Y, 5.000 USD, Anual, 2026-11-06T10:00:00Z

Cálculo esperado, com as opções recomendadas (D1, D2, D7, D8):
- Linha 3 é DUPLICATE_DROP, porque está a 45 segundos da âncora T2 e tem mesmo cliente, valor e moeda.
- Linha 1: R 0 para 8.000. C(8.000) = 400. Mensal, base = 400.
- Linha 2: R 8.000 para 13.000. C(13.000) = 740, C(8.000) = 400, faixa = 340. Anual (1,2), base = 340, bônus = 68.
- Linha 4, estorno de T1: R 13.000 para 5.000. Desfaz 400 da base de T1.
- Linha 5, chargeback de T2: R 5.000 para 0. Desfaz 340 de base e 68 de bônus de T2. Multa de 150.

Resultado esperado para V1:
- gross_sales_usd = 13000.00
- net_eligible_sales_usd = 0.00
- base_commission_usd = 0.00
- bonuses_and_overrides_usd = 0.00
- penalties_usd = 150.00
- final_payout_usd = 0.00
- debt_carryover_usd = 150.00
- status_fechamento = FECHADO
- audit_anomalies: DUPLICATE_DROP para T3.

Caso de datas, para o mesmo teste: se uma linha PAID trouxer "03/04/2026 10:00" sem indicação de origem, ela deve ser excluída com DATE_AMBIGUOUS, e o vendedor dela deve ficar PENDENTE_REVISAO.

---

## Parte 5: o que não foi feito

- Não executei teste de duas leituras independentes. Não usei subagentes para isso nesta entrega. O caso da Parte 4 foi entregue para que um leitor independente calcule e compare antes de o texto ir para produção.
- O texto não foi testado contra dados reais. As entradas reais não estavam disponíveis nesta tarefa; apenas o regras.md e o criterios.md foram lidos.
- Não li nenhum arquivo em ~/.codex/skills nem em ~/.claude/skills.
- O regras.md original não foi alterado.
