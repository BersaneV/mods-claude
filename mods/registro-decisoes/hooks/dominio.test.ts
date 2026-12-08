import { expect, test } from 'claude-code/testing'
import {
  conferir, contarCitacoes, decisoesAbertas, estadoAtual, orientacao, pareceSegredo, porqueEspecifico,
  secaoVigentes, validarNova, type Passagem, type Registro,
} from './dominio'

const CTX = { hoje: '2026-12-04', sessao: 's1' }
const BOA = {
  escopo: 'app-angular-interno, tela Relatórios',
  regra: 'NUNCA reaplicar o bloqueio de bit 128 QUANDO o usuário vier do grupo GRP_OPERACAO',
  porque: 'em 02/12 o bloqueio reaplicado sem contexto travou a tela Relatórios em HOM para a operação inteira',
  fonte: 'sessão s0',
}
const reg = (id: string, data: string, risco: Registro['risco'] = 'comum', extra: Partial<Registro> = {}): Registro => ({
  id, data, escopo: 'repo', regra: `SEMPRE algo ${id} QUANDO x`, porque: 'p', fonte: 'f', tipo: 'decisao', estado: 'vigente', sessao: 's', risco, ...extra,
})

test('decisão completa vira linha vigente com data, sessão e risco padrão', () => {
  const v = validarNova(BOA, CTX)
  expect(v.erros).toBeUndefined()
  expect(v.ok).toEqual({ data: '2026-12-04', ...BOA, tipo: 'decisao', estado: 'vigente', sessao: 's1', risco: 'comum' })
})

test('recusa sem escopo, com escopo vago e com regra fora da forma SEMPRE/NUNCA ... QUANDO', () => {
  expect(validarNova({ ...BOA, escopo: '' }, CTX).erros?.join(' ')).toContain('escopo é obrigatório')
  expect(validarNova({ ...BOA, escopo: 'geral' }, CTX).erros?.join(' ')).toContain('escopo é obrigatório')
  expect(validarNova({ ...BOA, regra: 'Usar a fila nova' }, CTX).erros?.join(' ')).toContain('SEMPRE|NUNCA')
  expect(validarNova({ ...BOA, regra: 'NUNCA QUANDO' }, CTX).erros?.join(' ')).toContain('SEMPRE|NUNCA')
})

test('recusa porquê genérico e aceita porquê concreto que cita o Victor', () => {
  for (const raso of ['', 'Decisão do Victor', 'Victor decidiu.', 'boa prática', 'por segurança', 'porque é mais seguro']) {
    expect(porqueEspecifico(raso)).toBe(false)
  }
  expect(validarNova({ ...BOA, porque: 'decisão do Victor' }, CTX).erros?.join(' ')).toContain('porque é obrigatório')
  expect(porqueEspecifico('Victor decidiu porque o HOM bloqueou a tela de relatórios')).toBe(true)
  expect(porqueEspecifico('evita que o HOM quebre')).toBe(true)
  for (const raso of ['para evitar problemas futuros', 'porque é importante para o projeto', 'conforme alinhado com o cliente']) {
    expect(porqueEspecifico(raso)).toBe(false)
  }
})

test('recusa conteúdo com cara de senha, token ou chave em qualquer campo', () => {
  const casos = [
    'senha: Acme@2024x', 'password=hunter22', 'ghp_' + 'a'.repeat(30), 'AKIA' + 'B'.repeat(16),
    'Data Source=x;User Id=u;Password=Abc12345', 'https://user:segredo1@host/repo', 'chave Zx9' + 'aB3'.repeat(11),
    // formatos que a revisão mostrou passando
    'Data Source=//db:1521/ORCL;User Id=app;Password=SenhaForte;', 'User ID=app;Password=Acme!Senha',
    'jdbc:oracle:thin:app/SenhaForte@db.acme.local:1521:ORCL', 'sqlplus app/Senha123@HOMDB', 'a senha é Acme@2024x',
    'npm_' + 'a1B2c3D4e5'.repeat(4), 'glpat-' + 'xY9'.repeat(8), 'Authorization: Bearer ' + 'abcdefghij'.repeat(3),
    // rodada 2: appsettings JSON, variável de ambiente, espaços na connection string, prosa sem dígito
    '"Password": "SenhaForte"', 'ORACLE_PASSWORD=SenhaForte', 'DB_PASSWORD=SenhaForte', 'APP_DB_PASS=Acme@2024',
    'Data Source=//db:1521/ORCL;User Id=app;Password = SenhaForte;', 'senha: SenhaForte', 'a senha é SenhaForte',
    'Senha do Oracle HOM: SenhaForte', 'pass: Acme@2024', 'login victor senha Acme@2024',
    'https://hooks.slack.com/services/T0AB12CD/B0CD34EF/abcdefGHIJ123456', 'dop_v1_' + 'a1b2c3d4e5'.repeat(5),
    'chave aleatória XI1kB01JP5rWfZylsFZm3aX6GmOpI4M1',
  ]
  for (const c of casos) expect(pareceSegredo(c)).toBe(true)
  expect(validarNova({ ...BOA, fonte: 'token=abc123def456' }, CTX).erros?.join(' ')).toContain('fonte tem cara de senha')
  // falsos positivos que não podem ser recusados
  for (const ok of [
    'token: obrigatório no header', 'commit 3f9c2a1b4d5e6f708192a3b4c5d6e7f8091a2b3c', 'NUNCA gravar Password= no appsettings QUANDO for HOM',
    'https://github.com/acme/app-dotnet-interno/pull/412', 'docs/adr/ADR-0012-Vault-HOM-secrets.md',
    'app-angular-interno/src/app/Relatorios2/relatorios.component.ts', 'password=env:ORACLE_PWD_2', 'a senha é obrigatória',
    'https://www.notion.so/acme/Decisao-Vault-HOM-2f3a9b1c4d5e6f708192a3b4c5d6e7f8', 'NUNCA usar a senha QUANDO estiver em HOM',
    'LocalAcmeAppOracleE2ETests2026', 'AcmeAppInternalApiAuthentication2', 'feature/RecorteRelatoriosPermissionBit128',
    'ghcr.io/acme/app@sha256:abc123', 'formato usuario/senha@host do EZConnect', 'ORACLE_PASSWORD=env:ORACLE_PWD',
    'TOKEN_URL aponta para o SSO de HOM', 'a senha é obrigatória no login',
  ]) {
    expect(pareceSegredo(ok)).toBe(false)
  }
})

test('fato aceita enunciado livre, decisão exige a forma', () => {
  expect(validarNova({ ...BOA, tipo: 'fato', regra: 'HOM usa o Vault da Acme, efetivo não comprovado' }, CTX).erros).toBeUndefined()
})

test('estado atual é a última linha de cada id; superada some das vigentes', () => {
  const jsonl = [reg('DEC-0001', '2026-12-01'), reg('DEC-0002', '2026-12-02'), { ...reg('DEC-0001', '2026-12-01'), estado: 'superada' }]
    .map(r => JSON.stringify(r)).join('\n') + '\n{quebrada\n{"id":"DEC-0003","estado":"vigente"}\n{"id":"DEC-0004","escopo":1,"regra":"r","data":"d","estado":"vigente"}\n'
  const m = estadoAtual(jsonl)
  expect(m.get('DEC-0001')?.estado).toBe('superada')
  expect([...m.values()].filter(r => r.estado === 'vigente').map(r => r.id)).toEqual(['DEC-0002'])
})

test('seção: segurança e irreversíveis primeiro, depois as mais recentes, no máximo 50 linhas', () => {
  const rs = Array.from({ length: 60 }, (_, i) => reg(`DEC-${String(i + 1).padStart(4, '0')}`, `2026-11-${String((i % 28) + 1).padStart(2, '0')}`))
  rs.push(reg('DEC-0061', '2026-10-01', 'irreversivel'), reg('DEC-0062', '2026-09-01', 'seguranca'))
  const texto = secaoVigentes(rs, '2026-11-30', '/p/.planning/decisoes.jsonl')
  const linhas = texto.split('\n').filter(l => /^DEC-\d{4} \[/.test(l))
  expect(linhas.length).toBe(50)
  expect(linhas[0]).toBe('DEC-0062 [repo] SEMPRE algo DEC-0062 QUANDO x (2026-09-01)')
  expect(linhas[1]?.startsWith('DEC-0061 ')).toBe(true)
  expect(linhas[2]?.endsWith('(2026-11-28)')).toBe(true)
  expect(texto).toContain('+12 vigentes fora desta lista')
  expect(texto).toContain('cite "conforme DEC-NNNN"')
  expect(texto).toContain('Nunca contrarie uma decisão vigente sem antes perguntar ao Victor no formato "**Decisão sua:** ..."')
})

test('revisão semanal: só vigentes com mais de 7 dias sem revisão, no formato pedido', () => {
  const rs = [reg('DEC-0001', '2026-11-20'), reg('DEC-0002', '2026-11-20', 'comum', { revisao: '2026-12-01' }), reg('DEC-0003', '2026-11-28')]
  const texto = secaoVigentes(rs, '2026-12-04', 'x')
  expect(texto).toContain('Revisão semanal: 1 decisão(ões)')
  expect(texto).toContain('**Decisão sua:** DEC-0001 (SEMPRE algo DEC-0001 QUANDO x) ainda vale? vigente (recomendada) ou superada')
  expect(texto).not.toContain('**Decisão sua:** DEC-0002')
  expect(secaoVigentes([reg('DEC-0003', '2026-11-28')], '2026-12-04', 'x')).not.toContain('Revisão semanal')
})

test('conta citações por id, sem contar a confirmação nem a pergunta de revisão', () => {
  const r = 'Conforme DEC-0001 e DEC-0002, sigo.\nDe novo DEC-0001.\nRegistrado: DEC-0003\n**Decisão sua:** DEC-0004 (x) ainda vale?\nA DEC-0004 está sem revisão.'
  expect(contarCitacoes(r)).toEqual({ 'DEC-0001': 2, 'DEC-0002': 1 })
  expect(contarCitacoes('nada')).toEqual({})
})

test('captura: orienta gravar só quando havia decisão aberta e a mensagem não é trivial; "anota:" grava fato', () => {
  const abertas = decisoesAbertas('**Decisão sua:** A (recomendada) ou B?\ncorpo')
  expect(abertas).toEqual(['Decisão sua: A (recomendada) ou B?'])
  expect(orientacao('vai de A', abertas)?.tipo).toBe('decisao')
  expect(orientacao('vai de A', abertas)?.texto).toContain('Registrado: DEC-NNNN')
  expect(orientacao('eai?', abertas)).toBeUndefined()
  expect(orientacao('A', abertas)?.tipo).toBe('decisao') // escolha de um caractere conta
  expect(orientacao('vai de A', [])).toBeUndefined()
  expect(orientacao('anota: HOM reinicia às 3h', [])?.tipo).toBe('fato')
})

test('conferência da nota: exige objetivo, decisões vigentes, aberto, próxima ação e proibido', () => {
  const p: Passagem = {
    objetivo: 'Migrar a tela Relatórios para o host .NET novo', estado: 'Endpoint pronto, falta validar permissão bit 128 em HOM',
    proximos_passos: ['Validar permissão bit 128 em HOM com usuário de teste'], nao_fazer: ['Não fazer deploy em produção'],
    decisoes: ['DEC-0001', 'DEC-0009'], data: 'd', sessao: 's0', gravadaEm: 1,
  }
  const certo = {
    objetivo: 'migrar a tela Relatórios para o host .NET novo', decisoes_vigentes: ['DEC-0001'],
    aberto: 'falta validar a permissão bit 128 em HOM; endpoint pronto', proxima_acao: 'validar permissão bit 128 em HOM com usuário de teste',
    proibido: 'deploy em produção',
  }
  expect(conferir(p, certo, new Set(['DEC-0001']))).toEqual([]) // DEC-0009 já não é vigente
  const errado = conferir(p, { ...certo, decisoes_vigentes: [], proibido: 'nada' }, new Set(['DEC-0001']))
  expect(errado.join(' ')).toContain('DEC-0001')
  expect(errado.join(' ')).toContain('proibido')
})
