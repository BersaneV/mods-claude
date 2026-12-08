---
name: learned-pinned-binary-provisioning
description: Use when a test suite, PDF/document pipeline or reviewer reproduction depends on an external native binary fixed by SHA-256 (wkhtmltopdf, Poppler pdftohtml/pdftotext, qpdf, ghostscript, LibreOffice and similar) and the runner refuses any other bytes, especially when the binary lives only on the author's machine, a reviewer reports NOT_RUN for lack of it, or the only known origin is a Homebrew bottle. Covers finding the pin's origin, provisioning offline from a local verified copy or online from an immutable source (official release asset, OCI digest of a Homebrew bottle), verifying before extraction and before use, exposing a --check mode and documenting pin, origin and consumer variables.
---

# Provisionamento reproduzível de binários pinados por SHA-256

Suítes que geram ou inspecionam PDF costumam fixar o executável por hash (`if(Hash(executable)!="3994fc31…") throw`). O autor tem o binário em `.local/` de um worktree e o revisor recebe `NOT_RUN`. O objetivo é que qualquer checkout obtenha os mesmos bytes a partir de uma origem imutável, conferindo o hash **antes** de extrair e **antes** de passar o caminho ao runner, sem instalar nada global e sem adicionar binário ao Git.

## Procedimento

1. **Localize o pin e sua origem, nessa ordem.** `grep -rn <8 primeiros hex do hash>` em `tests/`, `src/`, `scripts/` e `docs/evidence/`. O runner dá o nome da variável (`PORTAL_PDF_EXECUTABLE`, `--pdf-converter=`, `*_QPDF_RELEASE`) e o hash; a origem (URL, versão, arquivo do release, digest de bottle) quase sempre está em um dossiê de evidência ou em um script de preparação antigo. Não escolha outra versão "equivalente": o hash não vai bater e o runner recusa.
2. **Prefira uma cópia local já verificada antes de baixar.** Procure o arquivo de release (pkg/zip/tar) ou a release extraída em outros worktrees e checkouts do mesmo workspace (`find <workspace> -name <arquivo>`; `mdfind` não indexa `.local`). Confira o SHA-256 do arquivo de release contra o pin do arquivo, não só o do executável. Uma cópia local com hash igual dispensa download e mantém a prova.
3. **Para origem online, use somente fontes imutáveis:**
   - release oficial no GitHub com nome de arquivo e SHA-256 fixados (ex.: `qpdf-12.4.2-bin-macos-arm64.zip`);
   - bottle do Homebrew pelo **digest OCI** em `ghcr.io/v2/homebrew/core/<formula>/manifests/sha256:…` e `blobs/sha256:…` (token anônimo de `ghcr.io/token?service=ghcr.io&scope=repository:homebrew/core/<formula>:pull`). O binário de uma bottle só é reprodutível junto com as bottles das dependências (`otool -L` lista as dylibs); registre a lista de pacotes/digests num JSON versionado e extraia só `bin/<exe>` e `lib/*.dylib` para um runtime privado, carregando com `DYLD_LIBRARY_PATH`/`DYLD_FALLBACK_LIBRARY_PATH` apenas no processo filho. Não use `brew install` (versão flutua) nem relink de Mach-O.
4. **Verifique duas vezes e falhe fechado.** Hash do arquivo baixado/local antes de `pkgutil --expand-full`/`unzip`/`tar`; hash do executável (e das bibliotecas pinadas) depois da extração e em `--check`. Extraia só os membros necessários e recuse nomes com `..`. Grave um `manifest.json` (versão, origem, digests, lista de arquivos com hash) e, para runtimes com DYLD, um `env.sh`.
5. **Dê ao script três modos:** padrão (obter + extrair + verificar), `--archive <arquivo local>` / `--offline` (sem rede) e `--check` (só confere o que existe e imprime a versão). Destino padrão em diretório ignorado (`.local/...`). Plataforma sem pin termina com código próprio e a suíte dependente fica `NOT_RUN` com causa; nunca baixe um substituto.
6. **Ligue ao projeto e documente.** Um alvo agregador (`npm run provision:pdf-tooling` e `:check`) e uma tabela com ferramenta, versão, hash do executável, origem e hash do arquivo, script e variável consumida por cada suíte. Nos dossiês, registre a origem efetivamente usada (cópia local verificada ou download) e o hash completo.

## Armadilhas observadas

- `python3` do sistema pode ser 3.9: evite `str | None` sem `from __future__ import annotations` e `tarfile.extractall(filter=…)`.
- Scripts shell que fazem `curl` incondicional quando o runtime falta impedem o uso offline; aceite `--archive`.
- Em bottles do Homebrew, confira também as dylibs das dependências: o executável certo com uma `libpoppler` diferente carrega outra versão ou falha no loader.
- Hash igual prova identidade do binário, não fidelidade do PDF gerado nem integração real; relate a suíte, não o provisionamento, como evidência funcional.

## Sucesso

`--check` imprime "ok <hash> <caminho>" e a versão para cada binário; os runners dependentes passam sem `Converter changed`/`hash mismatch`; o dossiê traz hash completo e origem; nenhum binário entrou no Git.

Origem: PR465 do Portal Despacho (02/11/2026), revisão pedindo reprodutibilidade de wkhtmltopdf 0.12.6-1, Poppler 26.09.0 (bottle arm64_tahoe, 21 digests OCI) e qpdf 12.4.2; os três ficaram verificáveis e 25 suítes rodaram com eles.
