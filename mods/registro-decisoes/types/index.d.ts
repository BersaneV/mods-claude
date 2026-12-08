export type DecisoesAbertas = string[]

declare module 'claude-code' {
  interface PluginState {
    'registro-decisoes': { aberta: DecisoesAbertas; inicio: number }
  }
}
