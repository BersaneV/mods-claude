---
name: learned-worker-servico-agendado
description: Use when a Portal Despacho .NET worker (or any one-shot "--job NAME --once" CLI) runs as a Kubernetes Deployment without args and exits (crash loop), or when adding a long-running "--serve" mode with schedules read only from configuration, running each job as a child process, no self-overlap, SIGTERM forwarding and clean exit 0. Also use when tests of cancellation or signal handling hang or pass/fail by timing, or when a mutation like "if (false)" breaks the build under TreatWarningsAsErrors.
---

# Modo serviço para worker one-shot (Deployment sem args)

Validado em 04/11/2026 no portaldespacho-dotnet-worker (branch AS2-SQD30-worker-leitor-servico-20261104). Não muda o comportamento dos jobs: só como o processo é mantido vivo e agendado.

## Procedimento

1. **Confirmar o problema na fonte:** Program.cs sem argumentos imprime uso e sai com 2; GitOps declara Deployment sem `command/args`. Isso é reinício em loop por definição do Deployment. Sem acesso ao pod, registrar como inferência.
2. **Não inventar cadência.** Agenda só por configuração, sem padrão: `Worker__Schedules__<N>__{Job, Args, IntervalSeconds}`. Sem agendamento: ocioso com log periódico citando a lacuna (ex.: `"pending":"legacy crontab"`). Chave desconhecida, `Job`/`IntervalSeconds` ausente ou inválido, agendamento repetido, `Args` com `--job/--serve/--list`: exit 78 ao subir, mensagem com a chave e sem valor.
3. **Despacho mínimo:** um arquivo novo (`WorkerService.cs`) e uma linha em Program.cs antes do `--list`: `if(args.Length==0||args[0]=="--serve")return await ...Run(args);`. Sem argumentos = `--serve` (justificar no README: a imagem atual roda como Deployment sem args).
4. **Executar cada job como processo filho** do próprio executável, com a mesma linha `--job ...` do CLI (mesmos códigos de saída, saída herdada). Sob `dotnet App.dll`, `Environment.ProcessPath` é o muxer `dotnet`: acrescentar `typeof(X).Assembly.Location` como primeiro argumento; com apphost, não.
5. **Sem sobreposição:** um loop por agendamento; próximo início = início anterior + k*intervalo, com o menor k que fique após o fim da execução; ticks perdidos são pulados e registrados. Primeira execução ao subir (registrar a escolha).
6. **Parada:** `PosixSignalRegistration` para SIGTERM/SIGINT (`context.Cancel = true`), parar de agendar, repassar **SIGTERM** ao filho com `[DllImport("libc")] kill(pid, 15)` (`Process.Kill` manda SIGKILL e pula o tratamento do job), esperar o filho e sair com 0.

## Testes (suíte console no padrão do repo)

- Contexto injetável: configurações, executor de job, saída, relógio, intervalo do heartbeat, token de parada externo e `HandleSignals=false` para testes em processo.
- Em processo com job falso: ocioso (>=3 heartbeats e `stopped`), agendado (contagem de execuções e linha de comando), job mais longo que o intervalo (concorrência máxima 1, `ticks-skipped`), parada durante job (job recebe o token, serviço sai 0 depois de `job-finished`), job que lança (só o tipo no log).
- Repasse de SIGTERM: o próprio executável de teste tem um modo filho (`--job test-sigterm <marcador>`) que registra SIGTERM e grava o marcador; chamar o executor real e conferir 143 + marcador. Rodar a suíte por `dotnet run` (apphost); sob o muxer, reportar NOT_RUN.
- Executável real: muxer = `RuntimeEnvironment.GetRuntimeDirectory()` três níveis acima + `dotnet`; iniciar `dotnet Worker.dll` sem args e com `--serve`, esperar a linha `idle`/`job-finished`, mandar `kill(pid,15)`, conferir exit 0. Limpar `PortalSecrets*`/`Worker__*` herdados no `ProcessStartInfo.Environment`.

## Armadilhas comprovadas

- **Callbacks de `CancellationTokenSource.Cancel` rodam em sequência na thread que cancela.** A continuação do teste pode rodar dentro do primeiro callback e bloquear os seguintes (ex.: o token ligado do provider). `SpinWait.SpinUntil` ali espera o tempo todo e falha; esperar com `await Task.Delay` em laço.
- Mutação manual `if (false)` vira CS0162 com `TreatWarningsAsErrors`: usar condição não constante (ex.: `&& hasKey` impossível).
- Timer: `Task.Delay(TimeSpan, TimeProvider, ct)` em fatias de até 1 h para não depender do limite do timer com intervalos grandes.

## Limites

Não substitui o crontab real do legado nem decide cadência; não cria CronJob nem altera GitOps. Execução em pod, cadência real e jobs com parceiros continuam não comprovados até evidência da plataforma.

Sucesso observável: suíte do modo serviço verde (ocioso, agendado, sem sobreposição, parada, SIGTERM no filho e no executável real), `--list`/`--job` inalterados e uma única linha nova em Program.cs.
