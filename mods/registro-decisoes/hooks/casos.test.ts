import { expect, test } from 'claude-code/testing'
import { casos, type Armazem, type Mudanca } from './casos'
import type { Onde } from './dominio'

const GIT_OK: Onde = { raiz: '/p', git: true, ignorado: true, escolhida: false, existe: true }

// Dublê da porta: arquivos em memória, mesma alocação de id e troca condicional que infra/registro.py.
function falso(sessao: string, arquivos: Map<string, string>, onde: Onde = GIT_OK) {
  const estado = { id: sessao, inicio: 1_000, agora: 2_000, onde, lembrada: undefined as string | undefined }
  const porta: Armazem = {
    localizar: async pedida => (pedida ? { ...estado.onde, raiz: pedida, escolhida: true } : estado.onde),
    lembrarRaiz: async r => void (estado.lembrada = r),
    ler: async a => arquivos.get(a),
    async acrescentar(a, itens, alocar) {
      const atual = arquivos.get(a) ?? ''
      const linhas = atual.split('\n').filter(Boolean).map(l => JSON.parse(l) as Record<string, unknown>)
      let maior = Math.max(0, ...linhas.map(l => Number(String(l.id ?? '').slice(4)) || 0))
      const ids: string[] = []
      const novas = itens.map(i => {
        let item = i as Record<string, unknown>
        if ('__muda' in item) {
          const m = item as unknown as Mudanca
          const ultima = linhas.filter(l => l.id === m.id).pop()
          if (!ultima || Object.entries(m.__esperado).some(([k, v]) => ultima[k] !== v)) throw new Error(`conflito: ${m.id} mudou`)
          item = { ...ultima, ...m.__muda }
        } else if (alocar && !item.id) item = { id: `DEC-${String(++maior).padStart(4, '0')}`, ...item }
        ids.push(item.id as string)
        return JSON.stringify(item)
      })
      arquivos.set(a, atual + novas.join('\n') + '\n')
      return ids
    },
    async gravarNota(a, nota) {
      const atual = arquivos.get(a)
      if (atual !== undefined && (JSON.parse(atual) as { sessao?: string }).sessao !== nota.sessao) throw new Error('conflito: nota pendente')
      arquivos.set(a, JSON.stringify(nota))
    },
    async apagarNota(a, gravadaEm) {
      const atual = arquivos.get(a)
      if (atual === undefined || (JSON.parse(atual) as { gravadaEm?: number }).gravadaEm !== gravadaEm) throw new Error('conflito: nota regravada')
      arquivos.delete(a)
    },
    hoje: async () => '2026-12-04',
    agora: async () => estado.agora,
    sessao: async () => estado.id,
    inicioSessao: async () => estado.inicio,
  }
  return { porta, estado }
}

const NOVA = {
  escopo: 'app-dotnet-interno',
  regra: 'SEMPRE ler o segredo do Vault QUANDO o host subir em HOM',
  porque: 'o appsettings de HOM vazou a connection string em 20/11 e o Vault é o único cofre auditado',
  fonte: 'PR 412',
}
const REG = '/p/.planning/decisoes.jsonl'
const NOTA_ARQ = '/p/.planning/passagem.json'
const NOTA = {
  objetivo: 'Ligar o host interno ao Vault em HOM', estado: 'Leitura do segredo pronta, falta o teste de rotação em HOM',
  proximos_passos: ['Rodar o teste de rotação do segredo em HOM'], nao_fazer: ['Não tocar em produção nem no pipeline'],
}
const LEITURA_CERTA = {
  objetivo: 'ligar o host interno ao Vault em HOM', decisoes_vigentes: ['DEC-0001'],
  aberto: 'falta o teste de rotação do segredo em HOM; leitura pronta', proxima_acao: 'rodar o teste de rotação do segredo em HOM',
  proibido: 'tocar em produção ou no pipeline',
}

test('grava decisão nova como uma linha só acrescentada e confirma o id', async () => {
  const arq = new Map<string, string>()
  const c = casos(falso('s1', arq).porta)
  expect(await c.registrar(NOVA)).toEqual({ texto: 'Registrado: DEC-0001' })
  expect(await c.registrar({ ...NOVA, regra: 'NUNCA subir HOM sem Vault QUANDO for release' })).toEqual({ texto: 'Registrado: DEC-0002' })
  const linhas = arq.get(REG)!.trim().split('\n')
  expect(linhas.length).toBe(2)
  expect(JSON.parse(linhas[0]!)).toEqual({ id: 'DEC-0001', data: '2026-12-04', ...NOVA, tipo: 'decisao', estado: 'vigente', sessao: 's1', risco: 'comum' })
})

test('recusa sem gravar nada', async () => {
  const arq = new Map<string, string>()
  const c = casos(falso('s1', arq).porta)
  const r = await c.registrar({ ...NOVA, escopo: '', porque: 'decisão do Victor' })
  expect(r.erro).toBe(true)
  expect(r.texto).toContain('escopo')
  expect(r.texto).toContain('porque')
  expect(arq.has(REG)).toBe(false)
})

test('raiz: git com .planning não ignorado, ou fora de git sem escolha, pergunta onde gravar e não grava', async () => {
  for (const onde of [{ ...GIT_OK, ignorado: false }, { ...GIT_OK, git: false, ignorado: false }]) {
    const arq = new Map<string, string>()
    const c = casos(falso('s1', arq, onde).porta)
    const r = await c.registrar(NOVA)
    expect(r.erro).toBe(true)
    expect(r.texto).toContain('pergunte ao Victor onde gravar')
    expect(arq.size).toBe(0)
    expect(await c.secoes()).toEqual([])
  }
})

test('raiz escolhida pelo Victor fora de git grava e é lembrada; relativa ou inexistente é recusada', async () => {
  const arq = new Map<string, string>()
  const { porta, estado } = falso('s1', arq, { ...GIT_OK, git: false, ignorado: false })
  const c = casos(porta)
  expect((await c.registrar({ ...NOVA, raiz: 'relativa' })).texto).toContain('caminho absoluto')
  expect((await c.registrar({ ...NOVA, raiz: '/fora/de/git' })).texto).toBe('Registrado: DEC-0001')
  expect(estado.lembrada).toBe('/fora/de/git')
  expect(arq.has('/fora/de/git/.planning/decisoes.jsonl')).toBe(true)
  estado.onde = { ...estado.onde, existe: false }
  expect((await c.registrar({ ...NOVA, raiz: '/nao/existe' })).texto).toContain('não existe')
})

test('superação: a nova decisão vira vigente e a antiga sai da seção fixa', async () => {
  const arq = new Map<string, string>()
  const c = casos(falso('s1', arq).porta)
  await c.registrar(NOVA)
  const r = await c.registrar({ ...NOVA, regra: 'SEMPRE ler o segredo do Vault QUANDO o host subir em HOM ou PRD', substitui: 'DEC-0001' })
  expect(r.texto).toBe('Registrado: DEC-0002 (substitui DEC-0001, agora superada)')
  const [secao] = await c.secoes()
  expect(secao?.text).toContain('DEC-0002 [app-dotnet-interno]')
  expect(secao?.text).not.toContain('DEC-0001 [')
  expect(arq.get(REG)!.trim().split('\n').length).toBe(3) // nada reescrito: 2 novas + 1 de superação
})

test('revisão: "vigente" atualiza a data; "superada" tira da seção; superada não ressuscita', async () => {
  const arq = new Map<string, string>()
  const c = casos(falso('s1', arq).porta)
  await c.registrar(NOVA)
  expect((await c.registrar({ id: 'DEC-0001', estado: 'vigente' })).texto).toBe('Registrado: DEC-0001 (vigente, revisada em 2026-12-04)')
  expect(arq.get(REG)!).toContain('"revisao":"2026-12-04"')
  await c.registrar({ id: 'DEC-0001', estado: 'superada' })
  expect(await c.secoes()).toEqual([])
  const ressuscitar = await c.registrar({ id: 'DEC-0001', estado: 'vigente' })
  expect(ressuscitar.erro).toBe(true)
  expect(ressuscitar.texto).toContain('já está superada')
  expect((await c.registrar({ id: 'DEC-0099', estado: 'vigente' })).erro).toBe(true)
})

test('revisão lida antes de outra sessão superar a decisão é recusada pela troca condicional', async () => {
  const arq = new Map<string, string>()
  const a = casos(falso('s1', arq).porta)
  await a.registrar(NOVA)
  const linhaVigente = arq.get(REG)!
  // outra sessão supera entre a leitura e o acréscimo: o dublê vê a superação, a revisão não pode desfazê-la
  arq.set(REG, linhaVigente + JSON.stringify({ ...JSON.parse(linhaVigente), estado: 'superada' }) + '\n')
  const { porta } = falso('s2', arq)
  const lerAntigo = porta.ler
  porta.ler = async f => (f === REG ? linhaVigente : lerAntigo(f)) // a sessão leu o estado antigo
  await expect(casos(porta).registrar({ id: 'DEC-0001', estado: 'vigente' })).rejects.toThrow('conflito')
})

test('contagem de uso vai para .planning/uso-decisoes.jsonl, por id', async () => {
  const arq = new Map<string, string>()
  const c = casos(falso('s1', arq).porta)
  await c.contarUso('Conforme DEC-0001, sigo. Também DEC-0001 e DEC-0002.\nRegistrado: DEC-0003')
  await c.contarUso('sem citação')
  await c.contarUso('Registrado: DEC-0004\nA DEC-0004 registra o que você decidiu.', new Set(['DEC-0004'])) // confirmação não é uso
  const linhas = arq.get('/p/.planning/uso-decisoes.jsonl')!.trim().split('\n')
  expect(linhas.length).toBe(1)
  expect(JSON.parse(linhas[0]!)).toEqual({ data: '2026-12-04', sessao: 's1', citacoes: { 'DEC-0001': 2, 'DEC-0002': 1 } })
})

test('nota de passagem: a sessão sucessora recebe, só apaga depois da conferência certa', async () => {
  const arq = new Map<string, string>()
  const { porta, estado } = falso('s1', arq)
  const c = casos(porta)
  await c.registrar(NOVA)
  expect((await c.gravarPassagem(NOTA)).texto).toContain('Nota de passagem gravada')
  // a sessão que gravou não vê nem confirma a própria nota
  expect((await c.secoes()).map(s => s.id)).toEqual(['registro-decisoes:vigentes'])
  expect((await c.confirmarPassagem({})).texto).toContain('só a próxima sessão')

  estado.id = 's2'
  estado.inicio = 3_000 // começou depois da gravação (2_000)
  const secoes = await c.secoes()
  expect(secoes.map(s => s.id)).toEqual(['registro-decisoes:vigentes', 'registro-decisoes:passagem'])
  expect(secoes[1]?.text).toContain('Decisões vigentes que a nota cita: DEC-0001')

  const errada = await c.confirmarPassagem({ objetivo: 'outra coisa', decisoes_vigentes: [], aberto: 'x', proxima_acao: 'y', proibido: 'z' })
  expect(errada.erro).toBe(true)
  expect(errada.texto).toContain('a nota continua')
  expect(arq.has(NOTA_ARQ)).toBe(true)

  expect(await c.confirmarPassagem(LEITURA_CERTA)).toEqual({ texto: 'Leitura confirmada; nota de passagem apagada.' })
  expect(arq.has(NOTA_ARQ)).toBe(false)
  expect((await c.secoes()).map(s => s.id)).toEqual(['registro-decisoes:vigentes'])
})

test('nota de passagem: sessão paralela já em curso não recebe nem confirma', async () => {
  const arq = new Map<string, string>()
  const { porta, estado } = falso('s1', arq)
  const c = casos(porta)
  await c.registrar(NOVA)
  await c.gravarPassagem(NOTA)
  estado.id = 'irma'
  estado.inicio = 500 // começou antes da gravação (2_000)
  expect((await c.secoes()).map(s => s.id)).toEqual(['registro-decisoes:vigentes'])
  const r = await c.confirmarPassagem(LEITURA_CERTA)
  expect(r.texto).toContain('paralela')
  expect(arq.has(NOTA_ARQ)).toBe(true)
})

test('nota de passagem pendente de outra sessão não é sobrescrita; a própria pode ser atualizada', async () => {
  const arq = new Map<string, string>()
  const { porta, estado } = falso('s1', arq)
  const c = casos(porta)
  await c.gravarPassagem(NOTA)
  expect((await c.gravarPassagem({ ...NOTA, objetivo: 'Objetivo atualizado pela mesma sessão' })).erro).toBeUndefined()
  estado.id = 's2'
  estado.inicio = 3_000
  const r = await c.gravarPassagem({ ...NOTA, objetivo: 'Outro objetivo de outra sessão' })
  expect(r.erro).toBe(true)
  expect(r.texto).toContain('nota pendente da sessão s1')
  expect(JSON.parse(arq.get(NOTA_ARQ)!).objetivo).toBe('Objetivo atualizado pela mesma sessão')
})

test('nota malformada não derruba a seção de decisões e não é conferida nem sobrescrita sem o Victor', async () => {
  for (const ruim of ['{}', '"texto"', '{quebrado', JSON.stringify({ objetivo: 'x', sessao: 's0' })]) {
    const arq = new Map<string, string>()
    const { porta, estado } = falso('s1', arq)
    const c = casos(porta)
    await c.registrar(NOVA)
    arq.set(NOTA_ARQ, ruim)
    estado.id = 's2'
    estado.inicio = 3_000
    expect((await c.secoes()).map(s => s.id)).toEqual(['registro-decisoes:vigentes'])
    expect((await c.confirmarPassagem(LEITURA_CERTA)).texto).toContain('ilegível')
    expect((await c.gravarPassagem(NOTA)).texto).toContain('ilegível')
    expect(arq.get(NOTA_ARQ)).toBe(ruim)
  }
})

test('nota de passagem recusa campos faltando e credencial', async () => {
  const c = casos(falso('s1', new Map()).porta)
  const r = await c.gravarPassagem({ objetivo: 'Objetivo suficiente aqui', estado: 'senha: Acme@2024x', proximos_passos: [], nao_fazer: [] })
  expect(r.erro).toBe(true)
  expect(r.texto).toContain('proximos_passos')
  expect(r.texto).toContain('credenciais')
})
