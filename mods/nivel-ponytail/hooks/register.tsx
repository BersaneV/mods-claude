import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

export const NIVEIS = ['off', 'lite', 'full', 'ultra'] as const
export const DICAS: Record<string, string> = {
  off: 'off: sem as regras do ponytail',
  lite: 'lite: faz o que foi pedido e sugere a opção menor',
  full: 'full: a menor mudança completa (padrão)',
  ultra: 'ultra: questiona o pedido antes de construir',
}
const nivel = atom({ plugin: 'nivel-ponytail', key: 'nivel' } as const, '')

// Mesmo arquivo que a barra do ponytail lê; ausente = off.
async function lerNivel($: EngineInterface): Promise<string> {
  const dir = `${$.plugin.root.split('/.claude/')[0]}/.claude`
  const lido = await $.fs.read(`${dir}/.ponytail-active`).then(t => t.trim()).catch(() => 'off')
  return (NIVEIS as readonly string[]).includes(lido) ? lido : 'off'
}

// A barra completa do ponytail sai só onde esta barra está carregada; sessões sem este mod continuam com a dele.
export const semPonytail = <T extends { plugin: string }>(rows: readonly T[]): T[] =>
  rows.filter(r => r.plugin !== 'ponytail' && !r.plugin.startsWith('ponytail@'))

export const register: Register = on => {
  on('ui.render', { component: 'AbovePromptList' }, ($, e, next) => next({ ...e, props: { ...e.props, rows: semPonytail(e.props.rows) } }))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const atual = (await read($, nivel)) || (await lerNivel($))
    const { Box, Button, Text } = $.ui.resolve(e)
    const trocar = async (n: string) => {
      await update($, nivel, () => n)
      void $.command.run({ command: 'ponytail:ponytail', args: n }) // o comando do ponytail passa de 10s; o clique não espera
    }
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Text dimColor size="caption">ponytail</Text>
          {NIVEIS.map(n =>
            n === atual ? (
              <Text key={`nivel-${n}`} weight="bold" hover={{ scope: `dica-${n}` }}>{n}</Text>
            ) : (
              <Button key={`nivel-${n}`} label={n} dimColor hover={{ scope: `dica-${n}` }} onPress={() => trocar(n)} />
            ),
          )}
          <Box flexGrow={1} />
          <Button key="abrir-filetree" label="filetree" dimColor onPress={() => void $.command.run({ command: 'filetree', args: 'open' })} />
        </Box>
        {NIVEIS.map(n => (
          <Box key={`dica-box-${n}`} display="none" hover={{ scope: `dica-${n}`, display: 'flex' }}>
            <Text dimColor size="caption">{DICAS[n]}</Text>
          </Box>
        ))}
      </Box>
    )
  })
}
