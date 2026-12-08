// Camada: Apresentação e Infraestrutura. Liga eventos do engine aos casos de uso, implementa as portas sobre $
// e desenha o painel. Só observa agent.spawn, tool.call e agent.report: repassa entrada e resultado intactos.
import { atom, read, update } from 'claude-code'
import type { ElementConstructor, EngineInterface, Register, SvgProps } from 'claude-code'

import type { Relogio } from '../types'
import { casos, type Portas } from './casos'
import {
  corDe, duracao, equipeVazia, ordenar, resumo, rodando, truncar, type Agente, type Marcas,
} from './dominio'

const PAINEL = 'equipe'
const equipe = atom({ plugin: 'equipe', key: 'equipe' } as const, equipeVazia(), { shape: 'equipe-1' })
const abertos = atom({ plugin: 'equipe', key: 'abertos' } as const, {} as Record<string, boolean>, { shape: 'abertos-1' })
const relogio = atom({ plugin: 'equipe', key: 'relogio' } as const, { quadro: 0, agora: 0 } as Relogio, { shape: 'relogio-1' })
const PASSO_MS = 600
// A cada tantas batidas confere $.agent.list(): fecha quem terminou sem report.
const CONCILIA_A_CADA = 8
const ARQUIVOS_NO_CARD = 8

let tique: { cancel: () => void } | null = null
let batidas = 0
let raiz = ''

const abrir = ($: EngineInterface) => $.ui.open({ id: PAINEL, title: 'Agentes' }).then(() => undefined)

function portas($: EngineInterface): Portas {
  return {
    ler: () => read($, equipe),
    alterar: fn => update($, equipe, fn),
    agora: () => $.clock.now(),
    // Sem esperar: numa sessão sem tela o open não deve atrasar o spawn.
    abrirPainel: async () => void abrir($).catch(() => undefined),
  }
}

// Relógio da animação: bate enquanto houver agente rodando e para sozinho depois.
function andar($: EngineInterface): void {
  if (tique) return
  tique = $.clock.every(PASSO_MS, () => {
    void (async () => {
      const agora = await $.clock.now()
      await update($, relogio, r => ({ quadro: r.quadro + 1, agora }))
      if (++batidas % CONCILIA_A_CADA === 0) {
        const lista = await $.agent.list().catch(() => [])
        await casos(portas($)).conciliar(lista)
      }
      if (!rodando(await read($, equipe))) {
        tique?.cancel()
        tique = null
      }
    })().catch(() => undefined)
  })
}

const caminhoDe = (e: object): string => {
  const c = e as { file_path?: unknown; notebook_path?: unknown; path?: unknown }
  const v = c.file_path ?? c.notebook_path ?? c.path
  return typeof v === 'string' ? v : ''
}

const relativo = (f: string) => (raiz && f.startsWith(`${raiz}/`) ? f.slice(raiz.length + 1) : f)

// Claudinho em pixel: corpo com dois olhos vazados, braços laterais e quatro pernas que alternam ao andar.
const PERNAS = [2, 4, 7, 9]
export function claudinhoSvg(cor: string, quadro: number | undefined): string {
  const pernas = PERNAS.map((x, i) => {
    const curta = quadro !== undefined && i % 2 === quadro % 2
    return `<rect x="${x}" y="6" width="1" height="${curta ? 2 : 3}"/>`
  }).join('')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 9" width="48" height="36" shape-rendering="crispEdges">` +
    `<g fill="${cor}"><path fill-rule="evenodd" d="M2 0h8v6h-8z M4 2h1v2h-1z M7 2h1v2h-1z"/>` +
    `<rect x="0" y="3" width="2" height="1"/><rect x="10" y="3" width="2" height="1"/>${pernas}</g></svg>`
  )
}
export const claudinhoTexto = (quadro: number | undefined): string[] => [
  ' ▐▛███▜▌',
  '▝▜█████▛▘',
  quadro !== undefined && quadro % 2 === 1 ? '  ▝▝ ▘▘' : '  ▘▘ ▝▝',
]

const ESTADO: Record<Agente['estado'], string> = { rodando: 'rodando', concluido: 'concluído', falhou: 'falhou', parado: 'parado' }
const NOME_TOM: Record<string, string> = { green: 'verde', teal: 'verde-azulado', blue: 'azul', purple: 'roxo', cyan: 'ciano', red: 'vermelho' }

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    raiz = e.cwd
    await $.command.register({ name: 'equipe', description: 'Mostra os agentes desta sessão, cada um como um claudinho na sua cor' })
    if (rodando(await read($, equipe))) andar($)
    return next(e)
  })

  on('command.run', { command: 'equipe' }, async $ => {
    await abrir($)
    return { text: 'Painel Agentes aberto.' }
  })

  // Observa sem alterar: a entrada segue igual e o resultado volta igual.
  on('agent.spawn', async ($, e, next) => {
    const r = await next(e)
    if (!r.deny && r.agentId) {
      try {
        await casos(portas($)).iniciou({
          id: r.agentId,
          ...(e.parentAgentId ? { pai: e.parentAgentId } : {}),
          descricao: e.description,
          tipo: e.subagentType,
          ...(r.model || e.model ? { modelo: r.model || e.model } : {}),
          missao: e.prompt,
        })
        andar($)
      } catch {
        // O painel é acessório: uma falha aqui nunca afeta o agente.
      }
    }
    return r
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId && !r.deny && !r.isError) {
      const caminho = caminhoDe(e)
      if (caminho) await casos(portas($)).usou(e.agentId, String(e.tool), caminho).catch(() => undefined)
    }
    return r
  }).catch(($, e, next) => next(e))

  on('agent.report', async ($, e, next) => {
    const r = await next(e)
    await casos(portas($)).terminou(e.agentId, e.status, e.text).catch(() => undefined)
    return r
  }).catch(($, e, next) => next(e))

  // Filetree: só o dono escreve `tree`; aqui o valor que ele grava ganha o tom dos agentes em execução.
  // shortcut: o filetree 0.9.2 desenha do cache em memória (hooks/store.ts) e só relê este valor ao carregar,
  // então a cor aparece onde o valor é lido, não na árvore já aberta; mudar quando o filetree desenhar do $.state.
  on('state.set', { plugin: 'filetree', key: 'tree' }, async ($, e, next) => {
    const v: Partial<Marcas> | undefined = e.value
    const ok = v && typeof v.root === 'string' && Array.isArray(v.flash) && Array.isArray(v.flashDim) && v.flashTones
    return next(ok ? { ...e, value: await casos(portas($)).marcasDaArvore(e.value) } : e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
    const els = $.ui.resolve(e)
    const { Box, Text, Button } = els
    // O terminal não tem Svg: lá o claudinho é desenhado em blocos de texto.
    const Svg = e.surface === 'terminal' ? undefined : (els as { Svg?: ElementConstructor<SvgProps> }).Svg
    const eq = await read($, equipe)
    const abre = await read($, abertos)
    const { quadro, agora } = await read($, relogio)
    const alternar = (chave: string) => () => update($, abertos, a => ({ ...a, [chave]: !a[chave] })).then(() => undefined)

    if (eq.agentes.length === 0) return <Text dimColor>Nenhum agente rodou nesta sessão.</Text>

    const boneco = (a: Agente) => {
      const cor = corDe(a)
      const q = a.estado === 'rodando' ? quadro : undefined
      const alt = `Claudinho ${a.estado === 'falhou' || a.estado === 'parado' ? 'cinza' : NOME_TOM[a.tom]}, ${ESTADO[a.estado]}`
      if (Svg) return <Svg source={claudinhoSvg(cor, q)} alt={alt} width={48} height={36} />
      return (
        <Box flexDirection="column">
          {claudinhoTexto(q).map(l => (
            <Text color={cor}>{l}</Text>
          ))}
        </Box>
      )
    }

    const card = (a: Agente, nivel: number) => {
      const tempo = duracao((a.fim ?? Math.max(agora, a.inicio)) - a.inicio)
      const mais = a.alterados.length - ARQUIVOS_NO_CARD
      const mAberta = abre[`missao:${a.id}`] === true
      const cAberta = abre[`conclusao:${a.id}`] === true
      const curta = a.conclusao ? resumo(a.conclusao) : ''
      return (
        <Box key={`agente:${a.id}`} flexDirection="column" marginLeft={nivel * 3} marginBottom={1} borderStyle="round" borderColor={corDe(a)} paddingX={1}>
          <Box flexDirection="row" gap={1}>
            {boneco(a)}
            <Box flexDirection="column" flexShrink={1}>
              <Text bold>{a.descricao}</Text>
              <Text dimColor>{a.modelo ? `${a.tipo} · ${a.modelo}` : a.tipo}</Text>
              <Text>{`${ESTADO[a.estado]} · ${tempo}`}</Text>
            </Box>
          </Box>
          <Text>{`Alterou ${a.alterados.length} · Leu ${a.lidos.length}`}</Text>
          {a.alterados.slice(0, ARQUIVOS_NO_CARD).map(f => (
            <Text dimColor>{`  ${relativo(f)}`}</Text>
          ))}
          {mais > 0 && <Text dimColor>{`  +${mais} arquivos`}</Text>}
          <Button key={`missao:${a.id}`} plain dimColor label={mAberta ? 'Missão ▾' : 'Missão ▸'} onPress={alternar(`missao:${a.id}`)} />
          {mAberta ? <Text>{a.missao}</Text> : <Text dimColor wrap="truncate-end">{truncar(a.missao.split('\n')[0] ?? '', 100)}</Text>}
          {a.conclusao && <Text bold>Conclusão</Text>}
          {a.conclusao && <Text>{cAberta ? a.conclusao : curta}</Text>}
          {a.conclusao && curta !== a.conclusao.trim() && (
            <Button key={`conclusao:${a.id}`} plain dimColor label={cAberta ? 'Recolher' : 'Ver tudo'} onPress={alternar(`conclusao:${a.id}`)} />
          )}
        </Box>
      )
    }

    return <Box flexDirection="column">{ordenar(eq).map(({ agente, nivel }) => card(agente, nivel))}</Box>
  })
}

