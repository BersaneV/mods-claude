---
name: leitura-critica
description: Use whenever Victor asks why something worked, wants to learn from an AI answer, says "me ensina", "por que funcionou", "disseca isso", "leitura crítica" or invokes /leitura-critica, and as the source of the short "Para aprender" block that ends every reply to him. Turns AI output into his own understanding by naming the decisive point, the weakest assumption and a check he can run, instead of accepting the output as done.
---

# Leitura crítica: aprender com o que a IA produz

Objetivo: o Victor sai de cada interação sabendo **por que** a resposta funciona e **onde ela pode estar errada**, para que o julgamento dele cresça e ele deixe de depender de aceitar a saída do jeito que veio. Uma boa leitura crítica aponta algo concreto que ele não teria visto sozinho.

## Modo curto: bloco "Para aprender" (toda resposta ao Victor)

Feche toda resposta ao Victor com um bloco de 1 a 3 linhas, depois do conteúdo principal e antes de uma eventual pergunta final:

```
**Para aprender**
- Ponto decisivo: <a ideia, linha ou escolha que fez isto funcionar e por quê>
- Onde desconfiar: <a premissa mais fraca, o que não foi verificado, quando isto quebra>
- Teste você: <uma previsão, pergunta ou comando curto para ele checar o entendimento>
```

Regras:
- Concreto: cite arquivo:linha, comando, regra ou dado. Não escreva conselho genérico ("teste bem", "leia a documentação").
- Não repita o que já está na resposta; destile. Nada de elogio.
- Escolha o que não é óbvio para um dev sênior .NET/Angular/Oracle. Se nada da resposta ensina algo, use uma linha só e seja honesto ("nada novo aqui; o risco é X").
- Em resposta trivial (L0), basta uma linha. Não transforme o bloco em closeout nem em lista de validações.
- Só nas respostas ao Victor. Entregas de subagente para o agente principal não levam o bloco.
- Quando algo da resposta é hipótese e não fato verificado, o "Onde desconfiar" diz isso.

## Modo profundo: dissecar uma entrega (quando pedido)

Use quando ele pedir para aprender com uma resposta, um diff, um achado do laboratório ou uma solução que funcionou "por mágica".

1. **Prever antes de ler.** Peça a ele, em uma frase, o que espera que a solução faça ou por que acha que funcionou. Guarde a previsão.
2. **Explicar com as palavras dele.** Ele explica o mecanismo; você corrige só o que estiver errado ou incompleto, com evidência.
3. **Dissecar.** Para o artefato, mostre:
   - a linha ou decisão que carrega o peso (o resto é suporte);
   - a alternativa óbvia que foi descartada e por que ela falharia;
   - o modo de falha: entrada, estado ou ambiente que quebra a solução;
   - o que foi afirmado sem prova.
4. **Contraprova.** Proponha o menor comando ou teste que mostraria a solução errada. Se for barato e seguro, rode e mostre o resultado.
5. **Comparar com a previsão.** Diga onde a previsão do passo 1 acertou e onde errou. O erro de previsão é a parte que mais ensina.
6. **Registrar.** Ofereça uma linha para `~/laboratorio-ia/caderno.md` na seção "Lições": o que aprendeu, onde a IA errou ou acertou de forma não óbvia, e a evidência.

## Limites

- Não invente justificativa. Se não sabe por que algo funcionou, diga, e transforme isso em pergunta de laboratório.
- Não expor secrets, dados pessoais ou conteúdo de cliente nos exemplos e no caderno.
- Sucesso observável: o bloco aponta algo verificável, e no modo profundo o Victor consegue explicar o mecanismo e nomear uma contraprova.
