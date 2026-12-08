// Testes do Domínio: funções puras, sem $.
import { expect, test } from 'claude-code/testing'
import {
  anotar, classificar, concluir, corDe, duracao, encerradosNaLista, equipeVazia, HEX, LIMITE, marcar, ordenar, registrar,
  resumo, tonsAtivos, TONS, type Equipe, type Marcas,
} from './dominio'

const novo = (id: string, inicio: number, pai?: string) => ({ id, pai, descricao: `agente ${id}`, tipo: 'Explore', missao: `missão ${id}`, inicio })
const equipe = (...ids: string[]): Equipe => ids.reduce((eq, id, i) => registrar(eq, novo(id, i)), equipeVazia())

test('cores em rodízio, distintas e estáveis; orange fica fora', () => {
  const eq = equipe('a', 'b', 'c', 'd', 'e', 'f', 'g')
  expect(eq.agentes.map(a => a.tom)).toEqual([...TONS, 'green'])
  expect(TONS.includes('orange' as never)).toBe(false)
  // Retomada do mesmo id não troca a cor nem gasta tom.
  const de_novo = registrar(concluir(eq, 'b', 'completed', 'ok', 9), novo('b', 99))
  expect(de_novo.agentes.find(a => a.id === 'b')?.tom).toBe('teal')
  expect(de_novo.agentes.find(a => a.id === 'b')?.estado).toBe('rodando')
  expect(de_novo.proximoTom).toBe(eq.proximoTom)
})

test('edição conta como alterado, leitura como lido; repetido, desconhecido e ferramenta alheia não contam', () => {
  let eq = equipe('a')
  eq = anotar(eq, 'a', 'Edit', '/r/x.ts')
  eq = anotar(eq, 'a', 'Write', '/r/x.ts')
  eq = anotar(eq, 'a', 'Read', '/r/y.md')
  eq = anotar(eq, 'a', 'Bash', '/r/z')
  eq = anotar(eq, 'zz', 'Edit', '/r/w.ts')
  expect(eq.agentes[0]?.alterados).toEqual(['/r/x.ts'])
  expect(eq.agentes[0]?.lidos).toEqual(['/r/y.md'])
  expect(['MultiEdit', 'NotebookEdit', 'Grep', 'Glob'].map(classificar)).toEqual(['alterou', 'alterou', 'leu', 'leu'])
})

test('conclusão: estado pelo status, texto truncado no limite, texto vazio não apaga', () => {
  let eq = concluir(equipe('a', 'b', 'c'), 'a', 'completed', 'x'.repeat(LIMITE.conclusao + 50), 5)
  eq = concluir(eq, 'b', 'failed', '', 6)
  eq = concluir(eq, 'c', 'stopped', 'parei', 7)
  expect(eq.agentes.map(a => a.estado)).toEqual(['concluido', 'falhou', 'parado'])
  expect(eq.agentes[0]?.conclusao?.length).toBe(LIMITE.conclusao)
  expect(eq.agentes[1]?.conclusao).toBeUndefined()
  expect(concluir(eq, 'c', 'stopped', '', 8).agentes[2]?.conclusao).toBe('parei')
  expect(resumo('\nl1\n\nl2\nl3\nl4')).toBe('l1\nl2\nl3')
})

test('ordem do painel: mais recente no topo, filho recuado sob o pai', () => {
  let eq = equipeVazia()
  eq = registrar(eq, novo('pai', 1))
  eq = registrar(eq, novo('outro', 2))
  eq = registrar(eq, novo('filho', 3, 'pai'))
  eq = registrar(eq, novo('orfao', 4, 'sumiu'))
  expect(ordenar(eq).map(x => `${x.agente.id}:${x.nivel}`)).toEqual(['orfao:0', 'outro:0', 'pai:0', 'filho:1'])
})

test('falhou e parado em cinza; o resto no tom', () => {
  const eq = concluir(concluir(equipe('a', 'b', 'c'), 'a', 'failed', '', 1), 'b', 'stopped', '', 1)
  expect(eq.agentes.map(corDe)).toEqual([HEX.cinza, HEX.cinza, HEX.blue])
  expect(duracao(65_400)).toBe('1m 05s')
})

test('lista do engine fecha só quem ainda consta rodando', () => {
  const eq = concluir(equipe('a', 'b'), 'b', 'completed', '', 1)
  expect(encerradosNaLista(eq, [{ id: 'a', status: 'killed' }, { id: 'b', status: 'completed' }, { id: 'x', status: 'failed' }])).toEqual([
    { id: 'a', status: 'stopped' },
  ])
})

const arvore = (m: Partial<Marcas> = {}): Marcas => ({ root: '/r', flash: [], flashDim: [], flashOn: false, flashTones: {}, ...m })

test('filetree: arquivo de agente em execução ganha o tom dele, mesmo o que o filetree marcou em orange', () => {
  let eq = anotar(anotar(equipe('a', 'b'), 'a', 'Edit', '/r/a.ts'), 'b', 'Edit', '/r/b.ts')
  eq = anotar(eq, 'b', 'Edit', '/fora/c.ts')
  const antes = arvore({ flash: ['/r/a.ts', '/r/d.ts'], flashOn: true, flashTones: { '/r/a.ts': 'orange', '/r/d.ts': 'orange' } })
  const depois = marcar(antes, tonsAtivos(eq))
  expect(depois.flashTones).toEqual({ '/r/a.ts': 'green', '/r/b.ts': 'teal', '/r/d.ts': 'orange' })
  expect(depois.flash).toEqual(['/r/a.ts', '/r/d.ts', '/r/b.ts'])
  // Com o flash do filetree apagado, as marcas do agente ficam sozinhas e acesas.
  const apagado = marcar(arvore({ flashDim: ['/r'], flashTones: { '/r/velho': 'purple' } }), tonsAtivos(eq))
  expect(apagado).toEqual({ root: '/r', flash: ['/r/a.ts', '/r/b.ts'], flashDim: [], flashOn: true, flashTones: { '/r/a.ts': 'green', '/r/b.ts': 'teal' } })
})

test('filetree: agente encerrado não força mais o tom; nada a marcar devolve o mesmo valor', () => {
  const eq = concluir(anotar(equipe('a'), 'a', 'Edit', '/r/a.ts'), 'a', 'completed', 'ok', 1)
  const antes = arvore({ flash: ['/r/a.ts'], flashOn: true, flashTones: { '/r/a.ts': 'orange' } })
  expect(tonsAtivos(eq)).toEqual({})
  expect(marcar(antes, tonsAtivos(eq))).toBe(antes)
})

const luz = (hex: string) => {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0)
}
const contraste = (a: string, b: string) => (Math.max(luz(a), luz(b)) + 0.05) / (Math.min(luz(a), luz(b)) + 0.05)

test('cada cor tem contraste de pelo menos 3:1 no tema claro e no escuro', () => {
  for (const hex of Object.values(HEX)) {
    expect(contraste(hex, '#ffffff')).toBeGreaterThanOrEqual(3)
    expect(contraste(hex, '#1e1e1e')).toBeGreaterThanOrEqual(3)
  }
})
