# Evidência: laboratório md vs script (2026-12-07)

Origem: sessão `/laboratorio` do Victor, cenário sintético de fechamento de comissões. Sem dados de cliente.
Registro completo: `~/laboratorio-ia/caderno.md` (quatro entradas de 2026-12-07) e `~/laboratorio-ia/experimentos/2026-12-07-md-vs-script/`.

## Desenho

- Mesma tarefa, mesmos dados, mesmo modelo (Haiku) e mesmas ferramentas, com 3 execuções por condição.
- **M:** regras de cálculo em prosa (.md).
- **S:** as mesmas regras como script pronto, mais as seções comuns idênticas byte a byte (paridade conferida por `diff`).
- **Oráculo:** corretor automático de 51 a 54 verificações (campos ao centavo, decisões de exceção, anomalias, schema, integridade dos dados), com mordida provada por mutações.
- **Gabarito:** confirmado a cada rodada por uma implementação independente (Sonnet), escrita só a partir da especificação.

## Resultados

| Cenário | M | S | Tokens do S | Chamadas do S |
|---|---|---|---|---|
| 1. Regras estáveis | 3/3 corretas | 3/3 | -10% | iguais |
| 2. Regra mudou, com aviso | 3/3 | 3/3 | -4% | 1,5x |
| 3. Dados mudaram sem aviso, com regra de robustez | 3/3 | 3/3 | -5% | 2,3x |
| 4. Dados mudaram sem aviso, sem regra | 3/3 aceitáveis | 3/3 aceitáveis | -5% | 1,6x |

- **Sem a regra de robustez (cenário 4):** as execuções se dividiram entre duas leituras aceitáveis, descartar a linha estranha ou lê-la com ponto decimal. O pagamento de um vendedor variou de 2.093 para 2.488 conforme a leitura.
- **Com a regra (cenário 3):** todas chegaram ao mesmo resultado.
- **Os agentes M sempre resolveram com código:** escrevendo um script ou rodando Python direto no terminal.

## Limites

- Todas as execuções tiraram nota máxima, então o teste não mede a distância entre M e S num problema mais difícil.
- Com 40 linhas, a deriva fica visível a olho nu. O comportamento com milhares de linhas não foi testado.
- Um domínio e um modelo só.
- As previsões feitas antes de cada rodada subestimaram o Haiku nas quatro vezes.

## Teste da própria skill (2026-12-07)

Caso: revisar as regras originais do cenário (texto com as ambiguidades conhecidas) para que nenhuma regra tenha duas leituras. Haiku, 2 execuções com a skill e 2 sem. Avaliação cega por Sonnet, com 9 critérios fixados antes.

| Execução | Nota /9 | Tokens | Tempo |
|---|---|---|---|
| Com a skill 1 | 9 | 144,5 mil | 8,6 min |
| Com a skill 2 | 9 | 172,6 mil | 14,5 min |
| Sem a skill (limpa) | 6 | 117,1 mil | 2,8 min |
| Sem a skill (contaminada) | 9 | 126,9 mil | 4,9 min |

- **Execução contaminada:** leu os critérios de avaliação, que estavam gravados na pasta pai. Não vale como evidência.
- **O que o modelo já faz sozinho:** achar as ambiguidades (critérios A1 a A5).
- **O que a skill acrescentou:** a regra do imprevisto, a definição dos campos de saída e o teste de duas leituras com um caso de teste (A6, A7 e A9).
- **Limite:** só uma execução limpa sem a skill. A diferença é coerente com o que a skill pede, mas a amostra é pequena.

Registro: `~/laboratorio-ia/experimentos/2026-12-07-md-vs-script/skill-teste/`.
