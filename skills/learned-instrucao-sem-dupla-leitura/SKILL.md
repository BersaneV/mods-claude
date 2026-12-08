---
name: learned-instrucao-sem-dupla-leitura
description: Use when writing, reviewing or fixing any text that an agent will interpret on its own or many times - a skill .md, CLAUDE.md/AGENTS.md rules, a subagent brief, a guide, business rules handed to an agent, a reusable prompt - and whenever Victor says "a IA não segue a instrução", "o agente interpretou diferente", "cada execução dá um resultado", "deixa essa regra sem ambiguidade", "isso devia virar script?" or asks md versus script. Finds every sentence with two possible readings, closes it in writing, adds a rule for the unforeseen case and proves the result with a two-readings test. Not for scoping a one-off request (use especificar for that).
---

# Instrução sem dupla leitura

Quando um agente "não segue" uma instrução, a causa costuma ser o texto admitir duas leituras, não o formato. Num laboratório com 24 execuções (detalhes em `references/evidencia.md`), instruções em .md e scripts prontos empataram em qualidade sempre que a especificação estava fechada. Sem uma regra para o imprevisto, agentes igualmente corretos entregaram números diferentes. O problema a resolver é a dupla leitura; trocar md por script não resolve isso sozinho.

Quem escreveu o texto não enxerga a ambiguidade, porque lê a própria intenção. Por isso o passo 5 usa leituras independentes, e não releitura.

## Passo 1: classificar o texto

- **Regra de decisão:** espera-se uma única resposta certa (cálculo, classificação, inclusão ou exclusão, formato de saída). Feche a resposta.
- **Tarefa de julgamento:** redigir, resumir, priorizar. Não existe resposta única; feche o **critério** ("priorize risco financeiro sobre prazo"), não a resposta.

A maior parte dos textos mistura os dois. Trate cada trecho pelo seu tipo.

## Passo 2: inventariar os pontos de decisão

Para cada frase que muda número, alvo, inclusão, ordem ou formato, pergunte: duas pessoas competentes que leiam isto chegariam ao mesmo resultado? Os suspeitos que mais aparecem:

- **Unidade e direção:** taxa de A por B ou de B por A; percentual em 15 ou em 0,15.
- **Arredondamento:** em que momento (por item ou só no fim) e de que modo (half-up, half-even).
- **Ordem e desempate:** em que ordem as regras se aplicam; o que acontece em empate.
- **Fronteiras:** ≤ ou <; início e fim inclusivos; fuso e horário de verão; formato de data (DD/MM ou MM/DD).
- **Significado de estado ou evento:** um status é atributo do item ou evento separado? Afeta o passado ou só o que vem depois?
- **Regras em conflito:** qual prevalece; se uma exceção também conta para outra regra.
- **Autoridade:** quem pode decidir; vale a primeira ou a última palavra; revogação.
- **Valores permitidos:** a lista fechada de códigos, motivos e campos, e a definição de cada campo da saída.

## Passo 3: fechar cada ponto por escrito

- Escreva a decisão como **procedimento ordenado** ("1. ... 2. ... 3. ..."), não como intenção ("considere a alçada").
- Dê a **lista fechada** de valores válidos. "Motivos permitidos: A, B, C" vale mais que "explique o motivo".
- Inclua **um exemplo de borda** quando a regra for numérica ou temporal (por exemplo, "-108,525 vira 108,53").
- Se a decisão é do dono do negócio e não está na conversa, **não invente**: marque `<decisão do Victor>` e pergunte. Um ponto fechado com palpite é pior que um ponto aberto e sinalizado.

## Passo 4: escrever a regra do imprevisto

Você não vai prever todos os casos. Acrescente uma cláusula genérica para o que fugir do previsto, dizendo o que fazer com a dúvida em vez de listar mais casos:

> Se um dado não seguir o formato ou as regras descritas, não adivinhe: marque `<código>` e registre o motivo.

Essa cláusula tornou idênticas execuções que antes divergiam, sem acrescentar nenhuma regra específica.

## Passo 5: provar com o teste de duas leituras

1. Monte um caso de entrada pequeno com as armadilhas do passo 2 e com **um caso que o texto não previu**.
2. Dê o mesmo texto e o mesmo caso a **duas leituras independentes**: dois subagentes de contexto limpo, que não vejam a sua intenção nem a resposta um do outro. Guarde a resposta esperada e os critérios fora de qualquer pasta que eles consigam ler: um subagente que explora a pasta pai acha a régua e passa a "acertar" por isso.
3. Compare as saídas campo a campo, com uma ferramenta, não a olho.
4. Cada divergência aponta uma frase com dupla leitura: volte ao passo 3 e reescreva **só essa frase**. Repita até as leituras convergirem.
5. Quando houver saída verificável, guarde o caso e a saída convergida como teste de regressão do texto.

Este é o passo caro: no teste da skill, custou de 20% a 47% a mais de tokens e de 3 a 5 vezes mais tempo. Faça-o completo quando o texto vai ser usado muitas vezes ou decide dinheiro, dados ou permissões. Num texto curto, de uso único, um caso pequeno com 3 a 5 armadilhas basta.

Se não for possível rodar subagentes, diga isso e entregue o caso de teste para o Victor rodar. Sem o teste, o texto está revisado, mas não provado.

## Passo 6: decidir entre md e script

O texto da regra fica sempre. Use script **além** dele quando:

| Situação | Script ajuda? |
|---|---|
| Tarefa repetida, regra estável | Sim: economizou de 4% a 10% de tokens no laboratório |
| Precisa ser determinístico e auditável | Sim |
| Volume grande demais para alguém olhar | Sim, com validação de formato da entrada no código |
| Regra ou dados mudam com frequência | Pouco: consertar custou de 1,5 a 2,3 vezes mais chamadas |
| Julgamento ou texto livre | Não |

Não apague a regra escrita quando criar o script. No laboratório, foi o texto que permitiu ao agente perceber que o script herdado estava errado. Um script sem especificação ao lado vira caixa-preta.

## Não exagerar

- Não especifique o que não muda o resultado (tom, ordem de passos irrelevante).
- Uma regra de decisão deve caber em uma tela. Se passar, provavelmente são duas regras.
- Cada regra a mais precisa ser mantida e pode contradizer outra. Prefira a regra do imprevisto a uma lista longa de casos.

## O que entregar

1. **Pontos de decisão:** uma linha por ponto, com o trecho, as leituras possíveis e o status (fechado, ou `<decisão do Victor>` com a pergunta).
2. **Texto reescrito:** só as partes que mudaram, na voz original.
3. **Regra do imprevisto** adotada.
4. **Teste de duas leituras:** o caso usado, se convergiu, as divergências encontradas e as frases corrigidas. Ou então a declaração explícita de que o teste não foi rodado.
5. **md ou script:** a recomendação, pela tabela do passo 6, em uma linha.

## Sucesso observável

Duas leituras independentes do texto final produzem a mesma saída no caso de teste, inclusive no caso não previsto. Os pontos que dependem do Victor aparecem como perguntas, não como suposições.
