#!/usr/bin/env bash
# Verificación local de AMON.
#
#   bash scripts/ci-local.sh [fast|full]
#
# `fast` (por defecto) corre solo lo que puede romper el diff contra origin/main (o main): tipos, los
# tests del paquete o la app tocada, `bun test` de los tests de Blood que sean TypeScript y los
# simulados de gfx/nature/entities si corresponde. Tarda segundos o un par de minutos y no reemplaza
# al CI de GitHub: en cada PR GitHub Actions corre tipos, `bun test`, build y Blood completos, y ese
# CI en verde es el control del merge.
#
# `full` corre todos los pasos de .github/workflows/ci.yml (lo mismo que GitHub Actions). En la Mac
# toma el cupo pesado exclusivo de ops-heavy y tarda varios minutos: reservalo para cambios de
# configuración/dependencias o cuando no haya CI. Si el diff toca configuración o dependencias, `fast`
# corre `full` directamente.
#
# En verde deja "<sha> fast" o "<sha> full" en <gitdir común>/ci-local-pass.d/<sha>. Por eso no se
# escribe si hay cambios sin commitear o si HEAD se movió.

set -euo pipefail

SCRIPT="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
cd "$(dirname "$SCRIPT")/.."

MODE="${1:-fast}"
case "$MODE" in
fast | full) ;;
*)
  echo "uso: bash scripts/ci-local.sh [fast|full]" >&2
  exit 2
  ;;
esac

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

CHANGED=""
if [ "$MODE" = fast ]; then
  # Diff contra la base: lo commiteado desde la base más lo que haya sin commitear (para probar antes de commitear).
  # CI_LOCAL_BASE permite probar contra otra referencia.
  BASE="${CI_LOCAL_BASE:-}"
  if [ -n "$BASE" ]; then
    if ! git rev-parse --verify -q "$BASE^{commit}" >/dev/null 2>&1; then
      echo "ci-local: CI_LOCAL_BASE='$BASE' no es una referencia válida" >&2
      exit 2
    fi
  else
    for ref in origin/main main; do
      if git rev-parse --verify -q "$ref^{commit}" >/dev/null 2>&1; then BASE="$ref"; break; fi
    done
  fi
  if [ -z "$BASE" ]; then
    printf "${DIM}→ no encontré origin/main ni main para comparar el diff: corro el pipeline completo${RESET}\n"
    MODE=full
  else
    if ! from_base="$(git diff --name-only --no-renames "$BASE"...HEAD)"; then
      echo "ci-local: no pude comparar HEAD con $BASE" >&2
      exit 2
    fi
    if ! working="$(git diff --name-only --no-renames HEAD)"; then
      echo "ci-local: no pude leer el diff de trabajo" >&2
      exit 2
    fi
    untracked="$(git ls-files --others --exclude-standard)"
    CHANGED="$(printf '%s\n%s\n%s\n' "$from_base" "$working" "$untracked" | sed '/^$/d' | sort -u)"
  fi
fi

# Una corrida en rojo después de una en verde no puede dejar en pie la constancia vieja; pero un fast verde no baja
# una constancia full que ya tenía el mismo SHA.
EXISTING_LEVEL=""
if [ -f "$PASS_DIR/$HEAD_SHA" ]; then
  existing_sha=""; existing_level=""
  read -r existing_sha existing_level < "$PASS_DIR/$HEAD_SHA" || true
  if [ "$existing_sha" = "$HEAD_SHA" ]; then EXISTING_LEVEL="${existing_level:-fast}"; fi
fi
KEEP_FULL=0
if [ "$MODE" = fast ] && [ "$EXISTING_LEVEL" = full ]; then KEEP_FULL=1; fi
if [ "$KEEP_FULL" -eq 0 ]; then rm -f "$PASS_DIR/$HEAD_SHA"; fi

if [ "$MODE" = fast ]; then
  changed_matches() {
    [ -n "$CHANGED" ] && grep -Eq "$1" <<<"$CHANGED"
  }

  blood_changed() {
    changed_matches '^blood/.*\.blood$'
  }

  # Tocar la configuración, el tooling del CI o las dependencias afecta a todo: corre el pipeline completo.
  if changed_matches '(^|/)(package\.json|tsconfig\.json|bun\.lock)$|^\.github/|^blood/(workspace\.blood|package\.lock|scripts/blood\.sh)$'; then
    printf "${DIM}→ el diff toca configuración, dependencias o el CI: corro el pipeline completo${RESET}\n"
    MODE=full
    KEEP_FULL=0
    rm -f "$PASS_DIR/$HEAD_SHA"
  fi
fi

if [ "$MODE" = fast ]; then
  step "dependencias (lockfile congelado)" bun install --frozen-lockfile
  if changed_matches '^scripts/ci-local\.sh$'; then
    step "sintaxis de ci-local.sh" bash -n scripts/ci-local.sh
  fi
  step "tipos" bun run typecheck

  # --- Blood: solo lo que toca ---
  if blood_changed || changed_matches '^blood/golden/casos/.*\.txt$'; then
    step "casos de Blood al día" bun blood/golden/gen/todo.ts --comprobar
  fi
  if blood_changed; then
    step "Blood: tipos" with_db check blood/scripts/blood.sh check

    # Paquetes de Blood afectados: cada miembro del workspace con package.blood y algún .blood tocado. `mundo` no es
    # miembro (se compila y verifica por los casos golden) y los paquetes con más de 500 tests piden --all-reaching.
    workspace_members="$(sed -n '/members:[[:space:]]*\[/,/\]/p' blood/workspace.blood | grep -o '"[^"]*"' | tr -d '"' || true)"
    blood_pkgs=""
    while IFS= read -r file; do
      [ -n "$file" ] || continue
      case "$file" in
      blood/*/*.blood) ;;
      *) continue ;;
      esac
      rest="${file#blood/}"
      folder="${rest%%/*}"
      manifest="blood/$folder/package.blood"
      [ -f "$manifest" ] || continue
      grep -qx "$folder" <<<"$workspace_members" || continue
      pkg="$(sed -nE 's/^[[:space:]]*name:[[:space:]]*"([^"]+)".*/\1/p' "$manifest" | head -1)"
      [ -n "$pkg" ] || continue
      case " $blood_pkgs " in *" $pkg "*) ;; *) blood_pkgs="${blood_pkgs:+$blood_pkgs }$pkg" ;; esac
    done <<EOF
$(printf '%s\n' "$CHANGED")
EOF
    for pkg in $blood_pkgs; do
      step "Blood: tests $pkg" with_db "test-$pkg" blood/scripts/blood.sh test "$pkg" --all-reaching
    done
  fi

  # Tests TypeScript que viven dentro de blood/ (el `bun test` de la raíz los corre en el CI completo).
  for dir in blood/web/puente blood/scripts blood/signal; do
    if changed_matches "^$dir/.*\.ts$"; then
      step "tests $dir" bun test "$dir"
    fi
  done

  # Simulados contra el WebGL de mentira: solo el que corresponde a lo que tocaste (o los tres si es el puente GL).
  gl_changed=0
  if changed_matches '^blood/web/puente/gl\.ts$'; then gl_changed=1; fi
  if [ "$gl_changed" = 1 ] || changed_matches '^blood/gfx/.*\.(blood|ts|txt)$'; then
    step "Blood: simulado de gfx" with_db mock-gfx bash -c 'for q in 0 1 2 3; do CALIDAD=$q bun blood/gfx/pruebas/simulado.ts "$1" || exit 1; done' _ "$LOGS/glsl-gfx"
  fi
  if [ "$gl_changed" = 1 ] || changed_matches '^blood/nature/.*\.(blood|ts|txt)$'; then
    step "Blood: simulado de nature" with_db mock-nature bun blood/nature/pruebas/simulado.ts "$LOGS/glsl-nature"
  fi
  if [ "$gl_changed" = 1 ] || changed_matches '^blood/entities/.*\.(blood|ts|txt)$'; then
    step "Blood: simulado de entities" with_db mock-entities bun blood/entities/demo/simulado.ts "$LOGS/glsl-entities"
  fi

  # --- TypeScript (shared/, server/, client/, desktop/, tools/, assets/): la suite de la app tocada ---
  ts_targets=""
  add_target() {
    case " $ts_targets " in *" $1 "*) ;; *) ts_targets="${ts_targets:+$ts_targets }$1" ;; esac
  }
  if changed_matches '^(shared|server|client|desktop)/.*\.(ts|tsx|js)$'; then
    for app in shared server client desktop; do
      if changed_matches "^$app/.*\.(ts|tsx|js)$"; then add_target "$app/test"; fi
    done
  fi
  if changed_matches '^tools/[^/]+/.*\.(ts|tsx|js)$'; then
    while IFS= read -r file; do
      [ -n "$file" ] || continue
      rest="${file#tools/}"
      folder="${rest%%/*}"
      if [ -d "tools/$folder/test" ]; then add_target "tools/$folder/test"; fi
    done <<EOF
$(printf '%s\n' "$CHANGED")
EOF
  fi
  if changed_matches '^assets/'; then
    add_target "shared/test"
    add_target "tools/assets/test"
  fi
  for target in $ts_targets; do
    step "tests $target" bun test "$target"
  done

  printf "\n${GREEN}✓ ci-local fast en verde${RESET} ${DIM}(GitHub Actions corre el CI completo en cada PR)${RESET}\n"
else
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

  printf "\n${GREEN}✓ ci-local full en verde${RESET}\n"
fi

if [ "$CLEAN_START" -eq 1 ] && is_clean && [ "$(git rev-parse HEAD)" = "$HEAD_SHA" ]; then
  if [ "$KEEP_FULL" -eq 1 ]; then
    printf 'Constancia: %s full (se mantiene; fast no la baja)\n' "$HEAD_SHA"
  else
    mkdir -p "$PASS_DIR"
    printf '%s %s\n' "$HEAD_SHA" "$MODE" > "$PASS_DIR/$HEAD_SHA"
    printf 'Constancia: %s %s\n' "$HEAD_SHA" "$MODE"
  fi
else
  if [ "$KEEP_FULL" -eq 1 ]; then
    printf 'Sin constancia nueva: hay cambios sin commitear o HEAD cambió; se mantiene la constancia full de %s\n' "$HEAD_SHA"
  else
    printf 'Sin constancia: hay cambios sin commitear o HEAD cambió, así que esta corrida no vale para %s\n' "$HEAD_SHA"
  fi
fi
