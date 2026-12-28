/**
 * Los sonidos del mundo como los oye el jugador, con el juego de verdad: servidor Blood y un Chrome que graba la pantalla y lo que
 * sale por el parlante.
 *
 *   AMON_SERVIDOR=<binario> [AMON_CLIENT=<cliente>] bun blood/ui/demo/sonidos.ts <carpeta> pasos|animales|ambiente [--solo=nieve,madera] [--medir] [--segundos=80]
 *
 * `pasos`: camina, corre, se agacha y salta en cada suelo; deja `pasos.mp4` y, por suelo y andar, el volumen y cuánto asoma sobre
 * el fondo. `animales`: aparecen lobos, un oso, un jabalí y ciervos, y hacen lo suyo. `ambiente`: diez segundos parado en el bosque
 * al amanecer, de día y de noche, en la costa, en lo pelado, en la nieve y con tormenta. Los relámpagos caen siempre a los mismos segundos
 * de entrar (79, 92, 134): para oír un trueno, `--solo=tormenta --segundos=90`. Con una versión de antes saca lo mismo, para comparar. `--medir` no graba la pantalla.
 */
import { Database } from 'bun:sqlite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { MATERIALS, biomeAt, createWorld, generateSector, heightAt, sitesOf, waterLevelAt } from '../../mundo/index.ts'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { TestServer, check, closeAll, look, openChrome, scenario, submitEntry, waitForGame } = await import('../../../tools/e2e/src/lib.ts')
const { film, measure, save, standOut, tap } = await import('./grabar.ts')

const words = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const folder = resolve(words[0] ?? '/tmp/amon-sonidos')
const flag = (name: string): string | undefined => process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
const mode = words[1] ?? 'pasos'
const only = flag('solo')?.split('=')[1]?.split(',')
mkdirSync(folder, { recursive: true })

const SEED = 7, SIZE = 2048
const world = createWorld({ seed: SEED, size: SIZE })
const FORWARD = 1, JUMP = 16, RUN = 32, CROUCH = 64
interface Run { name: string; x: number; z: number; y: number; yaw: number }

/** Un tramo de `long` metros, parejo y del mismo material de punta a punta. */
function stretch(name: string, materials: readonly string[], long = 24, biome = -1): Run {
  const side = SIZE / 64, sites = sitesOf(world)
  let best: Run | null = null, least = Infinity
  for (let n = 0; n < side * side; n++) {
    // Desde el centro para afuera, salteado: alcanza con el primero bueno.
    const sx = (n * 7 + 11) % side, sz = Math.floor((n * 13 + 5) / side + n * 3) % side
    const sector = generateSector(world, sx, sz)
    const weight = (ix: number, iz: number): number => materials.reduce((sum, m) => { const k = MATERIALS.indexOf(m as never), v = iz * 65 + ix; return sum + sector.materials[k < 4 ? v * 4 + k : 65 * 65 * 4 + v * 4 + k - 4]! }, 0) / 255
    for (const ix of [12, 24, 36, 48]) for (const iz of [32]) {
      let steep = 0, thin = 1
      for (let d = -long / 2; d <= long / 2; d += 2) {
        thin = Math.min(thin, weight(ix, iz + d))
        steep = Math.max(steep, Math.abs(sector.heights[(iz + d) * 65 + ix]! - sector.heights[iz * 65 + ix]!))
      }
      const x = sx * 64 - SIZE / 2 + ix, z = sz * 64 - SIZE / 2 + iz
      if (biome >= 0 && biomeAt(world, x, z)[biome]! < 0.9) continue
      if (thin < 0.6 || steep >= least || heightAt(world, x, z) < 0.6 || waterLevelAt(world, x, z) !== null || sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.radius + 20)) continue
      least = steep
      best = { name, x, z: z + long / 2 - 1, y: heightAt(world, x, z + long / 2 - 1), yaw: 0 }
    }
    if (least < 1.2) break
  }
  if (!best) throw new Error(`no hay un tramo de ${name}`)
  return best
}
/** La orilla: arranca en seco, a un paso del agua, y sigue mar adentro por donde no llega a la cintura. */
function shallows(): Run {
  for (let a = 0; a < 360; a += 2) {
    const dx = Math.sin(a * Math.PI / 180), dz = Math.cos(a * Math.PI / 180)
    for (let r = 200; r < SIZE / 2 - 40; r += 1) {
      const depth = (d: number): number => heightAt(world, dx * (r + d), dz * (r + d))
      if (depth(0) > 0.03 && depth(1.5) < -0.05 && [4, 7, 10, 13, 16].every((d) => depth(d) < -0.12 && depth(d) > -0.75)) return { name: 'agua', x: dx * r, z: dz * r, y: depth(0), yaw: Math.atan2(-dx, -dz) }
    }
  }
  throw new Error('no hay una orilla playa')
}

/** `PieceKind` del cimiento, y `Tier` de cada uno. */
const FOUNDATION = 1, TIERS = { madera: 1, piedra: 3, metal: 4 } as const
if (mode === 'pasos') await scenario('pasos', [], async () => {
  const wanted = (name: string): boolean => !only || only.includes(name)
  const server = new TestServer(SEED, SIZE)
  const flat = stretch('pasto', ['grass', 'dryGrass', 'dirt'], 32)
  const runs: Run[] = [flat, ...([['hojarasca', ['forestFloor']], ['nieve', ['snow']], ['arena', ['sand']], ['grava', ['gravel']]] as const).filter(([name]) => wanted(name)).map(([name, m]) => stretch(name, m, 20))]
  if (wanted('agua')) runs.push(shallows())
  const built = (Object.keys(TIERS) as (keyof typeof TIERS)[]).filter(wanted)
  server.seedPlayers([{ name: 'Ana', at: { x: flat.x, y: flat.y + 0.3, z: flat.z, yaw: 0 }, inventory: createInventory(30) }])
  await server.start()
  await server.stop('SIGTERM')
  const db = new Database(join(server.dir, 'world.sqlite'))
  const meta = (key: string): number => (db.query('SELECT value FROM meta WHERE key = ?').get(key) as { value: number }).value
  let next = meta('nextId')
  built.forEach((name, k) => {
    // Tres pistas al lado del tramo de pasto, una por material.
    const x = flat.x + 8 + k * 6, y = heightAt(world, x, flat.z + 2.6) + 0.12
    for (let i = 0; i < 10; i++) db.run('INSERT INTO pieces (id, piece, tier, x, y, z, yaw, hp, owner, state, placed_at, items, extra) VALUES (?, ?, ?, ?, ?, ?, 0, 500, 1, 0, ?, ?, ?)', [next++, FOUNDATION, TIERS[name], x, y, flat.z - i * 3, meta('worldMs'), '[]', '{}'])
    // Quien se teletransporta queda sobre el terreno, no sobre las tablas: arranca un paso antes y sube.
    runs.push({ name, x, y, z: flat.z + 2.6, yaw: 0 })
  })
  db.run("UPDATE meta SET value = ? WHERE key = 'nextId'", [next])
  db.close()
  await server.start()
  server.command('time 11')
  const page = await openChrome('Ana', `localhost:${server.port}`, 1, { width: 960, height: 540 })
  await tap(page)
  await page.goto(`http://localhost:${server.port}/?prueba=1&calidad=media`)
  await submitEntry(page, 'Ana')
  await waitForGame(page, 'Ana', 90_000)
  await page.mouse.click(480, 150)
  await page.waitForTimeout(5000)
  const press = (buttons: number, ms: number): Promise<void> => page.evaluate(([b, t]) => (window as unknown as { __amon: { test: { press: (b: number, t: number) => Promise<void> } } }).__amon.test.press(b!, t!), [buttons, ms])
  const where = (): Promise<{ x: number; y: number; z: number }> => page.evaluate(() => { const s = (window as unknown as { __amon: { test: { state: () => { x: number; y: number; z: number } } } }).__amon.test.state(); return { x: s.x, y: s.y, z: s.z } })
  const marks: { name: string; from: number; to: number }[] = []
  const shown = runs.filter((r) => wanted(r.name))
  const go = async (r: Run): Promise<void> => {
    server.command(`tp Ana ${r.x.toFixed(1)} ${r.z.toFixed(1)}`)
    await page.waitForTimeout(700)
    await look(page, r.yaw, -0.35)
  }
  // Una vuelta sin grabar: que cada lugar ya esté cargado, y se vea que la pista es la que se dice.
  for (const r of shown) {
    await go(r)
    await page.waitForTimeout(900)
    await page.screenshot({ path: join(folder, `${r.name}.png`) })
  }
  const f = await film(page, 'pasos', async () => {
    for (const r of shown) {
      for (const [gait, buttons, ms] of [['caminando', FORWARD, 2600], ['corriendo', FORWARD | RUN, 2300], ['agachado', FORWARD | CROUCH, 2600]] as const) {
        await go(r)
        await page.waitForTimeout(250)
        const start = await where(), from = Date.now() / 1000
        await press(buttons, ms)
        const end = await where(), gone = Math.hypot(end.x - start.x, end.z - start.z)
        check(`${r.name} ${gait}: avanza`, gone > 2, `${gone.toFixed(1)} m, y ${end.y.toFixed(2)}`)
        if (gait === 'corriendo') { await press(FORWARD | JUMP, 300); await page.waitForTimeout(900) }
        marks.push({ name: `${r.name} ${gait}`, from, to: Date.now() / 1000 })
        await page.waitForTimeout(250)
      }
    }
  }, flag('medir') !== undefined)
  await closeAll()
  await server.dispose()
  save(f, folder)
  const report = marks.map((m) => ({ ...m, from: m.from - f.start, to: m.to - f.start, ...measure(f.sound, m.from - f.start, m.to - f.start), over: standOut(f.sound, m.from - f.start + 0.4) }))
  for (const m of report) console.log(`${m.name.padEnd(22)} ${m.loud.toFixed(1)} LUFS   pico ${m.peak.toFixed(1)}   sobre el fondo ${m.over.toFixed(1)} dB   en ${m.from.toFixed(1)} s`)
  check('nada satura', report.every((m) => m.full === 0))
  writeFileSync(join(folder, 'pasos.json'), JSON.stringify(report, null, 2))
})

/** Quieto en un lugar a una hora, y lo que se manda por la consola al empezar. */
interface Scene { name: string; at: { x: number; z: number }; hour: number; ms: number; order?: string }
if (mode !== 'pasos') await scenario(mode, [], async () => {
  const forest = stretch('bosque', ['forestFloor'], 16, 0), bare = stretch('pelado', ['grass', 'dryGrass', 'dirt'], 32), snow = stretch('nieve', ['snow'], 20), sand = shallows()
  const scenes: Scene[] = mode === 'animales'
    ? [['lobo', 'lobo 3', 22], ['oso', 'oso 1', 14], ['jabali', 'jabali 2', 14], ['ciervo', 'cierva 3', 12]].map(([name, order, seconds]) => ({ name: name as string, at: bare, hour: name === 'lobo' ? 22 : 10, ms: Number(seconds) * 1000, order: `animal ${order} Ana` }))
    : [{ name: 'amanecer', at: forest, hour: 6.4, ms: 9000 }, { name: 'bosque', at: forest, hour: 11, ms: 9000 }, { name: 'noche', at: forest, hour: 23, ms: 9000 }, { name: 'costa', at: sand, hour: 11, ms: 9000 },
        { name: 'pelado', at: bare, hour: 11, ms: 9000 }, { name: 'nieve', at: snow, hour: 11, ms: 9000 }, { name: 'tormenta', at: bare, hour: 16.1, ms: 16_000 }]
  const server = new TestServer(SEED, SIZE)
  server.seedPlayers([{ name: 'Ana', at: { x: bare.x, y: bare.y + 0.3, z: bare.z, yaw: 0 }, inventory: createInventory(30) }])
  await server.start()
  const page = await openChrome('Ana', `localhost:${server.port}`, 1, { width: 960, height: 540 })
  await tap(page)
  await page.goto(`http://localhost:${server.port}/?prueba=1&calidad=media`)
  await submitEntry(page, 'Ana')
  await waitForGame(page, 'Ana', 90_000)
  await page.mouse.click(480, 150)
  server.command('god Ana')
  await page.waitForTimeout(4000)
  const lasting = flag('segundos') ? Number(flag('segundos')!.split('=')[1]) * 1000 : undefined
  const marks: { name: string; from: number; to: number }[] = []
  const shown = scenes.filter((c) => !only || only.includes(c.name))
  const f = await film(page, mode, async () => {
    for (const c of shown) {
      server.command(`time ${Math.floor(c.hour)}:${String(Math.round(c.hour % 1 * 60)).padStart(2, '0')}`)
      server.command(`tp Ana ${c.at.x.toFixed(1)} ${c.at.z.toFixed(1)}`)
      // Los lechos tardan unos segundos en cruzarse.
      await page.waitForTimeout(4500)
      await look(page, 0, 0.05)
      if (c.order) server.command(c.order)
      const from = Date.now() / 1000
      await page.waitForTimeout(lasting ?? c.ms)
      marks.push({ name: c.name, from, to: Date.now() / 1000 })
    }
  }, flag('medir') !== undefined)
  await closeAll()
  await server.dispose()
  save(f, folder)
  for (const m of marks) { const v = measure(f.sound, m.from - f.start, m.to - f.start); console.log(`${m.name.padEnd(10)} ${v.loud.toFixed(1)} LUFS   pico ${v.peak.toFixed(1)}   en ${(m.from - f.start).toFixed(1)} s`) }
  writeFileSync(join(folder, `${mode}.json`), JSON.stringify(marks.map((m) => ({ ...m, from: m.from - f.start, to: m.to - f.start })), null, 2))
})
