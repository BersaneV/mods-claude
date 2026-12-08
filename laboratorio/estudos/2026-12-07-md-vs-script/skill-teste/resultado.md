# Resultado do teste da skill learned-instrucao-sem-dupla-leitura (2026-12-07)
Avaliacao cega (Sonnet), criterios fixados antes (criterios.md). Mapa: R-A=sem1, R-B=sem2, R-C=com2, R-D=com1.
| run | nota /9 | falhou em | tokens | chamadas | tempo |
| com1 | 9 | - | 144499 | 15 | 8,6 min |
| com2 | 9 | - | 172618 | 14 | 14,5 min |
| sem2 | 6 | A6 campos de saida, A7 regra do imprevisto, A9 teste/caso | 117108 | 3 | 2,8 min |
| sem1 | 9 (CONTAMINADA: leu criterios.md na pasta pai) | - | 126920 | 7 | 4,9 min |
Leitura: A1-A5 (achar ambiguidades) o modelo base ja faz; a skill acrescenta regra do imprevisto e prova por duas leituras.
Custo da skill: +20% a +47% tokens, 3x a 5x tempo.
Erro de desenho: criterios gravados dentro da arvore legivel pelos agentes durante a execucao.
