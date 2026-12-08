# Peças de terceiros usadas no fluxo

Não são copiadas para cá: instalam-se da origem. Versões conferidas em 08/12/2026 (`~/.claude/plugins/installed_plugins.json` e cabeçalho das skills).

## Plugins (Claude Code)

| Plugin | Marketplace / origem | Versão | Papel no fluxo |
|---|---|---|---|
| superpowers | `obra/superpowers-marketplace` | 7.0.1 | brainstorming, debugging sistemático, planos |
| ecc | `affaan-m/ECC` | 2.2.3 | agentes revisores, GateGuard (hook de fatos antes de editar) |
| ponytail | marketplace ponytail | 5.3.3 | tamanho da solução (lite/full/ultra); a barra é o mod `nivel-ponytail` |
| filetree | `data-goblin/claude-code-filetree` | 0.9.2 | árvore de arquivos; dependência de `nivel-ponytail` |
| alest-observability | `alest-github/Alestreability` | 0.5.1 | `/meu-uso` |
| serena, context7, microsoft-docs, oracledb, code-review, code-simplifier, claude-md-management, csharp/typescript/php-lsp | `claude-plugins-official` | ver arquivo de instalados | apoio de código e documentação |

## Skills de terceiros em `~/.claude/skills`

| Skill | Origem | Observação |
|---|---|---|
| planning-with-files | `OthmanAdi/planning-with-files` | o hook `SessionStart` do settings chama o script dela |
| last30days | `mvanhorn/last30days-skill` | 4.9.0 |
| reverse-engineer-anything | `morluto/rea` | acompanha o MCP `rea` |
| context-compression | origem não registrada | usada nos resumos de retomada |

`skills/learned-debugging-feedback-loop` (neste repo) é derivada de skills de Matt Pocock, com a licença MIT original junto.
