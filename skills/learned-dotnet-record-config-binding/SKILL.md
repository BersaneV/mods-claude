---
name: learned-dotnet-record-config-binding
description: Use when a .NET 8 host binds a positional record (or a record with array members) from IConfiguration or environment variables with the configuration binder (section.Get) and startup is refused, lists arrive duplicated, or an optional member cannot be left out. Also use before writing environment keys (Section__Key) for a host whose settings were only ever built in code by tests.
---

# Binding de records posicionais por configuração (.NET 8)

## Gatilho
- Host recusa a partida por configuração embora todas as chaves pareçam corretas.
- Validação de "itens distintos" falha com valores sem repetição no arquivo.
- Um membro deve ficar ausente (lista vazia, forma alternativa exclusiva) e o binder exige valor.
- As configurações do host só eram construídas em código (`new Settings(...)`) nos testes: a carga por configuração nunca foi exercitada.

## O que o binder faz com record posicional
1. Parâmetro do construtor sem valor na configuração e sem default: `InvalidOperationException` ("parameter 'X' has no matching config"), mesmo sendo anulável. Lista vazia não é expressável em configuração, então "ausente" é a única forma de vazio.
2. Membro array que é parâmetro posicional é ligado duas vezes (construtor e depois propriedade): 2 itens viram 4; em record aninhado dentro de outro posicional, mais ainda.
3. Valor `""` para um array lança `ArgumentException`; não serve como lista vazia.

## Procedimento
1. Reproduzir fora do host: um console descartável que monta `AddInMemoryCollection` com as chaves e imprime `section.Get<T>()` (comprimentos das listas e a mensagem da exceção). O host costuma trocar a exceção por um código fixo, que esconde a causa.
2. Corrigir no record que pertence ao host: acrescentar construtor público sem parâmetros que delega ao posicional (`public S() : this(null!, ...) { }`). Com ele o binder usa as propriedades: cada valor é ligado uma vez e o ausente fica nulo. Conferir que a validação de partida recusa nulos (fail-closed).
3. Record posicional de outra biblioteca/pacote (não alterar a fonte de um pacote selado): reler as listas uma única vez da seção e recompor com `with` (`section.GetSection("A:B").Get<string[]>()`).
4. Não usar `[Optional, DefaultParameterValue(null)]` no parâmetro: compila em alguns arranjos, mas não resolve a duplicação.
5. Prova: teste que sobe o processo real com variáveis de ambiente (`Secao__Chave__0`), porta de loopback, e confere uma rota; mais o controle negativo (chave obrigatória ausente: código de saída e mensagem fixos).

## Critério de sucesso
O console de diagnóstico mostra as listas com o comprimento configurado e o membro opcional nulo; o teste de partida por ambiente passa e o controle negativo continua recusando. Builds sem aviso.

## Limites
Listas dentro de records posicionais aninhados que não foram tratados continuam duplicando; listar quais ficaram de fora. Não comprova os valores reais do ambiente nem integrações.

## Origem (sanitizada)
10/11/2026: host corporativo cujo bloco de configuração nunca carregara por ambiente; três causas encadeadas (parâmetro sem valor, forma alternativa exclusiva, listas duplicadas) apareciam com o mesmo código fixo de recusa. Vermelho pelo teste de partida, verde após os construtores sem parâmetros e a releitura das listas.
