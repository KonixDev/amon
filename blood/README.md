# AMON en Blood

Migración en curso (Caso C-1172). El juego que se usa sigue siendo el TypeScript de la raíz. Contratos: `CONTRATOS.md`.

Hace falta Blood **0.0.23** (`AMON_BLOOD=/ruta/a/blood`, o en `~/.blood/toolchains/0.0.23/`), Clang 16 o más nuevo y, para WebAssembly, `wasm-ld` (`brew install lld`).

```sh
blood/scripts/blood.sh check          # tipos
blood/scripts/blood.sh test           # pruebas
```
