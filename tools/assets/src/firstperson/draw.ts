/** Dibuja una lámina de cuadros con `page.ts`. */
import { join } from 'node:path'
import { chromium } from 'playwright'
import sharp, { type OverlayOptions } from 'sharp'
import type { Shot } from './page.ts'
import { ASSETS_DIR } from '../paths.ts'

export interface Cell { label: string; shot: Shot }

/** `folder`: de dónde salen los modelos, si no es `assets/`. */
export async function drawCells(cells: readonly Cell[], columns: number, out: string, folder = ASSETS_DIR): Promise<void> {
  const built = await Bun.build({ entrypoints: [join(import.meta.dir, 'page.ts')], target: 'browser' })
  const bundle = built.outputs[0]
  if (!built.success || !bundle) throw new AggregateError(built.logs, 'No se pudo armar la página')
  const script = await bundle.text()
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname)
      if (path === '/') return new Response('<!doctype html><script type="module" src="/page.js"></script>', { headers: { 'content-type': 'text/html' } })
      if (path === '/page.js') return new Response(script, { headers: { 'content-type': 'text/javascript' } })
      return new Response(Bun.file(join(folder, path)))
    },
  })
  const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] })
  const label = 18
  const [first] = cells
  if (!first) throw new Error('Nada para dibujar')
  const { width, height } = first.shot
  try {
    const page = await browser.newPage()
    page.on('pageerror', (error) => { console.error(error.message) })
    await page.goto(server.url.href)
    await page.waitForFunction(() => window.drawFirstPerson !== undefined, undefined, { timeout: 30_000 })
    const tiles: OverlayOptions[] = []
    for (const [i, cell] of cells.entries()) {
      const left = (i % columns) * (width + 4), top = Math.floor(i / columns) * (height + label)
      const url = await page.evaluate((what) => window.drawFirstPerson(what), cell.shot)
      const text = cell.label.replace(/[<&]/g, ' ')
      tiles.push({ input: Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'), left, top: top + label })
      tiles.push({ input: Buffer.from(`<svg width="${width}" height="${label}"><text x="4" y="13" font-size="12" font-family="sans-serif" fill="#fff">${text}</text></svg>`), left, top })
    }
    await sharp({ create: { width: columns * (width + 4), height: Math.ceil(cells.length / columns) * (height + label), channels: 3, background: '#20241c' } })
      .composite(tiles).jpeg({ quality: 86 }).toFile(out)
  } finally {
    await browser.close()
    await server.stop(true)
  }
}

