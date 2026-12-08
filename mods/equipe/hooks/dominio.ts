// Camada: Domínio. Registro dos agentes da sessão, cores, arquivos e conclusão: sem $, sem IO.
import type { Agente, Equipe, Estado, Tom } from '../types'

export type { Agente, Equipe, Estado, Tom }

/** Tons do filetree. orange fica para a sessão principal; os agentes recebem os outros em rodízio. */
export const TOM_PRINCIPAL = 'orange'
export const TONS: readonly Tom[] = ['green', 'teal', 'blue', 'purple', 'cyan', 'red']

/** Hex de cada tom, com contraste de pelo menos 3:1 sobre fundo branco e sobre #1e1e1e. */
export const HEX: Record<Tom | typeof TOM_PRINCIPAL | 'cinza', string> = {
  orange: '#ea580c',
  green: '#16a34a',
  teal: '#0d9488',
  blue: '#3b82f6',
  purple: '#a855f7',
  cyan: '#0891b2',
  red: '#ef4444',
  cinza: '#7c818a',
}


/** Limites explícitos: o estado da sessão não cresce sem fim. */
export const LIMITE = { descricao: 120, missao: 4_000, conclusao: 8_000, arquivos: 200, agentes: 60 } as const

export const equipeVazia = (): Equipe => ({ agentes: [], proximoTom: 0 })

export function truncar(texto: string, max: number): string {
  return texto.length <= max ? texto : `${texto.slice(0, max - 1)}…`
}

export type Novo = { id: string; pai?: string; descricao: string; tipo: string; modelo?: string; missao: string; inicio: number }

/** Registra um agente que começou; um id já conhecido (retomada) volta a rodar com a mesma cor e arquivos. */
export function registrar(eq: Equipe, n: Novo): Equipe {
  if (eq.agentes.some(a => a.id === n.id))
    return { ...eq, agentes: eq.agentes.map(a => (a.id === n.id ? { ...a, estado: 'rodando', fim: undefined } : a)) }
  const novo: Agente = {
    id: n.id,
    ...(n.pai ? { pai: n.pai } : {}),
    descricao: truncar(n.descricao.trim() || n.tipo, LIMITE.descricao),
    tipo: n.tipo,
    ...(n.modelo ? { modelo: n.modelo } : {}),
    missao: truncar(n.missao, LIMITE.missao),
    tom: TONS[eq.proximoTom % TONS.length] as Tom,
    estado: 'rodando',
    inicio: n.inicio,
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
  return { agentes, proximoTom: eq.proximoTom + 1 }
}

const ALTERA = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const LE = new Set(['Read', 'Grep', 'Glob'])

export function classificar(ferramenta: string): 'alterou' | 'leu' | undefined {
  return ALTERA.has(ferramenta) ? 'alterou' : LE.has(ferramenta) ? 'leu' : undefined
}

/** Anota um arquivo tocado por um agente conhecido; o resto não muda. */
export function anotar(eq: Equipe, agentId: string, ferramenta: string, caminho: string): Equipe {
  const tipo = classificar(ferramenta)
  if (!tipo || !caminho || !eq.agentes.some(a => a.id === agentId)) return eq
  const campo = tipo === 'alterou' ? 'alterados' : 'lidos'
  return {
    ...eq,
    agentes: eq.agentes.map(a =>
      a.id !== agentId || a[campo].includes(caminho) ? a : { ...a, [campo]: [...a[campo], caminho].slice(-LIMITE.arquivos) },
    ),
  }
}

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

/** Agentes que ainda constam rodando aqui, mas a lista do engine já dá por encerrados (sem report). */
export function encerradosNaLista(eq: Equipe, lista: { id: string; status: string }[]): { id: string; status: keyof typeof FIM }[] {
  const mapa: Record<string, keyof typeof FIM> = { completed: 'completed', failed: 'failed', killed: 'stopped' }
  return lista.flatMap(l => {
    const s = mapa[l.status]
    return s && eq.agentes.some(a => a.id === l.id && a.estado === 'rodando') ? [{ id: l.id, status: s }] : []
  })
}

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

/** A cor do claudinho: o tom do agente, ou cinza quando falhou ou foi parado. */
export const corDe = (a: Agente): string => (a.estado === 'falhou' || a.estado === 'parado' ? HEX.cinza : HEX[a.tom])

export function duracao(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}

/** Arquivo alterado → tom, só dos agentes em execução (o mais recente vence). */
export function tonsAtivos(eq: Equipe): Record<string, Tom> {
  const tons: Record<string, Tom> = {}
  for (const a of [...eq.agentes].sort((x, y) => x.inicio - y.inicio))
    if (a.estado === 'rodando') for (const f of a.alterados) tons[f] = a.tom
  return tons
}

/** O que o mod lê e reescreve do estado `tree` do filetree. */
export type Marcas = { root: string; flash: string[]; flashDim: string[]; flashOn: boolean; flashTones: Record<string, string> }

/**
 * Força no valor do filetree as marcas dos agentes em execução: cada arquivo alterado por um deles
 * (sob a raiz da árvore) entra em `flash` com o tom do agente, inclusive o que o filetree já marcara
 * com o tom padrão. Sem agente em execução, devolve o mesmo objeto.
 */
export function marcar<T extends Marcas>(tree: T, tons: Record<string, string>): T {
  const raiz = tree.root.endsWith('/') ? tree.root : `${tree.root}/`
  const nossos = Object.keys(tons).filter(f => tree.root && f.startsWith(raiz))
  if (nossos.length === 0) return tree
  const base = tree.flashOn ? tree : { ...tree, flash: [], flashDim: [], flashTones: {} }
  const flashTones = { ...base.flashTones }
  for (const f of nossos) flashTones[f] = tons[f] as string
  return { ...base, flash: [...new Set([...base.flash, ...nossos])], flashDim: base.flashDim.filter(d => !tons[d]), flashOn: true, flashTones }
}
