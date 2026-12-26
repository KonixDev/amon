/**
 * Compila la demo, la sirve en un puerto libre, espera a que cargue y saca una captura, con todo lo que diga la
 * consola. Desde la raíz del repo:
 *   bun blood/gfx/demo/correr.ts [salida.png]     captura en /tmp/amon-c1172/gfx.png
 *   bun blood/gfx/demo/correr.ts --servir         la deja abierta para mirarla a mano
 */
import { cpSync, mkdirSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { assets, build } from './armar.ts'

const here = new URL('.', import.meta.url).pathname
const serveOnly = process.argv.includes('--servir')
const output = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? '/tmp/amon-c1172/gfx.png'

const folder = build()
cpSync(join(here, 'index.html'), join(folder, 'index.html'))
const bundle = await Bun.build({ entrypoints: [join(here, 'pagina.ts')], outdir: folder, target: 'browser' })
if (!bundle.success) throw new Error(bundle.logs.join('\n'))

const server = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  async fetch(request) {
    const path = normalize(decodeURIComponent(new URL(request.url).pathname)).replace(/^(?:\.\.\/)+/, '')
    const name = path === '/' ? '/index.html' : path
    for (const base of [folder, assets]) {
      const file = Bun.file(join(base, name))
      if (await file.exists()) return new Response(file, { headers: { 'cache-control': 'no-store' } })
    }
    return new Response('no está', { status: 404 })
  },
})
console.log(`demo en ${server.url}`)

if (!serveOnly) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch())
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  let problems = 0
  page.on('console', (message) => {
    const bad = message.type() === 'error' || message.type() === 'warning'
    if (bad) problems++
    console.log(`${bad ? '✗' : ' '} [${message.type()}] ${message.text()}`)
  })
  page.on('pageerror', (error) => {
    problems++
    console.log(`✗ [error] ${error.stack ?? error.message}`)
  })
  await page.goto(server.url.href)
  const ready = await page.waitForFunction(() => {
    const { gfx } = window as unknown as { gfx?: { failed?: string; ready?: boolean; frames?: number } }
    return gfx !== undefined && (gfx.failed !== undefined || (gfx.ready === true && (gfx.frames ?? 0) > 120))
  }, null, { timeout: 60_000 }).then(() => true, () => false)
  if (!ready) {
    problems++
    console.log('✗ no terminó de cargar en 60 s')
  }
  console.log(JSON.stringify(await page.evaluate(() => (window as unknown as { gfx?: unknown }).gfx)))
  mkdirSync(dirname(output), { recursive: true })
  await page.screenshot({ path: output })
  console.log(`captura: ${output} · ${problems} problemas`)
  await browser.close()
  await server.stop(true)
  process.exit(problems === 0 ? 0 : 1)
}
