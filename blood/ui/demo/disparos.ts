/**
 * Los disparos como los oye el jugador: servidor Blood y dos Chrome. Ana tira y recarga con las seis armas; Beto la escucha de lejos.
 * Se graba la pantalla de los dos con el sonido que de verdad sale del juego, y se mide.
 *
 *   AMON_SERVIDOR=<binario> [AMON_CLIENT=<cliente>] bun blood/ui/demo/disparos.ts <carpeta> [--lejos=90] [--casa] [--medir] [pistola fusil …]
 *
 * Deja `cerca.mp4` y `lejos.mp4` (solo los .wav con `--medir`), y por arma: volumen de un tiro suelto y de toda la tanda (LUFS del
 * tramo más fuerte de 0,4 s; en una ráfaga entran tres o cuatro tiros), pico verdadero, muestras en el tope y decibeles que asoma sobre el viento. `--casa` encierra a Ana en un cuarto de piedra. Con una versión de antes saca lo mismo.
 */
import { Database } from 'bun:sqlite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { createWorld, heightAt } = await import('../../../tools/mundo.ts')
const { TestServer, check, closeAll, look, lookAt, openChrome, scenario, select, submitEntry, use, waitForGame } = await import('../../../tools/e2e/src/lib.ts')
const { film, measure, save, standOut, tap } = await import('./grabar.ts')
const { findPlace } = await import('../../../tools/e2e/src/lugar.ts')

const words = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const folder = resolve(words[0] ?? '/tmp/amon-disparos')
const only = words.slice(1)
const flag = (name: string): string | undefined => process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
const away = Number(flag('lejos')?.split('=')[1] ?? 90)
const silent = flag('medir') !== undefined
mkdirSync(folder, { recursive: true })

interface Gun { name: string; item: number; full: number; reload: number; auto?: number; gap: number }
/** `gap`: ms entre tiros sueltos; `auto`: ms de ráfaga. */
const GUNS: readonly Gun[] = [
  { name: 'pistola', item: 5, full: 12, reload: 2000, gap: 420 },
  { name: 'cano', item: 22, full: 1, reload: 2000, gap: 900 },
  { name: 'subfusil', item: 24, full: 24, reload: 2400, auto: 900, gap: 500 },
  { name: 'fusil', item: 52, full: 30, reload: 3000, auto: 900, gap: 500 },
  { name: 'escopeta', item: 23, full: 2, reload: 2800, gap: 950 },
  { name: 'cerrojo', item: 25, full: 5, reload: 3200, gap: 1700 },
]
const guns = GUNS.filter((g) => only.length === 0 || only.includes(g.name))

interface Hooks { __amon: { test: { reload: () => void; hold: (ms: number) => Promise<void> } } }
/** `PieceKind` de lo que se construye: cimiento, pared y piso, que hace de techo. */
const FOUNDATION = 1, WALL = 2, FLOOR = 7
const SEED = 7, SIZE = 2048
const server = new TestServer(SEED, SIZE)
await scenario('disparos', [server], async () => {
  const world = createWorld({ seed: SEED, size: SIZE })
  const place = findPlace(world)
  const outward = Math.atan2(-place.away.x, -place.away.z)
  const kit = createInventory(30)
  guns.forEach((g, i) => { kit[i] = { item: g.item as never, count: 1, extra: g.full } })
  for (const [k, [ammo, count]] of ([[7, 100], [27, 100], [26, 20]] as const).entries()) kit[10 + k] = { item: ammo, count, extra: 0 }
  // El que escucha, a un costado de la línea de tiro.
  const far = { x: place.x + place.away.x * away * 0.5 + place.away.z * away * 0.866, z: place.z + place.away.z * away * 0.5 - place.away.x * away * 0.866 }
  const floor = heightAt(world, place.x, place.z)
  server.seedPlayers([
    { name: 'Ana', at: { x: place.x, y: floor + (flag('casa') ? 0.75 : 0.3), z: place.z, yaw: outward }, inventory: kit },
    { name: 'Beto', at: { ...far, y: heightAt(world, far.x, far.z) + 0.5, yaw: outward }, inventory: createInventory(30) },
  ])
  if (flag('casa')) {
    await server.start()
    await server.stop('SIGTERM')
    const db = new Database(join(server.dir, 'world.sqlite'))
    const meta = (key: string): number => (db.query('SELECT value FROM meta WHERE key = ?').get(key) as { value: number }).value
    let next = meta('nextId')
    const add = (piece: number, x: number, y: number, z: number, yaw: number): void => {
      db.run('INSERT INTO pieces (id, piece, tier, x, y, z, yaw, hp, owner, state, placed_at, items, extra) VALUES (?, ?, 2, ?, ?, ?, ?, 500, 1, 0, ?, ?, ?)', [next++, piece, x, y, z, yaw, meta('worldMs'), '[]', '{}'])
    }
    // Dos por dos cimientos, cerrados y con techo.
    const y = floor + 0.1, top = y + 0.3
    for (const x of [-1.5, 1.5]) for (const z of [-1.5, 1.5]) { add(FOUNDATION, place.x + x, y, place.z + z, 0); add(FLOOR, place.x + x, top + 3, place.z + z, 0) }
    for (const k of [-1.5, 1.5]) for (const side of [-3, 3]) { add(WALL, place.x + k, top, place.z + side, 0); add(WALL, place.x + side, top, place.z + k, Math.PI / 2) }
    db.run("UPDATE meta SET value = ? WHERE key = 'nextId'", [next])
    db.close()
  }
  await server.start()
  server.command('time 12')
  const host = `localhost:${server.port}`
  const [ana, beto] = await Promise.all(['Ana', 'Beto'].map(async (name, k) => {
    const page = await openChrome(name, host, k + 1, { width: 960, height: 540 })
    await tap(page)
    await page.goto(`http://${host}/?prueba=1&calidad=media`)
    await submitEntry(page, name)
    await waitForGame(page, name, 90_000)
    await page.mouse.click(480, 150)
    return page
  })) as [Page, Page]
  // Las tomas de armas llegan después de entrar.
  await ana.waitForTimeout(4000)
  await lookAt(beto, place.x, floor + 1.2, place.z)
  const marks: { name: string; from: number; to: number }[] = []
  const play = async (): Promise<void> => {
    for (const [slot, gun] of guns.entries()) {
      await select(ana, slot)
      await look(ana, outward, 0.02)
      await ana.waitForTimeout(500)
      const from = Date.now() / 1000
      if (gun.auto) {
        await use(ana)
        await ana.waitForTimeout(gun.gap)
        await ana.evaluate((ms) => (window as unknown as Hooks).__amon.test.hold(ms), gun.auto)
      } else for (let k = 0; k < Math.min(3, gun.full); k++) { await use(ana); await ana.waitForTimeout(gun.gap) }
      await ana.waitForTimeout(300)
      marks.push({ name: gun.name, from, to: Date.now() / 1000 })
      await ana.waitForTimeout(1100)
      await ana.evaluate(() => { (window as unknown as Hooks).__amon.test.reload() })
      await ana.waitForTimeout(gun.reload + 350)
    }
  }
  let done: Promise<void> | null = null
  const films = await Promise.all([film(ana, 'cerca', () => (done ??= play()), silent), film(beto, 'lejos', () => (done ??= play()), silent)])
  await closeAll()
  const report: Record<string, Record<string, ReturnType<typeof measure> & { one: number; over: number }>> = {}
  for (const f of films) {
    save(f, folder)
    const late = f.name === 'lejos' ? away / 343 : 0
    report[f.name] = Object.fromEntries(marks.map((m) => {
      const from = m.from - f.start + late - 0.03
      // El primer tiro va siempre suelto: es lo que se compara entre armas.
      return [m.name, { ...measure(f.sound, from, m.to - f.start + late + 0.5), one: measure(f.sound, from, from + 0.45).loud, over: standOut(f.sound, from) }]
    }))
    for (const [name, m] of Object.entries(report[f.name]!)) console.log(`${f.name.padEnd(6)} ${name.padEnd(9)} un tiro ${m.one.toFixed(1)}   tanda ${m.loud.toFixed(1)} LUFS   pico ${m.peak.toFixed(1)} dBFS   en el tope ${m.full}   sobre el viento ${m.over.toFixed(1)} dB`)
    const all = Object.values(report[f.name]!).map((m) => m.one)
    check(`${f.name}: un tiro de cada arma suena parejo (menos de 5 dB)`, Math.max(...all) - Math.min(...all) < 5, +(Math.max(...all) - Math.min(...all)).toFixed(1))
    check(`${f.name}: cada arma se oye sobre el viento (8 dB o más)`, Object.values(report[f.name]!).every((m) => m.over >= 8), +Math.min(...Object.values(report[f.name]!).map((m) => m.over)).toFixed(1))
    check(`${f.name}: sin saturar`, Object.values(report[f.name]!).every((m) => m.full === 0 && m.peak <= -0.1))
  }
  writeFileSync(join(folder, 'medidas.json'), JSON.stringify({ away, casa: flag('casa') !== undefined, marks: marks.map((m) => ({ ...m, from: m.from - films[0]!.start, to: m.to - films[0]!.start })), report }, null, 2))
})
