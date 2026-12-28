/**
 * Graba el mismo movimiento de cámara con dos clientes y los pone lado a lado (antes | ahora). Un tema por orden, alrededor de un minuto:
 *   bun blood/scripts/recorrido.ts <carpeta> <tema> antes=<cliente> [ahora=<cliente>] [--calidad high] [--segundos 5]
 * El reloj de la página va congelado y avanza de a un cuadro: el video no depende de cuán rápida esté la máquina.
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { createWorld } from '../mundo/index.ts'
import { biomeViews, road } from './lugares.ts'
import type { Place } from './lugares.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args.splice(at, 2)[1] ?? fallback
}
const quality = option('calidad', 'high')
const seconds = Number(option('segundos', '5'))
const versions = args.filter((a) => /^\w+=/.test(a)).map((a) => [a.slice(0, a.indexOf('=')), resolve(a.slice(a.indexOf('=') + 1))] as const)
const [out = '/tmp/amon-recorrido', theme = 'bosque'] = args.filter((a) => !/^\w+=/.test(a))
process.env['AMON_CLIENT'] = versions[0]?.[1]
const { hook } = await import('../ui/demo/reloj.ts')
const { withClient } = await import('../../tools/medir/src/correr.ts')
const { findViews } = await import('../../tools/medir/src/capturas.ts')

const FPS = 24
const world = createWorld({ seed: 7, size: 4096 })
const way = road(world)
const usual = (): Place[] => findViews(world)
/** Lo que se mueve en `t` segundos: metros adelante, y radianes de rumbo e inclinación. */
interface Move { place: () => Place; hour: number; ahead?: number; yaw?: (t: number) => number; pitch?: (t: number) => number }
const named = (name: string) => (): Place => {
  const found = usual().find((v) => v.name === name)
  if (!found) throw new Error(`no hay vista ${name}. Hay: ${usual().map((v) => v.name).join(', ')}`)
  return found
}
const THEMES: Record<string, Move> = {
  bosque: { place: () => way, hour: 0.36, ahead: 2 },
  suelo: { place: () => ({ ...way, pitch: -0.55, yaw: way.yaw + 0.5 }), hour: 0.45, ahead: 1 },
  copas: { place: () => ({ ...way, pitch: 0.45 }), hour: 0.45, ahead: 1.2 },
  aire: { place: () => way, hour: 0.27, yaw: (t) => t * 0.25 },
  giro: { place: () => way, hour: 0.4, yaw: (t) => Math.sin(t * 2.6) * 1.2 },
  mar: { place: named('playa'), hour: 0.4, yaw: (t) => t * 0.12, ahead: 0.6 },
  rocas: { place: named('acantilado'), hour: 0.4, yaw: (t) => t * 0.08 },
  ...Object.fromEntries((['templado', 'arido', 'tundra', 'nieve'] as const).map((b) => [b, { place: () => biomeViews(world, b)[0]!, hour: 0.4, ahead: 2, yaw: (t: number) => t * 0.06 }])),
}
if (versions.length === 0) throw new Error('falta al menos una versión: ahora=<carpeta del cliente>')
const move = THEMES[theme]
if (!move) throw new Error(`no hay tema ${theme}. Hay: ${Object.keys(THEMES).join(', ')}`)
const start = move.place()
mkdirSync(resolve(out), { recursive: true })

async function record(page: Page, folder: string): Promise<void> {
  type Win = { __amon: { look(x: number, y: number, z: number, yaw: number, pitch: number): void; settled(): boolean; marks?: { playable?: number } }; __clock: { freeze(): void; step(ms: number): void } }
  const put = (t: number): Promise<void> => page.evaluate(([x, y, z, yaw, pitch]) => { (window as unknown as Win).__amon.look(x!, y!, z!, yaw!, pitch!) }, [
    start.x - Math.sin(start.yaw) * (move!.ahead ?? 0) * t, start.y, start.z - Math.cos(start.yaw) * (move!.ahead ?? 0) * t,
    start.yaw + (move!.yaw?.(t) ?? 0), start.pitch + (move!.pitch?.(t) ?? 0)])
  // Primero el final del recorrido y después el principio: así ya está todo cargado.
  for (const t of [seconds, 0]) {
    await put(t)
    await page.waitForTimeout(500)
    await page.waitForFunction(() => (window as unknown as Win).__amon.settled(), undefined, { timeout: 30_000 })
  }
  await page.waitForTimeout(1500)
  await page.evaluate(() => { (window as unknown as Win).__clock.freeze() })
  for (let i = 0; i < seconds * FPS; i++) {
    await put(i / FPS)
    await page.evaluate((ms) => { (window as unknown as Win).__clock.step(ms) }, 1000 / FPS)
    await page.screenshot({ path: join(folder, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 90 })
  }
}

const clips: string[] = []
let broken = 0
for (const [name, client] of versions) {
  process.env['AMON_CLIENT'] = client
  const folder = join(resolve(out), `.cuadros-${theme}-${name}`)
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const began = performance.now()
  await withClient(async (browser, origin) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    page.on('pageerror', (e) => { broken++; console.error(`  [${name}] ${e.message}`) })
    await hook(page)
    await page.goto(`${origin}/?${new URLSearchParams({ volar: '1', semilla: '7', mapa: '4096', calidad: quality, limpio: '1', hora: String(move.hour) })}`)
    await page.waitForFunction(() => (window as unknown as { __amon?: { marks?: { playable?: number } } }).__amon?.marks?.playable, undefined, { timeout: 90_000 })
    await record(page, folder)
  })
  const clip = join(resolve(out), `${theme}-${name}.mp4`)
  await Bun.$`ffmpeg -y -loglevel error -framerate ${FPS} -i ${join(folder, '%04d.jpg')} -c:v libx264 -pix_fmt yuv420p -crf 20 ${clip}`
  rmSync(folder, { recursive: true, force: true })
  clips.push(clip)
  console.log(`${clip} · ${((performance.now() - began) / 1000).toFixed(0)} s`)
}
if (clips.length === 2) {
  const pair = join(resolve(out), `${theme}.mp4`)
  await Bun.$`ffmpeg -y -loglevel error -i ${clips[0]!} -i ${clips[1]!} -filter_complex hstack -c:v libx264 -pix_fmt yuv420p -crf 23 -movflags +faststart ${pair}`
  console.log(pair)
}
process.exit(broken === 0 ? 0 : 1)
