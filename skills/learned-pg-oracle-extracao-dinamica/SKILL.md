---
name: learned-pg-oracle-extracao-dinamica
description: Use when a read-only psql session on a legacy PostgreSQL must produce an Oracle load file (one MERGE/INSERT per row) for MANY tables whose columns are not known in advance (DDL missing from the source tree), e.g. Portal Despacho full extraction of the HOM legacy into PD_* tables. Covers generating the per-table SELECTs at run time with \gexec from information_schema, a column gate embedded at the top of the generated Oracle file, idempotency without a primary key, and per-column aggregates that print the same text on both databases.
---

# Extracao dinamica PostgreSQL -> Oracle por \gexec

## Quando usar
Muitas tabelas, colunas desconhecidas ou instaveis, so `psql` somente leitura na origem e SQL*Plus/SQLcl/DBeaver no destino. Para poucas tabelas com
colunas conhecidas, prefira o mapa estatico de `learned-pg-to-oracle-legacy-sql` (mesmas regras de literal).

## Procedimento
1. Gerador unico (Python sem dependencias) emite: script psql de extracao, conferencia do lado PG, pre-checagem e pos-carga Oracle. A definicao (tabela,
   destino, classe/filtro, PK de reserva do Oracle, colunas calculadas, listas estaticas de colunas CLOB e WITH TIME ZONE do destino) vira um `VALUES`
   repetido em cada consulta de catalogo.
2. Cabecalho psql: `\set QUIET on` (senao tags `SET`/`BEGIN` e mensagens de `\pset` vao para o arquivo de carga), `-X -At`, `SET jit = off`
   (com JIT cada SELECT gerado custou ~0,9 s de compilacao: 110 s -> 0,4 s), `SET TimeZone='UTC'`, `standard_conforming_strings=on`,
   `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` conferido com `\gset`.
3. PARE dentro de SELECT: `('PARE: ...' || <valor da linha>)::int`. Com texto constante o PostgreSQL dobra a constante na planificacao e o erro dispara
   mesmo com o CASE falso; para checagens sem coluna use `|| left(clock_timestamp()::text, 0)`.
4. Consulta de catalogo (`information_schema.columns` + PK por `pg_index`) monta, por tabela, o SELECT que imprime as instrucoes; `\gexec` executa cada
   COLUNA de cada linha em ordem: use colunas separadas para comentario, preparo (LOCK, bloco PL/SQL) e dados. Templates de literal por tipo com
   marcadores (`$X`, `$N`, `$TZ`) substituidos por `replace`; embuta-os com dollar-quoting. Precedencia: `',' || x->>0` vira `(',' || x)->>0`; use parenteses.
5. Texto nao ASCII: `UNISTR('\XXXX')` com par substituto para codigo > U+FFFF, pedacos de 200; calcule o pedaco UMA vez numa subconsulta (repetir a
   expressao 3x pesa no plano). Linhas de SQL*Plus abaixo de 4999 caracteres: quebre listas e pedacos em linhas.
6. Gate embutido no topo do arquivo Oracle, com numeros da mesma passada sobre o dado real: coluna/tabela ausente, tipo, tamanho (CHAR x BYTE), escala que
   arredondaria, NULL/'' em NOT NULL, NOT NULL sem default nao preenchida. Problema: lista no DBMS_OUTPUT e `RAISE_APPLICATION_ERROR` antes de gravar.
7. Sem PK nos dois lados: bloco PL/SQL por tabela poe `DBMS_APPLICATION_INFO.SET_CLIENT_INFO('CARGA:T')` so se a tabela estiver vazia e cada linha e
   `INSERT ... SELECT ... FROM DUAL WHERE SYS_CONTEXT('USERENV','CLIENT_INFO') = 'CARGA:T'`: rodar de novo nao duplica nem erra (tabela pulada com AVISO).
8. Conferencia linha a linha igual nos dois bancos, uma por coluna: numero `trim_scale(round(sum,6))` x `RTRIM(TO_CHAR(ROUND(SUM,6),'FM...0.999999'),'.')`;
   texto `sum(length(nullif(c,'')))` x `SUM(LENGTH(c))` (`RTRIM` em CHAR); data/hora min..max ate o segundo (UTC em WITH TIME ZONE). No Oracle, sem SQL
   dinamico em PL/SQL: `XMLCAST(XMLQUERY('/ROWSET/ROW/V/text()' PASSING DBMS_XMLGEN.GETXMLTYPE('SELECT <expr> AS V FROM '||tab) ...))` sobre
   `user_tab_columns`. CTE grande de `SELECT ... FROM DUAL UNION ALL`: `/*+ MATERIALIZE */`.

9. Volume: com contagens reais, classifique A (inteira; inclua o pivo das cadeias, ex. `file`), B (janela `dias`) e C (cadeia por chave ao pivo INTEIRO,
   nao a janela; filhos com FK seguem o pai da janela). Ponha um bloco 0 na conferencia que gera, com o MESMO CTE `sel` e o mesmo filtro da extracao,
   um unico `with v as (... union all ...)` por `\gexec` imprimindo `tabela|classe|filtro|linhas` e `TOTAL`: o DBA devolve antes do arquivo grande. Lista
   de exclusao (`-v pular_tabelas`) validada contra a lista fixa com PARE. `\echo` vai para o stdout, nao para o arquivo de `-o`.

10. Conferencia que tolera linhas so do destino (gravadas pelo sistema novo): um script PG gera o script Oracle com, por tabela, esperado, a lista de
   chaves exportadas como texto canonico (`trim_scale(round(n,6))` x `RTRIM(TO_CHAR(ROUND(n,6),'FM..0.999999'),'.')`, data `YYYY-MM-DD HH24:MI:SS`,
   CHAR com `RTRIM`, colunas unidas por `|`) em `SYS.DBMS_DEBUG_VC2COLL` (nested table sem limite; 500 literais por construtor via procedimento que
   faz EXTEND) e os agregados literais. No Oracle: `EXECUTE IMMEDIATE '... WHERE <chave> IN (SELECT column_value FROM TABLE(:k))' USING k`; faltou
   chave ou agregado difere = DIVERGE; resto = "destino a mais", nao e erro. Sem chave: tabela inteira, destino = esperado. Script do destino em
   `SET TRANSACTION READ ONLY` (DML da ORA-01456); contador entre blocos em `DBMS_APPLICATION_INFO.SET_CLIENT_INFO`.

## Validacao (criterio observavel)
Massa sintetica de borda em postgres:17 e gvenzl/oracle-free descartaveis: carga sem ORA-, segunda carga com as mesmas contagens, `diff` das conferencias so
com colunas exclusivas do destino, hex/md5 iguais para texto com aspas/barra/acento/emoji/LF e CLOB > 4000 bytes, gate negativo (coluna renomeada,
tamanho, tipo, NOT NULL extra) parando com zero linhas gravadas, PARE com timestamp infinito. Politica de volume: massa com datas dentro e fora da
janela e linhas sem pai na cadeia; bloco 0 igual, tabela a tabela, a contagem de MERGE/INSERT do arquivo gerado. Conferencia: controle negativo com
linha apagada, linha alterada e linha so do destino (inclusive na mesma tabela de uma linha alterada) e volume com > 500 chaves e chaves nao ASCII.
Senha do SQL*Plus pela entrada padrao: `tr -d '\n' < arquivo` (com o LF, `connect u/p` e `@SERVICO` viram dois comandos: ORA-01017).
Em zsh, `$V` com espacos nao vira varios argumentos: rode o laco de variaveis em bash.

## Limites
Nao prova o banco real: tipos, PKs, volume, tempo de rede, Oracle 19c e DBeaver exigem execucao no ambiente. Hook de comando destrutivo pode barrar comandos
com `DROP` literal: deixe o DDL de limpeza dentro do arquivo gerado.

## Origem
Portal Despacho, 23/11/2026: extracao completa do PostgreSQL legado de HOM para 52 tabelas PD_* (`.planning/2026-11-23-dados-faltantes-hom/extracao-completa/`).
