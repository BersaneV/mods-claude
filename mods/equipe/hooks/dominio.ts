// Camada: Domínio. Registro dos agentes da sessão, cores, arquivos e conclusão: sem $, sem IO.
import type { Agente, Equipe, Estado, Tom } from '../types'

export type { Agente, Equipe, Estado, Tom }

/** Tons dos agentes. orange fica para a sessão principal; os agentes recebem os outros em rodízio. */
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

export type Novo = { id: string; pai?: string; descricao: string; tipo: string; modelo?: string; missao: string; cwd?: string; inicio: number }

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
    ...(n.cwd ? { cwd: n.cwd } : {}),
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
  const rel = (f: string) => (base && f.startsWith(`${base}/`) ? f.slice(base.length + 1) : f.replace(/^\/+/, ''))
  const itens = [
    ...alterados.map(f => ({ partes: rel(f).split('/'), alterado: true })),
    ...(comLidos ? lidos.filter(f => !alterados.includes(f)).map(f => ({ partes: rel(f).split('/'), alterado: false })) : []),
  ]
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
