/** `bun src/pieces-sheet.ts <carpeta> [nivel...]`: dibuja en Chromium la lámina y la casita de cada nivel. */
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import type { Shot } from './pieces-page.ts'
import { TIERS } from './pieces.ts'

const [folder = 'laminas', ...asked] = process.argv.slice(2)
const out = ensureDir(resolve(folder))
const views = (process.env.VISTAS ?? 'outside,behind,front,back,near,door,doorInside,inside,stairs,upstairs,terrace').split(',')
const lods = (process.env.LODS ?? '0').split(',').map(Number)

const built = await Bun.build({ entrypoints: [join(import.meta.dir, 'pieces-page.ts')], target: 'browser' })
const bundle = built.outputs[0]
if (!built.success || !bundle) throw new AggregateError(built.logs, 'No se pudo armar la página de las piezas')
const script = await bundle.text()
const server = Bun.serve({
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname
    if (path === '/') return new Response('<!doctype html><script type="module" src="/page.js"></script>', { headers: { 'content-type': 'text/html' } })
    if (path === '/page.js') return new Response(script, { headers: { 'content-type': 'text/javascript' } })
    return new Response(Bun.file(join(ASSETS_DIR, path)))
  },
})
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] })
try {
  const page = await browser.newPage()
  page.on('pageerror', (error) => { console.error(error.message) })
  page.on('console', (message) => { if (message.type() === 'error') console.error(message.text()) })
  await page.goto(server.url.href)
  await page.waitForFunction(() => window.drawPieces !== undefined, undefined, { timeout: 30_000 })
  for (const tier of asked.length > 0 ? asked : TIERS) for (const view of views) for (const lod of lods) {
    const shot: Shot = { tier, view, lod }
    const url = await page.evaluate((what) => window.drawPieces(what), shot)
    await Bun.write(join(out, `${tier}_${view}${lod ? `_lod${lod}` : ''}.jpg`), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
  }
} finally {
  await browser.close()
  await server.stop(true)
}
console.log(out)
