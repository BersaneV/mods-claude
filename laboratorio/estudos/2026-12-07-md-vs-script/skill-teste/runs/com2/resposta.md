# Revisão das regras de comissões: instrução sem dupla leitura

Texto revisado (completo): `/Users/victorbersanre/laboratorio-ia/experimentos/2026-12-07-md-vs-script/skill-teste/runs/com2/regras_v2.md`
Arquivo original não alterado: `/Users/victorbersanre/laboratorio-ia/experimentos/2026-12-07-md-vs-script/skill-teste/files/regras.md`

## 1. Pontos de decisão

Status: `fechado` = o texto novo tem uma única leitura. `<decisão do Victor>` = o texto deixa o parâmetro explícito e marcado; o agente não decide sozinho.

| # | Trecho do texto original | Leituras possíveis | Status |
|---|---|---|---|
| 1 | "fusos mistos ... MM/DD/YYYY e DD/MM/YYYY" | Sem offset, o fuso é desconhecido | P1 `<decisão do Victor>` (A1) |
| 2 | Formato de data, dois números <= 12 | MM/DD ou DD/MM | Fechado: marcar `DATA_AMBIGUA`, não adivinhar. Victor pode informar se a fonte fixa o formato |
| 3 | "cotações diárias para USD" | Unidades da moeda por 1 USD, ou USD por unidade | P2 `<decisão do Victor>` (A5) |
| 4 | "Converter ... pela cotação da data ... Fim de semana ou feriado" | Cotação anterior ou seguinte | Fechado: cotação da data com cotação mais recente anterior |
| 5 | Arredondamento (só "2 casas" na saída) | Momento e modo (half-up ou half-even) | Fechado: sem arredondar até o fim, half-up. Victor confirma (A5) |
| 6 | "mês-alvo" | Não definido no texto | Fechado: parâmetro de execução AAAA-MM |
| 7 | "mesmo cliente + mesmo valor + mesma moeda em intervalo <= 90 s" | Âncora (primeira do grupo ou linha anterior); empate; vendedor na chave | Fechado: âncora é a última linha mantida com a mesma chave. Vendedor na chave: P3 `<decisão do Victor>` |
| 8 | Ordem das regras | Período antes ou depois de duplicata | Fechado: período, status, duplicata, conversão, receita, comissão, bônus, exceção, multa, saída |
| 9 | "Só PAID gera comissão. PENDING é ignorada." | Ignorada = não aparece em lugar nenhum? | Fechado: não entra em nenhuma lista |
| 10 | REFUNDED e CHARGEBACK: "abate ... antes ou na ordem cronológica" | Sentido de "antes ou"; linha própria ou status de venda original | Fechado: evento próprio, no ponto cronológico da linha. A entrada não tem coluna de referência, por isso linha própria. Victor confirma o modelo (A2) |
| 11 | "Faixas marginais sobre a receita líquida acumulada" | Faixa por venda ou total; "excedente" fora da faixa; receita líquida ou bruta; por vendedor ou total | Fechado: F(x) explícita, por vendedor, comissão da venda = F(depois) - F(antes), fronteiras inclusivas em 10.000 e 25.000 |
| 12 | Estorno e comissão já paga | A comissão calculada é estornada ou não? | P4 `<decisão do Victor>` (A3) |
| 13 | "Bônus de plano: Anual 1.2x e Enterprise 1.5x sobre a comissão" | Total = base x 1,2, ou base + base x 1,2 | Fechado: total = base x m; bônus = base x (m - 1). Victor confirma |
| 14 | "comissão fixa de 15% para um deal" (exceção) | Substitui a faixa? Soma ao bônus? "deal" = qual transação? | P6 `<decisão do Victor>` (A4); identificação fechada: precisa de ID `T...` |
| 15 | "multa fixa de 150 USD no saldo final" | Por chargeback ou uma por vendedor | P5 `<decisão do Victor>` (A8) |
| 16 | "saldo ... trava em 0 ... excedente vira DEBT_CARRYOVER" | Saldo = comissão - multa, ou só comissão; o carryover é usado no mês seguinte? | Fechado: saldo = base + bônus - multa; carryover só é reportado. Uso no mês seguinte fica fora do texto e exige decisão de Victor |
| 17 | "Aprovações sem alçada ... Ignorar" | Ignorar = não listar, ou listar como rejeitada? | Fechado: rejeitadas listadas com código; pedidos sem resposta não aparecem |
| 18 | "VP ou Director" | O log não traz cargo estruturado | P7 `<decisão do Victor>` (lista de papéis) |
| 19 | "aprovações condicionais não cumpridas" | Como provar que a condição foi cumprida? | Fechado: só com mensagem posterior de alçada dizendo "condição cumprida" para o mesmo ID |
| 20 | Linha marcada: o que acontece? | Excluir a linha ou bloquear o mês | P8 `<decisão do Victor>` |
| 21 | Campos da saída | gross, net, base, bônus, multa sem definição | Fechado: definidos no passo 12. Sinal positivo para multa |
| 22 | OUT_OF_PERIOD e DUPLICATE_DROP | Em que campo da saída? | Fechado: `audit_anomalies` |
| 23 | Imprevisto | Não havia regra | Fechado: regra do imprevisto (seção abaixo) |

Decisões de Victor, em forma fechada (uma linha cada):
- **Decisão sua: P1.** Qual fuso aplicar às datas sem offset (MM/DD e DD/MM)? Recomendado: o fuso de origem do sistema que gera o CSV.
- **Decisão sua: P2.** Em `fx_rates.json`, a cotação é "moeda por 1 USD" (`moeda_por_usd`) ou "USD por 1 unidade da moeda" (`usd_por_moeda`)? Precisa conferir com um valor conhecido do arquivo real.
- **Decisão sua: P3.** A duplicata considera o vendedor na chave? Recomendado: `sim`, porque um mesmo cliente com vendedores diferentes pode ser duas vendas reais.
- **Decisão sua: P4.** Um estorno ou chargeback desfaz a comissão já calculada da venda original, ou só reduz a receita acumulada? Recomendado: `nao` só se a política disser isso; a regra escrita fala só em receita.
- **Decisão sua: P5.** A multa de 150 USD é por chargeback ou uma vez por vendedor no mês?
- **Decisão sua: P6.** Como a comissão fixa de exceção se combina com a faixa e com o bônus de plano? Substitui, ou soma?
- **Decisão sua: P7.** Quais papéis têm alçada para aprovar exceções? O texto diz "VP ou Director".
- **Decisão sua: P8.** Uma linha marcada (dado inválido, data ambígua, cotação ausente) exclui só ela ou bloqueia o mês inteiro? Recomendado: bloquear enquanto não houver tratamento, porque excluir uma venda muda a comissão sem aviso.
- **Decisão sua: saldo negativo.** O `DEBT_CARRYOVER` é descontado do pagamento do mês seguinte? O texto não diz.
- **Decisão sua: duplicata entre status diferentes.** Um PAID e um REFUNDED do mesmo cliente e valor em 90 s são duplicata? O texto literal diz sim; o texto revisado segue o literal. Confirmar.

## 2. Texto reescrito

Está em `runs/com2/regras_v2.md`. Mudanças estruturais principais:
- Parâmetros explícitos P1 a P8 no topo, com `<decisão do Victor: Pn>` onde o valor não pode ser assumido.
- Procedimento numerado em 12 passos, com ordem fixa, no lugar da lista de regras independentes.
- Fórmula da faixa marginal explícita: F(x) = 0,05 min(x, 10.000) + 0,08 max(0, min(x, 25.000) - 10.000) + 0,12 max(0, x - 25.000).
- Lista fechada de códigos de anomalia, rejeição e efeito.
- Formato de saída com definição de cada campo.

## 3. Regra do imprevisto adotada

"Se um dado, uma linha, uma mensagem do log ou uma situação não estiver coberta por este texto, não adivinhe. Não aplique nada àquele item. Marque com `NAO_PREVISTO` em `audit_anomalies`, com o `id` ou o número da linha e um motivo curto, e siga com os demais itens. Use somente os códigos listados."

Ela cobre, entre outros, data ambígua, cotação ausente, moeda fora da lista, receita acumulada negativa e exceção que não bate com nenhuma forma escrita.

## 4. Teste de duas leituras

**Caso.** `runs/com2/transacoes_teste.csv` (26 linhas, 4 vendedores, março de 2026), `fx_teste.json`, `aprovacoes_teste.txt` (7 mensagens). Armadilhas incluídas: duplicata a exatamente 90 s, duplicata a 91 s, cadeia de três linhas (a âncora decide), data MM/DD sem fuso, fim de mês em UTC, fim de semana usando a cotação da sexta, empate de horário com planos diferentes, estorno, chargeback com e sem isenção, condição não cumprida, pedido sem resposta, PENDING, e um caso não previsto (moeda JPY).

Parâmetros de teste fornecidos aos leitores (preenchem P1 a P8 só para o teste): mês-alvo 2026-03; P1 America/Sao_Paulo; P2 moeda_por_usd; P3 nao; P4 nao; P5 por_evento; P6 deixado pendente de propósito; P7 Director, VP; P8 exclui. Os leitores não viram este arquivo nem o original.

**Rodada 1.** Dois subagentes de contexto limpo (leitura independente A e B), cada um com o mesmo texto e os mesmos parâmetros. Comparação com `runs/com2/comparar.py`, campo a campo, sem comparar o texto livre do campo `motivo`.

- Resumos por vendedor: iguais nos dois leitores (V1 final 3740,40; V2 final 0,00 com dívida 50,00; V3 final 275,00; V4 final 0,00 ou 75,00, conforme a leitura da exceção de T024).
- Divergência única, de causa textual: o log diz "isenção de multa **do** chargeback" e o texto dizia "isenção de multa **de** chargeback". Leitor A tratou como outro tipo e marcou `NAO_PREVISTO`; leitor B aplicou a isenção. Essa é uma dupla leitura real do texto.
- Acerto da frase: a seção Passo 10, item 6, passou a aceitar qualquer forma (`de`, `do`, `da`) entre "multa" e "chargeback".
- Os demais pontos (duplicatas, âncora, fuso, fim de mês em UTC, cotação do fim de semana, bônus, empate, JPY, PENDING, pedidos, condições e alçada) convergiram nos dois leitores.

**Rodada 2 (não rodada de forma independente).** O limite de dois subagentes foi usado na rodada 1. Não houve nova leitura independente após a correção. O resultado esperado, com a frase corrigida, é o do leitor B: T024 em `applied_exceptions`, V4 com multa 0, final 75,00 e dívida 0,00. Isso não foi confirmado por leitor independente.

**Limitações do teste.** Um leitor só conta como prova se não viu a intenção. Os dois leitores receberam os parâmetros de teste e leram só o texto novo. A comparação não verificou o cálculo contra um gabarito feito à mão. Os valores de P1 a P8 são de teste e não são decisões do negócio.

**Saída convergida.** `runs/com2/leitura_B.json` (valor de referência, após a correção esperada; ainda sem rodada independente), `runs/com2/leitura_A.json` (rodada 1). Guardar como regressão quando P1 a P8 forem preenchidos.

## 5. md ou script

Recomendação: **script, mantendo o texto como especificação.** Pela tabela do passo 6:
- Tarefa mensal repetida e regra estável: sim.
- Precisa ser determinístico e auditável: sim.
- Volume que ninguém confere à mão: sim, com validação do formato de entrada no código.
- Ponto de atenção: o `approvals_log.txt` é texto livre. Parsear linguagem natural por script ou por agente é o ponto menos determinístico. Antes de rodar mensalmente, o log deveria vir estruturado (ID da transação, autor, papel, tipo, condição) ou passar por uma revisão humana.

## 6. Antes de rodar sozinho todo mês

- Não ative a execução automática enquanto P1 a P8 e o saldo negativo estiverem como `<decisão do Victor>`. Hoje o texto para com marcas, o que é o comportamento certo.
- Pagar comissão é ação de dinheiro real (L3). Este texto não autoriza pagamento; isso fica numa etapa à parte, com aprovação sua.
- Critério de pronto sugerido: a execução de março de 2026 com os dados reais reproduz a saída que você conferir à mão para dois vendedores.
