// Testes da Aplicação: casos de uso com dublês das portas, sem $.
import { expect, test } from 'claude-code/testing'
import { casos, type Portas } from './casos'
import { equipeVazia, type Equipe } from './dominio'

function dubles() {
  const s = { eq: equipeVazia() as Equipe, agora: 1_000, aberturas: 0 }
  const p: Portas = {
    ler: async () => s.eq,
    alterar: async fn => (s.eq = fn(s.eq)),
    agora: async () => s.agora,
    abrirPainel: async () => void s.aberturas++,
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
  expect(s.eq.agentes.map(a => [a.estado, a.fim, a.alterados])).toEqual([['concluido', 4_000, ['/r/x.ts']], ['parado', 4_000, []]])
})

test('marcas da árvore seguem só os agentes em execução', async () => {
  const { c } = dubles()
  await c.iniciou({ id: 'a', descricao: 'A', tipo: 'Explore', missao: 'm' })
  await c.usou('a', 'Edit', '/r/x.ts')
  const tree = { root: '/r', flash: [], flashDim: [], flashOn: false, flashTones: {}, nodes: [] }
  expect((await c.marcasDaArvore(tree)).flashTones).toEqual({ '/r/x.ts': 'green' })
  await c.terminou('a', 'failed', '')
  expect(await c.marcasDaArvore(tree)).toBe(tree)
})
