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

# Varios pasos a la vez: `launch` los larga y `gather` los espera a todos. La salida de cada uno va a un archivo y
# se muestra entera si falla; con uno en rojo, corta después de nombrar a todos los que fallaron.
LOGS="$(mktemp -d)"
LABELS=(); PIDS=()
cleanup() {
  local pid
  for pid in ${PIDS[@]+"${PIDS[@]}"}; do kill "$pid" 2>/dev/null || true; done
  rm -rf "$LOGS"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

launch() {
  local label="$1"; shift
  local log="$LOGS/${#PIDS[@]}"
  printf "${DIM}→ %s (a la vez)${RESET}\n" "$label"
  ( start=$(date +%s); rc=0; "$@" > "$log" 2>&1 || rc=$?; echo "$(( $(date +%s) - start ))" > "$log.seconds"; exit "$rc" ) &
  LABELS+=("$label"); PIDS+=("$!")
}

gather() {
  local i rc failed=()
  for i in "${!PIDS[@]}"; do
    rc=0
    wait "${PIDS[$i]}" || rc=$?
    if [ "$rc" -eq 0 ]; then
      printf "${GREEN}✓ %s${RESET} ${DIM}(%ss)${RESET}\n" "${LABELS[$i]}" "$(cat "$LOGS/$i.seconds")"
    else
      printf "${RED}✗ %s: salió con %d${RESET}\n" "${LABELS[$i]}" "$rc"
      cat "$LOGS/$i"
      failed+=("${LABELS[$i]}")
    fi
  done
  LABELS=(); PIDS=()
  if [ "${#failed[@]}" -gt 0 ]; then
    printf "${RED}✗ Fallaron: %s${RESET}\n" "$(IFS=,; echo "${failed[*]}")"
    exit 1
  fi
}

# Dos órdenes de Blood sobre la misma base de datos se pisan: cada una usa la suya, afuera del repo porque adentro
# Blood no la acepta. Queda guardada: la próxima corrida solo compila lo que cambió.
unset AISLADO
BLOOD_DBS="${TMPDIR:-/tmp}/amon-ci/$(pwd | cksum | cut -d' ' -f1)"
with_db() {
  local db="$1"; shift
  mkdir -p "$BLOOD_DBS"
  BLOOD_DB="$BLOOD_DBS/$db" "$@"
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
step "casos de Blood al día"             bun blood/golden/gen/todo.ts --comprobar

launch "tipos"                    bun run typecheck
launch "build del cliente"        bun run build
launch "Blood: tipos"             with_db check blood/scripts/blood.sh check
launch "Blood: tests"             with_db test blood/scripts/blood.sh test
launch "Blood: servidor"          with_db server blood/scripts/blood.sh build amon.server.main -o "$LOGS/amon-server"
launch "Blood: cliente"           with_db client bun blood/scripts/build.ts
gather

# Contra un WebGL de mentira, que revisa cada llamada y que un cuadro no pida memoria. `|| return`: adentro de `launch`
# un error no corta la función.
mock_gfx() {
  local quality
  for quality in 0 1 2 3; do CALIDAD=$quality bun blood/gfx/pruebas/simulado.ts "$LOGS/glsl-gfx" || return 1; done
}
launch "Blood: simulado de gfx"      with_db mock-gfx mock_gfx
launch "Blood: simulado de nature"   with_db mock-nature bun blood/nature/pruebas/simulado.ts "$LOGS/glsl-nature"
launch "Blood: simulado de entities" with_db mock-entities bun blood/entities/demo/simulado.ts "$LOGS/glsl-entities"
launch "Blood: hosting.wasm"         bun blood/hosting/pruebas/verificar.ts
gather

# Miden tiempos: van solos.
step "tests"                             bun test
step "Chromium de Playwright"            bunx playwright install chromium

launch "mundo en Chromium"        bun run test:browser
launch "Blood: mundo en Chromium" bun run test:browser:blood
gather

printf "\n${GREEN}✓ ci-local en verde${RESET}\n"

if [ "$CLEAN_START" -eq 1 ] && is_clean && [ "$(git rev-parse HEAD)" = "$HEAD_SHA" ]; then
  mkdir -p "$PASS_DIR"
  printf '%s full\n' "$HEAD_SHA" > "$PASS_DIR/$HEAD_SHA"
  printf 'Constancia: %s full\n' "$HEAD_SHA"
else
  printf 'Sin constancia: hay cambios sin commitear o HEAD cambió, así que esta corrida no vale para %s\n' "$HEAD_SHA"
fi
