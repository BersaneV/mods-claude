export type DecisaoAberta = string[]

declare module 'claude-code' {
  interface PluginState {
    'decisao-destacada': { aberta: DecisaoAberta }
  }
}
