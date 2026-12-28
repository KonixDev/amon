/**
 * Cómo se ve tirar: cada arma contra madera, piedra, metal, tierra y agua, en una partida de verdad y con el reloj de la página
 * parado, así cada cuadro es de 33 ms aunque la máquina tarde más. Con el servidor y el cliente de otra versión, la de antes.
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/tiros.ts <carpeta> [video] [pistola escopeta …]
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/tiros.ts <carpeta> calma             con «menos movimiento», nada sacude la cámara
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/tiros.ts <carpeta> blanco            acertarle a otro: marca, sangre y muerte
 *   AMON_SERVIDOR=… AMON_BOTS=<binario> bun blood/ui/demo/tiros.ts <carpeta> rafaga    ocho a los tiros alrededor: cuánto tarda cada cuadro
 * `--noche` lo filma a oscuras; `--mira`, apuntando. Deja un video por arma y una tira de cuadros.
 */
import { Database } from 'bun:sqlite'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { addItem, createInventory } = await import('../../../shared/src/game/index.ts')
const { Button, ItemId, Tier } = await import('../../../shared/src/protocol/index.ts')
const { TestServer, check, closeAll, lookAt, scenario, select, stateOf } = await import('../../../tools/e2e/src/lib.ts')
const { enter, join: rejoin } = await import('./reloj.ts')

const words = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const folder = resolve(words[0] ?? '/tmp/amon-tiros')
const MODES = ['video', 'calma', 'blanco', 'rafaga'] as const
const mode = MODES.find((m) => m === words[1]) ?? 'video'
const only = words.slice(1).filter((w) => !(MODES as readonly string[]).includes(w))
const night = process.argv.includes('--noche'), aimed = process.argv.includes('--mira')
mkdirSync(folder, { recursive: true })

/** `burst` = ms con el gatillo apretado; `each` = cuántos entran por carga. */
const GUNS = [
  { name: 'pistola', item: ItemId.Pistol9mm, full: 12, burst: 0, reload: 2000 },
  { name: 'escopeta', item: ItemId.Shotgun, full: 2, burst: 0, reload: 2800 },
  { name: 'subfusil', item: ItemId.Smg, full: 24, burst: 330, reload: 2400 },
  { name: 'cerrojo', item: ItemId.BoltRifle, full: 5, burst: 0, reload: 3200, cycle: 1600 },
  { name: 'fusil', item: 52, full: 30, burst: 330, reload: 3000 },
  { name: 'cano', item: ItemId.PipePistol, full: 1, burst: 0, reload: 2000 },
] as const
const chosen = GUNS.filter((g) => only.length === 0 || only.includes(g.name))
const STEP = 1000 / 30

interface Count { bullets: number; splashes: number; holes: number }
interface Place { x: number; y: number; z: number }
interface Range { at: Place; targets: { name: string; at: Place }[]; walls: { tier: number; at: Place; yaw: number }[] }
type Hooks = { __clock: { freeze: () => void; step: (ms: number) => void; run: () => void }; __amon: { player: () => Place & { yaw: number; pitch: number }; test: Record<string, (...a: unknown[]) => unknown> } }

/** Una orilla llana: el agua adelante y tres paredes atrás. Se busca una vez por carpeta. */
async function range(): Promise<Range> {
  const file = join(folder, 'lugar.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Range
  const { biomeAt, createWorld, generateSector, heightAt, sitesOf, waterLevelAt } = await import('../../mundo/index.ts')
  const world = createWorld({ seed: 7, size: 2048 })
  const sites = sitesOf(world)
  const ground = (x: number, z: number): Place => ({ x, y: heightAt(world, x, z), z })
  let best: Range | null = null, least = Infinity
  for (let z = -900; z <= 900; z += 12) for (let x = -900; x <= 900; x += 12) {
    const at = ground(x, z)
    if (at.y < 0.8 || at.y > 40 || waterLevelAt(world, x, z) !== null || biomeAt(world, x, z)[0] < 0.6) continue
    if (sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.radius + 25)) continue
    for (let k = 0; k < 12; k++) {
      const a = k * Math.PI / 6
      const far = (turn: number, d: number): Place => ground(x + Math.sin(a + turn) * d, z + Math.cos(a + turn) * d)
      const wet = far(0, 9), level = waterLevelAt(world, wet.x, wet.z)
      if (level === null || level - wet.y < 0.4) continue
      const spots = [-2.1, Math.PI, 2.1].map((t) => far(t, 4.6))
      const uneven = Math.max(...spots.map((p) => Math.abs(p.y - at.y)), Math.abs(far(1.15, 5).y - at.y) * 0.5)
      if (uneven >= least || uneven > 1.3) continue
      const { props } = generateSector(world, Math.floor((x + 1024) / 64), Math.floor((z + 1024) / 64))
      let close = false
      for (let i = 0; i < props.count; i++) close ||= Math.hypot(props.x[i]! - x, props.z[i]! - z) < 9
      if (close) continue
      least = uneven
      const walls = spots.map((p, i) => ({ tier: [Tier.Wood, Tier.Stone, Tier.Metal][i]!, at: { ...p, y: Math.min(p.y, at.y) - 0.1 }, yaw: Math.atan2(p.x - x, p.z - z) }))
      const dirt = far(1.15, 5)
      best = { at, walls, targets: [...['madera', 'piedra', 'metal'].map((name, i) => ({ name, at: { ...spots[i]!, y: at.y + 1.45 } })), { name: 'tierra', at: dirt }, { name: 'agua', at: { ...wet, y: level } }] }
    }
  }
  if (!best) throw new Error('no hay una orilla llana en esta isla')
  writeFileSync(file, JSON.stringify(best))
  return best
}

const server = new TestServer(7, 2048)
const spot = await range()
const kit = (): ReturnType<typeof createInventory> => {
  let bag = createInventory(30)
  GUNS.forEach((g, i) => { bag[i] = { item: g.item, count: 1, extra: g.full } })
  for (const [ammo, count] of [[ItemId.Ammo9mm, 100], [ItemId.Ammo762, 100], [ItemId.Shell, 40]] as const) bag = addItem(bag, ammo, count, 0).inventory
  return bag
}
const step = (page: Page): Promise<void> => page.evaluate((ms) => { (window as unknown as Hooks).__clock.step(ms) }, STEP)
const order = (page: Page, name: string, ...args: unknown[]): Promise<void> => page.evaluate(([n, a]) => { void (window as unknown as Hooks).__amon.test[n as string]!(...a as unknown[]) }, [name, args] as const)

/** Gira hacia `to` como lo llevaría una mano. `photo` saca cada cuadro. */
async function turnTo(page: Page, to: Place, frames: number, photo: () => Promise<void>): Promise<void> {
  const p = await page.evaluate(() => (window as unknown as Hooks).__amon.player())
  const yaw = Math.atan2(p.x - to.x, p.z - to.z), pitch = Math.atan2(to.y - (p.y + 1.65), Math.hypot(to.x - p.x, to.z - p.z))
  const turn = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw))
  for (let i = 1; i <= frames; i++) {
    const k = i / frames, s = k * k * (3 - 2 * k)
    await order(page, 'look', p.yaw + turn * s, p.pitch + (pitch - p.pitch) * s)
    await photo()
  }
}

async function film(page: Page): Promise<void> {
  for (const gun of chosen) {
    let n = 0, left: number = gun.full
    const marks: number[] = []
    const photo = async (): Promise<void> => {
      await step(page)
      await page.screenshot({ path: join(folder, `${gun.name}-${String(n++).padStart(3, '0')}.jpg`), type: 'jpeg', quality: 88 })
    }
    await select(page, GUNS.indexOf(gun))
    await lookAt(page, spot.targets[0]!.at.x, spot.targets[0]!.at.y, spot.targets[0]!.at.z)
    await page.waitForTimeout(700)
    await page.evaluate(() => { (window as unknown as Hooks).__clock.freeze() })
    if (aimed) await order(page, 'press', Button.Aim, 600_000)
    for (const target of spot.targets) {
      if (left === 0) {
        // El servidor cuenta la recarga con su reloj: se lo espera, y la página avanza lo mismo sin filmar.
        await order(page, 'reload')
        const from = Date.now()
        for (let t = 0; t < gun.reload + 200; t += STEP) await step(page)
        await page.waitForTimeout(Math.max(gun.reload + 250 - (Date.now() - from), 0))
        left = gun.full
      }
      // El cerrojo tarda más que lo que se filma: se lo espera sin filmar, también en el servidor.
      if ('cycle' in gun) {
        for (let t = 0; t < gun.cycle; t += STEP) await step(page)
        await page.waitForTimeout(gun.cycle)
      }
      await turnTo(page, target.at, 6, photo)
      marks.push(n)
      const before = await page.evaluate(() => (window as unknown as Hooks).__amon.test['sway']?.() as Count | undefined)
      await order(page, 'click')
      for (let k = 0; k < (gun.burst > 0 ? 26 : 22); k++) {
        if (k * STEP >= gun.burst) await order(page, 'release')
        await photo()
      }
      if (gun.burst === 0) left--
      const now = await page.evaluate(() => (window as unknown as Hooks).__amon.test['sway']?.() as Count | undefined)
      // Una versión de antes de los tiros no lo cuenta.
      if (!before || !now) continue
      const seen = target.name === 'agua' ? now.splashes - before.splashes : now.bullets - before.bullets
      check(`${gun.name} contra ${target.name}: se ve`, seen > 0, { impactos: now.bullets - before.bullets, chorros: now.splashes - before.splashes, marcas: now.holes - before.holes })
    }
    await page.evaluate(() => { (window as unknown as Hooks).__clock.run() })
    // Por blanco: el tiro, el cuadro siguiente, la nube y lo que queda.
    const picked = marks.flatMap((m) => [0, 1, 4, 9, 20].map((k) => m + k)).map((k) => `eq(n\\,${k})`).join('+')
    const made = Bun.spawnSync(['bash', '-c', `cd '${folder}' && ffmpeg -v error -y -framerate 30 -i '${gun.name}-%03d.jpg' -c:v libx264 -crf 20 -pix_fmt yuv420p '${gun.name}.mp4' && ffmpeg -v error -y -framerate 30 -i '${gun.name}-%03d.jpg' -vf "select='${picked}',crop=800:600,scale=400:-1,tile=5x5:padding=3" -fps_mode passthrough -frames:v 1 'tira-${gun.name}.jpg' && rm '${gun.name}'-[0-9][0-9][0-9].jpg`], { stderr: 'inherit' })
    check(`${gun.name}: video y tira`, made.exitCode === 0 && existsSync(join(folder, `${gun.name}.mp4`)), `${n} cuadros`)
  }
}

/** La cámara de cada cuadro después de un tiro: con «menos movimiento» solo queda el retroceso de la puntería. */
async function calm(page: Page): Promise<void> {
  type Pose = { roll: number; pitch: number; back: number; wide: number; bullets: number; splashes: number }
  for (const reduced of [false, true]) {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' })
    // Se lee al abrir la página: hay que entrar de nuevo.
    if (reduced) await rejoin(page, 'Ana', server.port)
    await lookAt(page, spot.targets[3]!.at.x, spot.targets[3]!.at.y, spot.targets[3]!.at.z)
    await page.waitForTimeout(1500)
    for (const gun of chosen) {
      await select(page, GUNS.indexOf(gun))
      if (reduced && gun.full === 1) {
        await order(page, 'reload')
        await page.waitForTimeout(gun.reload + 400)
      }
      await page.waitForTimeout(900)
      const { most, hits } = await page.evaluate(async () => {
        const { test } = (window as unknown as Hooks).__amon
        const before = test['sway']!() as Pose
        test['use']!()
        let most = 0
        const until = performance.now() + 350
        while (performance.now() < until) {
          await new Promise((done) => { requestAnimationFrame(done) })
          const pose = test['sway']!() as Pose
          most = Math.max(most, Math.abs(pose.roll) * 57.3, Math.abs(pose.pitch - before.pitch) * 57.3, pose.back * 100, pose.wide * 100)
        }
        await new Promise((done) => { setTimeout(done, 300) })
        const after = test['sway']!() as Pose
        return { most, hits: after.bullets + after.splashes - before.bullets - before.splashes }
      })
      check(`${gun.name}: salió el tiro`, hits > 0, hits)
      check(`${gun.name}: ${reduced ? 'con menos movimiento no se mueve' : 'sacude'}`, reduced ? most < 0.02 : most > 0.05, +most.toFixed(3))
    }
  }
}

/** Beto, parado delante: el fusil lo baja y se ve cada aviso. */
async function duel(page: Page): Promise<void> {
  await enter('Beto', 2, server.port)
  await select(page, 4)
  const beto = (await stateOf(page)).players.find((p) => p.name === 'Beto')
  if (!beto) { check('se ve a Beto', false); return }
  await lookAt(page, beto.x, beto.y + 1.2, beto.z)
  await page.waitForTimeout(800)
  let n = 0
  await page.evaluate(() => { (window as unknown as Hooks).__clock.freeze() })
  let seen = 0, killed = 0
  for (let shot = 0; shot < 6; shot++) {
    await lookAt(page, beto.x, beto.y + (shot === 1 ? 1.72 : 1.2), beto.z)
    await order(page, 'click')
    for (let k = 0; k < 13; k++) {
      await order(page, 'release')
      await step(page)
      await page.waitForTimeout(12)
      await page.screenshot({ path: join(folder, `blanco-${String(n++).padStart(3, '0')}.jpg`), type: 'jpeg', quality: 88 })
      const mark = await page.evaluate(() => document.querySelector('.hitmark')?.className ?? '')
      if (mark) seen++
      if (mark.includes('killed')) killed++
    }
  }
  await page.evaluate(() => { (window as unknown as Hooks).__clock.run() })
  Bun.spawnSync(['bash', '-c', `cd '${folder}' && ffmpeg -v error -y -framerate 30 -i 'blanco-%03d.jpg' -c:v libx264 -crf 20 -pix_fmt yuv420p blanco.mp4 && ffmpeg -v error -y -framerate 30 -i 'blanco-%03d.jpg' -vf "select='not(mod(n\\,3))',crop=480:360,tile=6x4:padding=3" -fps_mode passthrough -frames:v 1 tira-blanco.jpg && rm blanco-[0-9][0-9][0-9].jpg`])
  check('se ve la marca al acertar y al matar', seen > 0 && killed > 0, { seen, killed })
}

/** Ocho bots peleando alrededor y uno mismo con el fusil a fondo: lo que tarda cada cuadro, quieto y en plena ráfaga. Cuarenta segundos. */
const CROWD = 8
async function barrage(): Promise<void> {
  const program = process.env['AMON_BOTS']
  if (!program) throw new Error('falta AMON_BOTS: el binario de los jugadores simulados')
  const page = await enter('Ana', 1, server.port, { before: async (p) => {
    await p.addInitScript(() => {
      const frames: number[] = [], cpu: number[] = [], real = performance.now.bind(performance), next = window.requestAnimationFrame.bind(window)
      let last = 0
      window.requestAnimationFrame = (call) => next((time) => {
        if (last > 0) frames.push(time - last)
        last = time
        const from = real()
        call(time)
        cpu.push(real() - from)
      })
      Object.assign(window, { __meter: { take: () => [frames.splice(0), cpu.splice(0)] } })
    })
  } })
  const take = (): Promise<[number[], number[]]> => page.evaluate(() => (window as unknown as { __meter: { take: () => [number[], number[]] } }).__meter.take())
  const sum = (list: number[]): { medio: number; p95: number; n: number } => {
    const s = list.toSorted((a, b) => a - b)
    return { medio: +(s.reduce((n, v) => n + v, 0) / s.length).toFixed(2), p95: +(s[Math.floor(s.length * 0.95)] ?? 0).toFixed(2), n: s.length }
  }
  await select(page, 4)
  await lookAt(page, spot.targets[3]!.at.x, spot.targets[3]!.at.y + 1.2, spot.targets[3]!.at.z)
  await page.waitForTimeout(6000)
  await take()
  await page.waitForTimeout(6000)
  const [quiet, quietCpu] = await take()
  const bots = Bun.spawn([program, '--url', `ws://127.0.0.1:${server.port}/ws`, '--count', String(CROWD), '--fixed', '2', '--mode', 'pelear', '--seconds', '24'], { stdout: 'ignore', stderr: 'inherit' })
  await page.waitForTimeout(6000)
  await take()
  const from = Date.now()
  while (Date.now() - from < 12_000) {
    await page.evaluate(() => { void (window as unknown as { __amon: { test: { hold: (ms: number) => Promise<void> } } }).__amon.test.hold(2600) })
    await page.waitForTimeout(2700)
    await order(page, 'reload')
    await page.waitForTimeout(400)
  }
  const [busy, busyCpu] = await take()
  await page.screenshot({ path: join(folder, 'rafaga.jpg'), type: 'jpeg', quality: 88 })
  console.log(JSON.stringify({ quieto: { cuadro: sum(quiet), procesador: sum(quietCpu) }, rafaga: { cuadro: sum(busy), procesador: sum(busyCpu) } }))
  check('había con quien pelear', (await stateOf(page)).players.length >= CROWD - 1)
  bots.kill()
  await bots.exited
}

await scenario('tiros', [server], async () => {
  const ahead = spot.targets[3]!.at
  // Con mucha munición y sin que se lastimen: la pelea no se termina.
  const armed = createInventory(30).map((slot, i) => i === 0 ? { item: ItemId.Pistol9mm, count: 1, extra: 12 } : i > 5 && i < 12 ? { item: ItemId.Ammo9mm, count: 100, extra: 0 } : slot)
  const crowd = Array.from({ length: CROWD }, (_, i) => {
    const a = i / CROWD * Math.PI * 2
    return { name: `Bot${i}`, at: { x: ahead.x + Math.sin(a) * 2.5, y: ahead.y + 1, z: ahead.z + Math.cos(a) * 2.5 }, inventory: armed }
  })
  server.seedPlayers([
    { name: 'Ana', at: { ...spot.at, y: spot.at.y + 0.2 }, inventory: kit() },
    ...(mode === 'rafaga' ? crowd : [{ name: 'Beto', at: { ...ahead, y: ahead.y + 0.3 } }]),
  ])
  await server.start()
  await server.stop('SIGTERM')
  const d = new Database(join(server.dir, 'world.sqlite'))
  let id = 500
  for (const { tier, at, yaw } of spot.walls) d.run('INSERT INTO pieces (id, piece, tier, x, y, z, yaw, hp, owner, state, placed_at, items, extra) VALUES (?, 2, ?, ?, ?, ?, ?, 1000, 1, 0, 0, ?, ?)', [id++, tier, at.x, at.y, at.z, yaw, '[]', '{}'])
  d.run("UPDATE meta SET value = '1000' WHERE key = 'nextId'")
  d.close()
  if (mode === 'rafaga') {
    const file = join(server.dir, 'server.json')
    writeFileSync(file, JSON.stringify({ ...(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as object : {}), pvp: false }))
  }
  await server.start()
  server.command(night ? 'time 0' : 'time 11')
  if (mode === 'rafaga') {
    await barrage()
    await closeAll()
    return
  }
  const page = await enter('Ana', 1, server.port)
  await page.waitForTimeout(1500)
  if (mode === 'calma') await calm(page)
  else if (mode === 'blanco') await duel(page)
  else await film(page)
  await closeAll()
})
