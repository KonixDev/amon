# AMON en Blood

Migración en curso (Caso C-1172). El juego que se usa sigue siendo el TypeScript de la raíz. Contratos: `CONTRATOS.md`.

Hace falta Blood **0.0.23** (`AMON_BLOOD=/ruta/a/blood`, o en `~/.blood/toolchains/0.0.23/`), Clang 16 o más nuevo y, para WebAssembly, `wasm-ld` (`brew install lld`).

```sh
blood/scripts/blood.sh check          # tipos
blood/scripts/blood.sh test           # pruebas
```

## Rendimiento

- `bun blood/scripts/gpu.ts`: cuánto tarda un cuadro sin el tope de la pantalla, por vista y resolución. `--reparto` dice en qué se van los triángulos y `--partes`, cuánto ahorra apagar cada efecto. `bun blood/scripts/vistas.ts` saca las mismas vistas para comparar cómo se ve.
- En una Mac lo que ahoga son los bytes por píxel que escribe la escena y los triángulos, no las cuentas de los shaders: antes de sumar un destino o agrandar un formato en `gfx/post.blood`, medir.
- `world/pace.blood` baja y sube sola la resolución para llegar a 60 cuadros por segundo (Opciones → Resolución automática). En `/?volar=1` está apagada, para poder comparar.
