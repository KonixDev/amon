/** Corre en línea recta por el mundo a la velocidad del jugador (vuelo libre, sin servidor) y cuenta los cuadros. */
import { join } from 'node:path'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import { staticPath } from '../../../server/src/http.ts'
import type { FlyHandle, RunReport } from '../../../client/src/render/world/fly.ts'
import type { Quality, RenderStats } from '../../../client/src/render/api.ts'

declare global { interface Window { __amon: FlyHandle } }

export interface RunMeasure {
  size: number
  quality: Quality
  gpu: string
  run: RunReport
  /** Cuadros por segundo del 1 % más lento. */
  lowFps: number
  marks: RenderStats['marks']
  calls: number
  triangles: number
}

/** Sirve `client/dist` (o la carpeta de `AMON_CLIENT`) y abre un Chrome con GPU. */
export async function withClient<T>(use: (browser: Browser, origin: string) => Promise<T>): Promise<T> {
  const dist = process.env['AMON_CLIENT'] ?? join(import.meta.dir, '../../../client/dist')
  const server = Bun.serve({
    port: 30_000 + Math.floor(Math.random() * 9_999),
    hostname: '127.0.0.1',
    async fetch(request) {
      const path = staticPath(dist, new URL(request.url).pathname)
      const file = path === null ? null : Bun.file(path)
      return file && await file.exists() ? new Response(file) : new Response('No existe', { status: 404 })
    },
  })
  const args = ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio']
  if (process.platform === 'darwin') args.push('--use-angle=metal')
  const browser = await chromium.launch({ channel: 'chrome', args })
  try {
    return await use(browser, `http://127.0.0.1:${server.port}`)
  } finally {
    await browser.close()
    await server.stop(true)
  }
}

export async function openFly(browser: Browser, origin: string, query: Record<string, string>): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error(`  [${m.type()}] ${m.text().slice(0, 1500)}`) })
  page.on('pageerror', (e) => { console.error(`  [página] ${e.message}`) })
  await page.goto(`${origin}/?${new URLSearchParams({ volar: '1', ...query })}`)
  await page.waitForFunction(() => window.__amon?.marks?.playable, undefined, { timeout: 90_000 })
  return page
}

export async function measureRun(browser: Browser, origin: string, seed: number, size: number, quality: Quality, metres: number): Promise<RunMeasure> {
  const page = await openFly(browser, origin, { semilla: String(seed), mapa: String(size), calidad: quality, correr: String(metres) })
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '?'
  })
  await page.waitForFunction(() => window.__amon.run()?.done, undefined, { timeout: metres * 400 + 90_000, polling: 1000 })
  const { run, stats } = await page.evaluate(() => ({ run: window.__amon.run()!, stats: window.__amon.stats() }))
  await page.close()
  return { size, quality, gpu, run, lowFps: 1000 / run.p99Ms, marks: stats.marks, calls: stats.calls, triangles: stats.triangles }
}
