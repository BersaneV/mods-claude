import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

// Marcadores combinados no CLAUDE.md: a decisão abre a resposta, o "Para aprender" a fecha.
const DECISAO = /^\s*(\*\*)?Decis[aã]o sua:?(\*\*)?/i
const APRENDER = /^\s*(\*\*)?Para aprender:?(\*\*)?\s*$/i

type Parte = { tipo: 'texto' | 'decisao' | 'aprender'; texto: string }

const ROSA = '#D4537E'

// Decisão pedida na última resposta e ainda não respondida (mod A).
const aberta = atom({ plugin: 'decisao-destacada', key: 'aberta' } as const, [] as string[])

function linhas(texto: string, rx: RegExp): string[] {
  return texto.split('\n').filter(l => rx.test(l)).map(l => l.replace(/\*\*/g, '').trim())
}
export const decisoes = (texto: string) => linhas(texto, DECISAO)

const HUMANO = new Set(['composer', 'bridge', 'sdk', 'unclassified'])

// Texto do bloco em rosa: Markdown não aceita cor, então cada linha vira Text, sem as marcas ** e `.
export function linhasAprender(texto: string): { rotulo: string; resto: string }[] {
  return texto.split('\n').filter(l => l.trim() !== '').map(l => {
    const limpa = l.replace(/\*\*|`/g, '').trimEnd()
    const m = limpa.match(/^(\s*-\s+[^:]{1,40}:)(.*)$/)
    return m ? { rotulo: m[1] ?? '', resto: m[2] ?? '' } : { rotulo: limpa.trim(), resto: '' }
  })
}

export function partes(texto: string): Parte[] {
  const saida: Parte[] = []
  let noAprender = false
  for (const linha of texto.split('\n')) {
    if (DECISAO.test(linha)) {
      noAprender = false
      saida.push({ tipo: 'decisao', texto: linha.replace(/\*\*/g, '').trim() })
      continue
    }
    if (APRENDER.test(linha)) {
      noAprender = true
      saida.push({ tipo: 'aprender', texto: linha })
      continue
    }
    if (noAprender && linha.trim() === '') noAprender = false // o bloco termina na primeira linha em branco
    const tipo = noAprender ? 'aprender' : 'texto'
    const ultima = saida[saida.length - 1]
    if (ultima && ultima.tipo === tipo) ultima.texto += '\n' + linha
    else saida.push({ tipo, texto: linha })
  }
  return saida.filter(p => p.texto.trim() !== '')
}

export const register: Register = on => {
  on('turn.complete', async ($, e, next) => {
    // Resposta sem decisão (um aviso de status) não apaga a que está fixada; só a mensagem dele apaga.
    const novas = decisoes(e.answer)
    if (!e.agentId && novas.length > 0) await update($, aberta, () => novas)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || !HUMANO.has(e.origin.kind)) return next(e)
    await update($, aberta, () => [])
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const lista = await read($, aberta)
    if (lista.length === 0) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    return (
      <Box borderStyle="round" borderColor="warning" paddingX={1} flexDirection="column">
        {lista.map((d, i) => (
          <Text key={`ab${i}`} color="warning" weight="bold">{d}</Text>
        ))}
        <Box marginTop={1}>
          <Button key="dispensar" label="Dispensar" onPress={() => update($, aberta, () => [])} />
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AssistantMessage' }, ($, e, next) => {
    const texto = e.props.text.split('\n')
    if (e.props.isSummary || !texto.some(l => DECISAO.test(l) || APRENDER.test(l))) {
      return next(e)
    }
    const { Box, Text, Markdown } = $.ui.resolve(e)

    return (
      <Box flexDirection="column" gap={1}>
        {partes(e.props.text).map((p, i) =>
          p.tipo === 'decisao' ? (
            <Box key={`d${i}`} borderStyle="round" borderColor="warning" paddingX={1}>
              <Text color="warning" weight="bold">{p.texto}</Text>
            </Box>
          ) : p.tipo === 'aprender' ? (
            <Box key={`a${i}`} borderStyle="round" borderColor={ROSA} paddingX={1} flexDirection="column">
              {linhasAprender(p.texto).map((l, j) => (
                <Text key={`a${i}l${j}`} color={ROSA}>
                  <Text weight="bold">{l.rotulo}</Text>
                  {l.resto}
                </Text>
              ))}
            </Box>
          ) : (
            <Markdown key={`m${i}`} text={p.texto} />
          ),
        )}
      </Box>
    )
  })
}
