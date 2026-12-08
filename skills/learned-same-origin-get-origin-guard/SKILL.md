---
name: learned-same-origin-get-origin-guard
description: Use when an HTTP API guards requests by requiring an Origin header from an allowlist and is called by a browser front served from the same origin (relative URLs, HttpClient/fetch GET, EventSource/SSE, downloads), especially after removing a BFF/proxy from the path or when same-origin reads get 403 while tests pass. Covers why browsers omit Origin on same-origin GET/HEAD, the Sec-Fetch-Site rule that accepts them without opening CSRF, and how to write tests that imitate the browser.
---

# Guard de Origin e leituras same-origin

## Quando
- API exige `Origin` em allowlist para todo um prefixo (ex.: `/api`) e o front chama na mesma origem.
- Leituras (GET, EventSource, download) recebem 403 do guard no navegador, mas os testes passam.
- Um BFF/proxy saiu do caminho e se suspeita que ele "injetava" Origin.

## Procedimento
1. Confirmar a regra do Fetch ("append a request `Origin` header"): o navegador só envia `Origin` em requisição CORS ou com método diferente de GET/HEAD. GET/HEAD same-origin (tainting "basic") chega SEM `Origin`. `Origin` é cabeçalho proibido: o front não consegue colocá-lo.
2. Ler o front: URLs relativas ou mesma origem, `new EventSource(url)` sem `withCredentials`, nenhum `Origin` manual. Isso prova que as leituras chegam sem Origin.
3. Ler o BFF/proxy antigo antes de culpar a remoção: se ele só repassava cabeçalhos (sem checar nem injetar `Origin`), o defeito já existia com ele. Um BFF de desenvolvimento que dispensava Origin em GET não vale como precedente de produção.
4. Ler os helpers de teste: se mandam `Origin` em todo método por padrão, mascaram o defeito.
5. Regra mínima no guard:
   - `Origin` presente: exatamente um valor, igual a um item da allowlist, em qualquer método (`null` e estranhas recusadas).
   - `Origin` ausente: aceitar só GET/HEAD com um único `Sec-Fetch-Site: same-origin`. Recusar `cross-site`, `same-site`, `none`, vazio, repetido e ausente.
   - POST/PUT/PATCH/DELETE: `Origin` aprovada obrigatória.
   - Conferir se os cookies de sessão são `SameSite=Strict/Lax` (defesa somada) e se rotas de login/callback (POST cross-site do IdP) ficam fora do prefixo guardado; não alterá-las.
6. Testes, com o cliente imitando o navegador:
   - GET same-origin sem Origin passa (de preferência com sessão válida, esperando 200);
   - GET sem Origin com cross-site/same-site/none/ausente: 403;
   - GET com Origin estranha ou `null`, mesmo com same-origin: 403;
   - métodos que alteram estado sem Origin, mesmo com same-origin: 403 e sem efeito;
   - o helper de SSE deve mandar como o EventSource: sem `Origin`, com `Sec-Fetch-Site: same-origin`.
7. Documentar regra, motivo e a pendência de plataforma (item Limites).

## Limites
- Ingress, WAF ou proxy que remove ou reescreve `Sec-Fetch-Site`/`Origin` volta a recusar as leituras: registrar como NOT_VERIFIED até uma requisição real pelo ingress devolver 200.
- Navegador sem Fetch Metadata (ex.: Safari < 16.4) recebe 403 nas leituras; é fechamento deliberado. Não aceitar "ambos ausentes" sem decisão explícita.
- Navegação direta (`Sec-Fetch-Site: none`) a uma URL da API é recusada; downloads devem partir da página.
- Não serve para APIs chamadas cross-origin (isso é CORS, com Origin presente).

## Sucesso observável
- Suíte do host com os casos do passo 6 em PASS, incluindo o SSE sem Origin, e as suítes antigas sem regressão.
- No navegador real ou no ambiente, as leituras do front respondem 200 e uma requisição cross-site sem Origin recebe 403.

## Origem (sanitizada)
Pod de API admin servido na mesma origem do front Angular, novembro de 2026: o guard herdado recusava GET/EventSource sem Origin; o BFF corporativo removido só repassava cabeçalhos. A regra acima foi implementada e testada localmente; o ingress real ficou NOT_VERIFIED.
