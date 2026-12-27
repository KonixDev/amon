/**
 * Mira y mide las luces de las piezas y de la antorcha, volando y sin servidor: tres cuartos cerrados (farol, horno y fogata),
 * los mismos desde el otro lado de la pared, una base con ocho faroles y la antorcha propia y la de otro.
 *
 *   bun blood/scripts/luces.ts <carpeta> [vista,vista…] [--hora 0.98] [--calidad high] [--cliente blood/dist/client] [--medir]
 *
 * `--medir` no saca capturas: dice cuánto tarda un cuadro a 1080p, sin el tope de la pantalla, en las vistas de la base (o en las que se nombren).
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { staticPath } from '../../server/src/http.ts'
import { createWorld, forestAt, generateSector, heightAt, sitesOf, waterLevelAt } from '../mundo/index.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args.splice(at, 2)[1] ?? fallback
}
const measure = args.includes('--medir')
if (measure) args.splice(args.indexOf('--medir'), 1)
const hour = option('hora', '0.98')
const quality = option('calidad', 'high')
const dist = resolve(option('cliente', join(import.meta.dir, '../dist/client')))
const folder = resolve(args[0] ?? '/tmp/amon-luces')
const only = args[1]?.split(',')
mkdirSync(folder, { recursive: true })

interface Handle {
  marks: { playable: number | null } | null
  settled(): boolean
  look(x: number, y: number, z: number, yaw: number, pitch: number): void
  hold(item: number, aiming: number, hands?: number, stride?: number): void
  stand(...piece: number[]): void
  person(...who: number[]): void
  stats(): { fps: number; calls: number; triangles: number; frameMs: number }
}
type Host = { __amon: Handle }

const P = { foundation: 1, wall: 2, doorFrame: 5, windowFrame: 6, floor: 7, smallBox: 32, largeBox: 33, bed: 34, cupboard: 35, campfire: 36, furnace: 37, workbench: 38, lantern: 41, recycler: 64 }
const STONE = 3, WOOD = 1, ON = 8, TORCH = 18, GROUNDED = 1, LIT = 128
const FLOOR = 0.3, HEIGHT = 3

/** Un claro llano y seco, lejos de los sitios. */
const world = createWorld({ seed: 7, size: 4096 })
/** Árboles y piedras que caerían adentro de la escena. */
function crowd(x: number, z: number): number {
  let count = 0
  for (let sx = Math.floor((x - 14 + 2048) / 64); sx <= Math.floor((x + 18 + 2048) / 64); sx++) for (let sz = Math.floor((z - 12 + 2048) / 64); sz <= Math.floor((z + 29 + 2048) / 64); sz++) {
    const { props } = generateSector(world, sx, sz)
    for (let i = 0; i < props.x.length; i++) {
      const [dx, dz] = [props.x[i]! - x, props.z[i]! - z]
      if (dx > -14 && dx < 18 && dz > -12 && dz < 29) count++
    }
  }
  return count
}
const spots: { score: number; x: number; z: number }[] = []
for (let x = -1200; x <= 1200; x += 60) for (let z = -1200; z <= 1200; z += 60) {
  const h = heightAt(world, x, z)
  let score = -forestAt(world, x, z, h) * 6
  for (const [dx, dz] of [[-12, -8], [12, -8], [-12, 28], [12, 28], [0, 10], [-12, 10], [12, 10]] as const) {
    const at = heightAt(world, x + dx, z + dz)
    score -= Math.abs(at - h) * 3 + forestAt(world, x + dx, z + dz, at) * 3
    if (at < 4 || waterLevelAt(world, x + dx, z + dz) !== null) score = -Infinity
  }
  if (sitesOf(world).some((s) => Math.hypot(s.x - x, s.z - z) < 200)) score = -Infinity
  if (score > -Infinity) spots.push({ score, x, z })
}
const best = spots.sort((a, b) => b.score - a.score).slice(0, 40).map((s) => ({ ...s, score: s.score - crowd(s.x, s.z) * 2 })).sort((a, b) => b.score - a.score)
const spot = best[0]!

/** [tipo, nivel, x, y, z, giro, estado], respecto del claro y del piso. */
type Piece = [number, number, number, number, number, number, number]
const N = 0, W = Math.PI / 2
/** Una planta de `wide` × `deep` cuadrados desde (x, z), con paredes afuera y techo plano. `gap` = pared que va con marco de puerta. */
function shell(x: number, z: number, wide: number, deep: number, gaps: Record<string, number> = {}): Piece[] {
  const out: Piece[] = []
  for (let i = 0; i < wide; i++) for (let k = 0; k < deep; k++) {
    out.push([P.foundation, STONE, x + i * 3 + 1.5, -FLOOR, z + k * 3 + 1.5, N, 0], [P.floor, WOOD, x + i * 3 + 1.5, HEIGHT, z + k * 3 + 1.5, N, 0])
  }
  for (let i = 0; i < wide; i++) for (const [side, at] of [['n', z], ['s', z + deep * 3]] as const) out.push([gaps[`${side}${i}`] ?? P.wall, STONE, x + i * 3 + 1.5, 0, at, N, 0])
  for (let k = 0; k < deep; k++) for (const [side, at] of [['w', x], ['e', x + wide * 3]] as const) out.push([gaps[`${side}${k}`] ?? P.wall, STONE, at, 0, z + k * 3 + 1.5, W, 0])
  return out
}
/** Tres cuartos de 6 × 6 en fila sobre x: farol (0), horno (6) y fogata (12). */
const rooms: Piece[] = [
  ...shell(-9, -3, 6, 2, { s1: P.doorFrame }),
  ...[-3, 3].flatMap((x) => [-1.5, 1.5].map((z): Piece => [P.wall, STONE, x, 0, z, W, 0])),
  [P.largeBox, WOOD, -7.6, 0, -2.3, N, 0], [P.bed, WOOD, -4.3, 0, 1.6, N, 0], [P.smallBox, WOOD, -4, 0, -2.4, N, 0],
  [P.workbench, WOOD, 1.6, 0, -2.2, Math.PI, 0], [P.smallBox, WOOD, -2.3, 0, 1.8, W, 0],
  [P.largeBox, WOOD, 7.6, 0, -2.3, N, 0], [P.smallBox, WOOD, 4.2, 0, 1.6, W, 0],
]
const lamp = { lantern: [P.lantern, 0, -6, 0, 0.2, 0.6, ON] as Piece, furnace: [P.furnace, 0, -0.6, 0, -2.2, Math.PI, ON] as Piece, campfire: [P.campfire, 0, 6, 0, -0.4, 0.3, ON] as Piece }
/** Una base de 15 × 12 con pasillo, cinco cuartos y ocho faroles, dos hornos y un reciclador. */
const base: Piece[] = [
  ...shell(-7.5, 14, 5, 4, { n2: P.doorFrame, s1: P.windowFrame, e1: P.windowFrame }),
  ...[0, 1, 2, 3, 4].map((i): Piece => [i % 2 === 0 ? P.doorFrame : P.wall, STONE, -6 + i * 3, 0, 20, N, 0]),
  ...[-1.5, 4.5].flatMap((x) => [15.5, 18.5].map((z, i): Piece => [i ? P.doorFrame : P.wall, STONE, x, 0, z, W, 0])),
  ...[1.5].flatMap((x) => [21.5, 24.5].map((z, i): Piece => [i ? P.doorFrame : P.wall, STONE, x, 0, z, W, 0])),
  ...([[-6, 16], [-3, 19], [0, 15.2], [3.2, 19], [6.4, 16], [-5.5, 23], [0, 24.5], [5.5, 22.5]] as const).map(([x, z], i): Piece => [P.lantern, 0, x, 0, z, i, ON]),
  [P.furnace, 0, -6.6, 0, 25.1, 0, ON], [P.furnace, 0, -4.9, 0, 25.1, 0, ON], [P.recycler, 0, 4, 0, 25.2, 0, ON], [P.largeBox, 0, 6.5, 0, 18.5, W, 0], [P.cupboard, 0, -3, 0, 25.3, 0, 0],
]
const DARK = (p: Piece): Piece => [p[0], p[1], p[2], p[3], p[4], p[5], 0]
const all = [lamp.lantern, lamp.furnace, lamp.campfire]
const none = all.map(DARK)
const alone = (k: keyof typeof lamp): Piece[] => all.map((p) => p === lamp[k] ? p : DARK(p))

interface View { name: string; from: [number, number, number]; to: [number, number, number]; pieces: Piece[]; torch?: boolean; friend?: [number, number, number]; wide?: boolean }
const views: View[] = [
  // Sin nada prendido: cerrado tiene que quedar negro, y por la puerta entrar claridad que se apaga hacia el fondo.
  { name: 'cerrado', from: [2.3, 1.65, 2.3], to: [-0.8, 0.7, -1.8], pieces: [...rooms, ...none] },
  { name: 'puerta', from: [-5.2, 1.65, -2.2], to: [-4.5, 1.0, 3], pieces: [...rooms, ...none] },
  { name: 'puerta-de-afuera', from: [-5.4, 1.65, 8], to: [-4.6, 1.0, 0], pieces: [...rooms, ...all] },
  { name: 'farol', from: [-8.4, 1.65, 2.4], to: [-5.4, 0.9, -1.2], pieces: [...rooms, ...alone('lantern')] },
  { name: 'farol-cerca', from: [-6.9, 1.0, 1.2], to: [-6, 0.2, 0.2], pieces: [...rooms, ...alone('lantern')] },
  { name: 'horno', from: [2.3, 1.65, 2.3], to: [-0.8, 0.7, -1.8], pieces: [...rooms, ...alone('furnace')] },
  { name: 'horno-cerca', from: [-0.4, 1.1, 0.1], to: [-0.6, 0.5, -2], pieces: [...rooms, ...alone('furnace')] },
  { name: 'fogata', from: [3.8, 1.65, 2.3], to: [6.6, 0.6, -1.2], pieces: [...rooms, ...alone('campfire')] },
  { name: 'fogata-cerca', from: [5.2, 1.2, 1.2], to: [6, 0.3, -0.4], pieces: [...rooms, ...alone('campfire')] },
  // Del otro lado de la pared: el farol prendido al lado y este cuarto a oscuras; y la fogata, desde el del horno.
  { name: 'pared-farol', from: [2.2, 1.65, 2.0], to: [-3, 0.8, -0.8], pieces: [...rooms, ...alone('lantern')] },
  { name: 'pared-fogata', from: [-2.2, 1.65, 2.0], to: [3, 0.8, -0.8], pieces: [...rooms, ...alone('campfire')] },
  { name: 'pared-afuera', from: [2, 2.2, -10], to: [0, 1, -3], pieces: [...rooms, ...all] },
  { name: 'reciclador', from: [3.0, 1.65, 23.2], to: [4.2, 0.7, 25], pieces: base },
  { name: 'base-pasillo', from: [-6.8, 1.65, 19.4], to: [3, 1.0, 17.5], pieces: base },
  { name: 'base-centro', from: [4.1, 1.65, 19.4], to: [-1.5, 0.9, 15], pieces: base },
  { name: 'base-hornos', from: [-2, 1.65, 21.2], to: [-6, 0.8, 24.8], pieces: base },
  { name: 'base-afuera', from: [10, 3, 8], to: [1, 1, 16], pieces: base },
  { name: 'antorcha-apagada', from: [14, 1.35, -8], to: [4, 1.0, -3], pieces: [...rooms, ...none] },
  { name: 'antorcha', from: [14, 1.35, -8], to: [4, 1.0, -3], pieces: [...rooms, ...none], torch: true },
  { name: 'antorcha-cuarto', from: [-8.4, 1.65, 2.4], to: [-5.4, 0.9, -1.2], pieces: [...rooms, ...none], torch: true },
  { name: 'antorcha-otro', from: [14, 1.35, -8], to: [9, 1.0, -7], pieces: [...rooms, ...none], friend: [9.5, 0, -7.2] },
  { name: 'antorcha-otro-cuarto', from: [2.3, 1.65, 2.3], to: [-0.8, 1.0, -1.0], pieces: [...rooms, ...none], friend: [-0.8, 0, -0.4] },
]

const server = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  async fetch(request) {
    const path = staticPath(dist, new URL(request.url).pathname)
    const file = path === null ? null : Bun.file(path)
    return file && await file.exists() ? new Response(file) : new Response('No existe', { status: 404 })
  },
})
const flags = ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio']
if (process.platform === 'darwin') flags.push('--use-angle=metal')
if (measure) flags.push('--disable-frame-rate-limit', '--disable-gpu-vsync')
const browser = await chromium.launch({ channel: 'chrome', args: flags })
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error(`  [${m.type()}] ${m.text().slice(0, 1500)}`) })
  await page.goto(`http://127.0.0.1:${server.port}/?volar=1&semilla=7&mapa=4096&calidad=${quality}&limpio=1&hora=${hour}`)
  await page.waitForFunction(() => (window as unknown as Host).__amon?.marks?.playable, undefined, { timeout: 90_000 })
  // Todo se apoya un poco sobre el suelo más alto de alrededor.
  const ground = Math.max(...[-9, 0, 9].flatMap((x) => [-3, 3, 14, 26].map((z) => heightAt(world, spot.x + x, spot.z + z))))
  const y0 = ground + FLOOR
  let standing = new Map<number, string>()
  const numbers = new Map<string, number>()
  let first = true
  const settle = async (ms: number): Promise<void> => {
    await page.waitForTimeout(150)
    await page.waitForFunction(() => (window as unknown as Host).__amon.settled(), undefined, { timeout: 15_000 }).catch(() => { console.log('  sin terminar') })
    await page.waitForTimeout(ms)
  }
  for (const v of views) {
    if (!(only ?? (measure ? ['base-pasillo', 'base-centro', 'fogata'] : [v.name])).includes(v.name)) continue
    const next = new Map<number, string>()
    for (const p of v.pieces) {
      const place = p.slice(0, 6).join()
      if (!numbers.has(place)) numbers.set(place, 1000 + numbers.size)
      next.set(numbers.get(place)!, p.join())
    }
    const changes: number[][] = []
    for (const id of standing.keys()) if (!next.has(id)) changes.push([id, 0])
    for (const [id, text] of next) {
      if (standing.get(id) === text) continue
      const [kind, tier, x, y, z, yaw, state] = text.split(',').map(Number) as Piece
      changes.push([id, kind, tier, spot.x + x, y0 + y, spot.z + z, yaw, state])
    }
    standing = next
    const [ex, ey, ez] = v.from
    const [tx, ty, tz] = v.to
    const eye = [spot.x + ex, y0 + ey, spot.z + ez, Math.atan2(ex - tx, ez - tz), Math.atan2(ty - ey, Math.hypot(tx - ex, tz - ez))] as const
    const friend = v.friend ? [7, spot.x + v.friend[0], y0 + v.friend[1], spot.z + v.friend[2], -0.9, GROUNDED | LIT, TORCH] : [7, spot.x, -500, spot.z, 0, 16, 0]
    const held = v.torch ? TORCH : v.name === 'antorcha-apagada' ? TORCH + 256 : -1
    await page.evaluate(([list, e, who, item]) => {
      const { __amon: amon } = window as unknown as Host
      for (const p of list as number[][]) amon.stand(...p)
      amon.person(...who as number[])
      amon.hold(item as number, 0)
      const [x, y, z, yaw, pitch] = e as number[]
      amon.look(x!, y!, z!, yaw!, pitch!)
    }, [changes, eye, friend, held] as const)
    // En la primera todavía bajan los modelos.
    await settle(first ? 4500 : changes.length > 20 ? 1500 : 800)
    first = false
    if (!measure) {
      await page.screenshot({ path: join(folder, `${v.name}.png`) })
      continue
    }
    const ms = await page.evaluate(([x, y, z, yaw, pitch]) => new Promise<number>((done) => {
      const { __amon: amon } = window as unknown as Host
      const means: number[] = []
      const start = performance.now()
      let from = start
      let frames = 0
      const step = (): void => {
        const now = performance.now()
        frames++
        // Moviéndose, como quien juega.
        amon.look(x! + Math.sin((now - start) / 500) * 0.4, y!, z!, yaw! + Math.sin((now - start) / 400) * 0.25, pitch!)
        if (now - from >= 700) { means.push((now - from) / frames); from = now; frames = 0 }
        if (means.length < 6) requestAnimationFrame(step)
        else done(means.sort((a, b) => a - b)[1]!)
      }
      requestAnimationFrame(step)
    }), [...eye])
    const s = await page.evaluate(() => (window as unknown as Host).__amon.stats())
    console.log(`${v.name.padEnd(14)} ${quality.padEnd(6)} ${ms.toFixed(2)} ms · ${(1000 / ms).toFixed(0)} fps · procesador ${s.frameMs.toFixed(1)} ms · ${s.calls} dibujos · ${(s.triangles / 1e6).toFixed(2)} M triángulos`)
  }
} finally {
  await browser.close()
  await server.stop(true)
}
process.exit(0)
