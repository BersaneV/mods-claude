// Testes do Domínio: funções puras, sem $.
import { expect, test } from 'claude-code/testing'
import {
  anotar, arvore, classificar, conciliar, concluir, contar, corDe, duracao, equipeVazia, HEX, LIMITE, ordenar, registrar,
  resumo, rodando, SEM_NOTICIA_MS, TONS, type Agente, type Equipe,
} from './dominio'

const novo = (id: string, inicio: number, pai?: string) => ({ id, pai, descricao: `agente ${id}`, tipo: 'Explore', missao: `missão ${id}`, inicio })
const equipe = (...ids: string[]): Equipe => ids.reduce((eq, id, i) => registrar(eq, novo(id, i)), equipeVazia())
const de = (eq: Equipe, id: string) => eq.agentes.find(a => a.id === id)

test('cores em rodízio, sem red nem orange; retomada mantém a cor', () => {
  const eq = equipe('a', 'b', 'c', 'd', 'e', 'f', 'g')
  expect(TONS).toEqual(['green', 'teal', 'blue', 'purple', 'cyan'])
  // Com todos os tons em uso por agentes rodando, o rodízio segue.
  expect(eq.agentes.map(a => a.tom)).toEqual([...TONS, 'green', 'teal'])
  const de_novo = registrar(concluir(eq, 'b', 'completed', 'ok', 9), novo('b', 99))
  expect(de(de_novo, 'b')?.tom).toBe('teal')
  expect(de(de_novo, 'b')?.estado).toBe('rodando')
  expect(de_novo.proximoTom).toBe(eq.proximoTom)
})

test('cor nova prefere um tom que nenhum agente rodando usa', () => {
  const eq = concluir(equipe('a', 'b', 'c', 'd', 'e'), 'c', 'completed', '', 9)
  // A vez seria de green (a, rodando) e teal (b, rodando); blue está livre porque c terminou.
  const mais = registrar(eq, novo('f', 10))
  expect(de(mais, 'f')?.tom).toBe('blue')
  expect(de(registrar(mais, novo('g', 11)), 'g')?.tom).toBe('purple')
})

test('Edit/Write contam como alterado e só Read como lido; Grep, Glob, pasta e agente desconhecido não contam', () => {
  let eq = equipe('a')
  eq = anotar(eq, 'a', 'Edit', '/r/x.ts', 1)
  eq = anotar(eq, 'a', 'Write', '/r/x.ts', 2)
  eq = anotar(eq, 'a', 'Read', '/r/y.md', 3)
  eq = anotar(eq, 'a', 'Grep', '/r/src', 4)
  eq = anotar(eq, 'a', 'Glob', '/r/lib', 5)
  eq = anotar(eq, 'a', 'Read', '/r/pasta/', 6)
  eq = anotar(eq, 'a', 'Bash', '/r/z', 7)
  eq = anotar(eq, 'zz', 'Edit', '/r/w.ts', 8)
  expect(de(eq, 'a')?.alterados).toEqual(['/r/x.ts'])
  expect(de(eq, 'a')?.lidos).toEqual(['/r/y.md'])
  // Qualquer tool.call do agente renova o último sinal.
  expect(de(eq, 'a')?.visto).toBe(7)
  expect(['MultiEdit', 'NotebookEdit', 'Read', 'Grep', 'Glob'].map(classificar)).toEqual(['alterou', 'alterou', 'leu', undefined, undefined])
})

test('acima de 200 arquivos guarda os mais recentes e a contagem diz 200+', () => {
  let eq = equipe('a')
  for (let i = 0; i <= LIMITE.arquivos; i++) eq = anotar(eq, 'a', 'Edit', `/r/f${i}.ts`, i)
  const a = de(eq, 'a')
  expect(a?.alterados).toHaveLength(LIMITE.arquivos)
  expect(a?.alterados[0]).toBe('/r/f1.ts')
  expect(contar(a?.alterados.length ?? 0, a?.alteradosCortados)).toBe('200+')
  expect(contar(a?.lidos.length ?? 0, a?.lidosCortados)).toBe('0')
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

test('falhou, parado e sem notícia em cinza; o resto no tom', () => {
  let eq = concluir(concluir(equipe('a', 'b', 'c', 'd'), 'a', 'failed', '', 1), 'b', 'stopped', '', 1)
  eq = conciliar(eq, [{ id: 'd', status: 'running' }], 2)
  eq = conciliar(eq, [], 3)
  expect(eq.agentes.map(a => a.estado)).toEqual(['falhou', 'parado', 'rodando', 'sem-noticia'])
  expect(eq.agentes.map(corDe)).toEqual([HEX.cinza, HEX.cinza, HEX.blue, HEX.cinza])
  expect(duracao(65_400)).toBe('1m 05s')
})

test('conciliação: status final da lista encerra; listado que some e mudo por 10 min ficam sem notícia, com tempo congelado', () => {
  let eq = equipe('fim', 'sumiu', 'mudo', 'ativo') // inícios 0, 1, 2, 3
  eq = conciliar(eq, [{ id: 'fim', status: 'killed' }, { id: 'sumiu', status: 'running' }], 1_000)
  expect([de(eq, 'fim')?.estado, de(eq, 'fim')?.fim, de(eq, 'sumiu')?.listado]).toEqual(['parado', 1_000, true])
  eq = anotar(eq, 'ativo', 'Bash', '', SEM_NOTICIA_MS)
  // 'sumiu' estava na lista e saiu: sem notícia agora. 'mudo' nunca apareceu e passou 10 min calado.
  eq = conciliar(eq, [], SEM_NOTICIA_MS + 2)
  expect(eq.agentes.map(a => [a.id, a.estado, a.fim])).toEqual([
    ['fim', 'parado', 1_000],
    ['sumiu', 'sem-noticia', SEM_NOTICIA_MS + 2],
    ['mudo', 'sem-noticia', 2],
    ['ativo', 'rodando', undefined],
  ])
  // Um pouco antes dos 10 min, nada muda.
  expect(de(conciliar(equipe('x'), [], SEM_NOTICIA_MS - 1), 'x')?.estado).toBe('rodando')
})

test('teammate entre turnos: idle, waiting e pending ficam "esperando", congelados e fora do rodando()', () => {
  let eq = equipe('i', 'w', 'p', 'r') // inícios 0..3
  eq = conciliar(eq, ['i', 'w', 'p', 'r'].map((id, k) => ({ id, status: ['idle', 'waiting', 'pending', 'running'][k] as string })), 100)
  expect(eq.agentes.map(a => [a.estado, a.fim])).toEqual([['esperando', 100], ['esperando', 100], ['esperando', 100], ['rodando', undefined]])
  // Continua esperando com o tempo parado onde a espera começou; 10 min de silêncio não o fecham.
  eq = conciliar(eq, [{ id: 'i', status: 'idle' }, { id: 'r', status: 'running' }, { id: 'w', status: 'waiting' }, { id: 'p', status: 'idle' }], 3_600_000)
  expect(de(eq, 'i')?.fim).toBe(100)
  // Volta a running: rodando de novo; some da lista esperando: sem notícia, congelado no início da espera.
  eq = conciliar(eq, [{ id: 'i', status: 'running' }, { id: 'r', status: 'running' }, { id: 'p', status: 'idle' }], 3_700_000)
  expect(eq.agentes.map(a => [a.id, a.estado, a.fim])).toEqual([
    ['i', 'rodando', undefined],
    ['w', 'sem-noticia', 100],
    ['p', 'esperando', 100],
    ['r', 'rodando', undefined],
  ])
  expect(rodando(conciliar(equipe('t'), [{ id: 't', status: 'idle' }], 5))).toBe(false)
  expect(corDe(de(eq, 'p') as Agente)).toBe(HEX.blue)
})

test('tool.call tira de "esperando" e de "sem notícia" e volta a rodar; concluído não revive', () => {
  let eq = equipe('e', 's', 'c')
  eq = conciliar(eq, [{ id: 'e', status: 'idle' }, { id: 's', status: 'running' }], 10)
  eq = conciliar(concluir(eq, 'c', 'completed', 'ok', 11), [{ id: 'e', status: 'idle' }], 12)
  expect(eq.agentes.map(a => a.estado)).toEqual(['esperando', 'sem-noticia', 'concluido'])
  for (const id of ['e', 's', 'c']) eq = anotar(eq, id, 'Bash', '', 20)
  expect(eq.agentes.map(a => [a.estado, a.fim])).toEqual([['rodando', undefined], ['rodando', undefined], ['concluido', 11]])
})

test('o cwd que a lista do engine traz (worktree) vira a raiz do agente', () => {
  const eq = conciliar(registrar(equipeVazia(), { ...novo('wt', 0), cwd: '/sessao' }), [{ id: 'wt', status: 'running', cwd: '/wt/x' }], 1)
  expect(de(eq, 'wt')?.cwd).toBe('/wt/x')
  expect(de(conciliar(eq, [{ id: 'wt', status: 'running' }], 2), 'wt')?.cwd).toBe('/wt/x')
})

const ver = (linhas: ReturnType<typeof arvore>) => linhas.map(l => `${'  '.repeat(l.nivel)}${l.texto} [${l.tipo}]`)

test('mini-árvore: relativa à raiz, pasta em comum agrupada e comprimida, contagem por pasta', () => {
  const alterados = ['/r/src/app/x/b.ts', '/r/src/app/x/a.ts', '/r/src/app/y/c.ts', '/r/package.json']
  const lidos = ['/r/README.md', '/r/src/app/x/a.ts', '/r/docs/guia/uso.md']
  expect(ver(arvore(alterados, lidos, '/r/', false, 20))).toEqual([
    'src/app/ — 3 alterados [pasta]',
    '  x/ — 2 alterados [pasta]',
    '    a.ts [alterado]',
    '    b.ts [alterado]',
    '  y/ — 1 alterado [pasta]',
    '    c.ts [alterado]',
    'package.json [alterado]',
  ])
  // Com os lidos: o que também foi alterado não repete; pasta só de lidos entra comprimida.
  expect(ver(arvore(alterados, lidos, '/r', true, 20))).toEqual([
    'docs/guia/ — 1 lido [pasta]',
    '  uso.md [lido]',
    'src/app/ — 3 alterados [pasta]',
    '  x/ — 2 alterados [pasta]',
    '    a.ts [alterado]',
    '    b.ts [alterado]',
    '  y/ — 1 alterado [pasta]',
    '    c.ts [alterado]',
    'package.json [alterado]',
    'README.md [lido]',
  ])
  // Fora da raiz o caminho fica absoluto (barra inicial), nunca como pasta relativa falsa.
  expect(ver(arvore(['/fora/a/b/c.ts', '/r/d.ts', '/solto.ts'], [], '/r', false, 20))).toEqual([
    '/fora/a/b/ — 1 alterado [pasta]',
    '  c.ts [alterado]',
    '/solto.ts [alterado]',
    'd.ts [alterado]',
  ])
  // Sem raiz conhecida, tudo absoluto.
  expect(ver(arvore(['/wt/x/a.ts'], [], '', false, 20))).toEqual(['/wt/x/ — 1 alterado [pasta]', '  a.ts [alterado]'])
  expect(arvore([], [], '/r', true, 20)).toEqual([])
  // Barra final ou dupla nunca vira folha sem nome.
  expect(ver(arvore(['/r/a//b.ts', '/r/c/'], [], '/r', false, 20))).toEqual(['a/ — 1 alterado [pasta]', '  b.ts [alterado]', 'c [alterado]'])
})

test('mini-árvore: acima do limite, as primeiras linhas e "+N mais"', () => {
  const muitos = Array.from({ length: 15 }, (_, i) => `/r/src/f${String(i).padStart(2, '0')}.ts`)
  const linhas = arvore(muitos, [], '/r', false, 5)
  expect(ver(linhas)).toEqual(['src/ — 15 alterados [pasta]', '  f00.ts [alterado]', '  f01.ts [alterado]', '  f02.ts [alterado]', '+12 mais [mais]'])
  expect(arvore(muitos.slice(0, 4), [], '/r', false, 5)).toHaveLength(5)
})

const luz = (hex: string) => {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0)
}
const contraste = (a: string, b: string) => (Math.max(luz(a), luz(b)) + 0.05) / (Math.min(luz(a), luz(b)) + 0.05)

test('cada cor de agente, usada só em elementos gráficos, tem contraste de pelo menos 3:1 no tema claro e no escuro', () => {
  for (const hex of Object.values(HEX)) {
    expect(contraste(hex, '#ffffff')).toBeGreaterThanOrEqual(3)
    expect(contraste(hex, '#1e1e1e')).toBeGreaterThanOrEqual(3)
  }
})
