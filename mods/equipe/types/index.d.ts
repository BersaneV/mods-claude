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

/**
 * O recorte do estado `tree` do filetree que este mod lê e reescreve no `state.set` do dono.
 * Declarado aqui, e não por `dependencies`, para o mod carregar mesmo sem o filetree instalado.
 */
export type ArvoreFiletree = { root: string; flash: string[]; flashDim: string[]; flashOn: boolean; flashTones: Record<string, string> }

declare module 'claude-code' {
  interface PluginState {
    filetree: { tree: ArvoreFiletree }
    equipe: {
      equipe: Shaped<Equipe>
      /** Seções expandidas: `missao:<id>` e `conclusao:<id>`. */
      abertos: Shaped<Record<string, boolean>>
      relogio: Shaped<Relogio>
    }
  }
}
