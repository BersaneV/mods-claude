// Camada: Aplicação. Casos de uso do painel de agentes; dependem só do Domínio e das portas declaradas aqui.
import { anotar, conciliar, concluir, registrar, rodando, type Equipe, type Novo } from './dominio'

/** Portas de saída: onde a equipe fica, o relógio, o painel e o estado de tela por agente. */
export type Portas = {
  ler: () => Promise<Equipe>
  alterar: (fn: (eq: Equipe) => Equipe) => Promise<Equipe>
  agora: () => Promise<number>
  abrirPainel: () => Promise<void>
  /** Apaga o que a tela guarda dos agentes descartados (seções abertas). */
  esquecer: (ids: string[]) => Promise<void>
}

export function casos(p: Portas) {
  return {
    /** Um agente começou; o primeiro da sessão abre o painel; os descartados pelo limite são esquecidos. */
    async iniciou(n: Omit<Novo, 'inicio'>): Promise<void> {
      const inicio = await p.agora()
      let primeiro = false
      let antes: string[] = []
      const eq = await p.alterar(atual => {
        primeiro = atual.agentes.length === 0
        antes = atual.agentes.map(a => a.id)
        return registrar(atual, { ...n, inicio })
      })
      const ficaram = new Set(eq.agentes.map(a => a.id))
      const saiu = antes.filter(id => !ficaram.has(id))
      if (saiu.length) await p.esquecer(saiu)
      if (primeiro) await p.abrirPainel()
    },
    /** Um tool.call do agente; responde se há agente rodando depois dele (para religar o relógio). */
    async usou(agentId: string, ferramenta: string, caminho: string): Promise<boolean> {
      const agora = await p.agora()
      return rodando(await p.alterar(eq => anotar(eq, agentId, ferramenta, caminho, agora)))
    },
    async terminou(agentId: string, status: 'completed' | 'failed' | 'stopped', texto: string): Promise<void> {
      const fim = await p.agora()
      await p.alterar(eq => concluir(eq, agentId, status, texto, fim))
    },
    /** Pela lista do engine: fecha quem terminou, sumiu ou ficou mudo sem report; põe em espera o idle. */
    async conciliar(lista: { id: string; status: string; cwd?: string }[]): Promise<void> {
      const agora = await p.agora()
      await p.alterar(eq => conciliar(eq, lista, agora))
    },
  }
}
