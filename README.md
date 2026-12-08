# mods-claude

Tudo o que criamos para o fluxo de trabalho com Claude Code e Codex e que vale para qualquer projeto: acordos, mods, agentes, skills, oráculo, laboratório e métricas. Material de um projeto específico fica no repositório desse projeto.

O repositório é a fonte. Os caminhos onde Claude Code e Codex procuram cada item são links para cá (lista em `links.txt`). Editar no lugar de sempre (`~/.claude/...`) é editar aqui; `git status` mostra a mudança.

## Uso

```bash
./instalar.sh --verificar   # confere que cada link aponta para o repo (sai com 1 se não)
./instalar.sh               # cria os links que faltam; o que estiver no caminho vai para ~/.claude/backups/
```

Item novo: coloque-o na pasta certa, acrescente a linha `caminho/no/repo|~/caminho/do/link` em `links.txt` e rode `./instalar.sh`.

## Mapa

### Acordos (`acordos/`)
| Arquivo | Ligado em | O que é |
|---|---|---|
| `CLAUDE.md` | `~/.claude/CLAUDE.md` | acordos de trabalho que o Claude lê em toda sessão: L0-L3, subagentes e `revisor-recorte`, clean architecture, "Para aprender", decisão visível, oráculo antes de confiar, laboratório |
| `AGENTS.md` | `~/.codex/AGENTS.md` | acordos do Codex em versão condensada (16 linhas): comunicação, rigor, plano em arquivos, clean architecture, branch, evidência e revisão independente. O detalhe (L0-L3, contrato de subagentes, criação de skills, continuidade, "Para aprender", laboratório) está só no `CLAUDE.md` |

### Mods (`mods/`), ligados em `~/.claude/mods-victor/<mod>`
| Mod | Versão | O que faz | Testes |
|---|---|---|---|
| `decisao-destacada` | 0.4.0 | pinta as linhas `**Decisão sua:**` e o "Para aprender"; fixa a decisão aberta acima do prompt | 6 |
| `conversa-guiada` | 0.1.0 | pede explicação antes de mensagem a terceiros; trata "consegue X?" como pergunta | 3 |
| `vigia-de-frentes` | 0.1.0 | avisa quando outra sessão está ativa no mesmo projeto | 3 |
| `nivel-ponytail` | 0.2.0 | barra acima da caixa de mensagem com o nível do ponytail e o botão do filetree | 2 |
| `registro-decisoes` | 0.1.0 | registro permanente de decisões e fatos por projeto, na instrução fixa de cada sessão | 33 + 9 (Python) |
| `equipe` | 0.1.0 | painel "Agentes" (`/equipe`): cada subagente da sessão como um claudinho na sua cor, que anda enquanto roda, para quando espera (teammate entre turnos) e fica cinza se falhou, parou ou ficou sem notícia; com missão, estado, conclusão e uma mini-árvore dos arquivos que alterou (marcador na cor dele) e leu (esmaecidos, sob "Mostrar lidos") | 35 |

`registro-decisoes` **não está em `CLAUDE_CODE_PLUGIN_DIRS`**: está versionado e testado, mas desligado. Para ligar, acrescente `~/.claude/mods-victor/registro-decisoes` a essa variável no `~/.claude/settings.json`.

Testar um mod: `claude plugin validate <pasta>` e `claude plugin test <pasta>`.

### Agentes (`agentes/`), ligados em `~/.claude/agents/`
| Agente | Papel |
|---|---|
| `revisor-recorte` | revisão independente de todo recorte que altera arquivos; recebe só pedido, critérios e base..head; confere também o oráculo (passo 8) |

### Skills (`skills/`)
Próprias do fluxo, ligadas em `~/.codex/skills/` e `~/.claude/skills/`:
- `leitura-critica`: o bloco "Para aprender" e o modo profundo de dissecar uma entrega.
- `laboratorio`: `/laboratorio`, exploração por hipótese falsificável, previsão, oráculo antes da teoria e registro no caderno.
- `especificar`: `/especificar`, transforma um pedido vago em pedido com "Pronto quando".

Aprendidas (`learned-*`), procedimentos comprovados que servem fora do projeto onde nasceram:
`ci-gitops-image-drift`, `debugging-feedback-loop`, `dotnet-affine-lease-probe`, `dotnet-host-module-mount`, `dotnet-record-config-binding`, `instrucao-sem-dupla-leitura`, `limpeza-repo-oraculo-imagem`, `merge-foreign-copies-base`, `nuget-closure-binary-compat`, `pg-oracle-extracao-dinamica`, `pg-to-oracle-legacy-sql`, `pinned-binary-provisioning`, `same-origin-get-origin-guard`, `saml-sp-aspnetcore`, `worker-servico-agendado`, `xsltproc-untrusted-input`.

Critério de corte: entra a skill cujo procedimento serve a outro projeto, mesmo que tenha nascido num projeto e o cite como origem ou exemplo. Fica fora a que só faz sentido com a estrutura de um projeto (repositórios, telas, motor legado, ambientes dele).

### Oráculo
O oráculo não é um arquivo só: é a regra "oráculo executável antes de confiar" e as peças que a aplicam.
- regra: `acordos/CLAUDE.md`, seção "Aprendizado em toda resposta e laboratório";
- quem confere: `agentes/revisor-recorte.md`, passo 8 (integridade, mordida e cobertura do oráculo);
- como construir: `skills/laboratorio`; exemplo de oráculo de imagem em `skills/learned-limpeza-repo-oraculo-imagem`;
- exemplo completo: `laboratorio/estudos/2026-12-07-md-vs-script/oraculo/`.

### Laboratório (`laboratorio/`)
- `licoes-gerais.md`: lições do caderno que valem para qualquer projeto.
- `metricas-uso.py` (ligado em `~/laboratorio-ia/`): mede como a IA é conduzida a partir das sessões locais.
- `estudos/2026-12-07-md-vs-script/` (ligado em `~/laboratorio-ia/experimentos/`): instrução .md ou script pronto, com oráculo e resultados.

### Recortes (`recortes/`)
- `metricas.py` (ligado em `~/.claude/recortes/`): registra e mostra as métricas das decisões do `revisor-recorte`. Os dados (`decisoes.jsonl`) ficam ao lado do link, fora do repo.

### Hooks e configuração
- `hooks/retomar-plano.pl` (ligado em `~/.codex/hooks/`) e `hooks/codex-hooks.json` (ligado em `~/.codex/hooks.json`): no início de sessão do Codex, avisa o diretório do plano ativo (`.planning/<id>`, com `task_plan.md`, `findings.md` e `progress.md`) do projeto aberto, quando `PLAN_ID` está definido ou `.planning/.active_plan` aponta para o único plano existente. Não injeta o conteúdo do plano.
- `config/settings.modelo.json`: retrato do `~/.claude/settings.json` de 08/12/2026, **sem** senha, sem itens de projeto e sem o bloco `autoMode` (gerado pelo app para cada projeto). É referência para montar outra máquina, não um link: o app reescreve o settings o tempo todo.
- `TERCEIROS.md`: plugins e skills de terceiros do fluxo, com origem e versão.

## O que fica de fora, e por quê
| Fora | Motivo |
|---|---|
| `impacto-camadas`, `despacho-observabilidade`, `despacho-recorte` e as `learned-*` de Portal Despacho/GOL | são de um projeto; pertencem ao repositório dele |
| `~/laboratorio-ia/caderno.md` e os demais experimentos (18 GB) | diário com dados de projeto e cliente; as lições gerais estão em `licoes-gerais.md` |
| `decisoes.jsonl`, `linha-de-base.md` dos recortes, linhas de base de uso | dados medidos, não ferramenta; têm conteúdo de projeto |
| tarefa agendada `reanalise-uso-ia-2026-12-18` | execução única e datada |
| senhas do `settings.json` | nunca entram no repositório |
| plugins e skills de terceiros | instalam-se da origem (`TERCEIROS.md`) |
