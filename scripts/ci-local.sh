#!/usr/bin/env bash
# Corre en esta máquina los mismos pasos que .github/workflows/ci.yml y corta en el primer error.
#
#   bash scripts/ci-local.sh
#
# En verde deja "<sha> full" en <gitdir común>/ci-local-pass.d/<sha>. El merge pide esa constancia
# para el commit exacto: por eso no se escribe si hay cambios sin commitear o si HEAD se movió.

set -euo pipefail

cd "$(dirname "$0")/.."

if [ -t 1 ]; then
  GREEN='\033[0;32m'; RED='\033[0;31m'; DIM='\033[2m'; RESET='\033[0m'
else
  GREEN=''; RED=''; DIM=''; RESET=''
fi

step() {
  local label="$1"; shift
  local start rc=0
  start=$(date +%s)
  printf "${DIM}→ %s${RESET}\n" "$label"
  "$@" || rc=$?
  if [ "$rc" -ne 0 ]; then
    printf "${RED}✗ %s: salió con %d${RESET}\n" "$label" "$rc"
    exit "$rc"
  fi
  printf "${GREEN}✓ %s${RESET} ${DIM}(%ss)${RESET}\n" "$label" "$(( $(date +%s) - start ))"
}

# Lo que tiene que estar commiteado para que la corrida hable de HEAD (node_modules puede ser un enlace).
is_clean() {
  local out
  out="$(git status --porcelain -- . ':(exclude,glob)**/node_modules')" && [ -z "$out" ]
}

HEAD_SHA="$(git rev-parse HEAD)"
PASS_DIR="$(cd "$(git rev-parse --git-common-dir)" && pwd)/ci-local-pass.d"
CLEAN_START=0
if is_clean; then CLEAN_START=1; fi
# Una corrida en rojo después de una en verde no puede dejar en pie la constancia vieja.
rm -f "$PASS_DIR/$HEAD_SHA"

step "dependencias (lockfile congelado)" bun install --frozen-lockfile
step "tipos"                             bun run typecheck
step "tests"                             bun test
step "build del cliente"                 bun run build
step "Chromium de Playwright"            bunx playwright install chromium
step "mundo en Chromium"                 bun run test:browser

printf "\n${GREEN}✓ ci-local en verde${RESET}\n"

if [ "$CLEAN_START" -eq 1 ] && is_clean && [ "$(git rev-parse HEAD)" = "$HEAD_SHA" ]; then
  mkdir -p "$PASS_DIR"
  printf '%s full\n' "$HEAD_SHA" > "$PASS_DIR/$HEAD_SHA"
  printf 'Constancia: %s full\n' "$HEAD_SHA"
else
  printf 'Sin constancia: hay cambios sin commitear o HEAD cambió, así que esta corrida no vale para %s\n' "$HEAD_SHA"
fi
