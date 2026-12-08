---
name: learned-saml-sp-aspnetcore
description: Use when adding or reviewing a SAML 2.0 service provider login (SP-initiated, HTTP-POST response, Entra ID or another IdP) in an ASP.NET Core / .NET 8 app with ITfoxtec.Identity.Saml2, especially next to an existing OpenID Connect handler, or when writing tests for SAML response validation (signature wrapping, replay, InResponseTo, audience, key rotation). Covers what the library does NOT validate, the IdentityModel 7.x/8.x package closure, the cross-site correlation cookie and how to prove the tests detect regressions.
---

# SAML 2.0 SP em ASP.NET Core com ITfoxtec (núcleo)

## Quando
Login SAML como `RemoteAuthenticationHandler<TOptions>` próprio (sem `ITfoxtec.Identity.Saml2.MvcCore`), resposta por POST no `CallbackPath`, sessão emitida pelo cookie scheme já existente.

## Pacotes
- `ITfoxtec.Identity.Saml2` 4.21 exige `Microsoft.IdentityModel.Tokens.Saml` 8.x; `Microsoft.AspNetCore.Authentication.OpenIdConnect` 8.0.x pede 7.1.2. O restore aceita o fechamento misto, que não é suportado. Referenciar explicitamente TODOS (`Abstractions`, `Logging`, `Tokens`, `JsonWebTokens`, `Protocols`, `Protocols.OpenIdConnect`, `Xml`, `Tokens.Saml`, `System.IdentityModel.Tokens.Jwt`) na mesma 8.x e conferir em `obj/project.assets.json` de cada consumidor que só existe uma versão.
- Fixar `System.Security.Cryptography.Xml` em versão sem alerta (`dotnet list package --vulnerable --include-transitive` antes e depois).
- Todos os projetos que referenciam a biblioteca precisam de lock regenerado; conferir o diff de cada lock e o `--locked-mode` de todos.

## O que a biblioteca valida e o que falta
Valida (em `Saml2PostBinding.Unbind`): exatamente uma `Assertion` de topo, assinatura sobre ela isolada, referência apontando para a raiz, lista de algoritmos permitidos, emissor da `Response`, audiência, validade.
Conferir por conta própria, falhando fechado:
1. Emissor da ASSERÇÃO (`Saml2SecurityToken.Assertion.Issuer`): a biblioteca só compara o `Issuer` da `Response`, que fica fora da assinatura quando só a asserção é assinada.
2. `Destination` e `InResponseTo` da `Response` também ficam fora da assinatura: exigir os mesmos valores no `SubjectConfirmationData` assinado (`Recipient`, `InResponseTo`) e no estado protegido.
3. Validade: a biblioteca usa o relógio do sistema com 5 min de tolerância. Repetir `NotBefore`/`NotOnOrAfter` de `Conditions` e do `SubjectConfirmationData` com o `TimeProvider` e a tolerância desejada.
4. Digest: a lista de algoritmos cobre o método de assinatura, não o `DigestMethod`; recusar SHA-1 por checagem estrutural.
5. Exigir assinatura na própria asserção (a biblioteca aceita só a `Response` assinada).
6. Claims: montar a identidade direto dos `Saml2AttributeStatement` da asserção validada (tipo = nome do atributo); não há mapeamento a desligar.
7. Exceções da biblioteca carregam valores (emissor etc.): capturar e devolver um código fixo, sem inner exception.

## Pedido e estado
- `Saml2AuthnRequest` grava `Uri.ToString()`: uma ACS que é só a origem ganha `/` no final e deixa de casar com a Reply URL gravada. Sobrescrever `ToXml()` e gravar a string configurada; comparar `Destination`/`Recipient` por `OriginalString`.
- O retorno é POST cross-site: cookie Lax/Strict não chega. Estado no `RelayState` protegido por DataProtection (retorno, ID do pedido, ACS, expiração pelo `TimeProvider`) mais cookie de correlação `SameSite=None; Secure; HttpOnly; Path=/`.
- O cookie apagado é só instrução ao navegador: guardar os IDs de pedido consumidos em memória para recusar replay do mesmo POST.
- Certificados do IdP: buscar metadados só no primeiro login, cache, uma leitura por vez, intervalo mínimo entre recargas disparadas por falha de assinatura (rotação sem amplificação), 503 sem certificados.

## Disponibilidade (o retorno é um POST anônimo)
Quem chama `/login` recebe estado e cookie válidos; tudo o que roda antes da assinatura é alcançável por anônimo.
- Consumir o ID do pedido na guarda de replay só DEPOIS da validação completa (assinatura incluída) e imediatamente antes da admissão. Consumido antes, um anônimo enche a guarda com respostas lixo e todo login legítimo recebe recusa até o estado vencer.
- Guarda: conjunto + fila por vencimento sob um lock (atômica; descarta só os vencidos da frente). Varrer a memória inteira a cada chamada é custo quadrático. O teto de entradas falha fechado e vira só defesa de memória.
- Antes do `XmlDocument` e da biblioteca: tamanho máximo do documento decodificado e passada de `XmlReader` recusando profundidade acima de um limite fixo (`DtdProcessing.Prohibit`, `XmlResolver = null`, `MaxCharactersInDocument`). Milhares de elementos aninhados custam centenas de ms por requisição sem isso. Teto do corpo do formulário coerente com o do documento (base64 + escape de URL + RelayState).
- Metadados: a leitura não pode usar o `CancellationToken` da requisição que a disparou (cliente que aborta cancela a leitura e ainda marca a tentativa: 503 para todos até o intervalo de retry). Tarefa única compartilhada com prazo próprio; cada chamador só espera com `WaitAsync(ct)`.
- `HttpClient.Timeout` com `ResponseHeadersRead` não cobre o corpo: um prazo próprio (CTS) para cabeçalhos e corpo, mais `WaitAsync(prazo)` sobre a leitura para abandonar transporte que ignora cancelamento. Handler padrão sem redirect automático.
- Ignorar (sem derrubar os demais) certificado fora da validade pelo `TimeProvider` e RSA < 2048; nenhum utilizável = sem certificados.
- Revalidar no retorno o `returnTo` do estado protegido (caminho local: `/` inicial, sem `//`, sem `\`, sem controle).

## Mais de uma URL de retorno (uma ACS por canal ou host)
- Comparar `Destination`/`Recipient` com a ACS guardada no estado não basta: uma resposta legítima do canal A entregue no endpoint do canal B passa. No retorno, exigir também que a ACS da REQUISIÇÃO atual (mesmo delegate usado no pedido) seja igual à do estado; diferente ou nula recusa. Fazer isso antes de consumir o cookie de correlação e o ID do pedido, para a entrega errada não queimar o login.
- A ACS configurada é uma string opaca: validar na partida (HTTPS, sem userinfo/query/fragment, origem exata na lista de origens, caminho seguro) comparando a string com `GetLeftPart(Authority)` + caminho, e guardar a própria string. Nunca reconstruir por `Uri.ToString()`.
- Quando a Reply URL gravada é a raiz do site, o POST chega na raiz e não no `CallbackPath`: o repasse (proxy/ingress) é item separado de entrega; o código sozinho não fecha a jornada.
- Chaves do protocolo antigo sem sentido no SAML (client secret, redirect URIs) devem recusar a partida, não ser ignoradas.

## Testes
- IdP de teste em memória: assinar a resposta com `SignedXml` no próprio teste (não com a biblioteca testada), no formato da resposta real.
- `NotBefore` relativo ao relógio REAL e prazos relativos ao relógio de teste, senão a validação da biblioteca recusa quando o relógio de teste avança.
- Host em memória com `IServer` dublê e `DefaultHttpContext`; capturar logs em nível Trace e procurar valores sensíveis. O log de hosting grava a query string: não enviar asserção por GET no teste de log.
- No host real (pipeline completa), o POST de retorno vem com `Origin` do IdP: provar que os guards de Host/IP continuam valendo e que não existe retorno sob o prefixo protegido por Origin.
- Teste de recusa de partida precisa de controle positivo: a mesma configuração sem o item recusado compõe. Sem isso a recusa pode vir de outra regra e a mutação sobrevive (caso real: três testes de "chave SAML em modo OIDC" recusavam pela regra de exclusividade do OIDC).
- Host de teste que alterna protocolo: configurar os dublês de rede dos DOIS handlers; um handler OIDC sem `Backchannel`/`Configuration` dublê tenta o discovery real.
- Provar "recusado antes da assinatura": falha de assinatura dispara recarga de metadados; passado o intervalo, documento acima do limite assinado por chave estranha NÃO aumenta o contador de leituras do dublê, e um dentro do limite aumenta (controle).
- Limites com asserção legitimamente assinada: acrescentar um `samlp:Extensions` fora da asserção (a assinatura continua válida) com a profundidade ou o enchimento desejado; testar o valor exato do limite (aceito) e limite + 1 (recusado).
- Regra de validade de certificado pelo `TimeProvider`: rodar com o relógio de teste adiantado e um certificado vencido só nesse relógio, para a regra não se confundir com a da biblioteca (relógio do sistema).
- Leitura travada: dublê `HttpMessageHandler` com cabeçalhos que não chegam, corpo que não termina e corpo que ignora cancelamento; prazo curto por opção; todo `await` do teste com limite real para a mutação falhar em vez de pendurar.
- Atomicidade: a corrida pelo host (barreira no delegate chamado antes da validação) não é determinística; a mutação é pega martelando a guarda direto (N threads soltas juntas no mesmo ID, milhares de IDs).
- Mutações: regras duplicadas com a biblioteca sobrevivem sozinhas (asserção única, método de assinatura, status). Mutar as duas pontas juntas e registrar as redundantes. Para provar o teste de signature wrapping, usar uma mutação que valida a asserção assinada e lê as claims da primeira do documento.

## Critério de sucesso
Uma única versão de IdentityModel em todos os consumidores; suítes OIDC anteriores com as mesmas contagens; cada recusa com teste nomeado e mutação correspondente detectada; fonte restaurada por hash.

## Limites
IdP dublê não comprova login real, nomes de atributos nem presença de grupos na resposta do IdP. A guarda de replay em memória não é compartilhada entre réplicas. A assinatura dos metadados não é avaliada.

Origem: references/origin.md
