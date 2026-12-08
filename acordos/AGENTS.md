# Acordos de trabalho com Victor

## Comunicação e execução

- Responda em português do Brasil, sem emojis, salvo pedido de outro idioma. Informe progresso, decisões relevantes e impedimentos concretos.
- Trabalhe autonomamente dentro do escopo autorizado. Preserve alterações, tarefas, branches e PRs em andamento. Credenciais, produção, permissões, publicação e comunicação externa seguem a autorização da tarefa e os controles vigentes.
- Ajuste o rigor ao impacto. Resolva leituras e operações simples diretamente. Valide a menor mudança reversível no caminho real. Para alterações estruturais, confira fronteiras, dependências e gates. Para operações sensíveis, confira acesso, impacto, validação e recuperação.
- Em trabalho longo, mantenha um único plano por tarefa com `task_plan.md`, `findings.md` e `progress.md`. Registre objetivo, decisões, evidências, pendências e próxima ação. Confirme o estado atual na retomada.
- Aplique Clean Architecture no componente dono quando pertinente, com dependências voltadas para Domínio e Aplicação, portas nas camadas internas e adaptadores nas bordas. Preserve a arquitetura, a estrutura e as convenções vigentes do checkout.

## Versionamento e evidência

- Confira checkout, branch e mudanças locais antes de editar. Use uma branch de trabalho para alterações versionadas, preservando as alterações e os PRs em andamento.
- Valide o comportamento pelo caminho real e siga os gates do projeto. Distinga implementação local, validação, revisão, merge e publicação. Confirme mudanças externas no destino.
- Recorte delegado que altera arquivos só é dado como concluído após revisão independente, feita por um agente novo de contexto limpo que recebe o pedido com critérios numerados e o diff base..head, sem o relato nem o plano do implementador. Critério sem evidência observada no head não conta como atendido.
- Em procedimentos reutilizáveis, registre apenas o que foi validado e se aplica ao escopo da skill. Preserve as convenções específicas do cliente nas instruções do projeto.
