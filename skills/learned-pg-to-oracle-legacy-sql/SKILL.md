---
name: learned-pg-to-oracle-legacy-sql
description: Use when translating fixed legacy PostgreSQL SQL (Portal Despacho xml/r_*.app, s:sql, report engines) to Oracle PD_* tables while the output text must stay byte-identical to what Postgres returned (XML/XSL/Excel reports), or when reviewing such a dialect. Also use when copying legacy PostgreSQL rows into Oracle PD_* tables through a read-only psql session (SELECT that prints Oracle INSERT/MERGE statements, no pg_dump, no DB link).
---

# SQL legado Postgres → Oracle com saída idêntica

## Quando usar
O SQL vem fixado do legado (PostgreSQL) e a saída passa por XSL/serialização que depende do TEXTO de cada valor. Trocar a fonte para Oracle (PD_*) sem mudar o resultado.

## Procedimento
1. Dialeto como porta (`I...SqlDialect`) com o Postgres como padrão; reescritas FECHADAS (lista explícita), nunca regex genérica sobre o SQL todo.
2. Tabelas: legado → PD_* mantendo o alias legado. Cuidado: `EXTRACT(... FROM coluna)` contém `FROM` — não trate como cláusula de tabela.
3. Equivalências de texto:
   - `null::tipo` → `CAST(NULL AS tipo)`; `a & b` → `BITAND(a,b)`.
   - `||` com NULL: Postgres propaga NULL; Oracle não → `CASE WHEN x IS NULL THEN NULL ELSE ... END`.
   - CHAR (bpchar): Postgres remove brancos antes de `substr`/concatenação → `RTRIM` no Oracle.
   - numeric(p,s) sai com a escala da coluna (ex.: `vl_mactow` com 1 casa); divisão numeric do Postgres usa `select_div_scale` (numeric.c) — reproduza a escala, não use o default do Oracle.
   - `''` no Oracle é NULL: `coalesce(col, x)` muda de resultado; registre como diferença não emulável.
   - Datas: aceite só o formato que o request do legado produz; bind vazio/inválido falha como erro de banco (503), igual ao Postgres.
4. Binds tipados; bind desconhecido falha fechado. Transação READ ONLY com rollback.
5. Tabela sem PD_*: não invente no SQL de produção. Gate por relatório (503 código estável) + DDL proposto versionado derivado de `mig/*.sh`, não executado.

## Validação
- Mesmos dados de mentira nos dois caminhos → resposta, XML, HTML e Excel idênticos pelo XSL real (normalize só carimbo de hora de captura).
- Comparação estrutural legado→Oracle (colunas, binds, ON/WHERE, ORDER BY) por relatório.
- Script de verificação Oracle gerado pelo teste e regenerado byte a byte.
- Mutações nas reescritas (formatação numérica, RTRIM, gate, hora) devem reprovar.

## Copiar dados PG -> Oracle por SELECT gerador (sessao so leitura)
Quando so ha psql read-only no legado e DBeaver no Oracle (sem dump/DB link):
1. Um SELECT por tabela que imprime `INSERT ... VALUES (...);` (uma por linha), com `\pset format unaligned`, `tuples_only on`, `pager off`. Gerar os SQL de export, precheck e pos-carga de UMA definicao de tabelas (script), nunca a mao.
2. Literal de texto: dobrar aspas, CR/LF como `CHR(13)`/`CHR(10)`, pedacos de 1000 caracteres unidos por `||` (literal Oracle <= 4000 bytes; multibyte), CLOB com `TO_CLOB(...)` por pedaco: `string_agg(... order by g) from generate_series(1, greatest(length(c),1), 1000) g`. Nunca `quote_literal` (gera `E'...'`).
3. Numero pelo `::text` (ponto; literal Oracle independe de NLS). Timestamp sem fuso: `TO_TIMESTAMP('YYYY-MM-DD HH24:MI:SS.FF6')` com `to_char(..., 'YYYY-MM-DD HH24:MI:SS.US')`; conferir no catalogo que nao e timestamptz.
4. Tabela que a aplicacao ja grava (ex.: usuarios criados no login SSO): MERGE por chave, nao INSERT.
5. Segredos em tabela de parametros: exportar por allowlist de nomes; listar so os NOMES excluidos.
6. Gates antes: colunas do mapa ausentes no PG (information_schema) e no Oracle (user_tab_columns), NOT NULL sem default nao preenchida, '' em NOT NULL (vira NULL), orfaos de FK, unicos duplicados.
7. Comparacao depois (mesma sessao, antes do COMMIT): agregados com o mesmo texto nos dois lados: `count`, soma numerica (`trim_scale(x)::text` no PG x `RTRIM(TO_CHAR(x, 'FM...0.999999'), '.')` no Oracle; `TO_CHAR` puro da `.75`), soma de caracteres (`RTRIM` so em CHAR no Oracle, `nullif(c,'')` no PG), faixa de chave com `collate "C"` (= BINARY), faixa de timestamp.
Validacao: massa de borda em postgres:17 + gvenzl/oracle-free locais; agregados identicos e DUMP/hex iguais em CLOB > 4000 bytes e CR/LF. Limite: SQL*Plus/SQLcl recusam linha > 4999 caracteres (SP2-0027); DBeaver aceita.
Origem: Portal Despacho, 21/11/2026, carga dos 17 cadastros no Oracle de HOM (.planning/2026-11-21-carga-cadastros-hom/gerar.py).

## Limites
Não comprova o Oracle real: parse, colação/ordem de linhas e DATE com hora exigem rodar o script em HOM.

## Origem
Portal Despacho, 10/11/2026, M1b do pod api-admin (commits 5172f79/8b86dc5): 9 relatórios OpsAnalytics, InternalOpsReports 112/112.
