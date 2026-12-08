#!/usr/bin/env bash
# Liga os itens do repositório aos caminhos onde Claude Code e Codex os procuram (lista em links.txt).
# Uso: ./instalar.sh            cria os links que faltam; o que existir e não for do repo vai para backup
#      ./instalar.sh --verificar só confere; sai com 1 se algum link não aponta para o repo
set -euo pipefail
R="$(cd "$(dirname "$0")" && pwd -P)"
modo="${1:-instalar}"
bak="$HOME/.claude/backups/mods-claude-substituidos-$(date +%Y%m%d-%H%M%S)"
falhas=0
real() { python3 -c 'import os,sys;print(os.path.realpath(sys.argv[1]))' "$1"; }

while IFS='|' read -r item link; do
  [[ -z "$item" || "$item" == \#* ]] && continue
  alvo="$R/$item"; dest="${link/#\~/$HOME}"
  [[ -e "$alvo" ]] || { echo "FALTA NO REPO  $item"; falhas=$((falhas+1)); continue; }
  if [[ -e "$dest" && "$(real "$dest")" == "$(real "$alvo")" ]]; then
    echo "ok             $link"; continue
  fi
  if [[ "$modo" == "--verificar" ]]; then
    echo "DIVERGENTE     $link"; falhas=$((falhas+1)); continue
  fi
  if [[ -e "$dest" || -L "$dest" ]]; then
    # caminho completo dentro do backup: a mesma skill em ~/.codex e ~/.claude não colide
    mkdir -p "$bak$(dirname "$dest")"; mv "$dest" "$bak$dest"; echo "backup         $link -> $bak$dest"
  fi
  mkdir -p "$(dirname "$dest")"; ln -s "$alvo" "$dest"; echo "ligado         $link"
done < "$R/links.txt"

[[ $falhas -eq 0 ]] || { echo "$falhas problema(s)"; exit 1; }
echo "tudo ligado ao repo"
