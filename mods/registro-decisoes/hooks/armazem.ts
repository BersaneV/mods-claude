// Camada: Infraestrutura. Implementa a porta Armazem sobre $ (git, arquivos, store, relógio) e infra/registro.py.
import type { EngineInterface } from 'claude-code'
import type { Armazem } from './casos'
import type { Onde } from './dominio'

const chaveRaiz = (base: string) => `raiz:${base}`
// Tudo o que o mod escreve em .planning precisa estar ignorado, não só o registro.
const PLANNING = ['decisoes.jsonl', 'decisoes.jsonl.lock', 'uso-decisoes.jsonl', 'uso-decisoes.jsonl.lock', 'passagem.json', 'passagem.json.lock', 'passagem.json.tmp']
  .map(f => `.planning/${f}`)

/** `inicioSessao`: quando esta sessão começou (ms), lido do estado da sessão. */
export function armazem($: EngineInterface, inicioSessao: () => Promise<number>): Armazem {
  const git = (args: string[], cwd: string) => $.process.run(['git', ...args], { cwd, timeoutMs: 5_000 }).catch(() => undefined)
  const python = async (args: string[], stdin?: string) => {
    const r = await $.process.run(['python3', '-I', `${$.plugin.root}/infra/registro.py`, ...args], { stdin, timeoutMs: 15_000 })
    if (r.exitCode !== 0) throw new Error(r.stderr.trim().slice(0, 300) || `registro.py ${args[0]} saiu com ${r.exitCode}`)
    return r.stdout
  }

  // Fatos sobre um diretório; o que é aceitável decide o domínio (recusaRaiz).
  async function fatos(dir: string, escolhida: boolean): Promise<Onde> {
    const top = await git(['rev-parse', '--show-toplevel'], dir)
    if (top?.exitCode === 0) {
      const raiz = await principal(dir, top.stdout.trim())
      const ignorados = await git(['check-ignore', ...PLANNING], raiz)
      const ignorado = ignorados?.exitCode === 0 && ignorados.stdout.trim().split('\n').length === PLANNING.length
      return { raiz, git: true, ignorado, escolhida, existe: true }
    }
    return { raiz: dir, git: false, ignorado: false, escolhida, existe: await $.fs.exists(dir) }
  }

  // Num worktree, o registro é o do repositório principal: sessões paralelas em worktrees compartilham decisões e nota,
  // e nada se perde quando o worktree é removido. Submódulo (common-dir fora de um .git) fica na própria raiz.
  async function principal(dir: string, topo: string): Promise<string> {
    const comum = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], dir)
    const caminhoGit = comum?.exitCode === 0 ? comum.stdout.trim() : ''
    return caminhoGit.endsWith('/.git') ? caminhoGit.slice(0, -'/.git'.length) : topo
  }

  return {
    async localizar(raizPedida) {
      if (raizPedida) return fatos(raizPedida, true)
      const base = await $.session.root()
      const salva = await $.store.get(chaveRaiz(base))
      return typeof salva === 'string' ? fatos(salva, true) : fatos(base, false)
    },
    lembrarRaiz: async raiz => $.store.set(chaveRaiz(await $.session.root()), raiz),
    // Ausente é undefined; erro de leitura (permissão, acima de 4 MiB) sobe, em vez de parecer registro vazio.
    ler: async arquivo => ((await $.fs.exists(arquivo)) ? $.fs.read(arquivo) : undefined),
    async acrescentar(arquivo, itens, alocar) {
      return JSON.parse(await python(['acrescentar', arquivo, ...(alocar ? ['--alocar'] : [])], JSON.stringify(itens))) as string[]
    },
    async gravarNota(arquivo, nota) {
      await python(['nota-gravar', arquivo, nota.sessao], JSON.stringify(nota))
    },
    async apagarNota(arquivo, gravadaEm) {
      await python(['nota-apagar', arquivo, String(gravadaEm)])
    },
    async hoje() {
      const d = new Date(await $.clock.now())
      const p = (n: number) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
    },
    agora: () => $.clock.now(),
    sessao: () => $.session.id(),
    inicioSessao,
  }
}
