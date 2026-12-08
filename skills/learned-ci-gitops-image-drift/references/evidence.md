# Origem e validação

Origem histórica: investigação de release em 27–28/10/2026. A leitura dos workflows de CI e release e dos valores GitOps mostrou caminhos de repositório divergentes. Uma alteração anterior no caminho da aplicação GitOps não havia corrigido o input usado para compor a imagem. Patches corretivos foram conferidos contra os arquivos-fonte; o runtime permaneceu inacessível e a causa operacional da indisponibilidade não foi confirmada.

Aprendizado extraído: rastrear separadamente seleção de arquivos GitOps, composição da imagem e namespace Kubernetes, comparando produtor e consumidor resolvidos. A evidência histórica comprova a necessidade do procedimento; não descreve estado remoto atual.

Validação local com fixtures independentes e sanitizadas:

- Mesmo caminho de aplicação e mesma tag, repositórios diferentes: divergência exposta pela referência completa.
- Alteração somente do caminho da aplicação: divergência de imagem permanece.
- Repositórios e tags resolvidos coincidentes: apenas coincidência de referência, runtime não verificado.
- Tag ausente no contexto sintético: expansão estrita falha e resultado fica inconclusivo.

O exercício usa o interpretador shell para a sintaxe shell conhecida das fixtures; não implementa um parser de workflows, Helm ou Kustomize. Não houve acesso a registry, rede ou cluster, nem avaliação por outro agente. Essas verificações demonstram a comparação e seu limite, não cobertura universal de templates ou eficácia comportamental independente.
