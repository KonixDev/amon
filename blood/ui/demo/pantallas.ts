/**
 * Captura las pantallas de verdad en Chrome: el cliente armado (`dist/client`) contra un servidor propio y, para lo que
 * cuesta provocar jugando, la demo. De paso comprueba que Opciones aplique en vivo, guarde y aguante un valor roto.
 *
 *   bun blood/ui/demo/pantallas.ts <carpeta> [juego|demo]
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import type { Page } from 'playwright'
import { TestServer, check, failures } from '../../../tools/e2e/src/lib.ts'

const folder = resolve(process.argv[2] ?? '/tmp/amon-pantallas')
const only = process.argv[3]
mkdirSync(folder, { recursive: true })
const SIZES = [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }]
const args = ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required']
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.jpg`), type: 'jpeg', quality: 88 })
const watch = (page: Page): void => {
  page.on('console', (m) => { if (m.type() === 'error') console.log(`  consola: ${m.text().slice(0, 300)}`) })
  page.on('pageerror', (e) => { console.log(`  página: ${e.message}`) })
}
/** Texto que no entra en su caja: cortado o salido de la pantalla. */
const cut = (page: Page): Promise<string[]> => page.evaluate(() => {
  const bad: string[] = []
  for (const e of document.querySelectorAll<HTMLElement>('#app button, #app span, #app b, #app h1, #app h2, #app p, #app dt, #app kbd, #app small')) {
    // El marco dorado sale un poco del botón principal: no es un corte.
    if (e.matches('[type=submit], .menu .main') || e.closest('.compass, .compass-team, .atlas-view, .recipes, .options-body, .preload')) continue
    const r = e.getBoundingClientRect()
    if (r.width === 0 || getComputedStyle(e).display === 'inline') continue
    if (e.scrollWidth > e.clientWidth + 1 || r.right > innerWidth + 1 || r.left < -1) bad.push(`${e.tagName}.${e.className} «${e.textContent.slice(0, 40)}»`)
  }
  return bad
})
const saved = (page: Page): Promise<string> => page.evaluate(() => localStorage.getItem('amon.options') ?? '')
const option = (page: Page, row: string, value: string): Promise<void> =>
  page.locator('.opt', { hasText: row }).locator('button', { hasText: new RegExp(`^${value}$`) }).click()

async function game(): Promise<void> {
  const server = new TestServer(7, 2048)
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args })
  try {
    await server.start({ env: { AMON_CLIENT: resolve(import.meta.dir, '../../dist/client') } })
    const url = `http://localhost:${server.port}/`
    for (const size of SIZES) {
      const page = await (await browser.newContext({ viewport: size })).newPage()
      await page.bringToFront()
      watch(page)
      const name = (what: string): string => `${what}-${size.width}`
      await page.goto(url)
      await page.waitForSelector('.entry')
      await page.waitForTimeout(700)
      await page.fill('input[name=name]', 'Ana')
      await shot(page, name('menu'))
      await page.locator('button', { hasText: 'Opciones' }).click()
      for (const tab of ['Gráficos', 'Controles', 'Sonido']) {
        await page.locator('.options .tabs button', { hasText: tab }).click()
        if (tab === 'Controles' && size.width === 1440) {
          const bind = page.locator('.bind').nth(7).locator('button')
          await bind.click()
          await page.keyboard.press('KeyG')
          check('tecla repetida avisa', await page.locator('.bind.repeated').count() === 2)
          await bind.click()
          await page.keyboard.press('Escape')
          check('Esc cancela la tecla y no cierra', await page.locator('.options').isVisible() && await page.locator('.waiting').count() === 0)
        }
        await page.waitForTimeout(150)
        await shot(page, name(`opciones-${tab.toLowerCase().replace('á', 'a')}`))
        const bad = await cut(page)
        check(`nada cortado en ${tab} a ${size.width}`, bad.length === 0, bad)
      }
      if (size.width === 1440) {
        await page.locator('.options .tabs button', { hasText: 'Controles' }).click()
        await page.locator('button', { hasText: 'Volver a las de fábrica' }).click()
        check('volver a las de fábrica', await page.locator('.bind.repeated').count() === 0)
      }
      await page.keyboard.press('Escape')
      await page.locator('button[type=submit]').click()
      await page.waitForSelector('.loading')
      await page.waitForTimeout(500)
      await shot(page, name('carga'))
      await page.waitForSelector('.pause', { timeout: 60_000 })
      await page.waitForTimeout(1500)
      await shot(page, name('listo'))
      check('al entrar no hay teclas ni menú, y el HUD se ve', await page.locator('.pause dl, .pause nav').count() === 0 && await page.locator('.hud').evaluate((e) => getComputedStyle(e).opacity) === '1')
      const outside = await cut(page)
      check(`nada cortado al entrar a ${size.width}`, outside.length === 0, outside)
      await page.mouse.click(size.width * 0.7, size.height * 0.5)
      const locked = await page.waitForFunction(() => document.pointerLockElement !== null, undefined, { timeout: 5000 }).then(() => true, () => false)
      check('un clic en el mundo entra a jugar', locked)
      await page.waitForTimeout(700)
      await shot(page, name('hud'))
      if (size.width !== 1440) continue
      await page.keyboard.press('Tab')
      await page.waitForTimeout(500)
      await shot(page, name('inventario-juego'))
      await page.keyboard.press('Tab')
      await page.waitForTimeout(400)
      await page.evaluate(() => { document.exitPointerLock() })
      await page.waitForSelector('.pause')
      await page.waitForTimeout(500)
      await shot(page, name('pausa'))
      // Con el teclado: flecha abajo y Enter abren Opciones.
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      check('la pausa se maneja con el teclado', await page.locator('.options').isVisible())
      await page.locator('.options .tabs button', { hasText: 'Gráficos' }).click()
      const stats = (): Promise<{ fps: number; triangles: number } | null> => page.evaluate(() => (window as unknown as { __amon: { stats: () => { fps: number; triangles: number } | null } }).__amon.stats())
      for (const quality of ['Baja', 'Media', 'Alta', 'Ultra']) {
        await option(page, 'Calidad general', quality)
        await page.waitForTimeout(2500)
        console.log(quality, JSON.stringify(await stats()))
        await shot(page, name(`en-vivo-${quality.toLowerCase()}`))
      }
      await option(page, 'Sombras', 'Baja')
      check('tocar uno suelto pasa a Personalizada', await page.locator('.preset button[aria-pressed=true]').innerText() === 'Personalizada')
      await option(page, 'Contador de cuadros', 'Sí')
      await page.locator('.opt', { hasText: 'Campo de visión' }).locator('input').fill('95')
      await page.waitForTimeout(900)
      await shot(page, name('en-vivo-fov'))
      const text = await saved(page)
      check('queda guardado', text.includes('preset=4 ') && text.includes('shadows=0 ') && text.includes('fov=95 ') && text.includes('show_fps=1 '), text)
      await page.keyboard.press('Escape')
      check('Esc vuelve a la pausa', await page.locator('.pause').isVisible())
      // Al revés: arrancar en Baja y subir con la partida andando.
      await page.goto(`${url}?calidad=low`)
      await page.waitForSelector('.entry')
      await page.locator('button[type=submit]').click()
      await page.waitForSelector('.pause.ready', { timeout: 60_000 })
      await page.keyboard.press('Escape')
      check('Esc sin haber jugado abre el menú', await page.locator('.pause nav').isVisible())
      await page.locator('.pause button', { hasText: 'Opciones' }).click()
      await page.waitForTimeout(1500)
      await shot(page, name('arranca-baja'))
      await option(page, 'Calidad general', 'Alta')
      await page.waitForTimeout(3000)
      await shot(page, name('arranca-baja-sube-alta'))
      // Roto a mano: arranca igual, con lo que se entienda.
      await page.evaluate(() => { localStorage.setItem('amon.options', 'preset=99 shadows=NaN fov=9e999 grass=-4 = x key.jump=<b> water=2 resolution=') })
      await page.goto(`${url}?calidad=low`)
      await page.waitForSelector('.entry')
      await page.locator('button', { hasText: 'Opciones' }).click()
      check('?calidad= le gana a lo guardado', await page.locator('.preset button[aria-pressed=true]').innerText() === 'Baja')
      await page.goto(url)
      await page.waitForSelector('.entry')
      await page.locator('button', { hasText: 'Opciones' }).click()
      const pressed = await page.locator('.opt', { hasText: 'Agua' }).locator('button[aria-pressed=true]').innerText()
      check('un valor roto no frena el programa', pressed === 'Alta', pressed)
    }
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage()
    watch(phone)
    await phone.goto(url)
    await phone.waitForSelector('.entry')
    await phone.waitForTimeout(700)
    await shot(phone, 'menu-390')
    const bad = await cut(phone)
    check('nada cortado en el menú a 390', bad.length === 0, bad)
    await phone.locator('button', { hasText: 'Opciones' }).click()
    await phone.waitForTimeout(200)
    await shot(phone, 'opciones-390')
  } finally {
    await browser.close()
    await server.dispose()
  }
}

/** Con una captura del juego de fondo: lo que importa es cómo se lee encima del mundo. */
async function demo(): Promise<void> {
  const { buildDemo, serveDemo } = await import('./armar.ts')
  await buildDemo()
  const server = serveDemo()
  const behind = `data:image/png;base64,${readFileSync(process.env['AMON_FONDO'] ?? join(folder, 'fondo.png')).toString('base64')}`
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args })
  try {
    for (const size of SIZES) for (const view of ['hud', 'hud-aim', 'hud-build', 'hud-hammer', 'chat', 'workspace', 'storage-furnace', 'storage-cupboard', 'crafting', 'hammer', 'plan', 'code', 'death', 'death-beds', 'ready-desktop', 'pause-desktop', 'host', 'entry-password']) {
      const page = await browser.newPage({ viewport: size, reducedMotion: 'reduce' })
      watch(page)
      await page.goto(`http://localhost:${server.port}/?vista=${view}`)
      await page.waitForSelector('body[data-ready]', { timeout: 10_000, state: 'attached' })
      await page.addStyleTag({ content: `:root{background:url(${behind}) center/cover fixed}` })
      await page.waitForTimeout(150)
      await page.screenshot({ path: join(folder, `demo-${view}-${size.width}.jpg`), type: 'jpeg', quality: 88, animations: 'disabled' })
      const bad = await cut(page)
      check(`nada cortado en ${view} a ${size.width}`, bad.length === 0, bad)
      await page.close()
    }
  } finally {
    await browser.close()
    void server.stop(true)
  }
}

if (only !== 'demo') await game()
if (only !== 'juego') await demo()
process.exit(failures() === 0 ? 0 : 1)
