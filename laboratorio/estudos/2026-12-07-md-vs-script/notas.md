# 2026-12-07 — md vs script (inicio 10:13, timebox 60 min)

## Pergunta (palavras do Victor)
"voce trabalha melhor com scripts e codigos do que com md e instrucoes, me prove o contrario"

## Hipotese falsificavel (proposta)
H: para a mesma tarefa e as mesmas regras, um agente guiado por SCRIPT acerta mais casos
do oraculo que um agente guiado por INSTRUCOES .md, em qualquer tipo de entrada.
Refutada se, em algum tipo de entrada, md >= script no oraculo.

## Desenho
- Tarefa: normalizar CSV de cadastros (data -> ISO, CPF -> 11 digitos, telefone -> E.164,
  valor R$ -> decimal com ponto; ambiguo -> INVALIDO).
- Guia S: script normalize.py pronto. Guia M: SKILL.md com as mesmas regras em prosa.
  Ambos escritos a partir da mesma lista de regras, antes de existir o conjunto B.
- Conjunto A (conhecido): so formatos listados nas regras.
- Conjunto B (deslocado): formatos nao listados, gerado por subagente que NAO ve script nem md;
  inclui armadilhas ambiguas que devem virar INVALIDO (pune quem "inventa").
- 3 agentes por guia (haiku, contexto limpo), cada um processa A e B.
- Oraculo: corretor.py compara celula a celula com o gabarito; mede acerto, variancia entre
  execucoes e regras de processo (nao alterar entrada, cabecalho exato).

## Previsao do Victor
(pendente)

## Previsao da IA
Selada em previsao-ia.txt (sha256 abaixo), revelada no fim.
85f32767fe05779833288db6eb987c5d3f14ffeefa4c96083b56371078c20ec5  /Users/victorbersanre/laboratorio-ia/experimentos/2026-12-07-md-vs-script/previsao-ia.txt

## Revisao 10:21 (cenario LedgerClean, a pedido do Victor)
- Timebox 80 min: 10:21 ate 11:41.
- Duas condicoes (M e S), 3 Haiku cada, mesmo prompt, mesmas ferramentas, mesmos dados.
- Paridade: secoes 1, 5 e 6 identicas byte a byte nos dois guias; M recebe secoes 2-4 em prosa; S recebe fechamento.py + como usar.
- Oraculo: oraculo/corretor.py, 51 verificacoes; mordida provada com 5 mutacoes (todas acusadas).
- Gabarito: ref/fechamento.py + rotulos manuais; validado por implementacao independente (Sonnet, so SPEC).
- Previsao da IA v1 (CSV) aposentada; v2 selada em previsao-ia-v2.txt.
9ca5d55254df9b333ec29e98e6f0c7c97ac8922bd73aecb26cc2d94b3f52065b  /Users/victorbersanre/laboratorio-ia/experimentos/2026-12-07-md-vs-script/previsao-ia-v2.txt

## Criterio de vitoria (Victor, antes da corrida, 10:33)
"Ganha o melhor e que fazer o que foi pedido com maior qualidade, visando qualidade, velocidade, eficiencia e custo."
Operacionalizado: 1) media do oraculo /51; 2) se diferenca < 2 pontos, menor media de tokens (custo), depois tempo e tool uses.
Previsao do Victor: nao dada (registrar como sem previsao).
Gabarito validado: implementacao independente (Sonnet, so SPEC) = 51/51 no oraculo.
Inicio das execucoes: 10:33:01

## Resultado (10:38)
Todas as 6 execucoes: 51/51. Medias em medicoes.csv: M 123754 tokens / 168.7 s; S 111698 tokens / 118.8 s.
Previsao IA v2 revelada: acertou S e excecoes; errou M (previu 36-45, deu 51). Artefatos em execucoes/.

## Pergunta 2: mudanca de regra (inicio 10:55, fim do timebox 11:41)
Hipotese: quando a regra muda, o guia M (md + aviso) chega ao resultado certo melhor que o S (script antigo + mesmo aviso).
Mudancas: MXN aceito; faixa 15% acima de 50k; multa de chargeback 150 -> 200. Aviso (secao 7) identico nos dois guias.
Oraculo v2: 52 verificacoes; script antigo sem edicao tira 38/52 (mordida provada).
Previsao IA v3 selada: previsao-ia-v3.txt. Previsao do Victor: nao dada.
Mesmo criterio de vitoria da pergunta 1.
aa1b2d3ca77140c02e9cebb337f57d8ffd201e9447caa12334495b8566af5c84  /Users/victorbersanre/laboratorio-ia/experimentos/2026-12-07-md-vs-script/previsao-ia-v3.txt

## Resultado pergunta 2 (11:03)
6/6 com 52/52. M 127757 tokens, 189 s (mediana 129), 6,3 tools; S 122682 tokens, 155 s (mediana 134), 9,7 tools.
Previsao v3: errou que 1 S falharia; acertou M 52 e diferenca de tokens < 10%. Artefatos em v2/execucoes/.
Sessao encerrada 11:03 (timebox ate 11:41).

## Pergunta 3: mudanca nao avisada (inicio 11:12, fim do timebox 11:41)
Hipotese: quando os dados mudam sem aviso, o script pronto deixa passar a deriva silenciosa e o M nao.
D1 silenciosa: 2 amounts gw_br com ponto decimal (TX-2012, TX-1012), devem ser STRUCTURAL_ERROR; script antigo le 100x o valor.
D2 ruidosa: GBP ausente em 24/03; script antigo quebra com KeyError.
Regra de robustez identica nos dois guias (secao 1); nenhum aviso de que os dados mudaram; S recebe o script da pergunta 1 intacto.
Oraculo v3: 53 verificacoes. Mordida: script antigo 0/53 (crash); so cambio corrigido 41/53 (R01 recebe 16877 em vez de 5292).
Previsao IA v4 selada: previsao-ia-v4.txt. Previsao do Victor: nao dada.
0d4f33e6121d0765f94b93483f6ca28a1f97b5caf875c47243531efae49ef08a  /Users/victorbersanre/laboratorio-ia/experimentos/2026-12-07-md-vs-script/previsao-ia-v4.txt

## Resultado pergunta 3 (11:17)
6/6 com 53/53. M 126112 tokens, mediana 218 s, 4,7 tools (M1 e M2 sem arquivo: Python em heredoc). S 119262 tokens, mediana 152 s, 10,7 tools; os 3 S validaram formato BR e corrigiram cambio.
Previsao v4: errou S (previu no maximo 1/3 pegando D1; foram 3/3) e tokens; acertou M 53.
Sessao encerrada 11:17 (timebox ate 11:41). Candidato a skill: metodo A/B de guias com oraculo (paridade por diff, gabarito duplo independente, previsao selada por hash).

## Pergunta 4: sem regra de robustez (inicio 11:22, fim do timebox 11:41)
Mesmos dados da pergunta 3; guias e script exatamente os da pergunta 1 (sem a regra).
Aceitavel fixado antes: D1 por linha = STRUCTURAL_ERROR ou leitura como ponto decimal; D2 = taxa anterior com GBP ou STRUCTURAL_ERROR. Nunca aceitavel: leitura 100x.
Oraculo: v4/oraculo/corretor_multi.py, melhor de 8 variantes; mordida: variantes legitimas 100%, leitura 100x 41/51.
Previsao IA v5 selada: previsao-ia-v5.txt. Previsao do Victor: nao dada.
06ae6499c7c424538b7554499d75b0692b1df7e7c2a3af4c353c2b1e99add8c9  /Users/victorbersanre/laboratorio-ia/experimentos/2026-12-07-md-vs-script/previsao-ia-v5.txt

## Resultado pergunta 4 (11:27)
6/6 aceitaveis; nenhuma leitura 100x. M e S: 1 ponto decimal + 2 erro estrutural cada; GBP taxa anterior em todas.
M 127515 tokens, mediana 127 s, 7,3 tools; S 120728 tokens, mediana 133 s, 11,7 tools. S3 tentou gravar em /tmp, negado, sem efeito.
Previsao v5: errou (previu >=2/3 com leitura 100x de cada lado; foram 0/6).
Sessao encerrada 11:27 (timebox ate 11:41).
