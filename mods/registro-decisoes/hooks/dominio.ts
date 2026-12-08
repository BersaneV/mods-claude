// Camada: Domínio. Regras puras do registro de decisões: sem $, sem IO.

export type Tipo = 'decisao' | 'fato'
export type Estado = 'vigente' | 'superada'
export type Risco = 'seguranca' | 'irreversivel' | 'comum'

export type Registro = {
  id: string
  data: string
  escopo: string
  regra: string
  porque: string
  condicao?: string
  fonte: string
  tipo: Tipo
  estado: Estado
  substitui?: string
  sessao: string
  risco: Risco
  revisao?: string
}

export type Passagem = {
  objetivo: string
  estado: string
  proximos_passos: string[]
  nao_fazer: string[]
  decisoes: string[]
  data: string
  sessao: string
  /** Momento da gravação, em ms: só sessões iniciadas depois recebem a nota (as paralelas já em curso, não). */
  gravadaEm: number
}

export type Contexto = { hoje: string; sessao: string }
type Ok<T> = { ok: T; erros?: undefined }
type Falha = { ok?: undefined; erros: string[] }

const ID = /^DEC-\d{4,}$/
const LIMITE_SECAO = 50
const DIAS_REVISAO = 7

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const umaLinha = (s: string) => s.replace(/\s+/g, ' ').trim()

// Credenciais: padrões conhecidos, atribuições a palavras-chave (prosa, connection string, JSON, variável de ambiente)
// e pedaços opacos longos. Na dúvida recusa: o texto vai para um arquivo permanente lido no prompt de toda sessão.
const CHAVE = '(senha|password|passwd|pass|pwd|secret|segredo|token|api[_-]?key|apikey|client[_-]?secret|access[_-]?key)'
const REFERENCIA = /^(env:|\$\{|\$[A-Z_]|<|\{\{|vault:|secret:|\*+$)/i // aponta para o cofre, não é o valor
const SEGREDO = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bglpat-[A-Za-z0-9_-]{20,}/,
  /\bnpm_[A-Za-z0-9]{30,}/,
  /\bdop_v1_[a-f0-9]{40,}/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/,
  /:\/\/[^\s:/@]+:[^\s@/]{3,}@/, // https://usuario:senha@host
  // Oracle EZConnect/JDBC usuario/senha@host; não o digest de imagem (@sha256:) nem o modelo "usuario/senha@host"
  /\b(?!(?:usuario|user|login)\/(?:senha|password|pass)@)[\w.$-]+\/[^\s/@:;]{3,}@\/{0,2}(?!sha\d+:)[A-Za-z][\w.-]*(:\d+)?/i,
]
// chave [do/de ... ] ( = | : | é | espaço ) valor; antes da chave pode vir prefixo de variável (ORACLE_PASSWORD) e depois, aspas de JSON.
const ATRIBUICAO = new RegExp(
  `(?<![A-Za-z])${CHAVE}(?![A-Za-z])["']?(?:\\s+(?:d[oa]s?|de|para|of|for)\\s+[^:=\\n]{1,30}?)?\\s*(=|:|\\s(?:é|e|eh|is)\\s|\\s)\\s*["']?([^\\s"';,:=]{4,})`,
  'gi',
)
const SENHA_PROVAVEL = /[\d!@#$%^&*+?~]|[a-z][A-Z]/ // dígito, símbolo ou CamelCase no meio
function atribuiSegredo(s: string): boolean {
  for (const m of s.matchAll(ATRIBUICAO)) {
    const sinal = (m[2] ?? '').trim()
    const valor = m[3] ?? ''
    if (REFERENCIA.test(valor)) continue
    if (sinal === '=' ? valor.length >= 4 : SENHA_PROVAVEL.test(valor)) return true
  }
  return false
}
// Nome PascalCase, sigla ou número colados (LocalAcmeAppOracleE2ETests2026) não é segredo; aleatório tem minúscula solta.
const IDENTIFICADOR = /^(?:[A-Z]*[a-z]{2,}|[A-Z]+|\d+)+$/
export function pareceSegredo(s: string): boolean {
  if (SEGREDO.some(rx => rx.test(s)) || atribuiSegredo(s)) return true
  const semUrl = s.replace(/https?:\/\/\S+/g, ' ')
  return semUrl.split(/[^A-Za-z0-9+=]+/).some(t =>
    t.length >= 24 && /[a-z]/.test(t) && /[A-Z]/.test(t) && /\d/.test(t) && !IDENTIFICADOR.test(t))
}

// Porquê raso: o que sobra depois de tirar "Victor decidiu", "boa prática" e afins precisa dizer algo.
const RASO = /\b(victor|ele)\s+(decidiu|pediu|quer|prefere|escolheu|mandou|definiu|aprovou)\b|\b(decisao|pedido|escolha|preferencia|orientacao)\s+d[oe]\s+victor\b|\bporque\s+sim\b|\bboa\s+pratica\b|\bpadrao\b|\bconforme\s+(combinado|alinhado)\b|\balinhado\s+com\b|\bevitar\s+problemas(\s+futuros)?\b|\b(e|eh)\s+importante\b|\bem\s+reuniao\b|\bmais\s+simples\b|\bmelhor\s+assim\b|\bpor\s+seguranca\b/gi
export function porqueEspecifico(p: string): boolean {
  const resto = semAcento(p.toLowerCase()).replace(RASO, ' ').split(/[^a-z0-9]+/).filter(w => w.length >= 3)
  return resto.length >= 4
}

/** Onde gravar, como o adaptador viu: a regra do que é aceitável fica aqui. */
export type Onde = { raiz: string; git: boolean; ignorado: boolean; escolhida: boolean; existe: boolean }
export function recusaRaiz(o: Onde): string | undefined {
  if (o.git && !o.ignorado) return `Não gravado: ${o.raiz} é um repositório git e .planning/ não está no .gitignore. Pare e pergunte ao Victor onde gravar (outra raiz, que você passa no campo raiz) ou se ele quer ignorar .planning/ nesse repositório.`
  if (!o.git && !o.escolhida) return `Não gravado: ${o.raiz} não é um repositório git. Pare e pergunte ao Victor onde gravar e repita passando o caminho absoluto no campo raiz.`
  if (!o.existe) return `Não gravado: ${o.raiz} não existe.`
  return undefined
}

const ESCOPO_VAGO = /^(geral|tudo|todos|global|projeto|n\/?a|-+|\.+)$/i
const REGRA = /^(SEMPRE|NUNCA)\s+\S[\s\S]*\s+QUANDO\s+\S/

/** Valida uma decisão ou fato novo e devolve a linha sem id (o id é alocado sob trava na gravação). */
export function validarNova(e: Record<string, unknown>, ctx: Contexto): Ok<Omit<Registro, 'id'>> | Falha {
  const erros: string[] = []
  const tipo = (texto(e.tipo) || 'decisao') as Tipo
  const risco = (texto(e.risco) || 'comum') as Risco
  const escopo = umaLinha(texto(e.escopo))
  const regra = umaLinha(texto(e.regra))
  const porque = umaLinha(texto(e.porque))
  const condicao = umaLinha(texto(e.condicao))
  const substitui = texto(e.substitui)
  const fonte = umaLinha(texto(e.fonte)) || `sessão ${ctx.sessao}`

  if (tipo !== 'decisao' && tipo !== 'fato') erros.push('tipo deve ser "decisao" ou "fato".')
  if (!['seguranca', 'irreversivel', 'comum'].includes(risco)) erros.push('risco deve ser "seguranca", "irreversivel" ou "comum".')
  if (escopo.length < 3 || ESCOPO_VAGO.test(escopo)) erros.push('escopo é obrigatório e específico: o repositório, a tela ou o ambiente a que a regra se aplica.')
  if (tipo === 'decisao' && !REGRA.test(regra)) erros.push('regra de decisão deve ter a forma "SEMPRE|NUNCA ... QUANDO ...".')
  if (tipo === 'fato' && regra.length < 10) erros.push('regra do fato deve enunciar o fato numa frase.')
  if (!porqueEspecifico(porque)) erros.push('porque é obrigatório e específico: diga o motivo concreto (o que quebrou, o que exige, o que evita), não "decisão do Victor" ou "boa prática".')
  if (substitui && !ID.test(substitui)) erros.push('substitui deve ser um id DEC-NNNN.')
  for (const [campo, valor] of Object.entries({ escopo, regra, porque, condicao, fonte })) {
    if (pareceSegredo(valor)) erros.push(`${campo} tem cara de senha, token ou chave: não grave credenciais no registro.`)
  }
  if (erros.length) return { erros }
  return {
    ok: {
      data: ctx.hoje, escopo, regra, porque, ...(condicao ? { condicao } : {}), fonte, tipo,
      estado: 'vigente', ...(substitui ? { substitui } : {}), sessao: ctx.sessao, risco,
    },
  }
}

/** Estado atual: a última linha de cada id vale. Linhas ilegíveis são ignoradas. */
export function estadoAtual(jsonl: string): Map<string, Registro> {
  const atual = new Map<string, Registro>()
  for (const linha of jsonl.split('\n')) {
    if (!linha.trim()) continue
    try {
      const r = JSON.parse(linha) as Registro
      const bemFormada = r && typeof r.id === 'string' && ID.test(r.id) && typeof r.escopo === 'string' &&
        typeof r.regra === 'string' && typeof r.data === 'string' && (r.estado === 'vigente' || r.estado === 'superada')
      if (bemFormada) atual.set(r.id, r) // linha editada à mão ou de outra versão não derruba a seção
    } catch {
      // linha corrompida não derruba o registro
    }
  }
  return atual
}

export const vigentes = (m: Map<string, Registro>) => [...m.values()].filter(r => r.estado === 'vigente')

const PESO: Record<string, number> = { seguranca: 0, irreversivel: 1, comum: 2 }
/** Segurança e irreversíveis primeiro; depois as mais recentes. */
export function ordenar(rs: Registro[]): Registro[] {
  return [...rs].sort((a, b) =>
    (PESO[a.risco] ?? 2) - (PESO[b.risco] ?? 2) || b.data.localeCompare(a.data) || b.id.localeCompare(a.id))
}

const dias = (de: string, ate: string) => Math.floor((Date.parse(ate) - Date.parse(de)) / 86_400_000)
export const pendentesRevisao = (rs: Registro[], hoje: string) =>
  ordenar(rs).filter(r => dias(r.revisao ?? r.data, hoje) > DIAS_REVISAO)

export const linhaSecao = (r: Registro) => `${r.id} [${umaLinha(r.escopo)}] ${umaLinha(r.regra)} (${r.data})`

export function secaoVigentes(rs: Registro[], hoje: string, arquivo: string): string {
  const ordem = ordenar(rs)
  const linhas = ordem.slice(0, LIMITE_SECAO).map(linhaSecao)
  const omitidas = ordem.length - linhas.length
  const pend = pendentesRevisao(rs, hoje)
  const partes = [
    '# Decisões vigentes deste projeto',
    `Registro permanente em ${arquivo} (a última linha de cada id vale). Regras:`,
    '- Antes de agir numa área coberta por uma decisão abaixo, cite "conforme DEC-NNNN".',
    '- Nunca contrarie uma decisão vigente sem antes perguntar ao Victor no formato "**Decisão sua:** ...".',
    '- Grave decisões novas, revisões e fatos com a ferramenta mcp__registro-decisoes__registrar_decisao e confirme numa linha "Registrado: DEC-NNNN".',
    '',
    ...linhas,
  ]
  if (omitidas > 0) partes.push(`(+${omitidas} vigentes fora desta lista; consulte o arquivo antes de agir em área não listada)`)
  if (pend.length) {
    partes.push(
      '',
      `Revisão semanal: ${pend.length} decisão(ões) vigente(s) sem revisão há mais de ${DIAS_REVISAO} dias.`,
      'Na sua primeira resposta desta sessão, e só uma vez, pergunte ao Victor no topo, uma linha por decisão:',
      ...pend.slice(0, 5).map(r => `**Decisão sua:** ${r.id} (${umaLinha(r.regra)}) ainda vale? vigente (recomendada) ou superada`),
      'Grave cada resposta com registrar_decisao {id, estado}: "vigente" atualiza a data de revisão; "superada" tira a decisão desta lista.',
    )
  }
  return partes.join('\n')
}

// Captura: a última resposta pediu decisão e a mensagem do Victor a responde.
const DECISAO = /^\s*(\*\*)?Decis[aã]o sua:?(\*\*)?/i
export const decisoesAbertas = (resposta: string) =>
  resposta.split('\n').filter(l => DECISAO.test(l)).map(l => umaLinha(l.replace(/\*\*/g, '')))

const TRIVIAL = /^\s*(e\s*a[ií]|eai|oi|hm+|\?+|ok\?)\s*\??\s*$/i
export function orientacao(mensagem: string, abertas: readonly string[]): { tipo: Tipo; texto: string } | undefined {
  if (/^\s*anota\s*:/i.test(mensagem)) {
    return {
      tipo: 'fato',
      texto: 'O Victor pediu para anotar um fato. Grave-o agora com mcp__registro-decisoes__registrar_decisao (tipo "fato", escopo específico, regra com o fato numa frase, porque com o motivo de ele importar, fonte) e confirme numa linha "Registrado: DEC-NNNN". Se faltar escopo ou porquê, pergunte antes de gravar.',
    }
  }
  if (!abertas.length || TRIVIAL.test(mensagem) || !mensagem.trim()) return undefined
  return {
    tipo: 'decisao',
    texto: [
      'A sua última resposta pediu estas decisões ao Victor:',
      ...abertas.map(a => `- ${a}`),
      'Grave só a decisão que a mensagem dele escolhe de forma explícita entre as opções perguntadas; não deduza uma decisão de outro pedido (nota, tarefa, comentário) e, na dúvida, pergunte em vez de gravar. Para cada decisão escolhida, grave-a com mcp__registro-decisoes__registrar_decisao (escopo específico, regra "SEMPRE|NUNCA ... QUANDO ...", porque concreto tirado da conversa, fonte, risco "seguranca" ou "irreversivel" quando for o caso; numa revisão semanal, {id, estado}) e confirme numa linha "Registrado: DEC-NNNN".',
      'Não grave se a mensagem for uma pergunta, um "eai?", uma resposta parcial ou não escolher nada.',
    ].join('\n'),
  }
}

/** Citações de uso: "Registrado: ..." não conta, e um id perguntado numa linha "Decisão sua:" não conta naquela resposta. */
export function contarCitacoes(resposta: string): Record<string, number> {
  const conta: Record<string, number> = {}
  const perguntadas = new Set(decisoesAbertas(resposta).flatMap(l => l.match(/\bDEC-\d{4,}\b/g) ?? []))
  for (const linha of resposta.split('\n')) {
    if (/^\s*(\*\*)?Registrado:/i.test(linha)) continue
    for (const m of linha.match(/\bDEC-\d{4,}\b/g) ?? []) if (!perguntadas.has(m)) conta[m] = (conta[m] ?? 0) + 1
  }
  return conta
}

// Nota de passagem.
const lista = (v: unknown) => (Array.isArray(v) ? v.map(texto).filter(Boolean) : [])

export function validarPassagem(e: Record<string, unknown>, ctx: Contexto & { agora: number }, padrao: string[]): Ok<Passagem> | Falha {
  const p: Passagem = {
    objetivo: texto(e.objetivo), estado: texto(e.estado), proximos_passos: lista(e.proximos_passos),
    nao_fazer: lista(e.nao_fazer), decisoes: lista(e.decisoes).length ? lista(e.decisoes) : padrao,
    data: ctx.hoje, sessao: ctx.sessao, gravadaEm: ctx.agora,
  }
  const erros: string[] = []
  if (p.objetivo.length < 10) erros.push('objetivo é obrigatório.')
  if (p.estado.length < 10) erros.push('estado (onde parou, o que está aberto) é obrigatório.')
  if (!p.proximos_passos.length) erros.push('proximos_passos precisa de ao menos um passo.')
  if (!p.nao_fazer.length) erros.push('nao_fazer precisa de ao menos um item.')
  if (p.decisoes.some(d => !ID.test(d))) erros.push('decisoes deve listar ids DEC-NNNN.')
  if (pareceSegredo(JSON.stringify(p))) erros.push('a nota tem cara de senha, token ou chave: não grave credenciais.')
  return erros.length ? { erros } : { ok: p }
}

/** Nota bem formada: o que a seção e a conferência leem existe e tem o tipo certo. */
export function notaValida(x: unknown): x is Passagem {
  const p = x as Passagem
  const textos = (v: unknown) => Array.isArray(v) && v.every(i => typeof i === 'string')
  return !!p && typeof p === 'object' && typeof p.objetivo === 'string' && typeof p.estado === 'string' &&
    typeof p.sessao === 'string' && typeof p.data === 'string' && textos(p.proximos_passos) && textos(p.nao_fazer) && textos(p.decisoes)
}

/** A nota é para a sessão sucessora: outra sessão, iniciada depois da gravação. Nota sem horário vale para qualquer outra. */
export const eSucessora = (p: Passagem, sessao: string, inicioSessao: number) =>
  p.sessao !== sessao && inicioSessao > (typeof p.gravadaEm === 'number' ? p.gravadaEm : 0)

export function secaoPassagem(p: Passagem): string {
  return [
    '# Nota de passagem pendente (onde a sessão anterior parou)',
    `Gravada em ${p.data} pela sessão ${p.sessao}.`,
    `Objetivo: ${p.objetivo}`,
    `Estado e o que está aberto: ${p.estado}`,
    'Próximos passos:', ...p.proximos_passos.map((s, i) => `${i + 1}. ${s}`),
    'Não fazer:', ...p.nao_fazer.map(s => `- ${s}`),
    `Decisões vigentes que a nota cita: ${p.decisoes.join(', ') || 'nenhuma'}`,
    '',
    'Antes de qualquer outra ação nesta sessão, confirme a leitura chamando mcp__registro-decisoes__confirmar_passagem com o objetivo, as decisões vigentes citadas, o que está aberto, a próxima ação e o que é proibido, com suas palavras. A nota só é apagada se a conferência passar; se recusar, releia e corrija.',
  ].join('\n')
}

const palavras = (s: string) => new Set(semAcento(s.toLowerCase()).split(/[^a-z0-9]+/).filter(w => w.length >= 4))
/** Quanto das palavras da nota a resposta repete; metade basta para provar leitura. */
export function cobre(resposta: string, nota: string): boolean {
  const alvo = palavras(nota)
  if (!alvo.size) return true
  const dada = palavras(resposta)
  return [...alvo].filter(w => dada.has(w)).length / alvo.size >= 0.5
}

export function conferir(p: Passagem, r: Record<string, unknown>, idsVigentes: Set<string>): string[] {
  const erros: string[] = []
  if (!cobre(texto(r.objetivo), p.objetivo)) erros.push('objetivo não confere com a nota.')
  const citadas = new Set(lista(r.decisoes_vigentes))
  const faltam = p.decisoes.filter(d => idsVigentes.has(d) && !citadas.has(d))
  if (faltam.length) erros.push(`decisões vigentes da nota faltando: ${faltam.join(', ')}.`)
  if (!cobre(texto(r.aberto), p.estado)) erros.push('o que está aberto não confere com o estado da nota.')
  if (!cobre(texto(r.proxima_acao), p.proximos_passos[0] ?? '')) erros.push('próxima ação não confere com o primeiro passo da nota.')
  if (!cobre(texto(r.proibido), p.nao_fazer.join(' '))) erros.push('o que é proibido não confere com o "não fazer" da nota.')
  return erros
}
