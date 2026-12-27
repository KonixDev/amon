/**
 * Capturas del HUD de las salas cerradas, solo en Blood (en TypeScript no existen), a 1440 y 390 px.
 *
 *   bun blood/ui/demo/salas.ts <carpeta>
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { buildDemo, serveDemo } from './armar.ts'
import { NOW } from './estados.ts'
import { ROOM_VIEWS } from './salas-estados.ts'

const folder = resolve(process.argv[2] ?? '/tmp/amon-salas')
mkdirSync(folder, { recursive: true })
await buildDemo()
const server = serveDemo()
const browser = await chromium.launch()
try {
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport: size, reducedMotion: 'reduce' })
    page.on('pageerror', (e) => { console.log(e.message) })
    for (const name of Object.keys(ROOM_VIEWS)) {
      await page.goto(`${server.url.href}?vista=${name}`)
      await page.waitForSelector('body[data-ready]', { timeout: 10_000, state: 'attached' })
      await page.screenshot({ path: join(folder, `${name}-${size.width}.png`), animations: 'disabled' })
      // Nada se sale de la pantalla ni se pisa con otra cosa del HUD.
      const clash = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll<HTMLElement>('.clocks, .radiation, .vitals, .belt, .use, .notice, .compass, .claim, .gathered')]
          .map((e) => ({ name: e.className, box: e.getBoundingClientRect() })).filter(({ box }) => box.width > 0 && box.height > 0)
        const out = boxes.filter(({ box }) => box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1).map(({ name: n }) => `${n} se sale`)
        for (const [i, a] of boxes.entries()) {
          for (const b of boxes.slice(i + 1)) {
            if (Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 1 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 1) out.push(`${a.name} pisa ${b.name}`)
          }
        }
        return out
      })
      console.log(`${name} ${size.width}: ${clash.join(', ') || 'bien'}`)
    }
    await page.close()
  }
} finally {
  await browser.close()
  server.stop(true)
}
console.log(`reloj ${NOW}: ${folder}`)
