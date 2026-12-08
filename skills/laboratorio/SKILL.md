---
name: laboratorio
description: Use when Victor invokes /laboratorio or asks for "modo laboratório", "vamos investigar", "caçar bug", "achar falha", "explorar sem entregar", "prove que estou errado" or an open technical question whose answer is unknown. Runs a timeboxed, hypothesis-driven exploration session whose product is a finding and a lesson in ~/laboratorio-ia/caderno.md, not merged code. Suspends the delivery process (plans, recortes, revisor-recorte, metrics) but keeps every safety and authorization limit.
---

# Laboratório

O modo de entrega existe para não errar. O laboratório existe para **descobrir**: errar barato, muitas vezes, contra um oráculo objetivo, e guardar o que aprendeu. Nada daqui vai para produção direto. Um achado que importa vira um recorte normal, com todo o processo.

## O que fica suspenso e o que continua valendo

Suspenso durante a sessão: planning-with-files, planos, recortes, `revisor-recorte`, métricas de recorte, TDD obrigatório, closeout, critérios de aceite formais e o minimalismo de código do ponytail. Código de laboratório é descartável.

Continua valendo, sem exceção:
- Nada de push, PR, merge, deploy, pipeline, migração, mensagem ou ação externa.
- Nada de dados reais nem de produção. HOM só para leitura, e só se a tarefa original já autoriza o acesso. Prefira Oracle local, simuladores e fixtures.
- Nada de secrets no caderno, nos logs ou nas respostas.
- Nunca editar o checkout de trabalho do Victor. Experimento que altera código roda numa worktree própria (ver Setup).
- Bloco "Para aprender" em toda resposta (skill `leitura-critica`).

## Setup (início de cada sessão)

1. Crie `~/laboratorio-ia/experimentos/AAAA-MM-DD-<tema>/` com um `notas.md`.
2. Se precisar mexer em código de um repositório, crie a worktree dentro dessa pasta:
   `git -C <repo> worktree add ~/laboratorio-ia/experimentos/AAAA-MM-DD-<tema>/repo -b lab/AAAA-MM-DD-<tema>`
   A branch `lab/*` é local e nunca recebe push.
3. Combine o timebox (padrão: 60 minutos) e anote a hora de início.

## Fluxo

1. **Pergunta afiada.** O Victor escreve a pergunta com as palavras dele. Se ela vier vaga ("veja se tem bug"), reescreva em forma falsificável e confirme: "Hipótese: o filtro de grupo SSO deixa um usuário sem DL_PD_* ver a tela X. Fica refutada se nenhuma combinação de grupos chega à tela."
2. **Previsão.** Antes de qualquer experimento, peça a ele: o que espera encontrar, e com que confiança (0–100%). Anote em `notas.md`.
3. **Oráculo primeiro.** Defina e construa como saber a resposta antes de teorizar: teste que fica vermelho, diff entre legado e novo com a mesma entrada, fuzz ou propriedade, reprodução por curl, query contra o Oracle local. Use a seção 1 de `learned-debugging-feedback-loop` como cardápio. Sem oráculo não há resultado, só opinião.
4. **Hipóteses ranqueadas.** Liste de 3 a 7, incluindo pelo menos uma adversarial: "assuma que existe um bug aqui; onde ele está?". Para cada uma, diga o experimento barato que a refuta.
5. **Experimentos curtos.** Um por vez, poucos minutos cada. Rode, mostre a evidência, classifique como confirmada, refutada ou inconclusiva. Resultado negativo é resultado. Descarte sem dó.
6. **Desafie o Victor.** Se ele aceitar uma conclusão sem prova, aponte. Se a previsão dele estava errada, diga em que ponto.
7. **Fechamento** (no fim do timebox ou quando a pergunta estiver respondida):
   - Escreva a entrada no caderno (formato abaixo).
   - Remova a worktree se não for mais útil: `git -C <repo> worktree remove <caminho>` e `git -C <repo> branch -D lab/...`. Mantenha se ele quiser continuar.
   - Se houver achado relevante para o produto, proponha transformá-lo em recorte normal, com o oráculo do laboratório como teste de regressão. Não implemente no laboratório.

## Entrada no caderno (`~/laboratorio-ia/caderno.md`, no topo da seção "Sessões")

```
### AAAA-MM-DD — <tema> (<duração>)
- Pergunta: <hipótese falsificável>
- Previsão do Victor: <o quê> (<confiança>%)
- Oráculo: <como foi medido>
- Resultado: <confirmada | refutada | inconclusiva> — <evidência curta>
- Surpresa: <o que ninguém esperava>
- Onde a IA errou ou acertou de forma não óbvia: <...>
- Lição: <uma frase reutilizável>
- Próximo passo: <nova pergunta | recorte proposto | nada>
```

Se a lição for um procedimento reutilizável e comprovado, avalie virar skill `learned-*` conforme os acordos do Victor.

## Banco de perguntas (para quando faltar pergunta)

- Quais premissas este código assume sobre a entrada? Como violo cada uma?
- Assuma que há um bug neste fluxo. Escreva o menor teste que o expõe.
- Para a mesma entrada, o legado e o novo produzem a mesma saída? Onde divergem?
- O que acontece com nulo, vazio, unicode, fuso horário, concorrência, retry, timeout?
- Qual fronteira de confiança este dado atravessa sem validação?
- Qual decisão de design, se estiver errada, derruba tudo? Como testar isso hoje?
- O que este teste verde não está provando?
- Me convença de que estou errado sobre <crença do Victor>.

## Sucesso observável

A sessão termina com uma entrada no caderno que tem previsão, oráculo, resultado com evidência e lição. Um resultado inconclusivo com o motivo registrado também conta como sucesso.
