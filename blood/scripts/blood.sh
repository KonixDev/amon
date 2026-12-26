#!/usr/bin/env bash
# Corre el compilador fijado (0.0.23) sobre `blood/`.
#
#   blood/scripts/blood.sh check|test|build …            sobre la carpeta real
#   AISLADO=sim blood/scripts/blood.sh test sim          en una copia propia: `sim` de la carpeta real y el
#                                                        resto como está en el último commit
#   AISLADO="web gfx" blood/scripts/blood.sh check gfx   varios paquetes propios; también carpetas o archivos sueltos
#
# Un error de sintaxis en un paquete frena a todo el workspace: por eso, cuando varios trabajan a la vez, cada
# uno usa AISLADO con lo suyo. Las rutas relativas de `-o` caen en la copia: usar rutas absolutas.
set -euo pipefail
VERSION=0.0.23
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
find_blood() {
  local c
  for c in "${AMON_BLOOD:-}" "$HOME/.commercy-ops/tmp-C-1131/blood/tc/blood" "$HOME/.blood/toolchains/$VERSION/blood" "$HOME/.local/blood/blood" "$(command -v blood || true)"; do
    if [ -n "$c" ] && [ -x "$c" ] && "$c" --version 2>/dev/null | grep -qF "$VERSION"; then echo "$c"; return; fi
  done
  echo "Falta Blood $VERSION: ver blood/README.md" >&2; return 1
}
BLOOD="$(find_blood)"
export PATH="/opt/homebrew/opt/lld/bin:/opt/homebrew/bin:$PATH"
export BLOOD_WASM_LD="$ROOT/scripts/wasm-ld.sh"
if [ -z "${AISLADO:-}" ]; then cd "$ROOT"; exec "$BLOOD" "$@"; fi
KEY="$(printf '%s' "$AISLADO" | tr ' /' '--')"
COPY="${TMPDIR:-/tmp}/amon-aislado/$(printf '%s' "$ROOT" | shasum | cut -c1-8)-$KEY"
mkdir -p "$COPY"
HEAD="$(git -C "$ROOT" rev-parse HEAD)"
if [ "$(cat "$COPY/.base" 2>/dev/null || true)" != "$HEAD" ]; then
  BASE="$(mktemp -d)"; git -C "$ROOT/.." archive "$HEAD" blood | tar -x -C "$BASE"
  rsync -a --delete --exclude .blood --exclude .base "$BASE/blood/" "$COPY/"
  rm -r "$BASE"; echo "$HEAD" > "$COPY/.base"
fi
for p in $AISLADO golden/casos; do
  if [ -d "$ROOT/$p" ]; then mkdir -p "$COPY/$p"; rsync -a --delete "$ROOT/$p/" "$COPY/$p/"
  elif [ -f "$ROOT/$p" ]; then mkdir -p "$COPY/$(dirname "$p")"; cp "$ROOT/$p" "$COPY/$p"; fi
done
cd "$COPY"; exec "$BLOOD" "$@"
