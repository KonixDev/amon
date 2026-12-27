/**
 * Lo que uno le ve hacer al otro, en una partida de verdad: servidor Blood y dos Chrome, los dos con 100 ms de ida y vuelta.
 * Ana hace cosas y Beto la mira; se graba la pantalla de Beto (o la de Ana, con `--propio`).
 *
 *   AMON_SERVIDOR=<binario> [AMON_CLIENT=<cliente>] bun blood/ui/demo/otros.ts <carpeta> <golpes|usar|tocar|pelea|medir> [--propio] [--ropa] [--agachada]
 *
 *   golpes   piedra, hacha, pico, machete, lanza y antorcha contra un árbol
 *   usar     comer, tomar, vendarse, inyectarse y el botiquín; y una venda cortada a la mitad
 *   tocar    forzar una caja, abrirla, levantar una bolsa y colocar un cofre
 *   pelea    Beto le pega a Ana de frente, de costado y de atrás hasta matarla, con una pared a su espalda
 *   medir    ms entre que a Beto le llega el ruido del golpe y que ve caer el brazo, golpe por golpe
 *
 * Cada orden tarda menos de un minuto. Con una versión de antes saca lo mismo: lo que no exista, no se ve.
 */
import { Database } from 'bun:sqlite'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import type { Spot } from '../../../tools/e2e/src/lib.ts'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { TestServer, check, closeAll, eventually, lookAt, scenario, select, stateOf, use } = await import('../../../tools/e2e/src/lib.ts')
const { enter, slowWire } = await import('./reloj.ts')

const words = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const folder = resolve(words[0] ?? '/tmp/amon-otros')
const mode = words[1] ?? 'golpes'
const own = process.argv.includes('--propio')
mkdirSync(folder, { recursive: true })

interface Prop { resourceId: number; kind: number; x: number; y: number; z: number; scale: number }
type Hooks = { __amon: { props?: (reach: number) => Prop[]; test: { props?: (reach: number) => Prop[] } }; __seen: { at: number; id: number; bytes: number[] }[]; __heard: { at: number; length: number }[] }
const near = (page: Page, reach: number): Promise<Prop[]> => page.evaluate((r) => {
  const { __amon: amon } = window as unknown as Hooks
  return (amon.test.props ?? amon.props)?.(r) ?? []
}, reach)

const server = new TestServer(7, 2048)
const db = <T>(run: (d: Database) => T): T => {
  const d = new Database(join(server.dir, 'world.sqlite'))
  try { return run(d) } finally { d.close() }
}

/** Un árbol solo, con lugar alrededor para los dos. Se busca una vez por carpeta. */
async function tree(): Promise<Prop> {
  const file = join(folder, 'arbol.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Prop
  const guide = new TestServer(7, 2048)
  await guide.start()
  const page = await enter('Guia', 9, guide.port)
  await eventually('se ven árboles', () => near(page, 500), (list) => list.length > 200, 20_000)
  await page.waitForTimeout(2000)
  const all = await near(page, 500)
  const { heightAt, createWorld } = await import('../../mundo/index.ts')
  const world = createWorld({ seed: 7, size: 2048 })
  const flat = (p: Prop): number => Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => Math.abs(heightAt(world, p.x + Math.sin(k * 0.785) * 3.5, p.z + Math.cos(k * 0.785) * 3.5) - p.y)))
  const found = all.filter((p) => p.kind <= 2 && p.y > 2 && !all.some((q) => q !== p && Math.hypot(p.x - q.x, p.z - q.z) < 5.5)).toSorted((a, b) => flat(a) - flat(b))[0]
  await closeAll()
  await guide.dispose()
  if (!found) throw new Error('no hay un árbol solo')
  writeFileSync(file, JSON.stringify(found))
  return found
}

const bag = (items: readonly (readonly [number, number, number?])[]): ReturnType<typeof createInventory> => {
  const out = createInventory(30)
  items.forEach(([item, count, extra], i) => { out[i] = { item: item as never, count, extra: extra ?? 0 } })
  return out
}
const at = (p: Prop, turn: number, away: number): Spot => ({ x: p.x + Math.sin(turn) * away, y: p.y + 0.8, z: p.z + Math.cos(turn) * away, yaw: turn })

/** Anota cada mensaje del servidor con su hora. */
const listen = (page: Page): Promise<void> => page.addInitScript(() => {
  const seen: Hooks['__seen'] = []
  Object.assign(window, { __seen: seen })
  const native = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage')!
  Object.defineProperty(WebSocket.prototype, 'onmessage', {
    configurable: true, get: native.get!,
    set(this: WebSocket, call: ((event: MessageEvent<unknown>) => void) | null) {
      native.set!.call(this, call && ((event: MessageEvent<unknown>) => {
        if (event.data instanceof ArrayBuffer) {
          const bytes = new Uint8Array(event.data)
          if (bytes[0] === 112 || bytes[0] === 75) seen.push({ at: performance.now(), id: bytes[0], bytes: [...bytes] })
        }
        call.call(this, event)
      }))
    },
  })
})

/** Graba una página tal como se ve, con la hora de cada cuadro. */
async function film(page: Page, name: string, act: () => Promise<void>): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  const frames: { data: string; at: number }[] = []
  cdp.on('Page.screencastFrame', (f: { data: string; sessionId: number; metadata: { timestamp?: number } }) => {
    frames.push({ data: f.data, at: f.metadata.timestamp ?? 0 })
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined)
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 })
  await act()
  await cdp.send('Page.stopScreencast')
  const raw = join(folder, `cuadros-${name}`)
  rmSync(raw, { recursive: true, force: true })
  mkdirSync(raw, { recursive: true })
  const list: string[] = []
  for (const [k, f] of frames.entries()) {
    writeFileSync(join(raw, `${k}.jpg`), Buffer.from(f.data, 'base64'))
    list.push(`file '${k}.jpg'`, `duration ${Math.max((frames[k + 1]?.at ?? f.at + 0.033) - f.at, 0.001).toFixed(4)}`)
  }
  writeFileSync(join(raw, 'lista.txt'), list.join('\n'))
  const video = join(folder, `${name}.mp4`)
  const made = Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-i', join(raw, 'lista.txt'), '-vf', 'fps=30,scale=1280:-2', '-c:v', 'libx264', '-crf', '23', '-pix_fmt', 'yuv420p', video])
  rmSync(raw, { recursive: true, force: true })
  check(`video de ${name}`, made.exitCode === 0 && existsSync(video), `${frames.length} cuadros`)
}

const Item = { rock: 1, hatchet: 2, pick: 15, machete: 20, spear: 19, torch: 18, bandage: 8, syringe: 28, medkit: 29, can: 60, meat: 75, canteen: 65, box: 35, wood: 9 }
interface Two { ana: Page; beto: Page; target: Prop }

/** Los dos adentro. `beto` = desde dónde mira a Ana, en radianes alrededor de ella, y a cuántos metros. */
async function both(target: Prop, items: ReturnType<typeof bag>, { hp = 100, look = 1.9, away = 2.7, before }: { hp?: number; look?: number; away?: number; before?: (ana: Spot) => void } = {}): Promise<Two> {
  const ana = at(target, 0, 1.15)
  const beto: Spot = { x: ana.x + Math.sin(look) * away, y: ana.y + 0.3, z: ana.z + Math.cos(look) * away, yaw: look }
  server.seedPlayers([{ name: 'Ana', at: ana, hp, inventory: items }, { name: 'Beto', at: beto, inventory: bag(mode === 'pelea' ? [[Item.machete, 1]] : []) }])
  if (before || process.argv.includes('--ropa')) {
    await server.start()
    await server.stop('SIGTERM')
    before?.(ana)
    if (process.argv.includes('--ropa')) db((d) => d.run("INSERT OR REPLACE INTO bodies VALUES (1, ?)", [JSON.stringify({ worn: [66, 68, 70, 71] })]))
  }
  await server.start()
  server.command('time 12')
  const pages = await Promise.all([['Ana', 1], ['Beto', 2]].map(async ([name, token]) => enter(name as string, token as number, await slowWire(server.port, 50), { after: listen })))
  const [a, b] = pages as [Page, Page]
  await a.waitForTimeout(1500)
  const s = await stateOf(a)
  await lookAt(b, s.x, s.y + 1.15, s.z)
  await lookAt(a, target.x, target.y + 1.3, target.z)
  if (process.argv.includes('--agachada')) void a.evaluate(() => (window as unknown as { __amon: { test: { press: (b: number, ms: number) => Promise<void> } } }).__amon.test.press(64, 60_000))
  await a.waitForTimeout(400)
  return { ana: a, beto: b, target }
}
const watched = (t: Two): Page => own ? t.ana : t.beto
const suffix = own ? '-propio' : ''

async function blows(target: Prop): Promise<void> {
  const t = await both(target, bag([[Item.rock, 1], [Item.hatchet, 1], [Item.pick, 1], [Item.machete, 1], [Item.spear, 1], [Item.torch, 1]]))
  await film(watched(t), `golpes${suffix}`, async () => {
    for (let slot = 0; slot < 6; slot++) {
      await select(t.ana, slot)
      await t.ana.evaluate(() => (window as unknown as { __amon: { test: { hold: (ms: number) => Promise<void> } } }).__amon.test.hold(1750))
      await t.ana.waitForTimeout(650)
    }
  })
}

async function uses(target: Prop): Promise<void> {
  const t = await both(target, bag([[Item.can, 2], [Item.meat, 2], [Item.canteen, 1, 4], [Item.bandage, 4], [Item.syringe, 2], [Item.medkit, 1]]), { hp: 4, look: 2.5, away: 2.1 })
  await film(watched(t), `usar${suffix}`, async () => {
    const waits = [2900, 2400, 1700, 2500, 1600, 4400]
    for (let slot = 0; slot < 6; slot++) {
      await select(t.ana, slot)
      await use(t.ana)
      await t.ana.waitForTimeout(waits[slot]!)
      if (slot !== 3) continue
      // Otra venda, y se corta: cambia de objeto a mitad de camino.
      await use(t.ana)
      await t.ana.waitForTimeout(1100)
    }
    await t.ana.waitForTimeout(500)
  })
}

async function touches(target: Prop): Promise<void> {
  let crate = { id: 0, x: 0, y: 0, z: 0 }
  const t = await both(target, bag([[Item.hatchet, 1], [Item.box, 1]]), { look: 2.3, away: 2.6, before: (ana) => {
    db((d) => {
      const value = (key: string): number => (d.query('SELECT value FROM meta WHERE key = ?').get(key) as { value: number }).value
      const next = value('nextId'), now = value('worldMs')
      // Al costado de Ana, donde no la tapa el árbol.
      crate = { id: next, x: ana.x + 1.25, y: ana.y - 0.8, z: ana.z }
      d.run('INSERT INTO pieces (id, piece, tier, x, y, z, yaw, hp, owner, state, placed_at, items, extra) VALUES (?, 66, 1, ?, ?, ?, ?, 1000, 0, 0, ?, ?, ?)', [next, crate.x, crate.y, crate.z, -Math.PI / 2, now, JSON.stringify([[0, 30, 20, 0]]), '{}'])
      d.run('INSERT INTO bags VALUES (?, ?, ?, ?, ?, ?, ?)', [next + 1, 'Ana', ana.x - 0.2, ana.y - 0.75, ana.z + 1.1, now + 86_400_000, JSON.stringify([[0, Item.wood, 50, 0]])])
      d.run("UPDATE meta SET value = ? WHERE key = 'nextId'", [next + 2])
    })
  } })
  await film(watched(t), `tocar${suffix}`, async () => {
    await lookAt(t.ana, crate.x, crate.y + 0.45, crate.z)
    await t.ana.waitForTimeout(500)
    await t.ana.keyboard.down('e')
    await t.ana.waitForTimeout(1900)
    await t.ana.keyboard.up('e')
    await t.ana.keyboard.press('Tab')
    await t.ana.waitForTimeout(700)
    await t.ana.keyboard.press('e')
    await t.ana.waitForTimeout(900)
    await t.ana.keyboard.press('Tab')
    const s = await stateOf(t.ana)
    await lookAt(t.ana, s.x - 0.2, s.y + 0.2, s.z + 1.1)
    await t.ana.waitForTimeout(500)
    await t.ana.keyboard.press('e')
    await t.ana.waitForTimeout(1100)
    await select(t.ana, 1)
    // Donde el juego diga que entra.
    for (const [dx, dz] of [[-1.6, 0.3], [-1.3, 1.2], [0.2, 1.8], [-2, 0.8], [1.2, 1.7]] as const) {
      await lookAt(t.ana, s.x + dx, s.y, s.z + dz)
      await t.ana.waitForTimeout(250)
      if ((await stateOf(t.ana) as unknown as { build: { code: number } | null }).build?.code === 0) break
    }
    await t.ana.evaluate(() => { (window as unknown as { __amon: { test: { place: () => void } } }).__amon.test.place() })
    await t.ana.waitForTimeout(900)
  })
  const placed = (await stateOf(t.ana) as unknown as { pieces: { piece: number }[] }).pieces.some((p) => p.piece === 32)
  check('el cofre quedó puesto', placed)
}

async function fight(target: Prop): Promise<void> {
  const t = await both(target, bag([[Item.hatchet, 1]]), { look: 0, away: 1.5 })
  await film(watched(t), `pelea${suffix}`, async () => {
    for (let k = 0; k < 9 && !(await stateOf(t.ana) as unknown as { dead: boolean }).dead; k++) {
      const s = await stateOf(t.ana)
      await lookAt(t.beto, s.x, s.y + 1.3, s.z)
      // Ana se va dando vuelta: el golpe le entra de atrás, de costado y de frente.
      await t.ana.evaluate((yaw) => { (window as unknown as { __amon: { test: { look: (y: number, p: number) => void } } }).__amon.test.look(yaw, 0) }, [0, 1.57, 3.14][k % 3]!)
      await t.ana.waitForTimeout(350)
      await use(t.beto)
      await t.beto.waitForTimeout(800)
    }
    await t.beto.waitForTimeout(1800)
  })
  check('Ana murió', (await stateOf(t.ana) as unknown as { dead: boolean }).dead)
}

/** Los números de `amon.game.swing_of`. */
const CONTACT: readonly (readonly [string, number])[] = [['piedra', 240], ['hacha', 290], ['pico', 370], ['machete', 180], ['lanza', 280], ['antorcha', 250]]
async function measure(target: Prop): Promise<void> {
  const t = await both(target, bag([[Item.rock, 1], [Item.hatchet, 1], [Item.pick, 1], [Item.machete, 1], [Item.spear, 1], [Item.torch, 1]]))
  // Al suelo: el árbol no aguanta seis herramientas.
  const s = await stateOf(t.ana)
  await lookAt(t.ana, s.x, s.y, s.z + 0.8)
  for (const [slot, [name, contact]] of CONTACT.entries()) {
    await select(t.ana, slot)
    await t.beto.evaluate(() => { (window as unknown as Hooks).__seen.length = 0 })
    for (let k = 0; k < 4; k++) { await use(t.ana); await t.ana.waitForTimeout(1050) }
    const seen = await t.beto.evaluate(() => (window as unknown as Hooks).__seen)
    const starts = seen.filter((m) => m.id === 112 && m.bytes[5] === 1), hits = seen.filter((m) => m.id === 112 && m.bytes[5] === 2), noise = seen.filter((m) => m.id === 75)
    // El brazo ajeno cae `contact` después de que llegó el aviso, o cuando llega el final si viene más tarde.
    const off = starts.map((s, k) => {
      const hit = hits[k]?.at ?? Infinity, loud = noise.find((m) => m.at >= s.at)?.at ?? Infinity
      return Math.round(Math.min(Math.max(s.at + contact, hit), s.at + contact + 140) - loud)
    })
    check(`${name}: se ven los cuatro golpes, y el brazo cae con el ruido (±60 ms)`, off.length === 4 && off.every((n) => Math.abs(n) <= 60), off)
  }
}

const target = await tree()
await scenario(`otros ${mode}`, [server], async () => {
  if (mode === 'golpes') await blows(target)
  else if (mode === 'usar') await uses(target)
  else if (mode === 'tocar') await touches(target)
  else if (mode === 'pelea') await fight(target)
  else if (mode === 'medir') await measure(target)
  else throw new Error(`no hay «${mode}»`)
})
