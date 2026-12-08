---
name: especificar
description: Use when Victor invokes /especificar, or asks to "especificar", "melhorar meu prompt", "deixa esse pedido claro", "como eu peço isso", or pastes a draft order or a message from a colleague asking what to send. Turns a vague request into a specified one (what exactly and what stays out, when it is done, what remains his decision), asking him only for what he alone knows. For L2/L3 work (several components, a delegated recorte, production, data) it writes a short spec.md file instead of a paste-ready message, and the order becomes "execute the spec.md and stop at the checkpoint". Advisory first, it never executes the task until he confirms the specified version.
---

# Especificar

O Victor conhece bem o domínio e, por isso, generaliza: na cabeça dele "corrige esses pontos" já vem com escopo, limite e critério, mas só as palavras chegam. A IA preenche o resto com suposições plausíveis, o escopo cresce e o prazo some. Esta skill transforma o rascunho numa ordem especificada **antes** de qualquer execução.

Especificar não é escrever mais. São três respostas em três linhas.

## Passo 1: classificar o rascunho

- **Pergunta ou exploração** ("me explica", "o que é", "me dá o mapa", "por que"): aberto é bom. Só confira se diz qual decisão ele precisa tomar e se deixa claro "não altere nada". Ajuste mínimo e devolva.
- **Ordem ou execução** ("faz", "corrige", "termina", "consegue corrigir?", "valida", "merge"): siga os passos abaixo. Pergunta de capacidade ("consegue X?") é ordem disfarçada; trate como ordem.
- **Pedido de veredito** ("posso mergear?", "dá para subir?", "está pronto?"): é uma decisão dele apoiada em evidência. Especifique como pedido de veredito sem executar a ação: "sem <ação>, me diga para cada item: pode / não pode / depende de X, com evidência e o que não foi verificado". A ação em si continua decisão dele.
- **Mensagem de terceiro colada** (colega, cliente, outra IA): separe cada pedido distinto da mensagem, um por linha. Sinalize o de maior risco (segurança, dados, produção, credencial) mesmo que não seja o pedido principal. Cada pedido vira uma ordem separada, e o Victor escolhe quais entram agora.

## Passo 2: as três respostas obrigatórias (ordens e vereditos)

Para pergunta ou exploração, não se aplicam: valem só "qual decisão" e "não altere nada" do Passo 1.

1. **O quê exatamente, e o que fica fora.** Itens nomeados (PR, tela, arquivo, ponto 1 e 2), não "esses pontos" ou "tudo". Uma linha "Fora do escopo" para o que é tentador mas não entra agora.
2. **Até onde.** Um "Pronto quando: <comando, tela, query, teste ou log> mostrar <X>". Em tarefa longa, também uma parada intermediária: "Para e me mostra depois de <Y>".
3. **O que é decisão dele.** O que a IA deve trazer em vez de decidir: mudar branch alheia, ampliar escopo, ação irreversível, divergência do legado, cortar critério.

Opcionais, só quando mudam o resultado:
- **Minha hipótese:** o que ele acha e por quê. Transforma busca aberta em confirmação ou refutação.
- **Já descartei:** o que não precisa ser reinvestigado.
- **Oráculo:** se existir, "não altere o oráculo; se achar que está errado, pare e traga".
- **Me devolve:** o formato de retorno, por exemplo "resultado, evidência e o que não foi verificado".

## Passo 3: preencher sem inventar

- Use o que já está na conversa, no repositório ou no rascunho para preencher. Cite de onde veio.
- O que só o Victor sabe (prioridade, prazo, o que pode ficar para depois, acordos com outras pessoas) não se inventa. Pergunte, no máximo 3 perguntas, todas de uma vez.
- Sugestão de resposta só quando o contexto aponta uma única opção. Quando há duas ou mais plausíveis (por exemplo, dois conjuntos de PRs), liste as opções sem marcar padrão: uma sugestão escolhida por você tende a ser confirmada por inércia.
- Em pedido com urgência ("logo", "rápido"), pergunte se existe horário real de corte, em vez de presumir.
- Campo que depende de uma pergunta fica como `<preencher>` na versão, ao lado da pergunta correspondente. Se ele mandar seguir sem responder, mantenha o `<preencher>` e diga o risco em uma linha.

## Passo 4: devolver

Escolha o formato pelo tamanho do pedido:
- **Pergunta, L0 ou L1** (uma alteração pequena, um arquivo, uma resposta): versão para colar, no formato abaixo.
- **L2 ou L3** (vários componentes ou repositórios, recorte delegado a outra sessão ou subagente, produção, dados, migração): arquivo `spec.md`, conforme o Passo 4b. Na dúvida, pergunte em uma linha qual dos dois ele quer.

Formato da versão para colar:

```
**Tipo:** <ordem | veredito | pergunta | mensagem de terceiro (N pedidos)>, com qualificação livre se ajudar ("ordem disfarçada de pergunta")
**Faltava:** <quais das três respostas o rascunho não tinha>

**Versão especificada** (para colar ou confirmar):
<o pedido reescrito, curto, nas palavras dele, sem jargão novo>

**Perguntas** (só se necessário, máximo 3, cada uma com sugestão):
1. ...
```

Regras da versão especificada:
- Mantenha a voz e o vocabulário dele. Não transforme em documento.
- Em geral de 3 a 8 linhas. Se passar de 12, o pedido provavelmente são dois; proponha separar.
- Sem pressão de tempo implícita ("termine logo", "rápido"). Se houver prazo real, escreva como restrição com pedido de corte: "precisa caber até HH:MM; liste o que sai do escopo para caber e eu escolho".
- Pedido de status vira: "Só status, sem acelerar nem mudar o plano: critérios que passaram, que faltam e o que bloqueia."
- Pedido de certeza ("tem 100% de certeza?", "não vai ter regressão?") vira pedido de evidência: "qual a evidência, o que não foi verificado e qual a contraprova?".

## Passo 4b: spec.md para L2 e L3

A especificação vive num arquivo, não na mensagem; o prompt só aponta para ela. Em migração com legado, o comportamento já está especificado pelo AS-IS e pelos oráculos: o spec.md especifica o escopo, não reescreve o comportamento.

Onde gravar: na pasta de planejamento do projeto, se existir (no Portal Despacho, `.planning/<AAAA-MM-DD>-<recorte>/spec.md` na pasta externa, fora dos repositórios GOL). Sem pasta de planejamento, pergunte onde. Nunca grave dentro de um repositório versionado sem branch própria. Gravar o spec.md não é executar a tarefa.

Modelo (no máximo uma tela; se passar, são dois recortes, proponha separar):

```
# <recorte>
Itens: <ids ou nomes exatos>                 Fora: <o que fica para depois>
Parte de: <arquivo, lista ou sessão de origem, com caminho>
Fonte do comportamento: <legado arquivo:linha> ou <oráculo existente>
Pronto quando: <comando, teste, tela ou query> mostrar <X>
Para e me mostra depois de: <marco intermediário>
Decisão do Victor: <prioridade, divergência do legado, corte de escopo, ação irreversível>
Não cortar: <AS-IS, HTML aprovado, oráculo, validações>
Oráculo: não altere; se achar que está errado, pare e traga.
Me devolve: resultado, evidência e o que não foi verificado.
```

- Campo que só ele sabe fica `<preencher>`, com a pergunta correspondente na resposta. As linhas "Pronto quando" e "Decisão do Victor" devem sair das palavras dele; se vierem só de você, diga isso.
- Quem mudar o escopo durante a execução atualiza o spec.md primeiro.

Na resposta, mostre o caminho do arquivo, o conteúdo, as perguntas e o prompt de execução, de uma linha:

```
Execute <caminho>/spec.md até o marco "Para e me mostra" e pare.
```

## Passo 5: só executar depois de confirmar

Não execute a tarefa nesta etapa, nem responda a uma pergunta só de leitura: a skill entrega o pedido especificado, não a resposta. Exceção: se ele invocou com "e já responde" ou "e já faz", execute a versão especificada logo em seguida, mostrando-a antes. Quando ele confirmar ("manda", "isso", "pode") ou corrigir, execute a versão confirmada, na sessão atual ou colando na sessão indicada por ele. Se ele invocou a skill só para aprender, não execute.

## Exemplos

Rascunho: "consegue corrigir esses pontos?" (depois de colar a mensagem de um colega com 3 pedidos)

```
**Tipo:** ordem disfarçada de pergunta, sobre mensagem de terceiro (3 pedidos)
**Faltava:** quais pontos, até onde, e se pode mexer na branch do colega

**Versão especificada:**
Corrija os pontos 1 e 2 da mensagem. O ponto 3 fica fora por agora.
Pronto quando: os testes da regra de Base Origem passam e a tela em HOM não mostra "undefined".
Se precisar alterar a branch do colega ou ampliar o escopo, me pergunte antes.
Me devolve: o que mudou, a evidência e o que não foi verificado.

**Perguntas:**
1. O ponto 3 (exposição de token no log) é segurança: tratar antes dos outros? Sugestão: sim, só diagnóstico, sem alterar dados.
```

Rascunho: "termine tudo, quero 100% de acerto"

```
**Tipo:** ordem
**Faltava:** o que é "tudo", critério de pronto, o que é decisão sua

**Versão especificada:**
Termine <itens nomeados>. Fora do escopo: <o que fica para depois>.
Pronto quando: <comando ou tela> mostrar <resultado>.
Para e me mostra depois de <marco intermediário>.
Antes de ampliar escopo, mexer em branch alheia ou fazer algo irreversível, me pergunte.

**Perguntas:**
1. Quais itens são "tudo"? Opções da conversa: <conjunto A> ou <conjunto B>.
2. O que pode ficar para amanhã? Sugestão, só se a conversa apontar um único candidato: <item de menor risco>.
```

## Sucesso observável

A versão especificada responde às três perguntas, não contém fato inventado, cabe em poucas linhas, e o Victor consegue dizer, olhando só para ela, o que vai ser feito, onde para e o que ainda é decisão dele.
