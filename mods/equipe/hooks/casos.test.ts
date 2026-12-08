// Testes da Aplicação: casos de uso com dublês das portas, sem $.
import { expect, test } from 'claude-code/testing'
import { casos, type Portas } from './casos'
import { equipeVazia, LIMITE, type Equipe } from './dominio'

function dubles() {
  const s = { eq: equipeVazia() as Equipe, agora: 1_000, aberturas: 0, esquecidos: [] as string[] }
  const p: Portas = {
    ler: async () => s.eq,
    alterar: async fn => (s.eq = fn(s.eq)),
    agora: async () => s.agora,
    abrirPainel: async () => void s.aberturas++,
    esquecer: async ids => void s.esquecidos.push(...ids),
  }
  return { s, c: casos(p) }
}

test('o primeiro agente da sessão abre o painel; os seguintes não', async () => {
  const { s, c } = dubles()
  await c.iniciou({ id: 'a', descricao: 'A', tipo: 'Explore', missao: 'm' })
  await c.iniciou({ id: 'b', pai: 'a', descricao: 'B', tipo: 'Explore', missao: 'm' })
  expect(s.aberturas).toBe(1)
  expect(s.eq.agentes.map(a => [a.id, a.pai, a.inicio])).toEqual([['a', undefined, 1_000], ['b', 'a', 1_000]])
})

test('arquivos, conclusão com hora e conciliação pela lista do engine', async () => {
  const { s, c } = dubles()
  await c.iniciou({ id: 'a', descricao: 'A', tipo: 'Explore', missao: 'm' })
  await c.iniciou({ id: 'b', descricao: 'B', tipo: 'Explore', missao: 'm' })
  await c.usou('a', 'Edit', '/r/x.ts')
  s.agora = 4_000
  await c.terminou('a', 'completed', 'pronto')
  await c.conciliar([{ id: 'b', status: 'killed' }])
  await c.usou('a', 'Read', '/r/y.md')
  expect(s.eq.agentes.map(a => [a.estado, a.fim, a.alterados, a.lidos, a.visto])).toEqual([
    ['concluido', 4_000, ['/r/x.ts'], ['/r/y.md'], 4_000],
    ['parado', 4_000, [], [], 1_000],
  ])
})

test('agente descartado pelo limite tem o estado de tela esquecido', async () => {
  const { s, c } = dubles()
  await c.iniciou({ id: 'velho', descricao: 'V', tipo: 'Explore', missao: 'm' })
  await c.terminou('velho', 'completed', 'ok')
  for (let i = 0; i < LIMITE.agentes; i++) await c.iniciou({ id: `n${i}`, descricao: 'N', tipo: 'Explore', missao: 'm' })
  expect(s.eq.agentes.some(a => a.id === 'velho')).toBe(false)
  expect(s.esquecidos).toEqual(['velho'])
})
