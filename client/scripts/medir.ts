/**
 * Mide el mundo corriendo en línea recta, y saca capturas. Con GPU de verdad (Chrome instalado).
 *
 *   bun client/scripts/medir.ts                       2 km en 4096 y en 8192, uno después del otro
 *   bun client/scripts/medir.ts --metros 300 --mapas 4096
 *   bun client/scripts/medir.ts --capturas /tmp/amon   playa, bosque, acantilado y vista alta a cuatro horas
 *
 * Usa `client/dist`: antes, `bun run build`. AMON_ASSETS apunta a otra carpeta de recursos al construir.
 */
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import type { Page } from 'playwright'
import { staticPath } from '../../server/src/http.ts'
import { capture } from './capturas.ts'
import type { FlyHandle } from '../src/render/world/fly.ts'

declare global { interface Window { __amon: FlyHandle } }

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? args[at + 1] ?? fallback : fallback
}
const metres = Number(option('metros', '2000'))
const seed = option('semilla', '7')
const quality = option('calidad', 'medium')
const maps = option('mapas', '4096,8192').split(',')
const shots = option('capturas', '')
const dist = join(import.meta.dir, '../dist')

const server = Bun.serve({
  port: 30_000 + Math.floor(Math.random() * 9_999),
  hostname: '127.0.0.1',
  async fetch(request) {
    const path = staticPath(dist, new URL(request.url).pathname)
    const file = path === null ? null : Bun.file(path)
    return file && await file.exists() ? new Response(file) : new Response('No existe', { status: 404 })
  },
})
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] })

async function open(map: string, extra: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error(`  [${m.type()}] ${m.text().slice(0, 1500)}`) })
  page.on('pageerror', (e) => { console.error(`  [página] ${e.message}`) })
  await page.goto(`http://127.0.0.1:${server.port}/?volar=1&semilla=${seed}&mapa=${map}&calidad=${quality}&${extra}`)
  await page.waitForFunction(() => window.__amon?.marks.playable, undefined, { timeout: 90_000 })
  return page
}

try {
  for (const map of maps) {
    if (shots) {
      mkdirSync(shots, { recursive: true })
      const page = await open(map, 'limpio=1')
      await capture(page, shots, map, option('solo', ''), option('horas', '0.30,0.50,0.76,0.0').split(',').map(Number))
      await page.close()
      continue
    }
    const page = await open(map, `correr=${metres}`)
    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '?'
    })
    await page.waitForFunction(() => window.__amon.run()?.done, undefined, { timeout: metres * 400 + 90_000, polling: 1000 })
    const { run, stats } = await page.evaluate(() => ({ run: window.__amon.run()!, stats: window.__amon.stats() }))
    const ms = (v: number | null): string => v === null ? '—' : `${Math.round(v)} ms`
    console.log(`\n${map} m · semilla ${seed} · ${quality} · 1920×1080 · ${gpu}`)
    console.log(`  carga: mundo global ${ms(stats.marks.world)} · isla visible ${ms(stats.marks.island)} · sector propio ${ms(stats.marks.sector)} · jugable ${ms(stats.marks.playable)}`)
    console.log(`  ${run.metres.toFixed(0)} m en ${run.seconds.toFixed(1)} s · ${run.fps.toFixed(1)} fps · peor cuadro ${run.worstMs.toFixed(1)} ms · p99 ${run.p99Ms.toFixed(1)} ms · más de 50 ms: ${run.over50}`)
    console.log(`  hilo principal, peor: ${run.frameMaxMs.toFixed(1)} ms · subida, peor: ${run.uploadMaxMs.toFixed(2)} ms · ground null: ${run.groundNull}`)
    console.log(`  al final: ${stats.calls} dibujos · ${(stats.triangles / 1e6).toFixed(2)} M triángulos · ${stats.sectorsReady} sectores · ${stats.cancelled} cancelados · ${stats.workers} Workers`)
    await page.close()
  }
} finally {
  await browser.close()
  await server.stop(true)
}
