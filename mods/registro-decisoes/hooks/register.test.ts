import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// O mundo abaixo do mod: um repositório git em /p com .planning/ ignorado e um registro com uma decisão.
const LINHA = JSON.stringify({
  id: 'DEC-0001', data: '2026-12-01', escopo: 'repo-x', regra: 'NUNCA fazer deploy QUANDO for sexta', porque: 'p',
  fonte: 'f', tipo: 'decisao', estado: 'vigente', sessao: 's0', risco: 'comum',
})
const saida = (stdout: string, exitCode = 0) => ({ exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
type Git = { repo: boolean; ignorado: boolean | 'so-jsonl'; comum?: string }
function mundo(on: On, processo?: (argv: readonly string[], stdin?: string) => string, git: Git = { repo: true, ignorado: true }, vistos: string[] = []) {
  on('session.root', () => ({ value: '/p' }))
  on('session.id', () => ({ value: 's1' }))
  on('clock.now', () => ({ value: Date.parse('2026-12-04T12:00:00') }))
  on('store.get', () => ({ value: undefined }))
  on('fs.exists', (_, e) => { vistos.push(e.path); return { value: e.path === '/p' || e.path === '/p/.planning/decisoes.jsonl' } })
  on('process.run', (_, e) => {
    if (e.argv.includes('--show-toplevel')) return { value: git.repo ? saida('/p\n') : saida('', 128) }
    if (e.argv.includes('--git-common-dir')) return { value: git.repo ? saida(`${git.comum ?? '/p/.git'}\n`) : saida('', 128) }
    // check-ignore lista, um por linha, os caminhos ignorados
    if (e.argv.includes('check-ignore')) {
      const ignorados = e.argv.slice(2).filter(a => git.ignorado === true || (git.ignorado === 'so-jsonl' && a.endsWith('.jsonl')))
      return { value: ignorados.length ? saida(ignorados.join('\n') + '\n') : saida('', 1) }
    }
    return { value: saida(processo?.(e.argv, e.init?.stdin) ?? '') }
  })
  on('fs.read', (_, e) => (e.path === '/p/.planning/decisoes.jsonl' ? { value: LINHA + '\n' } : { deny: 'ENOENT' }))
}
const COMPOSE = { model: 'm', promptModel: 'm', surfaces: [], tools: [], outputStyle: null, traits: [] }
const origem = { kind: 'composer' } as const
const BASE = { sections: [{ id: 'intro', text: 'base', scope: 'shared' as const }] }

for (const [nome, git] of [
  ['.planning não ignorado no git', { repo: true, ignorado: false }],
  ['.gitignore que cobre só *.jsonl (passagem.json fora)', { repo: true, ignorado: 'so-jsonl' }],
  ['pasta fora de git sem raiz escolhida', { repo: false, ignorado: false }],
] as const) {
  test(`adaptador: ${nome} não monta a seção`, async ($, on) => {
    mundo(on, undefined, git)
    on('prompt.compose', () => BASE)
    expect((await $.prompt.compose(COMPOSE)).sections.map(s => s.id)).toEqual(['intro'])
  })
}

test('registra as três ferramentas no início da sessão, com schema já no prompt', async ($, on) => {
  const registradas: string[] = []
  on('tool.register', (_, e) => { registradas.push(e.name); return { value: { tool: `mcp__registro-decisoes__${e.name}` } } })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/p', surface: null, isInteractive: false })
  expect(registradas).toEqual(['registrar_decisao', 'gravar_passagem', 'confirmar_passagem'])
})

test('prompt.compose acrescenta a seção de decisões vigentes por último, no lado da sessão', async ($, on) => {
  mundo(on)
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'base', scope: 'shared' }] }))
  const r = await $.prompt.compose(COMPOSE)
  expect(r.sections.map(s => s.id)).toEqual(['intro', 'registro-decisoes:vigentes'])
  expect(r.sections[1]?.scope).toBe('session')
  expect(r.sections[1]?.text).toContain('DEC-0001 [repo-x] NUNCA fazer deploy QUANDO for sexta (2026-12-01)')
})

test('resposta com "Decisão sua:" e mensagem que decide: o contexto orienta gravar; "eai?" não', async ($, on) => {
  mundo(on)
  const contextos: (readonly string[] | undefined)[] = []
  on('prompt.submit', (_, e) => { contextos.push(e.context); return { text: e.text } })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const fim = (answer: string) => $.turn.complete({ answer, durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })

  await fim('**Decisão sua:** deploy na sexta? não (recomendada) ou sim')
  await $.prompt.submit({ text: 'eai?', wait: false, origin: origem })
  expect(contextos[0]).toBeUndefined()
  await $.prompt.submit({ text: 'não, nada de deploy na sexta', wait: false, origin: origem })
  expect(contextos[1]?.[0]).toContain('escolhe de forma explícita'); expect(contextos[1]?.[0]).toContain('grave-a com mcp__registro-decisoes__registrar_decisao')
  // a decisão foi tratada: a mensagem seguinte não repete a orientação
  await $.prompt.submit({ text: 'e o resto?', wait: false, origin: origem })
  expect(contextos[2]).toBeUndefined()
  await $.prompt.submit({ text: 'anota: HOM reinicia às 3h', wait: false, origin: origem })
  expect(contextos[3]?.[0]).toContain('tipo "fato"')
})

test('fim de turno com citação grava a contagem de uso pelo script com trava', async ($, on) => {
  const chamadas: { argv: readonly string[]; stdin?: string }[] = []
  mundo(on, (argv, stdin) => { chamadas.push({ argv, stdin }); return '[]' })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.turn.complete({ answer: 'Conforme DEC-0001, não faço deploy.', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
  const uso = chamadas.find(c => c.argv.includes('acrescentar'))
  expect(uso?.argv.slice(-2)).toEqual(['acrescentar', '/p/.planning/uso-decisoes.jsonl'])
  expect(JSON.parse(uso?.stdin ?? '[]')[0].citacoes).toEqual({ 'DEC-0001': 1 })
})


test('worktree: o registro é o do repositório principal, não o da pasta do worktree', async ($, on) => {
  // a sessão roda em /p (um worktree); o repositório principal é /principal
  const lidos: string[] = []
  mundo(on, undefined, { repo: true, ignorado: true, comum: '/principal/.git' }, lidos)
  on('prompt.compose', () => BASE)
  await $.prompt.compose(COMPOSE)
  expect(lidos).toContain('/principal/.planning/decisoes.jsonl')
  expect(lidos.some(l => l.startsWith('/p/'))).toBe(false)
})

test('tool.run: cada ferramenta chega ao seu caso de uso e a recusa volta como deny', async ($, on) => {
  mundo(on)
  const sem = await $.tool.run({ tool: 'mcp__registro-decisoes__registrar_decisao', tool_use_id: 't1', escopo: '' } as never)
  expect(sem.deny).toContain('escopo é obrigatório')
  const nota = await $.tool.run({ tool: 'mcp__registro-decisoes__gravar_passagem', tool_use_id: 't2', objetivo: 'curto' } as never)
  expect(nota.deny).toContain('Nota não gravada')
  const conf = await $.tool.run({ tool: 'mcp__registro-decisoes__confirmar_passagem', tool_use_id: 't3' } as never)
  expect(conf.deny).toContain('Não há nota de passagem pendente')
})
