/** Arma la página de prueba en `blood/dist/demo/`. `bun blood/ui/demo/armar.ts [--servir]` */
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { wasm } from '../../scripts/build.ts'
import { withoutGame } from './reemplazos.ts'

const BLOOD = join(import.meta.dir, '../..')
export const OUT = join(BLOOD, 'dist/demo')

export async function buildDemo(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  cpSync(join(BLOOD, '../assets/icons'), join(OUT, 'icons'), { recursive: true })
  for (const folder of ['ui', 'fonts']) cpSync(join(BLOOD, '../assets', folder), join(OUT, folder), { recursive: true })
  cpSync(join(BLOOD, 'web/pagina'), OUT, { recursive: true })
  await wasm('amon.ui.demo.main', join(OUT, 'demo.wasm'), false)
  const built = await Bun.build({ entrypoints: [join(import.meta.dir, 'pagina.ts')], outdir: OUT, target: 'browser', format: 'esm', naming: 'main.js', plugins: [withoutGame] })
  if (!built.success) throw new AggregateError(built.logs, 'no se pudo empaquetar la demo')
}

export function serveDemo() {
  return Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url)
      const file = Bun.file(join(OUT, pathname === '/' ? 'index.html' : pathname))
      return await file.exists() ? new Response(file) : new Response('', { status: 404 })
    },
  })
}

if (import.meta.main) {
  await buildDemo()
  if (process.argv.includes('--servir')) console.log(`http://localhost:${serveDemo().port}/`)
}
