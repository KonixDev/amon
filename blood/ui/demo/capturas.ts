/**
 * Captura cada vista a 1440 y 390 px, la de Blood y la del cliente actual una al lado de la otra, y dice cuántos píxeles
 * cambian. Deja todo en `/tmp/amon-c1172/ui/`: `<vista>-<ancho>.png` (izquierda Blood, derecha actual).
 *
 *   bun blood/ui/demo/capturas.ts [vista…]
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import type { Browser } from 'playwright'
import { buildDemo, serveDemo } from './armar.ts'
import { VIEWS } from './estados.ts'

const SHOTS = '/tmp/amon-c1172/ui'
const SIZES = [{ width: 1440, height: 900 }, { width: 390, height: 844 }]

async function shoot(browser: Browser, url: string, size: { width: number; height: number }): Promise<Buffer> {
  const page = await browser.newPage({ viewport: size, reducedMotion: 'reduce' })
  try {
    page.on('console', (m) => { if (m.type() === 'error') console.log(`  ${url}: ${m.text()}`) })
    page.on('pageerror', (e) => { console.log(`  ${url}: ${e.message}`) })
    await page.goto(url)
    await page.waitForSelector('body[data-ready]', { timeout: 10_000, state: 'attached' })
    if (await page.getAttribute('body', 'data-ready') !== 'yes') throw new Error(`no se pudo mostrar ${url}`)
    // Las animaciones van al final, y el cursor del campo con foco titila.
    return await page.screenshot({ animations: 'disabled', caret: 'hide' })
  } finally {
    await page.close()
  }
}

/** Una al lado de la otra; devuelve la fracción de píxeles que cambian de verdad (más de 8 de 255 en algún color). */
async function compare(browser: Browser, left: Buffer, right: Buffer, size: { width: number; height: number }, path: string): Promise<number> {
  const page = await browser.newPage({ viewport: { width: size.width * 2 + 8, height: size.height } })
  try {
    await page.setContent('<body style="margin:0;background:#f0f"><canvas></canvas></body>')
    const changed = await page.evaluate(async ({ images, width, height }) => {
      const canvas = document.querySelector('canvas')!
      canvas.width = width * 2 + 8
      canvas.height = height
      canvas.style.display = 'block'
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      const pixels: Uint8ClampedArray[] = []
      for (const [i, data] of images.entries()) {
        const image = new Image()
        image.src = `data:image/png;base64,${data}`
        await image.decode()
        ctx.drawImage(image, i * (width + 8), 0)
        pixels.push(ctx.getImageData(i * (width + 8), 0, width, height).data)
      }
      const [a, b] = pixels as [Uint8ClampedArray, Uint8ClampedArray]
      let count = 0
      for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].some((c) => Math.abs(a[i + c]! - b[i + c]!) > 8)) count++
      return count / (width * height)
    }, { images: [left, right].map((shot) => shot.toString('base64')), ...size })
    await page.screenshot({ path })
    return changed
  } finally {
    await page.close()
  }
}

const wanted = process.argv.slice(2)
const names = Object.keys(VIEWS).filter((name) => wanted.length === 0 || wanted.includes(name))
await buildDemo()
rmSync(SHOTS, { recursive: true, force: true })
mkdirSync(SHOTS, { recursive: true })
const server = serveDemo()
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch())
let different = 0
try {
  const pending = names.flatMap((name) => SIZES.map((size) => ({ name, size })))
  // Cuatro a la vez: cada una usa sus propias páginas.
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let job = pending.shift(); job; job = pending.shift()) {
      const { name, size } = job
      const url = `http://localhost:${server.port}/?vista=${name}`
      const [now, before] = await Promise.all([shoot(browser, url, size), shoot(browser, `${url}&actual=1`, size)])
      const changed = await compare(browser, now, before, size, join(SHOTS, `${name}-${size.width}.png`))
      if (changed > 0) different++
      console.log(`${changed === 0 ? 'igual   ' : 'DISTINTA'} ${name} ${size.width}${changed === 0 ? '' : ` (${(changed * 100).toFixed(3)} % de los píxeles)`}`)
    }
  }))
} finally {
  await browser.close()
  void server.stop(true)
}
console.log(`${names.length * SIZES.length} capturas en ${SHOTS}, ${different} distintas`)
