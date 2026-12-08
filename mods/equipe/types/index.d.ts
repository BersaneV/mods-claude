// Contrato do estado de sessão do mod equipe (nada em $.store).
export type Tom = 'green' | 'teal' | 'blue' | 'purple' | 'cyan' | 'red'
export type Estado = 'rodando' | 'concluido' | 'falhou' | 'parado'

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
  conclusao?: string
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
