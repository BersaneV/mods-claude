import type { Register } from 'claude-code'

// Mod 3: pedido de texto para outra pessoa (colega, cliente, gestão).
const PARA_TERCEIRO = /\b(o ?q(ue)? (eu )?(mando|falo|respondo|envio|digo)|posso enviar|posso mandar|respond(e|a|er) (o|a|ao|à|pro|pra)\s|manda(r)? (a |uma )?mensagem|escrev(e|a|er) (uma |a )?(mensagem|resposta|e-?mail)|e-?mail (pro|pra|para))/i
// Mod 4: pergunta de capacidade, que costuma virar autorização de escopo.
const CAPACIDADE = /^\s*(voc[eê] |vc )?(consegue|d[aá] pra|d[aá] para|tem como|seria poss[ií]vel|[eé] poss[ií]vel)\b[\s\S]*\?\s*$/i
const HUMANO = new Set(['composer', 'bridge', 'sdk', 'unclassified'])

export const LEMBRETE_TERCEIRO =
  'O Victor pediu um texto para enviar a outra pessoa. Antes de entregar o texto final, peça que ele explique em duas linhas, com as palavras dele, o que a mensagem afirma e por quê. Corrija o entendimento se precisar e só então entregue o texto. Se ele já explicou nesta mensagem, ou disse que não precisa, siga direto.'
export const LEMBRETE_CAPACIDADE =
  'A mensagem acima é uma pergunta de capacidade ("consegue X?"), não uma ordem. Responda só: se dá, o custo aproximado, o que entra e o que fica fora, e o que é decisão dele, com a decisão no formato do CLAUDE.md. Não execute nada até ele confirmar.'

export function lembretes(texto: string): string[] {
  const saida: string[] = []
  if (PARA_TERCEIRO.test(texto)) saida.push(LEMBRETE_TERCEIRO)
  if (CAPACIDADE.test(texto)) saida.push(LEMBRETE_CAPACIDADE)
  return saida
}

export const register: Register = on => {
  on('prompt.submit', ($, e, next) => {
    if (e.command || e.isMeta || !HUMANO.has(e.origin.kind)) return next(e)
    const extra = lembretes(e.text)
    if (extra.length === 0) return next(e)
    return next({ ...e, context: [...(e.context ?? []), ...extra] })
  })
}
