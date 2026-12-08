// Camada: Domínio. Registro dos agentes da sessão, cores, arquivos e conclusão: sem $, sem IO.
import type { Agente, Equipe, Estado, Tom } from '../types'

export type { Agente, Equipe, Estado, Tom }

/** Tons dos agentes. orange fica para a sessão principal; os agentes recebem os outros em rodízio. */
export const TOM_PRINCIPAL = 'orange'
// Sem red: no painel ele leria como erro.
export const TONS: readonly Tom[] = ['green', 'teal', 'blue', 'purple', 'cyan']

/**
 * Hex de cada tom, só para elementos gráficos (claudinho, borda, marcador ■): contraste de pelo menos 3:1
 * sobre #ffffff e sobre #1e1e1e. Nenhum texto usa estas cores: um hex só não chega a 4,5:1 nos dois temas.
 */
export const HEX: Record<Tom | typeof TOM_PRINCIPAL | 'cinza', string> = {
  orange: '#ea580c',
  green: '#16a34a',
  teal: '#0d9488',
  blue: '#3b82f6',
  purple: '#a855f7',
  cyan: '#0891b2',
  cinza: '#7c818a',
}


/** Limites explícitos: o estado da sessão não cresce sem fim. */
export const LIMITE = { descricao: 120, missao: 4_000, conclusao: 8_000, arquivos: 200, agentes: 60 } as const

/** Agente que nunca apareceu em $.agent.list() e ficou este tempo sem tool.call passa a "sem notícia". */
export const SEM_NOTICIA_MS = 10 * 60_000

export const equipeVazia = (): Equipe => ({ agentes: [], proximoTom: 0 })

export function truncar(texto: string, max: number): string {
  return texto.length <= max ? texto : `${texto.slice(0, max - 1)}…`
}

export type Novo = { id: string; pai?: string; descricao: string; tipo: string; modelo?: string; missao: string; cwd?: string; inicio: number }

/**
 * Registra um agente que começou; um id já conhecido (retomada) volta a rodar com a mesma cor e arquivos.
 * A cor segue o rodízio, pulando os tons de agentes que estão rodando enquanto houver tom livre.
 */
export function registrar(eq: Equipe, n: Novo): Equipe {
  if (eq.agentes.some(a => a.id === n.id))
    return {
      ...eq,
      agentes: eq.agentes.map(a => (a.id === n.id ? { ...a, estado: 'rodando', fim: undefined, visto: n.inicio } : a)),
    }
  const ocupados = new Set(eq.agentes.filter(a => a.estado === 'rodando').map(a => a.tom))
  const passo = TONS.map((_, k) => k).find(k => !ocupados.has(TONS[(eq.proximoTom + k) % TONS.length] as Tom)) ?? 0
  const indice = eq.proximoTom + passo
  const novo: Agente = {
    id: n.id,
    ...(n.pai ? { pai: n.pai } : {}),
    descricao: truncar(n.descricao.trim() || n.tipo, LIMITE.descricao),
    tipo: n.tipo,
    ...(n.modelo ? { modelo: n.modelo } : {}),
    missao: truncar(n.missao, LIMITE.missao),
    ...(n.cwd ? { cwd: n.cwd } : {}),
    tom: TONS[indice % TONS.length] as Tom,
    estado: 'rodando',
    inicio: n.inicio,
    visto: n.inicio,
    alterados: [],
    lidos: [],
  }
  // Acima do limite saem os mais antigos que já terminaram; os que rodam ficam.
  let agentes = [...eq.agentes, novo]
  while (agentes.length > LIMITE.agentes) {
    const i = agentes.findIndex(a => a.estado !== 'rodando')
    if (i < 0) break
    agentes = agentes.filter((_, j) => j !== i)
  }
  return { agentes, proximoTom: indice + 1 }
}

const ALTERA = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
// Só Read conta como leitura: o path de Grep e Glob é uma pasta de busca, não um arquivo lido.
const LE = new Set(['Read'])

export function classificar(ferramenta: string): 'alterou' | 'leu' | undefined {
  return ALTERA.has(ferramenta) ? 'alterou' : LE.has(ferramenta) ? 'leu' : undefined
}

/** Um tool.call do agente: renova o último sinal dele e, se for edição ou Read de um arquivo, anota o arquivo. */
export function anotar(eq: Equipe, agentId: string, ferramenta: string, caminho: string, agora: number): Equipe {
  const tipo = classificar(ferramenta)
  // Caminho de pasta (termina em /) nunca vira arquivo.
  const arquivo = tipo && caminho && !caminho.endsWith('/') ? caminho : ''
  const campo = tipo === 'alterou' ? 'alterados' : 'lidos'
  const corte = tipo === 'alterou' ? 'alteradosCortados' : 'lidosCortados'
  return {
    ...eq,
    agentes: eq.agentes.map((a): Agente => {
      if (a.id !== agentId) return a
      // Sinal de vida: quem estava esperando ou sem notícia volta a rodar.
      const volta = a.estado === 'esperando' || a.estado === 'sem-noticia' ? { estado: 'rodando' as const, fim: undefined } : {}
      const visto = { ...a, ...volta, visto: Math.max(a.visto ?? 0, agora) }
      if (!arquivo || a[campo].includes(arquivo)) return visto
      const lista = [...a[campo], arquivo]
      return lista.length > LIMITE.arquivos
        ? { ...visto, [campo]: lista.slice(-LIMITE.arquivos), [corte]: true as const }
        : { ...visto, [campo]: lista }
    }),
  }
}

/** "200+" quando a lista passou do limite e perdeu os mais antigos. */
export const contar = (n: number, cortado: boolean | undefined): string => (cortado ? `${n}+` : String(n))

const FIM: Record<'completed' | 'failed' | 'stopped' | 'killed', Estado> = {
  completed: 'concluido',
  failed: 'falhou',
  stopped: 'parado',
  killed: 'parado',
}

/** Encerra um agente; um texto vazio não apaga uma conclusão já guardada. */
export function concluir(eq: Equipe, agentId: string, status: keyof typeof FIM, texto: string, fim: number): Equipe {
  return {
    ...eq,
    agentes: eq.agentes.map(a =>
      a.id !== agentId
        ? a
        : { ...a, estado: FIM[status], fim: a.fim ?? fim, ...(texto.trim() ? { conclusao: truncar(texto, LIMITE.conclusao) } : {}) },
    ),
  }
}

const ESPERA = new Set(['idle', 'waiting', 'pending'])

/**
 * Concilia com $.agent.list() os agentes rodando ou esperando aqui (report não chega para agent() de
 * Workflow, teammates e remotos):
 * - na lista com status final: encerra por ele;
 * - na lista como idle, waiting ou pending: "esperando", tempo congelado agora;
 * - na lista com outro status (running): rodando;
 * - estava na lista e sumiu: "sem notícia", tempo congelado agora (ou onde a espera começou);
 * - rodando, nunca listado e há SEM_NOTICIA_MS sem tool.call: "sem notícia", congelado no último sinal.
 * O cwd que a lista traz (o worktree do agente) passa a ser a raiz da mini-árvore dele.
 */
export function conciliar(eq: Equipe, lista: { id: string; status: string; cwd?: string }[], agora: number): Equipe {
  const final: Record<string, keyof typeof FIM> = { completed: 'completed', failed: 'failed', killed: 'killed' }
  const naLista = new Map(lista.map(l => [l.id, l]))
  return {
    ...eq,
    agentes: eq.agentes.map((a): Agente => {
      if (a.estado !== 'rodando' && a.estado !== 'esperando') return a
      const l = naLista.get(a.id)
      if (l) {
        const base = { ...a, listado: true as const, ...(l.cwd ? { cwd: l.cwd } : {}) }
        const encerrou = final[l.status]
        if (encerrou) return { ...base, estado: FIM[encerrou], fim: a.fim ?? agora }
        if (ESPERA.has(l.status)) return a.estado === 'esperando' ? base : { ...base, estado: 'esperando', fim: agora }
        return { ...base, estado: 'rodando', fim: undefined }
      }
      if (a.listado) return { ...a, estado: 'sem-noticia', fim: a.estado === 'esperando' ? (a.fim ?? agora) : agora }
      if (a.estado === 'esperando') return a
      const visto = a.visto ?? a.inicio
      return agora - visto >= SEM_NOTICIA_MS ? { ...a, estado: 'sem-noticia', fim: visto } : a
    }),
  }
}

/** Há agente realmente rodando (esperando não conta): é o que mantém o relógio batendo. */
export const rodando = (eq: Equipe): boolean => eq.agentes.some(a => a.estado === 'rodando')

/** Primeiras linhas não vazias, para a conclusão recolhida. */
export function resumo(texto: string, linhas = 3): string {
  return texto
    .split('\n')
    .filter(l => l.trim())
    .slice(0, linhas)
    .join('\n')
}

/** Cards na ordem do painel: mais recentes no topo, filhos recuados sob o pai. */
export function ordenar(eq: Equipe): { agente: Agente; nivel: number }[] {
  const ids = new Set(eq.agentes.map(a => a.id))
  const filhos = (pai: string | undefined) =>
    eq.agentes.filter(a => (pai ? a.pai === pai : !a.pai || !ids.has(a.pai))).sort((x, y) => y.inicio - x.inicio)
  const saida: { agente: Agente; nivel: number }[] = []
  const visitar = (a: Agente, nivel: number) => {
    if (saida.some(s => s.agente.id === a.id)) return
    saida.push({ agente: a, nivel })
    for (const f of filhos(a.id)) visitar(f, nivel + 1)
  }
  for (const r of filhos(undefined)) visitar(r, 0)
  return saida
}

/** A cor do claudinho, da borda e do marcador: o tom do agente (também esperando), ou cinza quando falhou, parou ou ficou sem notícia. */
export const corDe = (a: Agente): string => (a.estado === 'falhou' || a.estado === 'parado' || a.estado === 'sem-noticia' ? HEX.cinza : HEX[a.tom])

export function duracao(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}

export type Linha = { nivel: number; texto: string; tipo: 'pasta' | 'alterado' | 'lido' | 'mais' }

type No = { pastas: Map<string, No>; arquivos: { nome: string; alterado: boolean }[]; alterados: number; lidos: number }
const no = (): No => ({ pastas: new Map(), arquivos: [], alterados: 0, lidos: 0 })

const contagem = (n: No) =>
  [n.alterados && `${n.alterados} ${n.alterados === 1 ? 'alterado' : 'alterados'}`, n.lidos && `${n.lidos} ${n.lidos === 1 ? 'lido' : 'lidos'}`]
    .filter(Boolean)
    .join(', ')

/**
 * Mini-árvore dos arquivos de um agente: caminhos relativos a `raiz`, pastas em comum agrupadas,
 * pasta sem arquivo e com uma só subpasta comprimida (src/app/x/), contagem por pasta, pastas antes
 * de arquivos em ordem alfabética. Lidos entram só com `comLidos`. Passando de `limite` linhas, as
 * primeiras `limite - 1` e uma linha "+N mais".
 */
export function arvore(alterados: string[], lidos: string[], raiz: string, comLidos: boolean, limite: number): Linha[] {
  const base = raiz.replace(/\/+$/, '')
  // Segmentos vazios (barra dupla, barra final) saem: nenhuma folha sem nome. Fora da raiz o caminho
  // fica absoluto, com a barra inicial na primeira pasta (/outro/repo/), nunca como pasta relativa falsa.
  const partes = (f: string) => {
    if (base && f.startsWith(`${base}/`)) return f.slice(base.length + 1).split('/').filter(Boolean)
    const p = f.split('/').filter(Boolean)
    return f.startsWith('/') && p[0] ? [`/${p[0]}`, ...p.slice(1)] : p
  }
  const itens = [
    ...alterados.map(f => ({ partes: partes(f), alterado: true })),
    ...(comLidos ? lidos.filter(f => !alterados.includes(f)).map(f => ({ partes: partes(f), alterado: false })) : []),
  ].filter(i => i.partes.length > 0)
  const raizNo = no()
  for (const { partes, alterado } of itens) {
    let atual = raizNo
    const nome = partes.pop() ?? ''
    for (const p of partes) {
      let filho = atual.pastas.get(p)
      if (!filho) atual.pastas.set(p, (filho = no()))
      atual = filho
      if (alterado) filho.alterados++
      else filho.lidos++
    }
    atual.arquivos.push({ nome, alterado })
  }
  const linhas: Linha[] = []
  const descer = (n: No, nivel: number) => {
    for (const [nome0, filho0] of [...n.pastas].sort(([a], [b]) => a.localeCompare(b))) {
      let nome = `${nome0}/`
      let filho = filho0
      while (filho.arquivos.length === 0 && filho.pastas.size === 1) {
        const [[sub, neto]] = [...filho.pastas] as [[string, No]]
        nome += `${sub}/`
        filho = neto
      }
      linhas.push({ nivel, texto: `${nome} — ${contagem(filho)}`, tipo: 'pasta' })
      descer(filho, nivel + 1)
    }
    for (const a of [...n.arquivos].sort((x, y) => x.nome.localeCompare(y.nome)))
      linhas.push({ nivel, texto: a.nome, tipo: a.alterado ? 'alterado' : 'lido' })
  }
  descer(raizNo, 0)
  if (linhas.length <= limite) return linhas
  const mostradas = linhas.slice(0, Math.max(0, limite - 1))
  return [...mostradas, { nivel: 0, texto: `+${linhas.length - mostradas.length} mais`, tipo: 'mais' }]
}
