export type Frente = { titulo: string; minutos: number }

declare module 'claude-code' {
  interface PluginState {
    'vigia-de-frentes': { ativas: Frente[] }
  }
}
