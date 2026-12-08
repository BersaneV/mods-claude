import { expect, test } from 'claude-code/testing'

const BAND = { plugin: 'nivel-ponytail', surface: 'desktop', component: 'AbovePrompt' } as const
const props = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80 } as never

test('nível atual é texto, os outros são botões que trocam pelo ponytail, e o filetree abre', async ($, on) => {
  const rodados: string[] = []
  on('command.run', (_, e) => {
    rodados.push(`${e.command} ${e.args}`)
    return { text: '' } as never
  })
  const ui = await $.ui.mount({ ...BAND, props })
  // sem o arquivo do ponytail no teste, o nível atual é off: vira texto, não botão
  expect(await ui.find({ type: 'Button', key: 'nivel-off' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^off$/ })).toBeDefined()
  for (const n of ['lite', 'full', 'ultra']) expect(await ui.find({ type: 'Button', key: `nivel-${n}` })).toBeDefined()
  expect(await ui.find({ text: /questiona o pedido/ })).toBeDefined()
  await ui.press({ key: 'nivel-lite' })
  await ui.press({ key: 'abrir-filetree' })
  expect(rodados).toEqual(['ponytail:ponytail lite', 'filetree open'])
  await ui.unmount()
})

import { semPonytail } from './register'

test('tira só a linha do ponytail da faixa', () => {
  const rows = [{ plugin: 'ponytail' }, { plugin: 'ponytail@ponytail' }, { plugin: 'decisao-destacada' }, { plugin: 'nivel-ponytail' }]
  expect(semPonytail(rows).map(r => r.plugin)).toEqual(['decisao-destacada', 'nivel-ponytail'])
})
