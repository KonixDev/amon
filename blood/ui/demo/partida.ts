/**
 * Una partida larga de dos jugadores en Chrome, contra un servidor Blood: por cada bioma se enfrentan con todas las armas, por
 * turnos, y entre pelea y pelea corren, saltan, se agachan y se curan. Guardias y animales, prendidos.
 *   AMON_SERVIDOR=<binario> [AMON_CLIENT=<cliente>] bun blood/ui/demo/partida.ts <carpeta> [--minutos 60] [--biomas templado,arido,tundra,nieve] [--armas fusil,cerrojo]
 *
 * Deja `partida.json` (cada pelea, cuadros, memoria, avisos del navegador y paso del servidor), una captura por pelea y un video por arma.
 * Los minutos se reparten entre los biomas; con dos por bioma y una sola arma sirve de prueba corta.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { Button } = await import('../../../shared/src/protocol/index.ts')
const { createWorld } = await import('../../mundo/index.ts')
const { biomeViews, isBiome } = await import('../../scripts/lugares.ts')
const { TestServer, browserErrors, check, closeAll, lookAt, openChrome, press, scenario, select, stateOf, submitEntry, use, waitForGame } = await import('../../../tools/e2e/src/lib.ts')

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args.splice(at, 2)[1] ?? fallback
}
const minutes = Number(option('minutos', '60'))
const biomes = option('biomas', 'templado,arido,tundra,nieve').split(',').map((name) => { if (!isBiome(name)) throw new Error(`no hay bioma ${name}`); return name })
const only = option('armas', '').split(',').filter(Boolean)
const folder = resolve(args[0] ?? '/tmp/amon-partida')
mkdirSync(folder, { recursive: true })

/** `gap` = ms entre tiro y tiro; 0 = automática. `away` = a cuántos metros pelean. */
interface Gun { name: string; item: number; give: string; ammo: string; reload: number; gap: number; away: number }
const GUNS: readonly Gun[] = [
  { name: 'fusil', item: 52, give: 'AssaultRifle', ammo: 'Ammo762', reload: 3000, gap: 0, away: 14 },
  { name: 'pistola', item: 5, give: 'Pistol9mm', ammo: 'Ammo9mm', reload: 2000, gap: 220, away: 9 },
  { name: 'escopeta', item: 23, give: 'Shotgun', ammo: 'Shell', reload: 2800, gap: 750, away: 6 },
  { name: 'cerrojo', item: 25, give: 'BoltRifle', ammo: 'Ammo762', reload: 3200, gap: 1550, away: 18 },
  { name: 'subfusil', item: 24, give: 'Smg', ammo: 'Ammo9mm', reload: 2400, gap: 0, away: 10 },
  { name: 'ballesta', item: 21, give: 'Crossbow', ammo: 'Arrow', reload: 2600, gap: 550, away: 7 },
  { name: 'cano', item: 22, give: 'PipePistol', ammo: 'Shell', reload: 2000, gap: 550, away: 5 },
  { name: 'arco', item: 4, give: 'Bow', ammo: 'Arrow', reload: 1100, gap: 1100, away: 7 },
  { name: 'machete', item: 20, give: 'Machete', ammo: '', reload: 0, gap: 900, away: 1.5 },
  { name: 'lanza', item: 19, give: 'Spear', ammo: '', reload: 0, gap: 1200, away: 1.8 },
]
const guns = GUNS.filter((g) => only.length === 0 || only.includes(g.name))

interface Pace { frames: number; slow: number; worst: number; sum: number }
type Win = { __amon: { stats(): { fps: number; calls: number; triangles: number }; net(): { online: boolean } | null; test: { reload(): void; move(from: number, to: number, count: number): void; respawn(): void; hold(ms: number): Promise<void> } }; __pace: Pace }
interface Duel { biome: string; gun: string; from: string; to: string; won: boolean; seconds: number; killer: string | null; note: string }
interface Sample { minute: number; biome: string; who: string; fps: number; worstMs: number; slow: number; heapMb: number; calls: number; warnings: number; step: unknown }

const server = new TestServer(7, 4096)
const world = createWorld({ seed: 7, size: 4096 })
const spots = new Map(biomes.map((b) => [b, biomeViews(world, b)]))
const duels: Duel[] = []
const samples: Sample[] = []
const filmed = new Set<string>()
const began = Date.now()
const minute = (): number => (Date.now() - began) / 60_000

async function enter(name: string, token: number): Promise<Page> {
  const host = `localhost:${server.port}`
  const page = await openChrome(name, host, token)
  await page.addInitScript(() => {
    const pace: Pace = { frames: 0, slow: 0, worst: 0, sum: 0 }
    Object.assign(window, { __pace: pace })
    let last = 0
    const tick = (now: number): void => {
      if (last > 0) { const ms = now - last; pace.frames++; pace.sum += ms; pace.worst = Math.max(pace.worst, ms); if (ms > 100) pace.slow++ }
      last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.goto(`http://${host}/?prueba=1&calidad=media`)
  await submitEntry(page, name)
  await waitForGame(page, name, 90_000)
  await page.mouse.click(640, 200)
  return page
}

async function measure(biome: string, pages: Readonly<Record<string, Page>>): Promise<void> {
  const step = await fetch(`http://localhost:${server.port}/info`).then(async (r) => (await r.json() as { step: unknown }).step)
  for (const [who, page] of Object.entries(pages)) {
    const seen = await page.evaluate(() => {
      const w = window as unknown as Win
      const { frames, slow, worst, sum } = w.__pace
      Object.assign(w.__pace, { frames: 0, slow: 0, worst: 0, sum: 0 })
      return { fps: frames / sum * 1000, slow, worst, calls: w.__amon.stats().calls, heap: (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0 }
    })
    samples.push({ minute: +minute().toFixed(1), biome, who, fps: +seen.fps.toFixed(1), worstMs: Math.round(seen.worst), slow: seen.slow, heapMb: Math.round(seen.heap / 1e6), calls: seen.calls, warnings: browserErrors.length, step })
  }
  writeFileSync(join(folder, 'partida.json'), JSON.stringify({ minutes: minute(), duels, samples, warnings: [...new Set(browserErrors)] }, null, 1))
}

/** Graba una página mientras dura `act`. */
async function film(page: Page, name: string, act: () => Promise<void>): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  const raw = join(folder, `.cuadros-${name}`)
  rmSync(raw, { recursive: true, force: true })
  mkdirSync(raw, { recursive: true })
  const at: number[] = []
  cdp.on('Page.screencastFrame', (f: { data: string; sessionId: number; metadata: { timestamp?: number } }) => {
    writeFileSync(join(raw, `${at.length}.jpg`), Buffer.from(f.data, 'base64'))
    at.push(f.metadata.timestamp ?? 0)
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined)
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: 1280, maxHeight: 720, everyNthFrame: 2 })
  await act()
  await cdp.send('Page.stopScreencast')
  await cdp.detach()
  writeFileSync(join(raw, 'lista.txt'), at.flatMap((t, k) => [`file '${k}.jpg'`, `duration ${Math.max((at[k + 1] ?? t + 0.033) - t, 0.001).toFixed(4)}`]).join('\n'))
  const made = Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-i', join(raw, 'lista.txt'), '-t', '20', '-vf', 'fps=30,scale=960:-2', '-c:v', 'libx264', '-crf', '25', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(folder, `${name}.mp4`)])
  check(`video de ${name}`, made.exitCode === 0, `${at.length} cuadros`)
  rmSync(raw, { recursive: true, force: true })
}

const slotOf = async (page: Page, item: number): Promise<number> => (await stateOf(page)).inventory.findIndex((s) => s.item === item)
const back = async (page: Page): Promise<void> => {
  if (!(await stateOf(page)).dead) return
  await page.evaluate(() => { (window as unknown as Win).__amon.test.respawn() })
  for (let i = 0; i < 40 && (await stateOf(page)).dead; i++) await Bun.sleep(200)
}

/** `from` ataca a `to`, que se mueve de lado y no contesta. Termina con la muerte de `to` o a los 45 s. */
async function duel(biome: string, gun: Gun, from: string, to: string, pages: Readonly<Record<string, Page>>, place: { x: number; z: number; yaw: number }): Promise<void> {
  const [a, b] = [pages[from]!, pages[to]!]
  await Promise.all([back(a), back(b)])
  const [dx, dz] = [-Math.sin(place.yaw), -Math.cos(place.yaw)]
  server.command(`tp ${from} ${place.x.toFixed(1)} ${place.z.toFixed(1)}`)
  server.command(`tp ${to} ${(place.x + dx * gun.away).toFixed(1)} ${(place.z + dz * gun.away).toFixed(1)}`)
  if (await slotOf(a, gun.item) < 0) server.command(`give ${from} ${gun.give} 1`)
  if (gun.ammo) server.command(`give ${from} ${gun.ammo} 40`)
  server.command(`give ${to} Bandage 2`)
  await Bun.sleep(2500)
  if ((await stateOf(b)).dead) { duels.push({ biome, gun: gun.name, from, to, won: false, seconds: 0, killer: null, note: `${to} no reapareció` }); return }
  let slot = await slotOf(a, gun.item)
  if (slot > 5) {
    // La barra se llenó: cambia de lugar con lo último de la barra.
    await a.evaluate(([from, to]) => { (window as unknown as Win).__amon.test.move(from!, to!, 1) }, [slot, 5])
    await Bun.sleep(600)
    slot = await slotOf(a, gun.item)
  }
  const result: Duel = { biome, gun: gun.name, from, to, won: false, seconds: 0, killer: null, note: '' }
  duels.push(result)
  if (slot < 0 || slot > 5) { result.note = `el arma quedó en la casilla ${slot}`; return }
  await select(a, slot)
  await Bun.sleep(700)
  const loaded = async (): Promise<number> => (await stateOf(a)).inventory[slot]?.extra ?? 0
  const load = async (): Promise<void> => {
    await a.evaluate(() => { (window as unknown as Win).__amon.test.reload() })
    for (let i = 0; i < (gun.reload + 1500) / 150 && await loaded() === 0; i++) await Bun.sleep(150)
    await Bun.sleep(200)
  }
  const started = Date.now()
  let shots = 0, stuck = 0
  while (Date.now() - started < 45_000) {
    const [seen, victim] = await Promise.all([stateOf(a), stateOf(b)])
    if (victim.dead) {
      result.killer = victim.lastDeath?.killerName ?? null
      // Un guardia, un animal o el frío también matan: eso no es una baja de esta arma.
      result.won = result.killer === from
      if (!result.won) result.note = `la mató otro (${result.killer ?? 'nadie'})`
      break
    }
    if (seen.dead) { result.note = `murió quien atacaba (${seen.lastDeath?.killerName ?? 'solo'})`; break }
    if (gun.ammo && await loaded() === 0) { await load(); if (await loaded() === 0) {
      stuck++
      const now = await stateOf(a)
      result.note = `no recargó (${stuck}): ${JSON.stringify({ slot, selected: now.selected, inventory: now.inventory.slice(0, 9).map((s) => [s.item, s.count, s.extra]) })}`
      if (stuck === 4) break
      await select(a, slot)
      continue
    } }
    const target = seen.players.find((p) => p.name === to)
    if (!target) { await Bun.sleep(200); continue }
    if (shots % 2 === 0) void press(b, shots % 4 ? Button.Left : Button.Right, 260).catch(() => undefined)
    await lookAt(a, target.x, target.y + 1.15, target.z)
    if (!gun.ammo && Math.hypot(target.x - seen.x, target.z - seen.z) > 1.7) await press(a, Button.Forward, 180)
    if (gun.gap === 0) {
      await a.evaluate(() => (window as unknown as Win).__amon.test.hold(350))
    } else if (gun.item === 4) {
      // El arco tensa manteniendo Aim (~850 ms) y dispara mientras sigue apretado.
      const aiming = press(a, Button.Aim, 1050)
      await Bun.sleep(810)
      const now = (await stateOf(a)).players.find((p) => p.name === to)
      if (now) await lookAt(a, now.x, now.y + 1.15, now.z)
      await Bun.sleep(40)
      await use(a)
      if (shots === 1) await a.screenshot({ path: join(folder, `${biome}-${gun.name}-${from}.jpg`), type: 'jpeg', quality: 80 })
      await aiming
      await Bun.sleep(gun.gap)
    } else {
      const aiming = gun.ammo ? press(a, Button.Aim, 420) : Promise.resolve()
      if (gun.ammo) {
        await Bun.sleep(320)
        // Mientras subía la mira se movió: se corrige, como cualquiera.
        const now = (await stateOf(a)).players.find((p) => p.name === to)
        if (now) await lookAt(a, now.x, now.y + 1.15, now.z)
        await Bun.sleep(40)
      }
      await use(a)
      if (shots === 1) await a.screenshot({ path: join(folder, `${biome}-${gun.name}-${from}.jpg`), type: 'jpeg', quality: 80 })
      await aiming
      await Bun.sleep(gun.gap)
    }
    shots++
  }
  result.seconds = +((Date.now() - started) / 1000).toFixed(1)
  await Bun.sleep(900)
  if (result.won) await a.screenshot({ path: join(folder, `${biome}-${gun.name}-${from}-fin.jpg`), type: 'jpeg', quality: 80 })
}

/** Lo que se hace entre peleas: correr, saltar, deslizarse, agacharse y vendarse. */
async function wander(pages: Readonly<Record<string, Page>>, ms: number): Promise<void> {
  await Promise.all(Object.values(pages).map(async (page, k) => {
    const until = Date.now() + ms
    let turn = k
    const slot = await slotOf(page, 8)
    if (slot >= 0 && slot < 6) { await select(page, slot); await use(page) }
    while (Date.now() < until && !(await stateOf(page)).dead) {
      turn += 0.7
      await page.evaluate((y) => { (window as unknown as { __amon: { test: { look(yaw: number, pitch: number): void } } }).__amon.test.look(y, 0) }, turn)
      await press(page, Button.Forward | Button.Run, 900)
      await press(page, Button.Forward | Button.Run | Button.Jump, 300)
      await press(page, Button.Forward | Button.Run | Button.Crouch, 500)
    }
  }))
}

await scenario('partida larga', [server], async () => {
  await server.start({ env: { AMON_KIT: 'normal', AMON_GUARDS: 'true' } })
  const pages = { Ana: await enter('Ana', 1), Beto: await enter('Beto', 2) }
  for (const [k, biome] of biomes.entries()) {
    const until = began + minutes * 60_000 * (k + 1) / biomes.length
    server.command('time 10')
    const places = spots.get(biome)!
    for (let round = 0; Date.now() < until; round++) {
      const gun = guns[round % guns.length]!
      const place = places[round % places.length]!
      const swap = Math.floor(round / guns.length) % 2 === 1
      const [from, to] = swap ? ['Beto', 'Ana'] as const : ['Ana', 'Beto'] as const
      if (!filmed.has(gun.name) && round % guns.length % biomes.length === k) {
        filmed.add(gun.name)
        await film(pages[from], `pelea-${gun.name}`, () => duel(biome, gun, from, to, pages, place))
      } else await duel(biome, gun, from, to, pages, place)
      // Quien murió vuelve, y el otro cae después: así los dos arrancan livianos la vuelta siguiente.
      await duel(biome, gun, to, from, pages, place)
      await Promise.all(Object.values(pages).map(back))
      await wander(pages, 5000)
      await measure(biome, pages)
      const last = duels.slice(-2)
      console.log(`${minute().toFixed(1)} min · ${biome} · ${gun.name}: ${last.map((d) => d.won ? `${d.from} en ${d.seconds} s` : `sin baja (${d.note || 'tiempo'})`).join(' · ')} · avisos ${browserErrors.length}`)
    }
  }
  for (const page of Object.values(pages)) check('sigue conectado', await page.evaluate(() => (window as unknown as Win).__amon.net()?.online === true))
  for (const gun of guns) check(`${gun.name}: bajas`, duels.some((d) => d.gun === gun.name && d.won), `${duels.filter((d) => d.gun === gun.name && d.won).length} de ${duels.filter((d) => d.gun === gun.name).length}`)
  check('sin errores en el navegador', browserErrors.length === 0, browserErrors.length)
  await closeAll()
})
