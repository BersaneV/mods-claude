// Testes da Apresentação: eventos do engine até o painel, pelo kit do engine, sem nenhum outro plugin carregado.
import { expect, mock, test, type Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { HEX, SEM_NOTICIA_MS } from './dominio'

const PANE = {
  plugin: 'equipe',
  component: 'Pane',
  requestId: 'equipe',
  props: { title: 'Agentes', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const
const ENGINE = { plugin: 'engine', tier: 'core' } as const
// O que o engine preenche num spawn, além do que a chamada do Agent diz.
const SPAWN = { tool_use_id: 'tu', provider: ENGINE, parentModel: 'claude-pai', background: false, fork: false }
// Glifos que são desenho (claudinho em blocos, marcador): os únicos textos que podem levar a cor do agente.
const GRAFICO = /^[\s▐▛█▜▌▝▘■]+$/

type Opcoes = {
  relogio?: boolean
  isPlaced?: boolean
  lista?: () => { id: string; status: string }[]
  openFalha?: boolean
  /** Segura a resposta de $.agent.list() até a promessa resolver. */
  espera?: () => Promise<void>
}

// O que fica beneath do plugin: cada hook aqui faz o papel do engine.
function engine(on: On, o: Opcoes = {}) {
  const visto = { aberturas: 0, listas: 0, spawn: [] as unknown[], tool: [] as unknown[], report: [] as unknown[] }
  const clock = o.relogio === false ? undefined : mock.clock(on, { now: 10_000 })
  on('ui.open', () => {
    visto.aberturas++
    if (o.openFalha) throw new Error('open indisponível')
    return { value: o.isPlaced === false ? { isPlaced: false as const, reason: 'sem superfície' } : { isPlaced: true as const } }
  })
  on('command.register', () => ({ value: { command: 'equipe' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.spawn', (_, e) => (
    visto.spawn.push(e), { model: 'claude-teste', agentId: e.description === 'Pai' ? 'a1' : e.description === 'Filho' ? 'a2' : e.description }
  ))
  on('tool.call', (_, e) => (visto.tool.push(e), { result: { ok: 1 } }))
  on('agent.report', (_, e) => (visto.report.push(e), { text: e.text }))
  on('agent.list', async () => {
    visto.listas++
    await o.espera?.()
    return { value: (o.lista?.() ?? []) as never }
  })
  return { visto, clock: clock as NonNullable<typeof clock> }
}

const iniciar = ($: Engine) => $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
const spawn = ($: Engine, description: string, extra: { parentAgentId?: string; prompt?: string } = {}) =>
  $.agent.spawn({ ...SPAWN, prompt: extra.prompt ?? `missão de ${description}`, description, subagentType: 'general-purpose', ...extra })

async function doisAgentes($: Engine) {
  await iniciar($)
  await $.agent.spawn({ ...SPAWN, prompt: 'Investigar o fluxo X\nCom detalhe', description: 'Pai', subagentType: 'Explore' })
  await spawn($, 'Filho', { prompt: 'Corrigir o arquivo a', parentAgentId: 'a1' })
  await $.tool.call({ tool: 'Edit', file_path: '/repo/src/app/x/a.ts', old_string: 'x', new_string: 'y', agentId: 'a2' })
  await $.tool.call({ tool: 'Write', file_path: '/repo/src/app/x/b.ts', content: 'z', agentId: 'a2' })
  await $.tool.call({ tool: 'Read', file_path: '/repo/README.md', agentId: 'a2' })
}
const reportar = ($: Engine, status: 'completed' | 'failed', text: string, agentId = 'a2') =>
  $.agent.report({ agentId, subagentType: 'general-purpose', provider: ENGINE, status, text })

test('dois agentes, filho sob o pai: card com missão, tipo, estado, mini-árvore e conclusão, nos dois tipos de superfície', async ($, on) => {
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
    expect(await ui.find({ type: 'Text', text: 'Alterou 2 · Leu 1' })).toBeDefined()

    // Mini-árvore: pasta comum comprimida e recuada; nome em cor padrão, marcador ■ na cor do agente.
    expect(await ui.find({ type: 'Text', text: 'src/app/x/ — 2 alterados' })).toBeDefined()
    expect((await ui.find({ key: 'linha:a2:0' }))?.props.paddingLeft).toBe(2)
    expect((await ui.find({ key: 'linha:a2:1' }))?.props.paddingLeft).toBe(4)
    expect((await ui.findAll({ type: 'Text', text: '■ ' })).map(t => t.props.color)).toEqual([HEX.teal, HEX.teal])
    for (const nome of ['a.ts', 'b.ts']) expect((await ui.find({ type: 'Text', text: nome }))?.props.color).toBeUndefined()
    // Lidos só com "Mostrar lidos", esmaecidos.
    expect(await ui.find({ type: 'Text', text: 'README.md' })).toBeUndefined()
    await ui.press({ key: 'lidos:a2' })
    expect((await ui.find({ type: 'Text', text: 'README.md' }))?.props.dimColor).toBe(true)
    // Nenhum texto usa a cor do agente: cor só em glifo gráfico (contraste de 3:1 basta).
    const coloridos = (await ui.findAll({ type: 'Text' })).filter(t => t.props.color !== undefined)
    expect(coloridos.length).toBeGreaterThan(0)
    expect(coloridos.filter(t => !GRAFICO.test(t.text)).map(t => t.text)).toEqual([])
    await ui.press({ key: 'lidos:a2' })
    expect(await ui.find({ key: 'lidos:a1' })).toBeUndefined()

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
      expect(String(bonecos[0]?.props.source)).toContain(`fill="${HEX.green}"`)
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

test('o relógio (animação e $.agent.list) para quando nenhum agente roda', async ($, on) => {
  const { visto, clock } = engine(on)
  await iniciar($)
  await spawn($, 'solo')
  // Oito batidas de 600 ms: uma consulta à lista.
  await clock.advance(4_800)
  expect(visto.listas).toBe(1)
  await reportar($, 'completed', 'ok', 'solo')
  await clock.advance(600)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = String((await ui.find({ type: 'Svg' }))?.props.source)
  const listas = visto.listas
  await clock.advance(60_000)
  expect(visto.listas).toBe(listas)
  expect(String((await ui.find({ type: 'Svg' }))?.props.source)).toBe(svg)
  await ui.unmount()
  // Um agente novo põe o relógio para bater de novo.
  await spawn($, 'outro')
  await clock.advance(4_800)
  expect(visto.listas).toBe(listas + 1)
})

test('sem report: estava na lista do engine e sumiu fica "sem notícia", cinza e com tempo congelado', async ($, on) => {
  let lista = [{ id: 'wf', status: 'running' }]
  const { visto, clock } = engine(on, { lista: () => lista })
  await iniciar($)
  await spawn($, 'wf')
  await clock.advance(4_800)
  lista = []
  await clock.advance(4_800)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: 'sem notícia · 9s' })).toBeDefined()
  expect((await ui.find({ type: 'Svg' }))?.props.alt).toBe('Claudinho cinza, sem notícia')
  expect((await ui.find({ key: 'agente:wf' }))?.props.borderColor).toBe(HEX.cinza)
  // Tempo congelado e relógio parado.
  const listas = visto.listas
  await clock.advance(30_000)
  expect(await ui.find({ type: 'Text', text: 'sem notícia · 9s' })).toBeDefined()
  expect(visto.listas).toBe(listas)
  // Um tool.call dele o traz de volta e religa o relógio.
  await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'wf' })
  expect(await ui.find({ type: 'Text', text: /^rodando · / })).toBeDefined()
  await clock.advance(4_800)
  expect(visto.listas).toBe(listas + 1)
  await ui.unmount()
})

test('teammate idle por 1 h fica "esperando": não anima, relógio parado, sem consultas; um tool.call religa', async ($, on) => {
  const { visto, clock } = engine(on, { lista: () => [{ id: 'tm', status: 'idle' }] })
  await iniciar($)
  await spawn($, 'tm')
  // Na primeira conciliação (8 batidas) a lista o dá como idle.
  await clock.advance(4_800)
  expect(visto.listas).toBe(1)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const boneco = async () => (await ui.find({ type: 'Svg' }))?.props
  const antes = await boneco()
  expect(antes?.alt).toBe('Claudinho verde, esperando')
  expect(await ui.find({ type: 'Text', text: 'esperando · 4s' })).toBeDefined()
  await clock.advance(3_600_000)
  expect(visto.listas).toBe(1)
  expect((await boneco())?.source).toBe(antes?.source)
  expect(await ui.find({ type: 'Text', text: 'esperando · 4s' })).toBeDefined()
  // Volta a trabalhar: rodando, anima e consulta de novo.
  await $.tool.call({ tool: 'Read', file_path: '/repo/a.md', agentId: 'tm' })
  expect((await boneco())?.alt).toBe('Claudinho verde, rodando')
  const rodandoAntes = (await boneco())?.source
  await clock.advance(600)
  expect((await boneco())?.source).not.toBe(rodandoAntes)
  await clock.advance(4_200)
  expect(visto.listas).toBe(2)
  await ui.unmount()
})

test('agente em worktree sem cwd na chamada: a árvore usa o cwd da lista do engine, e antes dela o caminho absoluto', async ($, on) => {
  const { clock } = engine(on, { lista: () => [{ id: 'wt', status: 'running', cwd: '/wt/x' } as never] })
  await iniciar($)
  await spawn($, 'wt')
  await $.tool.call({ tool: 'Edit', file_path: '/wt/x/src/a.ts', old_string: 'a', new_string: 'b', agentId: 'wt' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: '/wt/x/src/ — 1 alterado' })).toBeDefined()
  await clock.advance(4_800)
  expect(await ui.find({ type: 'Text', text: 'src/ — 1 alterado' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^\/wt/ })).toBeUndefined()
  await ui.unmount()
})

test('corrida: spawn durante a batida que pararia o relógio não deixa o agente novo sem relógio', async ($, on) => {
  let soltar = () => {}
  const portao = new Promise<void>(r => (soltar = r))
  let travar = false
  const { visto, clock } = engine(on, { espera: () => (travar ? portao : Promise.resolve()) })
  await iniciar($)
  await spawn($, 'velho')
  await clock.advance(4_200)
  await reportar($, 'completed', 'ok', 'velho')
  // A 8ª batida consulta a lista e fica presa nela; nada roda, então ela pararia o relógio.
  travar = true
  const batida = clock.advance(600)
  while (visto.listas === 0) await clock.settle()
  // O spawn entra no meio da batida: o estado que ela já leu não tem o agente novo.
  await spawn($, 'novo')
  soltar()
  await batida
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const quadro = async () => (await ui.findAll({ type: 'Svg' })).find(b => String(b.props.alt).endsWith('rodando'))?.props.source
  expect(await quadro()).toBeDefined()
  const antes = await quadro()
  await clock.advance(600)
  expect(await quadro()).not.toBe(antes)
  await ui.unmount()
})

test('sem report e fora da lista: 10 min sem tool.call fica "sem notícia", congelado no último sinal', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock } = engine(on)
  await iniciar($)
  await spawn($, 'mudo')
  await clock.advance(60_000)
  // Um tool.call (mesmo sem arquivo) renova o sinal.
  await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'mudo' })
  await clock.advance(SEM_NOTICIA_MS - 6_000)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /^rodando/ })).toBeDefined()
  await clock.advance(12_000)
  expect(await ui.find({ type: 'Text', text: 'sem notícia · 1m 00s' })).toBeDefined()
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
  await iniciar($)
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text' }))?.text).toBe('Nenhum agente rodou nesta sessão.')
    await ui.unmount()
  }
})

const comando = ($: Engine) =>
  $.command.run({ command: 'equipe', args: '', origin: 'user', presentation: 'inline' } as never).then(r => (r as { text?: string }).text)

test('/equipe responde conforme o painel foi posto ou não', async ($, on) => {
  const { visto } = engine(on)
  await iniciar($)
  expect(await comando($)).toBe('Painel Agentes aberto.')
  expect(visto.aberturas).toBe(1)
})

test('/equipe numa superfície que não põe o painel diz isso', async ($, on) => {
  engine(on, { isPlaced: false })
  await iniciar($)
  expect(await comando($)).toBe('O painel Agentes não pode ser mostrado nesta superfície.')
})

test('nenhum hook bloqueia ou altera agent.spawn, tool.call e agent.report', async ($, on) => {
  const { visto } = engine(on)
  await iniciar($)
  const entrada = { ...SPAWN, prompt: 'p', description: 'Pai', subagentType: 'Explore', model: 'haiku' }
  expect(await $.agent.spawn(entrada)).toEqual({ model: 'claude-teste', agentId: 'a1' })
  expect(visto.spawn[0]).toEqual(expect.objectContaining(entrada))

  const call = { tool: 'Edit', file_path: '/repo/a.ts', old_string: 'x', new_string: 'y', agentId: 'a1' } as const
  const r = await $.tool.call(call)
  expect(r.result).toEqual({ ok: 1 })
  expect(r.deny).toBeUndefined()
  expect(visto.tool[0]).toEqual(expect.objectContaining(call))

  const rep = { agentId: 'a1', subagentType: 'Explore', provider: ENGINE, status: 'completed', text: 'texto original' } as const
  expect((await $.agent.report(rep)).text).toBe('texto original')
  expect(visto.report[0]).toEqual(expect.objectContaining(rep))
})

test('com as portas do mod falhando (relógio e painel lançam), spawn, tool.call e report chegam intactos', async ($, on) => {
  // Sem mock.clock, todo $.clock do mod lança; o ui.open também.
  const { visto } = engine(on, { relogio: false, openFalha: true })
  await iniciar($)
  const entrada = { ...SPAWN, prompt: 'p', description: 'Pai', subagentType: 'Explore' }
  expect(await $.agent.spawn(entrada)).toEqual({ model: 'claude-teste', agentId: 'a1' })
  expect(visto.spawn[0]).toEqual(expect.objectContaining(entrada))
  const call = { tool: 'Write', file_path: '/repo/a.ts', content: 'z', agentId: 'a1' } as const
  const r = await $.tool.call(call)
  expect([r.result, r.deny, r.isError]).toEqual([{ ok: 1 }, undefined, undefined])
  expect(visto.tool[0]).toEqual(expect.objectContaining(call))
  const rep = { agentId: 'a1', subagentType: 'Explore', provider: ENGINE, status: 'failed', text: 'falhou assim' } as const
  expect((await $.agent.report(rep)).text).toBe('falhou assim')
  expect(visto.report[0]).toEqual(expect.objectContaining(rep))
})

test('Grep e Glob não contam como lidos; caminho de pasta não vira arquivo', async ($, on) => {
  engine(on)
  await iniciar($)
  await spawn($, 'busca')
  await $.tool.call({ tool: 'Grep', pattern: 'x', path: '/repo/src', agentId: 'busca' } as never)
  await $.tool.call({ tool: 'Glob', pattern: '*.ts', path: '/repo/lib', agentId: 'busca' } as never)
  await $.tool.call({ tool: 'Read', file_path: '/repo/docs/', agentId: 'busca' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: 'Alterou 0 · Leu 0' })).toBeDefined()
  expect(await ui.find({ key: 'lidos:busca' })).toBeUndefined()
  await ui.unmount()
})

test('mini-árvore longa termina em "+N mais"; acima de 200 a contagem diz 200+', async ($, on) => {
  engine(on)
  await iniciar($)
  await spawn($, 'muitos')
  for (let i = 0; i < 15; i++)
    await $.tool.call({ tool: 'Write', file_path: `/repo/lib/f${String(i).padStart(2, '0')}.ts`, content: '', agentId: 'muitos' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: 'lib/ — 15 alterados' })).toBeDefined()
  // 12 linhas no card: a pasta, dez arquivos e "+5 mais".
  expect(await ui.find({ type: 'Text', text: 'f09.ts' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'f10.ts' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: '+5 mais' }))?.props.dimColor).toBe(true)
  for (let i = 15; i <= 200; i++) await $.tool.call({ tool: 'Write', file_path: `/repo/lib/g${i}.ts`, content: '', agentId: 'muitos' })
  expect(await ui.find({ type: 'Text', text: 'Alterou 200+ · Leu 0' })).toBeDefined()
  await ui.unmount()
})

test('agente descartado pelo limite de 60 tem as seções abertas esquecidas', { timeoutMs: 20_000 }, async ($, on) => {
  engine(on)
  await iniciar($)
  await spawn($, 'velho')
  await reportar($, 'completed', 'ok', 'velho')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'missao:velho' })
  expect((await ui.find({ key: 'missao:velho' }))?.props.label).toBe('Missão ▾')
  for (let i = 0; i < 60; i++) await spawn($, `n${i}`)
  expect(await ui.find({ key: 'agente:velho' })).toBeUndefined()
  // Volta como agente novo: a missão começa recolhida, sem herdar a chave antiga.
  await spawn($, 'velho')
  expect((await ui.find({ key: 'missao:velho' }))?.props.label).toBe('Missão ▸')
  await ui.unmount()
})

// Nenhum teste deste arquivo passa `plugins`: o mod roda sozinho. Este cobre a jornada inteira assim.
// (Que ele só lê e escreve o próprio estado, quem prova é o validate: "state reads/writes: equipe.*".)
test('funciona sem nenhum outro plugin carregado: spawn, arquivos, report e painel', async ($, on) => {
  engine(on)
  await doisAgentes($)
  await reportar($, 'completed', 'ok')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.findAll({ type: 'Svg' })).toHaveLength(2)
  expect(await ui.find({ type: 'Text', text: 'a.ts' })).toBeDefined()
  await ui.unmount()
})
