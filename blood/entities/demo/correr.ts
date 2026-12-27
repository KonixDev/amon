/**
 * Compila la escena, la sirve en un puerto libre y saca capturas en Chrome: una general y, con `--armas`, una por
 * objeto en la mano (en la cadera y apuntando; `--desde=48` saltea los anteriores). Con `--guardias`, los tres rangos de
 * cerca, a 30 y a 60 m, cada arma en las posturas difíciles, cuánto cuestan doce guardias contra doce jugadores, y las ocho
 * personas sin ropa y vestidas (`--vistas personas,soldado` elige).
 * Desde la raíz del repo:
 *   bun blood/entities/demo/correr.ts [carpeta] [--armas] [--guardias]     en /tmp/amon-c1172/entidades
 *   bun blood/entities/demo/correr.ts [carpeta] --armas 60,65            solo esos `ItemId`
 *   bun blood/entities/demo/correr.ts [carpeta] --golpes 2,33            el golpe de esas herramientas, cuadro por cuadro
 *   bun blood/entities/demo/correr.ts [carpeta] --recargas 5,52          recargar y tirar con esas armas, cuadro por cuadro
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

interface Shown { gfx?: { failed?: string; ready?: boolean; frames?: number }; pin?: (item: number, aim: number) => void; look?: (which: number) => void; freeze?: (item: number, ms: number, end: number) => void; replay?: (item: number, ms: number, kind: number, aim: number) => void }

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
        const pose = exports['demo_pose'] as (h: bigint, item: number, ...n: number[]) => void
        const freeze = exports['demo_freeze'] as (h: bigint, item: number, ms: number, end: number) => void
        const replay = exports['demo_replay'] as (h: bigint, item: number, ms: number, kind: number, aim: number) => void
        return { exports: { ...exports, demo_init: (...a: number[]) => {
          const h = init(...a)
          Object.assign(window, { pin: (item: number, aim: number) => { pin(h, item, aim) }, look: (which: number) => { look(h, which) }, freeze: (item: number, ms: number, end: number) => { freeze(h, item, ms, end) }, pose: (item: number, ...n: number[]) => { pose(h, item, ...n) }, replay: (item: number, ms: number, kind: number, aim: number) => { replay(h, item, ms, kind, aim) } })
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
    const views = ['vigia', 'soldado', 'pesado', 'a-30-m', 'a-60-m', 'armas', 'armas-de-costado', 'doce-jugadores', 'doce-guardias', 'personas', 'personas-vestidas']
    // `--vistas personas,soldado`: solo esas.
    const some = process.argv.includes('--vistas') ? process.argv[process.argv.indexOf('--vistas') + 1]?.split(',') : undefined
    for (const [i, name] of views.entries()) {
      if (some && !some.includes(name)) continue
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
  if (process.argv.includes('--golpes')) {
    // Contacto y cadencia de `amon.game.swing_of`; `ends`: 0 sigue de largo, 1 clavado, 2 rebota, 11 el revés del machete.
    const tools: Record<number, [string, number, number, number[]]> = {
      1: ['piedra', 240, 900, [2]], 2: ['hacha', 290, 800, [0, 1]], 14: ['martillo', 230, 600, [2]], 15: ['pico', 370, 900, [2]],
      16: ['hacha-metal', 280, 800, [1]], 17: ['pico-metal', 370, 900, [2]], 18: ['antorcha', 250, 900, [2]], 19: ['lanza', 280, 1000, [0]],
      20: ['machete', 180, 700, [1, 10]],
    }
    const chosen = process.argv[process.argv.indexOf('--golpes') + 1]?.split(',').map(Number).filter(Boolean) ?? []
    for (const [id, tool] of Object.entries(tools)) {
      if (chosen.length > 0 && !chosen.includes(Number(id))) continue
      const [name, contact, total, ends] = tool
      for (const end of ends) {
        const times = [0, contact * 0.3, contact * 0.62, contact * 0.8, contact * 0.92, contact, contact + 35, contact + 85, contact + 150, contact + 230, contact + 320, total - 30]
        const files: string[] = []
        for (const [k, ms] of times.entries()) {
          await page.evaluate(([i, t, e]) => { (window as unknown as Shown).freeze?.(i!, t!, e!) }, [Number(id), ms, end])
          await page.waitForTimeout(k === 0 ? 600 : 90)
          const path = join(output, `golpe-${name}-${end}-${String(k).padStart(2, '0')}.png`)
          await page.screenshot({ path })
          files.push(path)
        }
        Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-i', join(output, `golpe-${name}-${end}-%02d.png`), '-vf', 'scale=480:-1,tile=4x3:padding=4', '-frames:v', '1', join(output, `tira-${name}-${end}.png`)])
        for (const file of files) await Bun.file(file).delete()
      }
    }
  }
  if (process.argv.includes('--recargas')) {
    // `reload_ms` de `amon.game.weapon_of`. Clase 0 = con balas adentro, 1 = vacía, 2 = un tiro.
    const guns: Record<number, [string, number]> = { 5: ['pistola', 2000], 21: ['ballesta', 2600], 22: ['cano', 2000], 23: ['escopeta', 2800], 24: ['subfusil', 2400], 25: ['cerrojo', 3200], 52: ['fusil', 3000] }
    const chosen = process.argv[process.argv.indexOf('--recargas') + 1]?.split(',').map(Number).filter(Boolean) ?? []
    const kinds = process.argv.find((a) => a.startsWith('--clases='))?.slice(9).split(',').map(Number) ?? [0, 1, 2]
    const box = { x: 320, y: 180, width: 960, height: 540 }
    for (const [id, [name, reload]] of Object.entries(guns)) {
      if (chosen.length > 0 && !chosen.includes(Number(id))) continue
      for (const kind of kinds) {
        const shot = kind === 2
        const times = shot ? (Number(id) === 25 ? [0, 20, 60, 200, 350, 450, 560, 640, 760, 850, 1000, 1200] : [0, 10, 20, 35, 50, 70, 90, 115, 140, 180, 230, 300])
          : Array.from({ length: 16 }, (_, k) => Math.round(reload * (k * 0.0645 + 0.02)))
        await page.evaluate(([i, k]) => { (window as unknown as Shown).replay?.(i!, 0, k!, 0) }, [Number(id), kind])
        await page.waitForTimeout(500)
        for (const [k, ms] of times.entries()) {
          await page.evaluate(([i, t, c]) => { (window as unknown as Shown).replay?.(i!, t!, c!, 0) }, [Number(id), ms, kind])
          await page.waitForTimeout(60)
          await page.screenshot({ path: join(output, `accion-${String(k).padStart(2, '0')}.png`), clip: box })
        }
        Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-i', join(output, 'accion-%02d.png'), '-vf', `scale=480:-1,tile=4x${times.length / 4}:padding=4`, '-frames:v', '1', join(output, `recarga-${name}-${kind}.png`)])
        for (const k of times.keys()) await Bun.file(join(output, `accion-${String(k).padStart(2, '0')}.png`)).delete()
      }
    }
  }
  console.log(`capturas en ${output} · ${problems} problemas`)
  await browser.close()
  await server.stop(true)
  process.exit(problems === 0 ? 0 : 1)
}
