# AMON · Reglas para trabajar en el repo

**Todo lo nuevo va solo en `blood/`** (`blood/README.md`): el TypeScript de `shared/`, `server/` y `client/` está congelado como referencia de las etapas 1 y 2. La etapa 3 (fases A a J) está en `docs/DISENO.md` §10.

`docs/DISENO.md` manda; `docs/CONTRATOS.md` fija nombres, unidades, mensajes y límites. Si un PR cambia un contrato, lo cambia ahí en el mismo PR.

## Reglas
- Bun siempre. TypeScript `strict`, sin `any` ni `@ts-ignore`. ESM, con la extensión `.ts` en los imports relativos.
- Código e identificadores en inglés. Textos visibles en español rioplatense: los del cliente solo en `blood/ui/textos.blood` y los del servidor (rechazos, avisos del chat y consola) solo en `blood/server/texts.blood`; en ningún otro lado. En el TypeScript congelado, `client/src/textos.ts` y `server/src/texts.ts`.
- El cliente corre también en `http://192.168.x.x:28900` (no es contexto seguro): prohibido depender de `SharedArrayBuffer`, `crypto.subtle`, `crypto.randomUUID`, `navigator.gpu` o `clipboard`. `crypto.getRandomValues` sí.
- Todo archivo de `assets/` va con su entrada en `assets/CREDITOS.md`. Nada de Rust (el juego).
- Lo que llega por red es hostil: se valida tamaño, rango y finitud. Texto ajeno con `textContent`/JSX, nunca HTML.

## Carpetas
- `shared/` no importa nada de afuera: `config`, `worldgen`, `protocol`, `sim` y `game`.
- `server/`, `client/` (solo `client/src/render/` toca Three.js), `desktop/`, `tools/`, `assets/`.
- Se importa por subruta: `@amon/shared/worldgen`, `@amon/shared/protocol`, `@amon/shared/sim`, `@amon/shared/game`, `@amon/shared/config`.

## Generación del mundo
- En `shared/src/worldgen/` solo `+ - * /`, enteros y `Math.sqrt/floor/abs/min/max/imul`. Un test recorre el AST y falla con cualquier otra cosa.
- Si cambia el mundo que sale de una semilla: subir `WORLDGEN_VERSION` y regenerar los hashes con `bun tools/browser-hash/update.ts`. En Blood, que tiene su propio mundo, los pasos están en `blood/README.md`, «Los biomas». Si no querías cambiarlo, el test en rojo es un bug tuyo.
- Nunca reordenar `PROP_KINDS`, `MATERIALS`, `SITE_KINDS` ni los números de `protocol/enums.ts`: se agrega al final.

## Cómo probar
- Antes de cerrar cada PR, con todo commiteado: `bash scripts/ci-local.sh fast` (es el modo por defecto desde `fast` o sin argumentos). Elige por el diff contra `origin/main`: tipos, los tests del paquete o la app tocada y el simulado de gfx/nature/entities si corresponde; deja la constancia `<sha> fast`. El CI de GitHub corre igual todo en cada PR (tipos, `bun test`, build y Blood completos) y ese verde es el control del merge: no dupliques ese pipeline en local con `bash scripts/ci-local.sh full`, que toma el cupo pesado exclusivo de ops-heavy, tarda varios minutos y frena a las demás sesiones de la Mac. El `full` queda para cuando no haya CI o para validar un cambio del propio CI/config; si el diff toca `package.json`, `bun.lock`, `tsconfig.json`, `.github/` o `blood/workspace.blood`, `fast` corre `full` solo.
- `bun run typecheck`, `bun test`, `bun run build`.
- `bun blood/gfx/pruebas/simulado.ts`, `bun blood/nature/pruebas/simulado.ts` y `bun blood/entities/demo/simulado.ts`: el dibujo contra un WebGL de mentira que revisa cada llamada y que un cuadro no pida memoria. `ci-local fast` corre el simulado que corresponde a lo que tocaste (gfx con `CALIDAD` 0 a 3; nature y entities en la calidad por defecto) y `fast`/`full` cubren también `web/puente/gl.ts`; si los corrés a mano alcanza con el que toca.
- `bun run test:browser`: hash de 64 sectores en Chromium (antes, una vez, `bunx playwright install chromium`).
- `bun start` y jugar: `http://localhost:28900/`. Ver el mapa de una semilla: `/?seed=7&size=4096`; volar: `/?volar=1`.
- `bun run e2e`: servidor real y dos Chrome (verse, talar, construir, pelear, bolsa, reinicios, clave, IP de la red), con capturas en `tools/e2e/salida/`. No corre en CI: si tocás cliente, servidor o protocolo, corrélo vos.
  - La tanda `sitio` (edificios) solo pasa contra Blood: sin `AMON_SERVIDOR` se saltea. Con el cliente y el servidor Blood armados: `AMON_SERVIDOR=<binario> AMON_CLIENT=<blood/dist/client> bun run e2e sitio`.
- `bun run medir`: entrada y cuadros por segundo; solo, con la máquina tranquila.
