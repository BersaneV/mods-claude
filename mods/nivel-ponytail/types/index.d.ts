export type Nivel = string

declare module 'claude-code' {
  interface PluginState {
    'nivel-ponytail': { nivel: Nivel }
  }
}
