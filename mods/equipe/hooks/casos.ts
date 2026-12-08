// Camada: Aplicação. Casos de uso do painel de agentes; dependem só do Domínio e das portas declaradas aqui.
import {
  anotar, concluir, encerradosNaLista, marcar, registrar, tonsAtivos, type Equipe, type Marcas, type Novo,
} from './dominio'

/** Portas de saída: onde a equipe fica, o relógio e o painel. */
export type Portas = {
  ler: () => Promise<Equipe>
  alterar: (fn: (eq: Equipe) => Equipe) => Promise<Equipe>
  agora: () => Promise<number>
  abrirPainel: () => Promise<void>
}

export function casos(p: Portas) {
  return {
    /** Um agente começou; o primeiro da sessão abre o painel. */
    async iniciou(n: Omit<Novo, 'inicio'>): Promise<void> {
      const inicio = await p.agora()
      let primeiro = false
      await p.alterar(eq => {
        primeiro = eq.agentes.length === 0
        return registrar(eq, { ...n, inicio })
      })
      if (primeiro) await p.abrirPainel()
    },
    usou: (agentId: string, ferramenta: string, caminho: string) => p.alterar(eq => anotar(eq, agentId, ferramenta, caminho)),
    async terminou(agentId: string, status: 'completed' | 'failed' | 'stopped', texto: string): Promise<void> {
      const fim = await p.agora()
      await p.alterar(eq => concluir(eq, agentId, status, texto, fim))
    },
    /** Fecha os que a lista do engine já dá por encerrados sem que um report tenha chegado. */
    async conciliar(lista: { id: string; status: string }[]): Promise<void> {
      const fim = await p.agora()
      await p.alterar(eq => encerradosNaLista(eq, lista).reduce((acc, x) => concluir(acc, x.id, x.status, '', fim), eq))
    },
    marcasDaArvore: async <T extends Marcas>(tree: T): Promise<T> => marcar(tree, tonsAtivos(await p.ler())),
  }
}
