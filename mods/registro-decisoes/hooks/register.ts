// Camada: Apresentação e raiz de composição. Hooks do engine chamam os casos de uso com o Armazem sobre $.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ToolSpec } from 'claude-code'
import { armazem } from './armazem'
import { casos, type Resposta } from './casos'
import { decisoesAbertas, orientacao } from './dominio'

const PLUGIN = 'registro-decisoes'
const HUMANO = new Set(['composer', 'bridge', 'sdk', 'unclassified'])
// Linhas "Decisão sua:" da última resposta do loop principal, ainda sem resposta do Victor.
const abertas = atom({ plugin: 'registro-decisoes', key: 'aberta' } as const, [] as string[])
// Quando esta sessão começou (ms): a nota de passagem só vai para sessões iniciadas depois dela.
const inicio = atom({ plugin: 'registro-decisoes', key: 'inicio' } as const, 0)

const s = { type: 'string' } as const
const lista = { type: 'array', items: s } as const
const RAIZ = { ...s, description: 'Só quando o Victor indicar onde gravar: caminho absoluto da raiz do projeto.' }

export const FERRAMENTAS: ToolSpec[] = [
  {
    name: 'registrar_decisao',
    isDeferred: false,
    description: [
      'Grava no registro permanente do projeto (.planning/decisoes.jsonl, só acréscimo) uma decisão do Victor, um fato importante ou a revisão de uma decisão existente.',
      'Nova: escopo (repositório, tela ou ambiente), regra ("SEMPRE|NUNCA ... QUANDO ..."; num fato, o fato numa frase), porque (motivo concreto; "decisão do Victor" é recusado), fonte (arquivo:linha, PR ou sessão), tipo, risco, condicao e substitui (id que esta decisão substitui) quando houver.',
      'Revisão: só id e estado ("vigente" reconfirma e atualiza a data de revisão; "superada" tira da lista).',
      'Nunca inclua senhas, tokens ou chaves. Depois de gravar, confirme ao Victor numa linha "Registrado: DEC-NNNN".',
    ].join(' '),
    inputSchema: {
      type: 'object',
      properties: {
        id: { ...s, description: 'Só numa revisão: o DEC-NNNN revisado.' },
        estado: { type: 'string', enum: ['vigente', 'superada'], description: 'Só numa revisão.' },
        tipo: { type: 'string', enum: ['decisao', 'fato'] },
        escopo: s,
        regra: s,
        porque: s,
        condicao: { ...s, description: 'Até quando ou em que condição a regra vale, se houver.' },
        fonte: s,
        risco: { type: 'string', enum: ['seguranca', 'irreversivel', 'comum'] },
        substitui: { ...s, description: 'DEC-NNNN que esta decisão nova supera.' },
        raiz: RAIZ,
      },
    },
  },
  {
    name: 'gravar_passagem',
    isDeferred: false,
    description: 'Grava a nota temporária de "onde parei" do projeto (.planning/passagem.json), separada do registro de decisões: objetivo, estado (o que está feito e o que está aberto), próximos passos e o que não fazer. A próxima sessão do projeto a recebe e só a apaga depois de confirmar a leitura. Sem senhas, tokens ou chaves.',
    inputSchema: {
      type: 'object',
      properties: { objetivo: s, estado: s, proximos_passos: lista, nao_fazer: lista, decisoes: { ...lista, description: 'DEC-NNNN vigentes que a próxima sessão precisa ter em mente.' }, raiz: RAIZ },
      required: ['objetivo', 'estado', 'proximos_passos', 'nao_fazer'],
    },
  },
  {
    name: 'confirmar_passagem',
    isDeferred: false,
    description: 'Confirma que esta sessão leu a nota de passagem pendente, respondendo com suas palavras às perguntas de conferência. Se as respostas conferem com a nota, ela é apagada; senão, continua e a ferramenta diz o que não conferiu.',
    inputSchema: {
      type: 'object',
      properties: { objetivo: s, decisoes_vigentes: lista, aberto: s, proxima_acao: s, proibido: s },
      required: ['objetivo', 'decisoes_vigentes', 'aberto', 'proxima_acao', 'proibido'],
    },
  },
]

const responder = (r: Resposta) => (r.erro ? { deny: r.texto } : { result: r.texto })
// Falha de infraestrutura (git, python, disco) volta ao modelo como erro legível, sem gravar nada pela metade.
async function servir(caso: () => Promise<Resposta>) {
  try {
    return responder(await caso())
  } catch (err) {
    return { deny: `registro-decisoes não gravou: ${err instanceof Error ? err.message : String(err)}` }
  }
}
const entrada = (e: object) => e as Record<string, unknown>
const porta = ($: EngineInterface) => armazem($, async () => {
  const t = await read($, inicio)
  if (t) return t
  const agora = await $.clock.now() // hook antes do session.start: a sessão começa agora
  await update($, inicio, () => agora)
  return agora
})

export const register: Register = on => {
  // Ids que o turno corrente gravou: a menção a eles na resposta é confirmação, não uso.
  const gravadasNoTurno = new Set<string>()

  on('session.start', async ($, e, next) => {
    for (const f of FERRAMENTAS) await $.tool.register(f)
    // Marcar o início não pode impedir o registro das ferramentas; sem ele, o primeiro uso marca.
    await $.clock.now().then(agora => update($, inicio, t => t || agora)).catch(() => undefined)
    return next(e)
  })

  on('tool.run', { tool: `mcp__${PLUGIN}__registrar_decisao` }, ($, e) => servir(async () => {
    const r = await casos(porta($)).registrar(entrada(e))
    if (!r.erro) for (const id of r.texto.match(/DEC-\d{4,}/g) ?? []) gravadasNoTurno.add(id)
    return r
  }))
  on('tool.run', { tool: `mcp__${PLUGIN}__gravar_passagem` }, ($, e) => servir(() => casos(porta($)).gravarPassagem(entrada(e))))
  on('tool.run', { tool: `mcp__${PLUGIN}__confirmar_passagem` }, ($, e) => servir(() => casos(porta($)).confirmarPassagem(entrada(e))))

  on('prompt.compose', async ($, e, next) => {
    const r = await next(e)
    // Falha de git, python ou leitura não pode derrubar a instrução fixa nem atrasar o prompt com erro.
    const minhas = await casos(porta($)).secoes().catch(() => [])
    return minhas.length ? { sections: [...r.sections, ...minhas.map(m => ({ ...m, scope: 'session' as const }))] } : r
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || !HUMANO.has(e.origin.kind)) return next(e)
    const guia = orientacao(e.text, await read($, abertas))
    if (!guia) return next(e)
    if (guia.tipo === 'decisao') await update($, abertas, () => [])
    return next({ ...e, context: [...(e.context ?? []), guia.texto] })
  })

  on('turn.complete', async ($, e, next) => {
    try {
      if (!e.agentId && e.reason === 'answer') {
        await update($, abertas, () => decisoesAbertas(e.answer))
        await casos(porta($)).contarUso(e.answer, gravadasNoTurno)
      }
    } finally {
      if (!e.agentId) gravadasNoTurno.clear()
    }
    return next(e)
  })
}
