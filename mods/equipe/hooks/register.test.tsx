// Testes da Apresentação: eventos do engine até o painel e o filetree, pelo kit do engine.
import { expect, mock, test, type Engine } from 'claude-code/testing'
import type { On, Register } from 'claude-code'
import { HEX } from './dominio'

const PANE = {
  plugin: 'equipe',
  component: 'Pane',
  requestId: 'equipe',
  props: { title: 'Agentes', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const
const ENGINE = { plugin: 'engine', tier: 'core' } as const
// O que o engine preenche num spawn, além do que a chamada do Agent diz.
const SPAWN = { tool_use_id: 'tu', provider: ENGINE, parentModel: 'claude-pai', background: false, fork: false }

// O que fica beneath do plugin: cada hook aqui faz o papel do engine.
function engine(on: On) {
  const visto = { aberturas: 0, spawn: [] as unknown[], tool: [] as unknown[], report: [] as unknown[] }
  const clock = mock.clock(on, { now: 10_000 })
  on('ui.open', () => (visto.aberturas++, { value: { isPlaced: true } }))
  on('command.register', () => ({ value: { command: 'equipe' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.spawn', (_, e) => (visto.spawn.push(e), { model: 'claude-teste', agentId: e.description === 'Pai' ? 'a1' : 'a2' }))
  on('tool.call', (_, e) => (visto.tool.push(e), { result: { ok: 1 } }))
  on('agent.report', (_, e) => (visto.report.push(e), { text: e.text }))
  on('agent.list', () => ({ value: [] }))
  return { visto, clock }
}

async function doisAgentes($: Engine) {
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.agent.spawn({ ...SPAWN, prompt: 'Investigar o fluxo X\nCom detalhe', description: 'Pai', subagentType: 'Explore' })
  await $.agent.spawn({ ...SPAWN, prompt: 'Corrigir o arquivo a', description: 'Filho', subagentType: 'general-purpose', parentAgentId: 'a1' })
  await $.tool.call({ tool: 'Edit', file_path: '/repo/src/a.ts', old_string: 'x', new_string: 'y', agentId: 'a2' })
  await $.tool.call({ tool: 'Read', file_path: '/repo/README.md', agentId: 'a2' })
}
const reportar = ($: Engine, status: 'completed' | 'failed', text: string) =>
  $.agent.report({ agentId: 'a2', parentAgentId: 'a1', subagentType: 'general-purpose', provider: ENGINE, status, text })

test('dois agentes, filho sob o pai: card com missão, tipo, estado, arquivos e conclusão, nos dois tipos de superfície', async ($, on) => {
  const { visto, clock } = engine(on)
  await doisAgentes($)
  // O relógio do painel bate a cada 600 ms: 5,4 s são nove batidas.
  await clock.advance(5_400)
  await reportar($, 'completed', 'Feito.\nLinha 2\nLinha 3\nLinha 4')
  expect(visto.aberturas).toBe(1)

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const cards = (await ui.findAll({ type: 'Box' })).filter(b => b.key?.startsWith('agente:'))
    expect(cards.map(c => [c.key, c.props.marginLeft, c.props.borderColor])).toEqual([
      ['agente:a1', 0, HEX.green],
      ['agente:a2', 3, HEX.teal],
    ])
    expect(await ui.find({ type: 'Text', text: 'Pai' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Explore · claude-teste' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^rodando · 5s$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^concluído · 5s$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Alterou 1 · Leu 1' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  src/a.ts' })).toBeDefined()
    // Missão recolhida mostra a primeira linha; expandida, o texto inteiro.
    expect(await ui.find({ type: 'Text', text: 'Investigar o fluxo X' })).toBeDefined()
    await ui.press({ key: 'missao:a1' })
    expect(await ui.find({ type: 'Text', text: 'Investigar o fluxo X\nCom detalhe' })).toBeDefined()
    await ui.press({ key: 'missao:a1' })
    // Conclusão: três primeiras linhas; "Ver tudo" mostra o resto.
    expect(await ui.find({ type: 'Text', text: 'Feito.\nLinha 2\nLinha 3' })).toBeDefined()
    await ui.press({ key: 'conclusao:a2' })
    expect(await ui.find({ type: 'Text', text: /Linha 4/ })).toBeDefined()
    await ui.press({ key: 'conclusao:a2' })

    if (surface === 'desktop') {
      const bonecos = await ui.findAll({ type: 'Svg' })
      expect(bonecos.map(b => String(b.props.source).includes(`fill="${HEX.green}"`))).toEqual([true, false])
      expect(String(bonecos[1]?.props.source)).toContain(`fill="${HEX.teal}"`)
      expect(bonecos.map(b => b.props.alt)).toEqual(['Claudinho verde, rodando', 'Claudinho verde-azulado, concluído'])
    } else {
      expect(await ui.find({ type: 'Svg' })).toBeUndefined()
      const corpos = (await ui.findAll({ type: 'Text', text: '▝▜█████▛▘' })).map(t => t.props.color)
      expect(corpos).toEqual([HEX.green, HEX.teal])
    }
    await ui.unmount()
  }
})

test('o claudinho anda enquanto roda e fica parado depois de concluir', async ($, on) => {
  const { clock } = engine(on)
  await doisAgentes($)
  await reportar($, 'completed', 'ok')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const quadros = async () => (await ui.findAll({ type: 'Svg' })).map(b => String(b.props.source))
  const antes = await quadros()
  await clock.advance(600)
  const depois = await quadros()
  expect(depois[0]).not.toBe(antes[0])
  expect(depois[1]).toBe(antes[1])
  await ui.unmount()
})

test('agente que falhou fica em cinza', async ($, on) => {
  engine(on)
  await doisAgentes($)
  await reportar($, 'failed', 'Erro ao editar')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const bonecos = await ui.findAll({ type: 'Svg' })
  expect(String(bonecos[1]?.props.source)).toContain(`fill="${HEX.cinza}"`)
  expect(bonecos[1]?.props.alt).toBe('Claudinho cinza, falhou')
  expect((await ui.find({ key: 'agente:a2' }))?.props.borderColor).toBe(HEX.cinza)
  await ui.unmount()
})

test('sem agente na sessão: uma linha dizendo isso', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text' }))?.text).toBe('Nenhum agente rodou nesta sessão.')
    await ui.unmount()
  }
})

test('/equipe abre o painel', async ($, on) => {
  const { visto } = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  const r = await $.command.run({ command: 'equipe', args: '', origin: 'user', presentation: 'inline' } as never)
  expect(visto.aberturas).toBe(1)
  expect((r as { text?: string }).text).toBe('Painel Agentes aberto.')
})

test('nenhum hook bloqueia ou altera agent.spawn, tool.call e agent.report', async ($, on) => {
  const { visto } = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  const spawn = { ...SPAWN, prompt: 'p', description: 'Pai', subagentType: 'Explore', model: 'haiku' }
  expect(await $.agent.spawn(spawn)).toEqual({ model: 'claude-teste', agentId: 'a1' })
  expect(visto.spawn[0]).toEqual(expect.objectContaining(spawn))

  const call = { tool: 'Edit', file_path: '/repo/a.ts', old_string: 'x', new_string: 'y', agentId: 'a1' } as const
  const r = await $.tool.call(call)
  expect(r.result).toEqual({ ok: 1 })
  expect(r.deny).toBeUndefined()
  expect(visto.tool[0]).toEqual(expect.objectContaining(call))

  const rep = { agentId: 'a1', subagentType: 'Explore', provider: ENGINE, status: 'completed', text: 'texto original' } as const
  expect((await $.agent.report(rep)).text).toBe('texto original')
  expect(visto.report[0]).toEqual(expect.objectContaining(rep))
})

const valorArvore = (flashTones: Record<string, string>, flashOn = true) => ({
  root: '/repo',
  nodes: [],
  expanded: [],
  flash: Object.keys(flashTones),
  flashDim: [],
  flashOn,
  flashTones,
})

// Um filetree mínimo (carregado à parte, sem fechar sobre este arquivo): dono do valor `tree`,
// grava pelo próprio $.state e responde com o que ficou gravado.
const filetree = {
  name: 'filetree',
  register: ((on: On) => {
    on('command.run', { command: 'arvore' }, async ($, e) => {
      await $.state.set({ plugin: 'filetree', key: 'tree' }, JSON.parse(e.args))
      return { text: JSON.stringify((await $.state.get({ plugin: 'filetree', key: 'tree' })).value) }
    })
  }) as Register,
}

test('filetree: arquivo alterado por agente em execução sai no tom dele; depois do report, não é mais forçado', { plugins: [filetree] }, async ($, on) => {
  engine(on)
  await doisAgentes($)
  const gravar = async (v: ReturnType<typeof valorArvore>) => {
    const r = await $.command.run({ command: 'arvore', args: JSON.stringify(v), origin: 'user', presentation: 'inline' } as never)
    return JSON.parse((r as { text: string }).text) as ReturnType<typeof valorArvore>
  }
  // O filetree marcou o arquivo no tom padrão: o agente a2 (teal) ainda roda.
  const durante = await gravar(valorArvore({ '/repo/src/a.ts': 'orange', '/repo/outro.ts': 'orange' }))
  expect(durante.flashTones).toEqual({ '/repo/src/a.ts': 'teal', '/repo/outro.ts': 'orange' })
  expect(durante.nodes).toEqual([])
  // Com o flash apagado, a marca do agente em execução continua forçada.
  const apagado = await gravar(valorArvore({}, false))
  expect([apagado.flash, apagado.flashOn, apagado.flashTones]).toEqual([['/repo/src/a.ts'], true, { '/repo/src/a.ts': 'teal' }])

  await reportar($, 'completed', 'ok')
  const depois = await gravar(valorArvore({ '/repo/src/a.ts': 'orange' }))
  expect(depois.flashTones).toEqual({ '/repo/src/a.ts': 'orange' })
  const semFlash = await gravar(valorArvore({}, false))
  expect([semFlash.flash, semFlash.flashOn]).toEqual([[], false])
})

test('sem o filetree, o painel funciona igual (nada lê ou escreve o valor dele)', async ($, on) => {
  engine(on)
  await doisAgentes($)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.findAll({ type: 'Svg' })).toHaveLength(2)
  await ui.unmount()
})
