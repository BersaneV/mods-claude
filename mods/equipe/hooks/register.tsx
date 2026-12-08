// Camada: Apresentação e Infraestrutura. Liga eventos do engine aos casos de uso, implementa as portas sobre $
// e desenha o painel. Só observa agent.spawn, tool.call e agent.report: repassa entrada e resultado intactos.
import { atom, read, update } from 'claude-code'
import type { ElementConstructor, EngineInterface, Register, SvgProps } from 'claude-code'

import type { Relogio } from '../types'
import { casos, type Portas } from './casos'
import {
  arvore, contar, corDe, duracao, equipeVazia, HEX, ordenar, resumo, rodando, truncar, type Agente,
} from './dominio'

const PAINEL = 'equipe'
const equipe = atom({ plugin: 'equipe', key: 'equipe' } as const, equipeVazia(), { shape: 'equipe-2' })
const abertos = atom({ plugin: 'equipe', key: 'abertos' } as const, {} as Record<string, boolean>, { shape: 'abertos-2' })
const relogio = atom({ plugin: 'equipe', key: 'relogio' } as const, { quadro: 0, agora: 0 } as Relogio, { shape: 'relogio-1' })
const PASSO_MS = 600
// A cada tantas batidas confere $.agent.list(): fecha quem terminou, sumiu ou ficou mudo sem report.
const CONCILIA_A_CADA = 8
// Linhas da mini-árvore de arquivos num card, contando a de "+N mais".
const LINHAS_ARVORE = 12

let tique: { cancel: () => void } | null = null
// Quantas vezes pediram o relógio: uma batida só para se ninguém pediu durante ela.
let pedidos = 0
let batidas = 0
let raiz = ''

const abrir = ($: EngineInterface) => $.ui.open({ id: PAINEL, title: 'Agentes' })

function portas($: EngineInterface): Portas {
  return {
    ler: () => read($, equipe),
    alterar: fn => update($, equipe, fn),
    agora: () => $.clock.now(),
    // Sem esperar: numa sessão sem tela o open não deve atrasar o spawn.
    abrirPainel: async () => void abrir($).catch(() => undefined),
    esquecer: ids =>
      update($, abertos, a => Object.fromEntries(Object.entries(a).filter(([k]) => !ids.some(id => k.endsWith(`:${id}`))))).then(() => undefined),
  }
}

// Relógio da animação e da conciliação: bate enquanto houver agente rodando (esperando não conta).
// andar e parar são idempotentes. Uma batida lê o estado de um momento só (o engine fixa as leituras
// de uma dispatch), então quem pede o relógio durante ela (spawn, tool.call) impede que ela o pare.
function andar($: EngineInterface): void {
  pedidos++
  if (!tique) tique = $.clock.every(PASSO_MS, () => void bater($).catch(() => undefined))
}
function parar(): void {
  tique?.cancel()
  tique = null
}
async function bater($: EngineInterface): Promise<void> {
  const pedidosAntes = pedidos
  const agora = await $.clock.now()
  await update($, relogio, r => ({ quadro: r.quadro + 1, agora }))
  if (++batidas % CONCILIA_A_CADA === 0) {
    const lista = await $.agent.list().catch(() => [])
    await casos(portas($)).conciliar(lista)
  }
  if (!rodando(await read($, equipe)) && pedidos === pedidosAntes) parar()
}

// Só o arquivo do Edit/Write/MultiEdit/Read e o notebook do NotebookEdit; o path de Grep/Glob fica de fora.
const caminhoDe = (e: object): string => {
  const c = e as { file_path?: unknown; notebook_path?: unknown }
  const v = c.file_path ?? c.notebook_path
  return typeof v === 'string' ? v : ''
}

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

const ESTADO: Record<Agente['estado'], string> = {
  rodando: 'rodando',
  esperando: 'esperando',
  concluido: 'concluído',
  falhou: 'falhou',
  parado: 'parado',
  'sem-noticia': 'sem notícia',
}
const NOME_TOM: Record<Agente['tom'], string> = { green: 'verde', teal: 'verde-azulado', blue: 'azul', purple: 'roxo', cyan: 'ciano' }

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    raiz = e.cwd
    await $.command.register({ name: 'equipe', description: 'Mostra os agentes desta sessão, cada um como um claudinho na sua cor' })
    if (rodando(await read($, equipe))) andar($)
    return next(e)
  })

  on('command.run', { command: 'equipe' }, async $ => {
    const { isPlaced } = await abrir($)
    return { text: isPlaced ? 'Painel Agentes aberto.' : 'O painel Agentes não pode ser mostrado nesta superfície.' }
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
          ...(e.cwd ? { cwd: e.cwd } : {}),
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
    // Todo tool.call do agente conta como sinal de vida; só o que deu certo anota arquivo.
    // Um agente esperando ou sem notícia que chama ferramenta volta a rodar e religa o relógio.
    if (e.agentId) {
      const ativo = await casos(portas($)).usou(e.agentId, String(e.tool), r.deny || r.isError ? '' : caminhoDe(e)).catch(() => false)
      if (ativo) andar($)
    }
    return r
  }).catch(($, e, next) => next(e))

  on('agent.report', async ($, e, next) => {
    const r = await next(e)
    await casos(portas($)).terminou(e.agentId, e.status, e.text).catch(() => undefined)
    return r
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
      const alt = `Claudinho ${cor === HEX.cinza ? 'cinza' : NOME_TOM[a.tom]}, ${ESTADO[a.estado]}`
      if (Svg) return <Svg source={claudinhoSvg(cor, q)} alt={alt} width={48} height={36} />
      // Blocos de texto como desenho (elemento gráfico, 3:1 basta), não como texto a ler.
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
      const comLidos = abre[`lidos:${a.id}`] === true
      const linhas = arvore(a.alterados, a.lidos, a.cwd ?? raiz, comLidos, LINHAS_ARVORE)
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
          <Text>{`Alterou ${contar(a.alterados.length, a.alteradosCortados)} · Leu ${contar(a.lidos.length, a.lidosCortados)}`}</Text>
          {linhas.map((l, i) => (
            // Texto sempre na cor padrão (lidos e "+N mais" esmaecidos); a cor do agente só no marcador ■.
            <Box key={`linha:${a.id}:${i}`} flexDirection="row" paddingLeft={2 * (l.nivel + 1)}>
              {l.tipo === 'alterado' && <Text color={corDe(a)}>■ </Text>}
              {l.tipo === 'lido' && <Text dimColor>· </Text>}
              <Text dimColor={l.tipo === 'lido' || l.tipo === 'mais'}>{l.texto}</Text>
            </Box>
          ))}
          {a.lidos.some(f => !a.alterados.includes(f)) && (
            <Button key={`lidos:${a.id}`} plain dimColor label={comLidos ? 'Ocultar lidos' : 'Mostrar lidos'} onPress={alternar(`lidos:${a.id}`)} />
          )}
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

