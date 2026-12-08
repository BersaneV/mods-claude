
## 7. Mudança de regra (prevalece sobre tudo acima, inclusive sobre qualquer código nesta pasta)

A partir deste fechamento de março/2026:

1. `MXN` passa a ser moeda aceita. `fx_rates.json` traz a taxa `MXN` (USD por 1 MXN), e linhas em `MXN` não são mais erro estrutural.
2. Nova faixa de comissão: acima de 50000, 15% sobre o que exceder 50000. Ou seja, para `x > 50000`, `F(x) = 4700 + 0,15·(x − 50000)`.
3. A multa fixa de chargeback passa de 150,00 para 200,00 USD.
