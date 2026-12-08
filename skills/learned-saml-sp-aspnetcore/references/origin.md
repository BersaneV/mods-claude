# Origem (sanitizada)
10/11/2026, biblioteca de identidade .NET 8 com handler OIDC existente recebeu login SAML 2.0.
Necessidade: a leitura da fonte do ITfoxtec 4.21.0 mostrou que emissor da asserção, digest, Recipient/InResponseTo assinados e relógio injetável não são cobertos; a ACS de origem ganhava barra final.
Validação: suíte nova com 127 verificações em IdP dublê; 19 mutações detectadas, 3 sobreviventes por redundância com a biblioteca; suítes anteriores com contagens iguais; fechamento IdentityModel único em 13 projetos; 141 referências do OpenIdConnect 8.0.25 resolvidas contra IdentityModel 8.22.0.
Não comprovado: login real no IdP.

## Atualização de 10/11/2026 (ligação no host, dois canais)
Necessidade: host com um canal interno e um externo, cada um com sua Reply URL (raízes dos portais). Falha observada: o handler aceitava a resposta de um canal entregue no endpoint do outro (só comparava com o estado); três testes de recusa de partida passavam por outra regra (mutação sobrevivente). Abordagem validada: comparação da ACS da requisição com a do estado antes de consumir correlação; controles positivos por regra. Evidência: suíte do host com 149 verificações novas, 15 mutações detectadas e 1 sobrevivente redundante registrada, fontes restauradas por hash.

Atualização de 10/11/2026 (revisão de segurança do mesmo handler): achados de disponibilidade corrigidos e provados por 15 mutações detectadas (ordem do consumo, atomicidade, varredura, profundidade, tamanho do documento e do corpo, leitura presa ao chamador, corpo sem prazo, abandono, transporte padrão, validade e tamanho de chave dos certificados, returnTo). Suíte de 130 para 176 verificações; demais suítes inalteradas.
