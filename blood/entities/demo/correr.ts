/**
 * Compila la escena, la sirve en un puerto libre y saca capturas en Chrome: una general y, con `--armas`, una por
 * objeto en la mano (en la cadera y apuntando; `--desde=48` saltea los anteriores). Con `--guardias`, los tres rangos de
 * cerca, a 30 y a 60 m, cada arma en las posturas difíciles, y cuánto cuestan doce guardias contra doce jugadores.
 * Desde la raíz del repo:
 *   bun blood/entities/demo/correr.ts [carpeta] [--armas] [--guardias]     en /tmp/amon-c1172/entidades
 *   bun blood/entities/demo/correr.ts [carpeta] --armas 60,65            solo esos `ItemId`
 *   bun blood/entities/demo/correr.ts --servir                la deja abierta para mirarla a mano
 * La página es la de la demo de `gfx`.
 */
import { cpSync, mkdirSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { assets, build } from './armar.ts'

const page0 = new URL('../../gfx/demo/', import.meta.url).pathname
const output = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? '/tmp/amon-c1172/entidades'

const folder = build()
cpSync(join(page0, 'index.html'), join(folder, 'index.html'))
const bundle = await Bun.build({ entrypoints: [join(page0, 'pagina.ts')], outdir: folder, target: 'browser' })
if (!bundle.success) throw new Error(bundle.logs.join('\n'))
const server = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  async fetch(request) {
    const path = normalize(decodeURIComponent(new URL(request.url).pathname)).replace(/^(?:\.\.\/)+/, '')
    for (const base of [folder, assets]) {
      const file = Bun.file(join(base, path === '/' ? '/index.html' : path))
      if (await file.exists()) return new Response(file, { headers: { 'cache-control': 'no-store' } })
    }
    return new Response('no está', { status: 404 })
  },
})
console.log(`escena en ${server.url}`)

interface Shown { gfx?: { failed?: string; ready?: boolean; frames?: number }; pin?: (item: number, aim: number) => void; look?: (which: number) => void }

if (!process.argv.includes('--servir')) {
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
  // La página no muestra el módulo: se lo agarra al crearlo, para poder elegir qué hay en la mano.
  await page.addInitScript(() => {
    const real = WebAssembly.instantiate.bind(WebAssembly) as (m: WebAssembly.Module, i?: WebAssembly.Imports) => Promise<WebAssembly.Instance>
    Object.assign(WebAssembly, {
      instantiate: async (module: WebAssembly.Module, imports?: WebAssembly.Imports) => {
        const { exports } = await real(module, imports)
        const init = exports['demo_init'] as (...a: number[]) => bigint
        const pin = exports['demo_pin'] as (h: bigint, item: number, aim: number) => void
        const look = exports['demo_look'] as (h: bigint, which: number) => void
        return { exports: { ...exports, demo_init: (...a: number[]) => {
          const h = init(...a)
          Object.assign(window, { pin: (item: number, aim: number) => { pin(h, item, aim) }, look: (which: number) => { look(h, which) } })
          return h
        } } }
      },
    })
  })
  await page.goto(server.url.href)
  const ready = await page.waitForFunction(() => {
    const { gfx } = window as unknown as Shown
    return gfx !== undefined && (gfx.failed !== undefined || (gfx.ready === true && (gfx.frames ?? 0) > 120))
  }, null, { timeout: 90_000 }).then(() => true, () => false)
  if (!ready) {
    problems++
    console.log('✗ no terminó de cargar en 90 s')
  }
  console.log(JSON.stringify(await page.evaluate(() => (window as unknown as Shown).gfx)))
  mkdirSync(output, { recursive: true })
  await page.screenshot({ path: join(output, 'escena.png') })
  await page.evaluate(() => { (window as unknown as Shown).pin?.(254, 0) })
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(output, 'sala.png') })
  if (process.argv.includes('--armas')) {
    const from = Number(process.argv.find((a) => a.startsWith('--desde='))?.slice(8) ?? 1)
    const wanted = process.argv[process.argv.indexOf('--armas') + 1]?.split(',').map(Number).filter(Boolean) ?? []
    for (let item = from; item <= 75; item++) {
      if (wanted.length > 0 ? !wanted.includes(item) : item > 53 && item < 60) continue
      // Lo que no tiene modelo propio se ve igual: alcanza con uno.
      if ((item >= 10 && item <= 13) || item === 6 || item === 7 || item === 26 || item === 27 || (item >= 30 && item <= 34)) continue
      for (const aim of [0, 1]) {
        await page.evaluate(([i, a]) => { (window as unknown as Shown).pin?.(i!, a!) }, [item, aim])
        await page.waitForTimeout(700)
        await page.screenshot({ path: join(output, `mano-${String(item).padStart(2, '0')}${aim ? '-apuntando' : ''}.png`) })
      }
    }
  }
  if (process.argv.includes('--guardias')) {
    const views = ['vigia', 'soldado', 'pesado', 'a-30-m', 'a-60-m', 'armas', 'armas-de-costado', 'doce-jugadores', 'doce-guardias']
    for (const [i, name] of views.entries()) {
      await page.evaluate((which) => { (window as unknown as Shown).look?.(which) }, i + 1)
      await page.waitForTimeout(i < 3 ? 6000 : 3500)
      // Tres momentos: la mano que recarga y las piernas que corren no paran quietas.
      for (const moment of [1, 2, 3]) {
        await page.screenshot({ path: join(output, `guardias-${name}-${moment}.png`) })
        await page.waitForTimeout(350)
      }
      console.log(name, JSON.stringify(await page.evaluate(() => (window as unknown as Shown).gfx)))
    }
  }
  console.log(`capturas en ${output} · ${problems} problemas`)
  await browser.close()
  await server.stop(true)
  process.exit(problems === 0 ? 0 : 1)
}
