import { atom, read, update } from 'claude-code'
import type { FsEntry, Register } from 'claude-code'

import type { Frente } from '../types'

const JANELA_MS = 10 * 60 * 1000 // sessão com escrita nos últimos 10 min conta como ativa
const ativasAtom = atom({ plugin: 'vigia-de-frentes', key: 'ativas' } as const, [] as Frente[])

// shortcut: o app não expõe a lista de sessões a mods; usa a atividade dos transcripts do mesmo projeto.
export function pastaProjeto(claudeDir: string, cwd: string): string {
  return `${claudeDir}/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}`
}

export function recentes(entradas: readonly FsEntry[], agora: number, meuId: string): FsEntry[] {
  return entradas
    .filter(f => f.kind === 'file' && f.name.endsWith('.jsonl') && f.name !== `${meuId}.jsonl`)
    .filter(f => agora - f.mtimeMs < JANELA_MS)
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, 3)
}

export function titulo(trecho: string, nome: string): string {
  const todos = [...trecho.matchAll(/"customTitle":"((?:[^"\\]|\\.)*)"/g)]
  const ultimo = todos[todos.length - 1]?.[1]
  return ultimo ? ultimo.replace(/\\"/g, '"') : `sessão ${nome.slice(0, 8)}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const claudeDir = `${$.plugin.root.split('/.claude/')[0]}/.claude`
    const checar = async () => {
      const [cwd, meuId, agora] = await Promise.all([$.session.cwd(), $.session.id(), $.clock.now()])
      const pasta = pastaProjeto(claudeDir, cwd)
      const entradas = await $.fs.list(pasta).catch(() => [] as FsEntry[])
      const frentes: Frente[] = []
      for (const f of recentes(entradas, agora, meuId)) {
        const offset = Math.max(0, f.size - 65536)
        const trecho = await $.fs.read(`${pasta}/${f.name}`, { offset, length: f.size - offset }).catch(() => '')
        frentes.push({ titulo: titulo(String(trecho), f.name), minutos: Math.round((agora - f.mtimeMs) / 60000) })
      }
      await update($, ativasAtom, () => frentes)
    }
    await checar().catch(() => undefined)
    $.clock.every(60_000, () => void checar().catch(() => undefined))
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const frentes = await read($, ativasAtom)
    if (frentes.length === 0) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box borderStyle="round" borderColor="claude" paddingX={1} flexDirection="column">
        <Text color="claude" weight="bold">Outra sessão ativa neste projeto. Ela mexe nos mesmos arquivos que esta?</Text>
        {frentes.map((f, i) => (
          <Text key={`f${i}`}>- {f.titulo} (há {f.minutos} min)</Text>
        ))}
      </Box>
    )
  })
}
