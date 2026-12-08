---
name: learned-dotnet-host-module-mount
description: Use when moving the screens/endpoints of one ASP.NET Core host (e.g. Portal Despacho OpsAnalytics.Api or a domain repo's Screens/) into another host of the same .NET repo (e.g. Internal.Api as the single api-admin pod), especially when the repo has a hand-maintained .sln, packages.lock.json in locked mode, path-based architecture tests, and a multi-stage Dockerfile that cannot be built locally.
---

# Montar o módulo de um host .NET dentro de outro host

## Quando usar
- O comportamento já existe num host Web separado (ou em outro repo) e precisa responder pelo listener, fronteira, PathBase e sessão de outro host, sem segunda fronteira nem chamada HTTP.
- O repo usa `RestoreLockedMode`, um `.sln` editado à mão e testes que conferem arquivos por caminho.

## Procedimento
1. **Biblioteca por link, arquivos no lugar.** Crie `runtime/<modulo>/<Nome>.csproj` com `Sdk="Microsoft.NET.Sdk.Web"`, `OutputType=Library` e `<Compile Include="..\..\hosts\<Host>\Screens\**\*.cs" Link=...>` excluindo só o `Program`/aplicação do host original. Manter os arquivos onde estão preserva testes de arquitetura por caminho e âncoras de mutation-check. Quando o código vier de OUTRO repo, copie com diff mínimo (namespace, seção de configuração, adaptador de sessão) e prove o diff (`diff -r` contra a fonte; SQL emitido idêntico). Quando a cópia junta arquivos de várias pastas da fonte (`hosts/`, `src/`, `review/`), `diff -r` não serve: compare cada arquivo com o homônimo de menor diff em `git ls-files` da fonte (script Python, não loop zsh, que quebra caminhos com espaço) e liste os sem homônimo; núcleos e ativos devem dar 0 linhas, o resto só composição.
2. **Raiz de composição do módulo** com `Bind(IConfiguration)`, `Register(IServiceCollection)`, `Map(IEndpointRouteBuilder)` e uma sonda de readiness. Os endpoints recebem `IEndpointRouteBuilder`, não `WebApplication`, para herdar PathBase/fronteira do host.
3. **Sessão por porta.** Declare na Apresentação do módulo uma porta (ex.: `IScreenHttpSessions`) e implemente o adaptador na Infraestrutura do host sobre a sessão/matriz que o host já usa. Se o host não oferece lease de commit, revalide antes e depois do caso de uso e documente a divergência.
4. **Configuração fail-closed** sob chaves do host; valor inválido recusa a partida (exit 2), ausente responde 503 estável. Ignore e documente chaves do host antigo (listener, Origin, fronteira).
5. **`.sln` malformado:** se houver `Project(...)` sem `EndProject`, NÃO use `dotnet sln add` (ele descarta essas entradas e quebra o parse, MSB5023). Acrescente as linhas `Project`/`EndProject` e as configurações à mão e confira com `dotnet build <sln>`.
6. **Locks:** o grafo do host mudou → regenere o `packages.lock.json` de cada suíte que referencia o host (copiar o lock de uma suíte irmã com as mesmas referências e restaurar). Se `--force-evaluate` regravar locks não relacionados, reverta-os e confirme com `dotnet restore --locked-mode`. Compare com a base: NU1004 que já existia na base é preexistente. `dotnet restore --locked-mode` sem `--force` pode responder "todos os projetos estão atualizados" pelo cache de `obj/` e não acusar lock velho: confirme sempre com `--locked-mode --force`. Em merge com conflito em locks, pegue o lado `--ours`, rode `--force-evaluate` só no host e nas suítes em conflito, depois rode `--locked-mode --force` para achar as suítes dependentes que ficaram sem conflito mas velhas (NU1004), e reverta as faixas de versão de projeto que o `--force-evaluate` regravou em locks fora do recorte.
7. **Dockerfile sem Docker:** confira que o estágio de build copia todo `ProjectReference` e todo `Compile Include` por link (inclusive arquivos fora da pasta do projeto). Emule o estágio copiando para uma pasta temporária exatamente os `COPY` e rodando os mesmos `RUN`; rode também na base como controle negativo. Binários nativos (ex.: `xsltproc`) entram no estágio runtime com verificação como usuário não root.
8. **Testes pelo host real**, com stores dublados na porta: cada rota e verbo, 401 sem sessão, 403 sem feature, 403 Origin/Host, 400/413/415, config inválida → exit 2, readiness `ok/unavailable/not_configured`. Faça controle por mutação em 3+ pontos da nova composição.

9. **Armadilhas vistas:** em minimal API, `(HttpContext h) => Task<IResult>` vira RequestDelegate e o resultado é descartado (ASP0016) — acrescente um segundo parâmetro (ex.: `CancellationToken _`). Testes de SSE: defina `HttpClient.Timeout`, senão uma mutação que derruba o gate trava a suíte em vez de reprovar.

## Limites
- Não traduzir SQL/XSL nem trocar fonte de dados no mesmo recorte; divergência de fonte vira pendência com arquivo:linha.
- Emulação de Docker não prova a imagem: registre `docker build` como NOT_RUN.
- Merge de dois lados que mexeram no mesmo record: o auto-merge pode duplicar membros adicionados pelos dois (ex.: construtor sem parâmetros) sem marcar conflito; o build acusa. Leia o diff final dos arquivos auto-mesclados do host.
- Retomada de parcial em worktree compartilhado: releia `git log`/`git status` logo antes de commitar (outra sessão pode ter commitado o mesmo parcial) e commite só os caminhos que você criou (`git add -- <paths>`).

## Sucesso observável
Build da solução em modo travado sem erros; suíte do módulo PASS pelo host; suítes existentes do host PASS; emulação dos estágios com exit 0 na candidata e falha na base quando havia COPY faltante.

## Origem
Portal Despacho, 10/11/2026, recortes M1 (OpsAnalytics no Internal.Api), M2 (telas do Operation) e M3 (Docs/Planning: cópia de hosts/, src/ e review/ conferida por homônimo), branch AS2-OBS-api-admin-pod-unico-interno-20261110. Evidências: InternalOpsReports 53/53 e InternalAdminOperationScreens 539 checagens; MSB5023 observado com `dotnet sln add`.
