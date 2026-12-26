/**
 * La escena de las entidades contra el WebGL2 de mentira de `gfx/pruebas/simulado.ts`: mismas revisiones, con
 * `demo/armar.ts` de acá en lugar del suyo. Desde la raíz del repo:
 *   bun blood/entities/demo/simulado.ts                   con los modelos del juego
 *   bun blood/entities/demo/simulado.ts --sin-modelos     como si faltaran todos: salen las formas simples y los
 *                                                         únicos problemas son los avisos de archivo faltante
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { plugin } from 'bun'

const mine = new URL('./armar.ts', import.meta.url).pathname
const bare = process.argv.indexOf('--sin-modelos')
if (bare > 0) process.argv.splice(bare, 1)
const contents = bare > 0
  ? `export { build } from ${JSON.stringify(mine)}\nexport const assets = ${JSON.stringify(mkdtempSync(join(tmpdir(), 'amon-sin-modelos-')))}`
  : `export { assets, build } from ${JSON.stringify(mine)}`
void plugin({
  name: 'escena de entidades',
  setup(build) { build.onLoad({ filter: /gfx\/demo\/armar\.ts$/ }, () => ({ loader: 'ts', contents })) },
})
await import(new URL('../../gfx/pruebas/simulado.ts', import.meta.url).pathname)
