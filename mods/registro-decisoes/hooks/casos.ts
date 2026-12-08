// Camada: Aplicação. Casos de uso do registro; dependem só do Domínio e da porta Armazem declarada aqui.
import {
  conferir, contarCitacoes, eSucessora, estadoAtual, notaValida, ordenar, recusaRaiz, secaoPassagem, secaoVigentes, validarNova,
  validarPassagem, vigentes, type Estado, type Onde, type Passagem, type Registro,
} from './dominio'

/**
 * Troca condicional aplicada sob a trava: a última linha do id recebe `__muda`
 * só se ainda tiver os valores de `__esperado`; senão o lote inteiro é recusado.
 */
export type Mudanca = { id: string; __esperado: Partial<Registro>; __muda: Partial<Registro> }

/** Porta de saída: o que os casos de uso pedem ao mundo. */
export type Armazem = {
  /** Fatos sobre onde gravar: a raiz pedida, senão a que o Victor já escolheu, senão a do repositório da sessão. */
  localizar: (raizPedida?: string) => Promise<Onde>
  lembrarRaiz: (raiz: string) => Promise<void>
  ler: (arquivo: string) => Promise<string | undefined>
  /**
   * Acrescenta os itens numa escrita só, sob trava; com `alocar`, dá DEC-NNNN aos que não têm id.
   * Devolve os ids; rejeita, sem gravar nada, quando uma Mudanca encontra outro estado.
   */
  acrescentar: (arquivo: string, itens: object[], alocar: boolean) => Promise<string[]>
  /** Grava a nota sob trava, de uma vez; rejeita ("conflito") se há nota pendente de outra sessão. */
  gravarNota: (arquivo: string, nota: Passagem) => Promise<void>
  /** Apaga a nota sob trava só se ela ainda for a versão `gravadaEm` conferida; senão rejeita ("conflito"). */
  apagarNota: (arquivo: string, gravadaEm: number) => Promise<void>
  hoje: () => Promise<string>
  agora: () => Promise<number>
  sessao: () => Promise<string>
  inicioSessao: () => Promise<number>
}

export type Resposta = { texto: string; erro?: true }
export type Secao = { id: string; text: string }

const REGISTRO = '.planning/decisoes.jsonl'
const USO = '.planning/uso-decisoes.jsonl'
const PASSAGEM = '.planning/passagem.json'
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const erro = (texto: string): Resposta => ({ texto, erro: true })

export function casos(a: Armazem) {
  const caminho = (raiz: string, rel: string) => `${raiz.replace(/\/$/, '')}/${rel}`
  const lerRegistro = async (raiz: string) => estadoAtual((await a.ler(caminho(raiz, REGISTRO))) ?? '')
  // `ilegivel`: o arquivo existe mas não é uma nota; não se mostra, não se confere e não se sobrescreve sem o Victor.
  const lerPassagem = async (raiz: string): Promise<{ nota?: Passagem; ilegivel?: true }> => {
    const t = await a.ler(caminho(raiz, PASSAGEM))
    if (t === undefined) return {}
    try {
      const x: unknown = JSON.parse(t)
      return notaValida(x) ? { nota: x } : { ilegivel: true }
    } catch {
      return { ilegivel: true }
    }
  }
  const ILEGIVEL = `A nota de passagem em ${PASSAGEM} está ilegível ou incompleta; mostre isso ao Victor e pergunte se pode apagá-la ou substituí-la.`
  async function local(pedida?: string): Promise<{ raiz: string; recusa?: undefined } | { raiz?: undefined; recusa: string }> {
    if (pedida !== undefined && !pedida.startsWith('/')) return { recusa: 'raiz deve ser um caminho absoluto.' }
    const onde = await a.localizar(pedida)
    const recusa = recusaRaiz(onde)
    if (recusa) return { recusa }
    if (pedida) await a.lembrarRaiz(onde.raiz)
    return { raiz: onde.raiz }
  }

  return {
    async registrar(e: Record<string, unknown>): Promise<Resposta> {
      const l = await local(str(e.raiz))
      if (l.recusa !== undefined) return erro(l.recusa)
      const arquivo = caminho(l.raiz, REGISTRO)
      const atuais = await lerRegistro(l.raiz)
      const ctx = { hoje: await a.hoje(), sessao: await a.sessao() }

      const id = str(e.id)
      if (id) {
        const atual = atuais.get(id)
        if (!atual) return erro(`${id} não existe em ${arquivo}.`)
        if (e.estado !== 'vigente' && e.estado !== 'superada') return erro('Numa revisão, estado deve ser "vigente" ou "superada".')
        if (atual.estado === 'superada') return erro(`${id} já está superada; para voltar a valer, grave uma decisão nova com substitui.`)
        const estado: Estado = e.estado
        await a.acrescentar(arquivo, [mudanca(id, { estado, revisao: ctx.hoje, sessao: ctx.sessao })], false)
        return { texto: `Registrado: ${id} (${estado}, revisada em ${ctx.hoje})` }
      }

      const v = validarNova(e, ctx)
      if (v.erros) return erro(`Não gravado: ${v.erros.join(' ')}`)
      const antiga = v.ok.substitui ? atuais.get(v.ok.substitui) : undefined
      if (v.ok.substitui && !antiga) return erro(`Não gravado: ${v.ok.substitui} (substitui) não existe.`)
      if (antiga?.estado === 'superada') return erro(`Não gravado: ${antiga.id} já está superada.`)
      const itens: object[] = [v.ok]
      if (antiga) itens.push(mudanca(antiga.id, { estado: 'superada', revisao: ctx.hoje, sessao: ctx.sessao }))
      const [novo] = await a.acrescentar(arquivo, itens, true)
      return { texto: `Registrado: ${novo}${antiga ? ` (substitui ${antiga.id}, agora superada)` : ''}` }
    },

    async secoes(): Promise<Secao[]> {
      const l = await local()
      if (l.recusa !== undefined) return []
      const saida: Secao[] = []
      const vig = vigentes(await lerRegistro(l.raiz))
      if (vig.length) saida.push({ id: 'registro-decisoes:vigentes', text: secaoVigentes(vig, await a.hoje(), caminho(l.raiz, REGISTRO)) })
      const { nota } = await lerPassagem(l.raiz)
      if (nota && eSucessora(nota, await a.sessao(), await a.inicioSessao())) saida.push({ id: 'registro-decisoes:passagem', text: secaoPassagem(nota) })
      return saida
    },

    /** `ignorar`: ids gravados neste mesmo turno, cuja menção é confirmação e não uso. */
    async contarUso(resposta: string, ignorar: ReadonlySet<string> = new Set()): Promise<Record<string, number>> {
      const citacoes = Object.fromEntries(Object.entries(contarCitacoes(resposta)).filter(([id]) => !ignorar.has(id)))
      if (!Object.keys(citacoes).length) return citacoes
      const l = await local()
      if (l.recusa !== undefined) return citacoes
      await a.acrescentar(caminho(l.raiz, USO), [{ data: await a.hoje(), sessao: await a.sessao(), citacoes }], false)
      return citacoes
    },

    async gravarPassagem(e: Record<string, unknown>): Promise<Resposta> {
      const l = await local(str(e.raiz))
      if (l.recusa !== undefined) return erro(l.recusa)
      const sessao = await a.sessao()
      const { nota: pendente, ilegivel } = await lerPassagem(l.raiz)
      if (ilegivel) return erro(`Nota não gravada. ${ILEGIVEL}`)
      if (pendente && pendente.sessao !== sessao) {
        return erro(`Nota não gravada: há uma nota pendente da sessão ${pendente.sessao}, de ${pendente.data}, ainda sem leitura confirmada. Confirme-a com confirmar_passagem (se esta sessão é a sucessora) ou pergunte ao Victor antes de substituí-la.`)
      }
      const padrao = ordenar(vigentes(await lerRegistro(l.raiz))).slice(0, 5).map(r => r.id)
      const v = validarPassagem(e, { hoje: await a.hoje(), sessao, agora: await a.agora() }, padrao)
      if (v.erros) return erro(`Nota não gravada: ${v.erros.join(' ')}`)
      await a.gravarNota(caminho(l.raiz, PASSAGEM), v.ok) // a trava refaz a checagem de nota pendente
      return { texto: 'Nota de passagem gravada. A próxima sessão deste projeto a recebe e só a apaga depois de confirmar a leitura.' }
    },

    async confirmarPassagem(e: Record<string, unknown>): Promise<Resposta> {
      const l = await local()
      if (l.recusa !== undefined) return erro(l.recusa)
      const { nota: p, ilegivel } = await lerPassagem(l.raiz)
      if (ilegivel) return erro(ILEGIVEL)
      if (!p) return erro('Não há nota de passagem pendente neste projeto.')
      if (p.sessao === (await a.sessao())) return erro('A nota foi gravada por esta sessão; só a próxima sessão confirma a leitura.')
      if (!eSucessora(p, await a.sessao(), await a.inicioSessao())) return erro('Esta sessão começou antes de a nota ser gravada (é paralela, não sucessora); a nota fica para a próxima sessão.')
      const ids = new Set(vigentes(await lerRegistro(l.raiz)).map(r => r.id))
      const erros = conferir(p, e, ids)
      if (erros.length) return erro(`Leitura não confirmada; a nota continua. ${erros.join(' ')} Releia a nota e responda de novo.`)
      await a.apagarNota(caminho(l.raiz, PASSAGEM), p.gravadaEm)
      return { texto: 'Leitura confirmada; nota de passagem apagada.' }
    },
  }
}

const mudanca = (id: string, muda: Partial<Registro>): Mudanca => ({ id, __esperado: { estado: 'vigente' }, __muda: muda })
