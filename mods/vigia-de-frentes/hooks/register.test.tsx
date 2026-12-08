import { expect, test } from 'claude-code/testing'
import type { FsEntry } from 'claude-code'
import { pastaProjeto, recentes, titulo } from './register'

const f = (name: string, mtimeMs: number): FsEntry => ({ name, kind: 'file', size: 10, mtimeMs, isLink: false }) as FsEntry

test('pasta do projeto segue a codificação do Claude Code', () => {
  expect(pastaProjeto('/Users/v/.claude', '/Users/v/Downloads/Meu-Projeto (1)'))
    .toBe('/Users/v/.claude/projects/-Users-v-Downloads-Meu-Projeto--1-')
})

test('só conta outras sessões com escrita nos últimos 10 minutos', () => {
  const agora = 1_000_000_000
  const r = recentes([f('eu.jsonl', agora), f('outra.jsonl', agora - 60_000), f('velha.jsonl', agora - 20 * 60_000), f('x.txt', agora)], agora, 'eu')
  expect(r.map(x => x.name)).toEqual(['outra.jsonl'])
})

test('título vem do último customTitle do trecho', () => {
  expect(titulo('{"customTitle":"Antigo"}\n{"customTitle":"PRs bypass e correções"}', 'abc')).toBe('PRs bypass e correções')
  expect(titulo('nada', 'abcdef123456')).toBe('sessão abcdef12')
})
