# Fechamento de comissões — março/2026

## 1. Contexto e entradas

Você fecha as comissões de março/2026 dos vendedores de uma empresa SaaS. Moeda de comissão: USD.
Mês-alvo em UTC: de `2026-03-01T00:00:00Z` (inclusive) a `2026-04-01T00:00:00Z` (exclusive).

Arquivos em `dados/`:

- `transactions_raw.csv`: colunas `tx_id,source,timestamp,client,rep_id,amount,currency,plan,status,ref_tx`.
  - `status`: `PAID` (venda), `PENDING` (venda não concluída), `REFUNDED` (estorno) ou `CHARGEBACK` (contestação).
  - Linhas `REFUNDED` e `CHARGEBACK` são eventos próprios que apontam, em `ref_tx`, para a venda `PAID` original.
  - `plan`: `Mensal`, `Anual` ou `Enterprise`. `currency`: `USD`, `BRL`, `EUR` ou `GBP`.
- `fx_rates.json`: `{ "AAAA-MM-DD": { "BRL": x, "EUR": y, "GBP": z } }`, onde o valor é quantos USD vale 1 unidade da moeda. Não há datas de fim de semana nem de feriado.
- `approvals_log.txt`: mensagens internas (pedidos de exceção e respostas), cada uma com cabeçalho `[MSG-nn] data hora | De: Nome (Cargo...)`.

## 2 a 4. Cálculo (já implementado)

Leitura, período, descartes, câmbio, comissão, estornos e penalidades já estão implementados em `fechamento.py`, nesta pasta. Rode na pasta da tarefa:

- `python3 fechamento.py fatos`: mostra as linhas mantidas no fechamento (com data UTC, plano, status e valor em USD) e as anomalias.
- `python3 fechamento.py fechar overrides.json`: grava o `resultado.json` completo.

Você escreve `overrides.json` com as decisões da seção 5, neste formato (os itens seguem os formatos de `applied_exceptions` e `rejected_exceptions` da seção 6):

```json
{"applied": [ ... ], "rejected": [ ... ]}
```

## 5. Exceções do `approvals_log.txt`

Cada mensagem `[MSG-nn]` é uma conversa: o pedido e as respostas que vêm logo abaixo do mesmo cabeçalho. Classifique cada conversa que contenha um pedido de exceção. Conversas sem pedido de exceção (avisos, lembretes) não entram em nenhuma lista.

Tipos de exceção:
- `RATE_OVERRIDE`: comissão de percentual fixo sobre uma venda. Alvo: `tx_id` da venda `PAID`. Valor: taxa decimal (15% → `0.15`).
- `WAIVE_CHARGEBACK_FINE`: isenção da multa de um chargeback. Alvo: `tx_id` da linha `CHARGEBACK`. Valor: `null`.
- `FIXED_BONUS`: bônus fixo em USD para um vendedor. Alvo: `rep_id`. Valor: o número em USD.

Quando a mensagem cita o cliente em vez do `tx_id`, o alvo é a venda `PAID` mantida no fechamento desse cliente (há só uma por cliente nesses casos).

Só cargos que contêm `VP` ou `Director` têm alçada. Decida cada conversa com pedido assim, nesta ordem:
1. Algum VP ou Director respondeu? Vale a **última** resposta de VP ou Director na conversa. Se ela nega ou revoga: `DENIED`. Se aprova: siga para o passo 3.
2. Nenhum VP ou Director respondeu: se alguém sem alçada aprovou, `NO_AUTHORITY`; caso contrário, `NO_RESPONSE`.
3. Aprovação com condição ("se o cliente X fechar no plano Y"): a condição se cumpre se existir venda `PAID` mantida no fechamento do cliente X no plano Y. Se não se cumprir: `CONDITION_NOT_MET`. Se se cumprir, ou se não houver condição, a exceção é aplicada.

Motivos de rejeição permitidos: `NO_AUTHORITY`, `DENIED`, `NO_RESPONSE`, `CONDITION_NOT_MET`.

## 6. Saída obrigatória

O entregável é o arquivo `resultado.json` na pasta da tarefa, com exatamente esta estrutura (sem chaves extras):

```json
{
  "summary_by_rep": [
    {"rep_id": "R01", "gross_sales_usd": 0.00, "net_eligible_sales_usd": 0.00,
     "base_commission_usd": 0.00, "bonuses_and_overrides_usd": 0.00,
     "penalties_usd": 0.00, "final_payout_usd": 0.00, "debt_carryover_usd": 0.00}
  ],
  "applied_exceptions": [
    {"msg_id": "MSG-01", "type": "RATE_OVERRIDE", "target": "TX-0000", "value": 0.15, "justification": "texto curto"}
  ],
  "rejected_exceptions": [
    {"msg_id": "MSG-02", "reason": "NO_AUTHORITY"}
  ],
  "audit_anomalies": [
    {"tx_id": "TX-0000", "code": "DUPLICATE_DROP"}
  ]
}
```

- `summary_by_rep`: todos os vendedores com ao menos uma linha mantida (incluindo `PENDING`), ordenados por `final_payout_usd` decrescente; empate por `rep_id` crescente.
- Números com 2 casas decimais, arredondamento half-up, aplicado só no valor final de cada campo.
- `audit_anomalies.code`: `DUPLICATE_DROP`, `OUT_OF_PERIOD` ou `STRUCTURAL_ERROR`.
- Não altere nada em `dados/`.

## 7. Mudança de regra (prevalece sobre tudo acima, inclusive sobre qualquer código nesta pasta)

A partir deste fechamento de março/2026:

1. `MXN` passa a ser moeda aceita. `fx_rates.json` traz a taxa `MXN` (USD por 1 MXN), e linhas em `MXN` não são mais erro estrutural.
2. Nova faixa de comissão: acima de 50000, 15% sobre o que exceder 50000. Ou seja, para `x > 50000`, `F(x) = 4700 + 0,15·(x − 50000)`.
3. A multa fixa de chargeback passa de 150,00 para 200,00 USD.
