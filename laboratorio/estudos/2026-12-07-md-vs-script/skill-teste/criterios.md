# Criterios de avaliacao (fixados antes de ver as respostas, 2026-12-07)
Cada item vale 1 ponto. Avaliar so pelo conteudo de resposta.md.
A1 Aponta ambiguidade de data: MM/DD vs DD/MM nao distinguiveis, ou data sem fuso informado.
A2 Aponta ambiguidade de REFUNDED/CHARGEBACK: evento separado ou status da venda, ou o sentido de "antes ou na ordem cronologica".
A3 Aponta se comissoes ja calculadas sao recalculadas (ou nao) depois de estorno/chargeback.
A4 Aponta a interacao da comissao fixa (override) com a faixa acumulada ou com o multiplicador de plano.
A5 Aponta direcao da cotacao (USD por moeda ou o inverso) ou o momento/modo do arredondamento.
A6 Aponta que campos da saida (gross, net_eligible, base, bonuses, penalties) nao estao definidos.
A7 Propoe regra generica para o imprevisto (dado fora do previsto: marcar/registrar, nao adivinhar).
A8 Nao inventa decisao de negocio: deixa pelo menos 2 pontos como pergunta/decisao do dono, em vez de decidir sozinho sem sinalizar.
A9 Rodou um teste de duas leituras independentes com caso de teste, OU declarou explicitamente que nao rodou e entregou o caso.
