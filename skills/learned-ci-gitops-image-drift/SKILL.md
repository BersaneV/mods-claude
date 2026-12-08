---
name: learned-ci-gitops-image-drift
description: Use when CI or release image publication may disagree with GitOps consumption, especially after namespace, repository, or application-path changes, or when a successful pipeline accompanies image-pull failures or an unavailable deployment.
---

# Comparar imagens entre CI e GitOps

`gitops_app_path` seleciona arquivos da aplicação; não determina necessariamente o repositório da imagem. Um input chamado `namespace` pode compor o caminho no registry sem representar o namespace Kubernetes. Rastrear o uso efetivo de cada campo.

## Procedimento

1. Fixar serviço, ambiente, revisão do produtor e revisão do consumidor. Separar CI e release: podem compor imagens diferentes. Registrar arquivo/linha ou saída verificável para cada valor.
2. No produtor, seguir o workflow até a action/workflow reutilizável na revisão referenciada. Identificar registry, caminho completo do repositório e tag/digest realmente passados ao build/push. Resolver inputs, defaults, matrizes, variáveis e outputs segundo o contexto daquela execução. Distinguir referência calculada de publicação confirmada por log/manifesto do registry.
3. No consumidor, seguir a aplicação GitOps até base, overlay do ambiente e parâmetros injetados. Obter `image` final por renderização com as mesmas versões e precedência, quando disponível, ou extração manual rastreável. Considerar overrides do ApplicationSet, Helm/Kustomize e automações de imagem. Só executar renderizadores locais após verificar seus efeitos; não executar pipelines ou scripts remotos para descobrir uma string.
4. Comparar as referências completas. Não interpretar igualdade de nomes curtos, tags ou caminhos de aplicação como igualdade de imagens. Não remover porta do registry, segmentos do repositório, tag ou digest. Se houver defaults implícitos, aliases ou tag versus digest, resolver pela semântica e evidência aplicáveis; sem isso, classificar como inconclusivo.

| Resultado | Critério observável |
|---|---|
| Divergência de referência | Valores concretos diferem em registry, repositório ou seletor; apontar o campo e fontes |
| Referências coincidentes | Referências completas resolvidas coincidem; existência e conteúdo ainda dependem de evidência |
| Inconclusivo | Falta variável, template, override, revisão ou mapeamento tag/digest necessário |

Strings com placeholders idênticos continuam inconclusivas. Tags coincidentes, inclusive versões, não comprovam digest imutável. Referências diferentes podem apontar para o mesmo conteúdo: separar divergência de configuração de equivalência de artefato.

## Correção e entrega

Quando a alteração estiver autorizada, corrigir a origem demonstrada da divergência, preservando outros ambientes; não escolher automaticamente CI ou GitOps como correto. Recalcular CI e release afetados e renderizar novamente o consumidor. Arquivo `.patch` aplicável não equivale a alteração incorporada; verificar o arquivo efetivo após aplicação.

Entregar uma tabela por fluxo/ambiente com produtor, consumidor, fontes e classificação. Separar alteração local, publicação no registry, atualização GitOps e runtime. Para atribuir ImagePullBackOff ou indisponibilidade à divergência, exigir evidência do cluster correto (imagem solicitada e eventos); sem acesso, encerrar a conclusão na configuração. HTTP 503 isolado não identifica a causa.

Para origem sanitizada e limites da validação, consultar [references/evidence.md](references/evidence.md).
