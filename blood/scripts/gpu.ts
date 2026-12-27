/**
 * Cuánto tarda un cuadro sin el tope de la pantalla y, con `--partes`, cuánto se ahorra al apagar cada efecto. Los relojes
 * de la placa no sirven en una Mac: las pasadas se superponen. Carga la página una sola vez. Con la máquina tranquila:
 *
 *   bun blood/scripts/gpu.ts [--calidad high] [--vistas camino,bosque] [--pantallas 1920x1080x1,1512x860x2] [--partes] [--cliente carpeta] [--semilla 7] [--mapa 4096]
 *
 * También hay una vista por bioma: `--vistas templado,arido,tundra,nieve`.
 * El tamaño que importa es el del canvas (`→`): lo elige el juego.
 */
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { staticPath } from '../../server/src/http.ts'
import { createWorld } from '../mundo/index.ts'
import { biomeViews, isBiome, road, sizeOf } from './lugares.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args[at + 1] ?? fallback
}
const dist = resolve(option('cliente', join(import.meta.dir, '../dist/client')))
// Lo mira `tools/mundo.ts` para saber que el mundo es el de Blood.
process.env['AMON_CLIENT'] = dist
const { findViews } = await import('../../tools/medir/src/capturas.ts')
const seed = Number(option('semilla', '7'))
const size = sizeOf(option('mapa', '4096'))
const world = createWorld({ seed, size })
const wanted = option('vistas', 'camino,bosque,pradera').split(',')
const views = [...[road(world), ...findViews(world)].filter((v) => wanted.includes(v.name)), ...wanted.filter(isBiome).map((name) => biomeViews(world, name)[0]!)]
const screens = option('pantallas', '1920x1080x1,1512x860x2').split(',').map((s) => s.split('x').map(Number) as [number, number, number])

/** Número de `Opt` (`blood/ui/options.blood`) y el valor con el que se prueba sin ese efecto. */
const CUTS: Readonly<Record<string, readonly [number, number]>> = {
  sombras: [2, 0], oclusión: [3, 0], reflejos: [4, 0], volumen: [5, 0], bordes: [6, 0], árboles: [7, 0], pasto: [8, 0], suelo: [9, 0], agua: [10, 0], brillo: [13, 0],
}
interface Handle {
  marks: { playable: number | null } | null
  settled(): boolean
  look(x: number, y: number, z: number, yaw: number, pitch: number): void
  setting(id: number, value: number): void
  tally(): { text: string }
  stats(): { frameMs: number; calls: number; triangles: number }
}

const server = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  async fetch(request) {
    const path = staticPath(dist, new URL(request.url).pathname)
    const file = path === null ? null : Bun.file(path)
    return file && await file.exists() ? new Response(file) : new Response('No existe', { status: 404 })
  },
})
const flags = ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-frame-rate-limit', '--disable-gpu-vsync', '--enable-webgl-developer-extensions', '--enable-privileged-webgl-extension']
if (process.platform === 'darwin') flags.push('--use-angle=metal')
const browser = await chromium.launch({ channel: 'chrome', args: flags })
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('console', (m) => { if (m.type() === 'error') console.error(`  [error] ${m.text().slice(0, 600)}`) })
  const cdp = await page.context().newCDPSession(page)
  const quality = option('calidad', 'high')
  const begin = Date.now()
  await page.goto(`http://127.0.0.1:${server.port}/?volar=1&semilla=${seed}&mapa=${size}&calidad=${quality}&limpio=1&hora=${option('hora', '0.42')}`)
  const ready = async (): Promise<void> => {
    await page.waitForFunction(() => (window as unknown as { __amon: Handle }).__amon.settled(), undefined, { timeout: 20_000 })
  }
  /** Lo que tarda un cuadro: el mejor promedio de cuatro ratos, para que no cuente lo que haga el resto de la máquina. */
  let here = views[0]!
  const measure = (ms: number): Promise<number> => page.evaluate(([wait, v]) => new Promise<number>((done) => {
    const amon = (window as unknown as { __amon: Handle }).__amon
    const means: number[] = []
    const start = performance.now()
    let from = start
    let frames = 0
    const step = (): void => {
      const now = performance.now()
      frames++
      // Mirando de un lado al otro, como quien juega: quieta, la cámara se ahorra trabajo que jugando no.
      amon.look(v.x, v.y, v.z, v.yaw + Math.sin((now - start) / 400) * 0.25, v.pitch)
      if (now - from >= wait / 4) {
        means.push((now - from) / frames)
        from = now
        frames = 0
      }
      if (means.length < 4) requestAnimationFrame(step)
      else done(Math.min(...means))
    }
    requestAnimationFrame(step)
  }), [ms, here] as const)
  await page.waitForFunction(() => (window as unknown as { __amon?: Handle }).__amon?.marks?.playable, undefined, { timeout: 60_000 })
  console.log(`carga ${((Date.now() - begin) / 1000).toFixed(1)} s · calidad ${quality}`)
  for (const [width, height, deviceScaleFactor] of screens) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false })
    for (const view of views) {
      here = view
      await page.evaluate((v) => { (window as unknown as { __amon: Handle }).__amon.look(v.x, v.y, v.z, v.yaw, v.pitch) }, view)
      await page.waitForTimeout(400)
      await ready()
      await page.waitForTimeout(Number(option('espera', '600')))
      const whole = await measure(1500)
      const s = await page.evaluate(() => (window as unknown as { __amon: Handle }).__amon.stats())
      const size = await page.evaluate(() => { const c = document.querySelector('canvas')!; return `${c.width}x${c.height}` })
      console.log(`${view.name.padEnd(10)} ${width}x${height}@${deviceScaleFactor} → ${size} · ${whole.toFixed(1)} ms (${(1000 / whole).toFixed(0)} fps) · procesador ${s.frameMs.toFixed(1)} ms · ${s.calls} dibujos · ${(s.triangles / 1e6).toFixed(2)} M triángulos`)
      if (args.includes('--reparto')) {
        const rows = (await page.evaluate(() => (window as unknown as { __amon: Handle }).__amon.tally().text)).trim().split('\n').map((line) => /^(.*) (\d+) (\d+)$/.exec(line)!)
        for (const [, name, draws, triangles] of rows.sort((x, y) => Number(y[3]) - Number(x[3])).slice(0, 16)) console.log(`   ${(Number(triangles) / 1e3).toFixed(0).padStart(6)} mil  ${draws!.padStart(4)} dibujos  ${name}`)
      }
      // Baja dibuja por otro camino, y de uno a otro no se cruza con el mundo cargado.
      if (!args.includes('--partes') || quality === 'low') continue
      const set = async (changes: readonly (readonly [number, number])[]): Promise<void> => {
        await page.evaluate((list) => { for (const [i, v] of list) (window as unknown as { __amon: Handle }).__amon.setting(i, v) }, changes)
        await page.waitForTimeout(450)
        await ready()
      }
      const level = ['low', 'medium', 'high', 'ultra'].indexOf(quality)
      // De a pares: con y sin, uno detrás del otro. Así no engaña lo que haga el resto de la máquina.
      for (const [name, [id, value]] of Object.entries(CUTS)) {
        await set([[0, level]])
        const full = await measure(700)
        await set([[id, value]])
        const without = await measure(700)
        console.log(`   sin ${name.padEnd(9)} ${full.toFixed(1)} → ${without.toFixed(1)} ms (${((1 - without / full) * 100).toFixed(0)} % menos)`)
      }
      await set([[0, level]])
    }
  }
  if (args.includes('--perfil')) {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
    await cdp.send('Profiler.start')
    await measure(2000)
    const { profile } = await cdp.send('Profiler.stop')
    const own = new Map<string, number>()
    const names = new Map(profile.nodes.map((n) => [n.id, n.callFrame.functionName || '(sin nombre)']))
    profile.samples?.forEach((id, i) => { const name = names.get(id) ?? '?'; own.set(name, (own.get(name) ?? 0) + (profile.timeDeltas?.[i] ?? 0) / 1000) })
    const all = [...own.values()].reduce((x, y) => x + y, 0)
    for (const [name, ms] of [...own].sort((x, y) => y[1] - x[1]).slice(0, 22)) console.log(`   ${(ms / all * 100).toFixed(1).padStart(5)} %  ${name}`)
  }
} finally {
  await browser.close()
  await server.stop(true)
}
process.exit(0)
