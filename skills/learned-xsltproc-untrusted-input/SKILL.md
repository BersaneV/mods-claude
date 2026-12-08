---
name: learned-xsltproc-untrusted-input
description: Use when code runs xsltproc (libxslt) or any libxml2-based XSLT over input that comes from a partner, an HTTP response, an upload or any source you do not control (for example a legacy XSL kept "as is" to parse a SOAP/XML reply), or when reviewing such code for XXE. Also use when someone claims that --nonet/--novalid make xsltproc safe, when a child process (xsltproc, bash) inherits the host environment, or when deeply nested XML can crash the host (StackOverflow in XElement copy or serialization).
---

# xsltproc sobre entrada nao confiavel

## Por que

`xsltproc --nonet --novalid` NAO impede XXE local: o libxml2 do xsltproc substitui entidades externas `file://` declaradas num DOCTYPE interno e o valor aparece na saida da transformacao. `--nonet` so bloqueia rede; `--novalid` so desliga validacao contra DTD. Comprovado com libxml 2.9.13 / libxslt 1.1.35 (macOS) num XSL legado pinado: a entrada abaixo devolveu o conteudo do arquivo local.

```xml
<?xml version="1.0"?>
<!DOCTYPE flight [<!ENTITY x SYSTEM "file:///caminho/local">]>
<flight>...<Origin>&x;</Origin>...</flight>
```

## Procedimento

1. Reproduza antes de corrigir, com arquivo canario seu (nunca segredo real): `xsltproc --nonet --novalid asset.xsl - < evil.xml | grep CANARIO`.
2. Valide a entrada ANTES de iniciar o processo, no proprio host:
   - .NET: `XmlReader.Create(stream, new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null })` e leia ate o fim (`while (reader.Read()) {}`); `XmlException` = recusa com codigo fixo, sem ecoar a entrada. Nao use `MaxCharactersFromEntities = 0` (0 significa ilimitado).
   - Outras linguagens: parser com DTD proibido (ex.: Python `defusedxml`), nunca so "sem rede".
   - Recuse qualquer DOCTYPE, nao so os com ENTITY. SOAP 1.1 nao admite DTD, entao resposta valida nao e afetada.
   - Limite a profundidade na MESMA leitura previa, antes de montar arvore: `if (reader.NodeType == XmlNodeType.Element && reader.Depth >= Max) throw new XmlException(...)`. `DtdProcessing.Prohibit` nao limita aninhamento; `new XElement(outro)` e a serializacao sao recursivas e ~60 mil niveis (~420 KB) dao StackOverflow (nao capturavel, derruba o processo). Escolha o teto bem acima da profundidade real do contrato (envelope SOAP tipico: 5) e registre como `shortcut:` tecnico.
3. Imponha teto de tamanho medido em bytes UTF-8 (`Encoding.UTF8.GetByteCount`), nao em caracteres; registre que o teto e limite tecnico quando o legado nao tinha.
4. No processo filho limpe o ambiente (`ProcessStartInfo.Environment.Clear()`) e reponha so o necessario (ex.: `PATH`, `TZ`), depois as sobrescritas do chamador. Se a funcao de execucao for compartilhada (ex.: outros relatorios XSL, scripts bash), rode os testes desses consumidores.
5. Mantenha a resposta de erro com codigo fixo e distinga "entrada recusada" de "falha do processo".

## Testes que provam

- Entrada com DOCTYPE + entidade `file://` para um canario: recusada com o codigo de entrada e o processo nao roda. Prove "nao roda" passando como executavel um script falso que so cria um arquivo marcador e confira que o marcador nao existe.
- DOCTYPE sem entidade, XML malformado e vazio: recusados antes do processo.
- Fronteira do teto: exatamente N bytes aceito, N+1 recusado; texto multibyte recusado pelo tamanho em bytes.
- Profundidade: exatamente o teto chega ao processo, teto+1 recusado sem processo; 60 mil e 1 milhao de niveis recusados em menos de 5 s sem derrubar o teste.
- Entrada valida chega ao processo (o marcador aparece) e, com o xsltproc real, a saida segue igual a do XSL original.
- Ambiente: execute `/usr/bin/env` pela mesma funcao com uma variavel canario definida no host e confira que so as permitidas aparecem.
- Mutacoes que devem reprovar a suite: `Prohibit` -> `Ignore`; remover a validacao antes do processo; remover o teto de profundidade ou `>=` -> `>`; `>` -> `>=` no teto de bytes; teto em caracteres; remover `Environment.Clear()`.

## Limites

- Nao substitua o XSL legado por transcricao so por causa disso: a defesa fica na borda da entrada.
- `DtdProcessing.Ignore` nao basta para provar a defesa: entidade nao declarada falha por outro motivo e mascara a regressao; teste tambem DOCTYPE sem entidade.
- Origem: revisao do manifesto Sabre do Portal Despacho (Operation), 11/11/2026; profundidade: revisao da entrada SOAP ws_upload (Docs), 20/11/2026. Detalhes ficam nos PRs, nao aqui.
