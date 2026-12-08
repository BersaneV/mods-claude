# Lições gerais do laboratório

Extrato das lições de `~/laboratorio-ia/caderno.md` que valem para qualquer projeto. O caderno continua sendo o diário completo (com sessões de projeto e dados de cliente) e fica fora do repositório. Uma lição nova que vale para qualquer projeto entra aqui também.

Formato: AAAA-MM-DD — lição — evidência

- 2026-12-07 — sem regra escrita, agentes corretos divergem entre leituras razoáveis; a regra serve para dar consistência, não só segurança — estudo md vs script, parte 4: 6/6 aceitáveis, mas 2 resultados diferentes
- 2026-12-07 — em 3 cenários (base, regra avisada, deriva não avisada) md e script empataram no teto (18/18 execuções certas); o script pronto só economizou 5-10% de tokens e custou 2x mais chamadas quando precisou ser consertado; o que decidiu foi a especificação fechada, não o formato — estudo md vs script, partes 1-3
- 2026-12-07 — com uma regra de robustez escrita no guia, o modelo pequeno audita o script herdado em vez de confiar nele; o risco de script desatualizado em silêncio não apareceu quando havia um crash junto — estudo md vs script, parte 3
- 2026-12-07 — mudança de regra avisada consome a vantagem do script pronto: o modelo pequeno edita o script certo, mas gasta mais chamadas; ganho de tokens caiu de 10% para 4% — estudo md vs script, parte 2
- 2026-12-07 — com ferramentas, instrução .md bem especificada vira código pelo próprio agente; script pronto ganha só em eficiência (~10% tokens), não em qualidade — estudo md vs script, parte 1
- 2026-12-07 — oráculo: o esperado sai do sistema antigo executado, não da leitura do código; e o oráculo só vale depois de falhar na versão errada e passar na correção (prova de mordida) — oráculos de front contra o legado: divergências que a leitura dava como iguais
- 2026-12-04 — oráculo: rode o sistema antigo de verdade e troque só a dependência externa (parceiro, fonte, caixa de e-mail) por um simulador; a saída dele vira a entrada idêntica do sistema novo, e a comparação fica exata — duas comparações legado x moderno com entrada idêntica, todas iguais e mutação detectada
- 2026-12-07 — oráculo: para estender um golden master já validado, acrescente modos em arquivos novos e prove com SHA-256 antes/depois que o oráculo antigo não mudou — extensão de golden master sem regressão
- 2026-12-07 — oráculo: golden master de exibição precisa usar a ordenação (colação) real do banco do sistema antigo; regra "primeiro da lista" herda qualquer diferença de ordem — a leitura de código concluiu "igual", a execução mostrou o outro arquivo do par
- 2026-12-07 — quando uma regra sai do navegador para o servidor, rode o servidor antigo com a entrada nova do front; o que quebrar mostra o que o servidor precisa assumir — oráculo de envio de arquivos
- 2026-12-04 — antes de descartar um card de correção, rodar o teste RED do próprio card contra o código atual — 3/5 falham no código mergeado, 5/5 passam na correção
- 2026-12-04 — conferir o que uma métrica contou, não só o total: o script contava como meus os textos que a IA escreveu para outras sessões — "Pronto quando" caiu de 5 para 1 depois do filtro
- 2026-12-04 — a melhoria aparece quando a orientação está fresca e some fora do contexto treinado — horários próximos da orientação melhoraram; fim da noite voltou ao padrão antigo

O estudo completo está em `estudos/2026-12-07-md-vs-script/` (`notas.md` resume; `oraculo/` é o oráculo usado).
