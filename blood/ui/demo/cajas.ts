/**
 * Capturas de lo que se mueve al forzar una caja, abrirla y ordenar el inventario, cada una detenida en su instante, a 1440 y
 * 900 px de ancho. `nieve` y `noche` son capturas del juego para poner atrás de la mira; sin ellas, un color parejo.
 *
 *   bun blood/ui/demo/cajas.ts <carpeta> [nieve.png noche.png]
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import type { Page } from 'playwright'
import { buildDemo, serveDemo } from './armar.ts'
import { NOW } from './estados.ts'
import type { NewDemo } from './nueva.ts'

declare global { interface Window { demo: NewDemo } }

const folder = resolve(process.argv[2] ?? '/tmp/amon-cajas')
const backs = { nieve: process.argv[3] ?? '#e9eef0', noche: process.argv[4] ?? '#07090b' } as const
mkdirSync(folder, { recursive: true })
await buildDemo()
const server = serveDemo()
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch())

/** Todas las animaciones a los `ms` de haber arrancado. Esconder y mostrar las arranca de nuevo: las terminadas ya no están. */
const stop = (page: Page, ms: number): Promise<void> => page.evaluate((at) => {
  const root = document.getElementById('app')!
  root.style.display = 'none'
  void root.offsetWidth
  root.style.display = ''
  for (const a of document.getAnimations()) {
    a.pause()
    a.currentTime = at
  }
}, ms)
const open = async (page: Page, view: string, back?: string): Promise<void> => {
  await page.goto(`${server.url.href}?vista=${view}`)
  await page.waitForSelector('body[data-ready]', { timeout: 10_000, state: 'attached' })
  if (!back) return
  const image = back.startsWith('#') ? back : `url(data:image/png;base64,${readFileSync(back).toString('base64')}) 50% / cover`
  await page.evaluate((css) => { document.documentElement.style.background = css }, image)
}
const slot = (side: 'slot' | 'box', index: number): string => `.workspace [data-${side}="${index}"]`
const center = async (page: Page, selector: string): Promise<[number, number]> => {
  const b = await page.locator(selector).boundingBox()
  if (!b) throw new Error(`no está ${selector}`)
  return [b.x + b.width / 2, b.y + b.height / 2]
}
/** Agarra una casilla y la lleva a otra, sin soltar. */
const drag = async (page: Page, from: string, to: string, button: 'left' | 'right' = 'left'): Promise<void> => {
  await page.mouse.move(...await center(page, from))
  await page.mouse.down({ button })
  const [x, y] = await center(page, to)
  await page.mouse.move(x + 6, y + 4, { steps: 3 })
}

try {
  for (const size of [{ width: 1440, height: 900 }, { width: 900, height: 700 }]) {
    const page = await browser.newPage({ viewport: size })
    page.on('pageerror', (e) => { console.log(e.message) })
    page.on('console', (m) => { if (m.type() === 'error') console.log(m.text()) })
    const shot = (name: string): Promise<Buffer> => page.screenshot({ path: join(folder, `${name}-${size.width}.png`) })
    for (const [name, back] of Object.entries(backs)) {
      for (const ms of [0, 60, 600, 1150]) {
        await open(page, ms === 0 ? 'caja-mirar' : 'caja-forzar', back)
        await stop(page, ms)
        await shot(`forzar-${name}-${ms}`)
      }
      for (const [end, at] of [['lleno', 1200], ['cortado', 500]] as const) {
        await open(page, 'caja-forzar', back)
        // El anillo arrancó en el primer cuadro de la demo, mil milisegundos antes de `NOW`.
        await stop(page, at)
        await page.evaluate((now) => { window.demo.put(0, 255, 0, 0, now) }, NOW - 1000 + at)
        await page.evaluate((ms) => { for (const a of document.getAnimations()) if (a instanceof CSSAnimation && a.animationName.startsWith('ring-')) { a.pause(); a.currentTime = ms } }, end === 'lleno' ? 84 : 45)
        await shot(`forzar-${name}-${end}`)
      }
    }
    for (const ms of [0, 60, 120, 250, 500]) {
      await open(page, 'caja-botin')
      await stop(page, ms)
      await shot(`botin-${ms}`)
    }
    await open(page, 'caja-vacia')
    await shot('vacia')
    await open(page, 'caja-propia')
    await page.evaluate(() => {
      window.demo.put(0, 6, 9, 740)
      window.demo.put(0, 12, 27, 24)
      window.demo.put(0, 0, 53, 1)
      window.demo.put(1, 4, 29, 2)
    })
    await stop(page, 80)
    await shot('late')
    await open(page, 'caja-propia')
    await drag(page, slot('slot', 6), slot('box', 9))
    await page.waitForTimeout(200)
    await shot('arrastra')
    await page.mouse.up()
    await stop(page, 75)
    await page.evaluate(() => { for (const a of document.getAnimations()) if (a instanceof CSSAnimation && !a.animationName.endsWith('-even')) a.finish() })
    await shot('suelta')
    await open(page, 'caja-propia')
    await drag(page, slot('slot', 6), slot('box', 9), 'right')
    await page.waitForTimeout(200)
    await shot('parte')
    // Con un botón apretado, apretar el otro no avisa.
    await page.mouse.up({ button: 'right' })
    await open(page, 'caja-botin')
    await drag(page, slot('slot', 6), slot('box', 7))
    await page.mouse.up()
    // El panel ya entró: solo la sacudida.
    await stop(page, 50)
    await page.evaluate(() => { for (const a of document.getAnimations()) if (a instanceof CSSAnimation && !a.animationName.endsWith('-even')) a.finish() })
    await shot('no-va')
    await open(page, 'caja-mirar')
    await page.evaluate(() => {
      window.demo.put(0, 4, 8, 6)
      window.demo.put(0, 5, 53, 1)
    })
    await stop(page, 80)
    await shot('barra')
    await page.close()
  }
} finally {
  await browser.close()
  void server.stop(true)
}
console.log(folder)
