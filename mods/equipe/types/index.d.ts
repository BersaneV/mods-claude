// Contrato do estado de sessão do mod equipe (nada em $.store).
export type Tom = 'green' | 'teal' | 'blue' | 'purple' | 'cyan'
/** `sem-noticia`: nenhum report chegou e o engine não dá mais sinal dele (sumiu da lista ou ficou mudo). */
export type Estado = 'rodando' | 'concluido' | 'falhou' | 'parado' | 'sem-noticia'

export type Agente = {
  id: string
  pai?: string
  descricao: string
  tipo: string
  modelo?: string
  missao: string
  /** Diretório do agente; ausente, o da sessão. */
  cwd?: string
  tom: Tom
  estado: Estado
  inicio: number
  fim?: number
  alterados: string[]
  lidos: string[]
  /** Passou do limite de arquivos guardados: a contagem mostra "200+". */
  alteradosCortados?: true
  lidosCortados?: true
  conclusao?: string
  /** Último sinal do agente (spawn ou tool.call). */
  visto?: number
  /** Já apareceu em $.agent.list(). */
  listado?: true
}

export type Equipe = { agentes: Agente[]; proximoTom: number }

/** Quadro da animação e hora da última batida do relógio. */
export type Relogio = { quadro: number; agora: number }

declare module 'claude-code' {
  interface PluginState {
    equipe: {
      equipe: Shaped<Equipe>
      /** Seções expandidas: `missao:<id>`, `conclusao:<id>` e `lidos:<id>`. */
      abertos: Shaped<Record<string, boolean>>
      relogio: Shaped<Relogio>
    }
  }
}
