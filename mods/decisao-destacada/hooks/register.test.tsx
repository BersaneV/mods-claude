import { expect, test } from 'claude-code/testing'
import { decisoes, linhasAprender, partes } from './register'

const MSG = { plugin: 'decisao-destacada', surface: 'desktop', component: 'AssistantMessage' } as const
const RESPOSTA = '**Decisão sua:** A ou B?\n\nCorpo.\n\n**Para aprender**\n- Ponto decisivo: x\n- Teste você: y\n\nPergunta final?'

test('separa decisão, corpo, bloco de aprender e o que vem depois', () => {
  const p = partes(RESPOSTA)
  expect(p.map(x => x.tipo)).toEqual(['decisao', 'texto', 'aprender', 'texto'])
  expect(p[0]?.texto).toBe('Decisão sua: A ou B?')
  expect(p[2]?.texto).toContain('Teste você: y')
  expect(p[3]?.texto).toContain('Pergunta final?')
})

test('resposta com os dois marcadores desenha decisão e aprender como texto colorido', async $ => {
  const ui = await $.ui.mount({ ...MSG, props: { text: RESPOSTA, isFirstOfReply: true } })
  expect(await ui.find({ type: 'Text', text: /Decisão sua: A ou B\?/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Ponto decisivo/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Pergunta final/ })).toBeUndefined()
  await ui.unmount()
})

test('resposta sem marcador não ganha nada', async $ => {
  const ui = await $.ui.mount({ ...MSG, props: { text: 'Só informação.', isFirstOfReply: true } })
  expect(await ui.find({ type: 'Text', text: /Só informação/ })).toBeUndefined()
  await ui.unmount()
})

test('linhas do bloco viram rótulo em negrito e resto, sem marcas markdown', () => {
  const l = linhasAprender('**Para aprender**\n- Ponto decisivo: usar `x` aqui')
  expect(l[0]).toEqual({ rotulo: 'Para aprender', resto: '' })
  expect(l[1]).toEqual({ rotulo: '- Ponto decisivo:', resto: ' usar x aqui' })
})

test('extrai as linhas de decisão da resposta', () => {
  expect(decisoes('**Decisão sua:** A ou B?\ntexto\nDecisão sua: C?')).toEqual(['Decisão sua: A ou B?', 'Decisão sua: C?'])
  expect(decisoes('sem nada')).toEqual([])
})


test('banda acima do prompt some quando não há decisão aberta', async $ => {
  const props = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80 } as never
  const ui = await $.ui.mount({ plugin: 'decisao-destacada', surface: 'desktop', component: 'AbovePrompt', props })
  expect(await ui.find({ key: 'dispensar' })).toBeUndefined()
  await ui.unmount()
})

