/**
 * Abrir cajas, cofres, puertas y bolsas en una partida de verdad: servidor Blood y Chrome.
 *
 *   AMON_SERVIDOR=<binario> [AMON_CLIENT=<cliente>] bun blood/ui/demo/tocar.ts <carpeta> <orden>
 *
 *   tiras [puerta cofre cofre-grande chatarra militar elite bolsa]   abrir y cerrar cada una, cuadro por cuadro
 *   video <cual>   abrir, esperar, tomar algo y cerrar, a 30 cuadros por segundo
 *   colocar        una pared y un cofre que asientan, y la pared que pasa a piedra y a metal, cuadro por cuadro
 *   medir          dos jugadores y 100 ms de ida y vuelta: quién ve la tapa, forzar, tomar todo, reiniciar
 *   fps            cuadros por segundo en un bosque denso, quieto y talando sin parar (~1 minuto; imprime un JSON)
 *
 * Anda igual con una versión de antes de las tapas y de forzar: el reloj lo maneja la página, y la E se mantiene solo si el
 * juego lo pide. Las cosas se agregan a la partida guardada, en un llano y de día: en las salas hay puerta, radiación y poca luz.
 */
import { Database } from 'bun:sqlite'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import type { Spot } from '../../../tools/e2e/src/lib.ts'
import type { Clock } from './reloj.ts'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { ItemId } = await import('../../../shared/src/protocol/index.ts')
const { TestServer, browserErrors, check, closeAll, eventually, lookAt, scenario, select, stateOf, use, walkTo } = await import('../../../tools/e2e/src/lib.ts')
const { enter, join: joinGame, slowWire } = await import('./reloj.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-tocar')
const mode = process.argv[3] ?? 'tiras'
const only = process.argv.slice(4)
mkdirSync(folder, { recursive: true })

const [OPEN, FORCED] = [1, 16]
const Item = { bandage: 8, wood: 9, stone: 10, ammo762: 27, medkit: 29, scrap: 30, metal: 31, bolt: 25, red: 50, rifle: 52 }
/** Los mensajes del servidor que contestan a la E. */
const Reply = { update: 70, container: 85 }

type Name = 'puerta' | 'cofre' | 'cofre-grande' | 'chatarra' | 'militar' | 'elite' | 'bolsa'
/** `tall` = a qué altura se mira, `force` y `lid` = lo que dice `blood/game/lids.blood`, `items` = casilla, objeto, cantidad, extra. */
interface Kind { piece: number; tall: number; force: number; lid: number; items: number[][] }
const KINDS: Record<Name, Kind> = {
  puerta: { piece: 11, tall: 1.25, force: 0, lid: 0, items: [] },
  cofre: { piece: 32, tall: 0.45, force: 0, lid: 230, items: [[0, Item.wood, 400, 0], [1, Item.stone, 250, 0], [2, Item.bandage, 3, 0]] },
  'cofre-grande': { piece: 33, tall: 0.7, force: 0, lid: 290, items: [[0, Item.wood, 1000, 0], [1, Item.stone, 800, 0], [2, Item.metal, 300, 0], [3, Item.bolt, 1, 5], [8, Item.medkit, 2, 0]] },
  chatarra: { piece: 65, tall: 0.55, force: 600, lid: 270, items: [[0, Item.scrap, 8, 0], [1, Item.metal, 25, 0], [2, Item.bandage, 1, 0]] },
  militar: { piece: 66, tall: 0.55, force: 1200, lid: 330, items: [[0, Item.scrap, 45, 0], [1, Item.ammo762, 40, 0], [2, Item.medkit, 1, 0], [3, Item.metal, 60, 0]] },
  elite: { piece: 67, tall: 0.6, force: 2000, lid: 420, items: [[0, Item.scrap, 80, 0], [1, Item.rifle, 1, 30], [2, Item.red, 1, 0], [3, Item.ammo762, 60, 0], [4, Item.medkit, 2, 0]] },
  bolsa: { piece: 0, tall: 0.1, force: 0, lid: 0, items: [[0, Item.wood, 120, 0], [1, Item.stone, 40, 0]] },
}
const NAMES = Object.keys(KINDS) as Name[]
const isName = (name: string): name is Name => name in KINDS

interface Place { x: number; y: number; z: number }
interface Thing extends Place { name: Name; kind: Kind; id: number }
interface Live { id: number; piece: number; state: number; pos: Place }
interface Slot { item: number; count: number; extra: number }
interface Seen {
  x: number; y: number; z: number; dead: boolean; hp: number; panel: string; pieces: Live[]; bags: { id: number }[]; inventory: Slot[]
  target: { id: number; tap: string | null } | null; container: { pieceId: number; slots: Slot[] } | null
  resources: { resourceId: number; hp: number }[]
}
interface Shown { at: number; on: boolean }
interface Arrived { at: number; id: number }
interface Wire { hold: (on: boolean) => void; has: (id: number) => boolean; deliver: () => void }
type Test = Record<string, (...args: unknown[]) => unknown>
type Hooks = { __clock: Clock; __wire: Wire; __arrived: Arrived[]; __panel: Shown[]; __keys: Arrived[]; __amon: { test: Test; stats?: () => unknown } }

const server = new TestServer(7, 2048)
const db = <T>(run: (d: Database) => T): T => {
  const d = new Database(join(server.dir, 'world.sqlite'))
  try { return run(d) } finally { d.close() }
}
const seen = (page: Page): Promise<Seen> => stateOf(page) as unknown as Promise<Seen>
const call = (page: Page, name: string, ...args: unknown[]): Promise<void> =>
  page.evaluate(([n, a]) => { (window as unknown as Hooks).__amon.test[n as string]!(...a as unknown[]) }, [name, args] as const)
const live = (s: Seen, id: number): number => s.pieces.find((p) => p.id === id)?.state ?? -1
const count = (slots: readonly Slot[], item: number): number => slots.reduce((n, s) => n + (s.item === item ? s.count : 0), 0)
/** A `away` metros del medio de la cosa, por el frente (todas miran a −z); `side` corre hacia +x. */
const before = (at: Place, away: number, side = 0): { x: number; z: number; yaw: number } => ({ x: at.x + side, z: at.z - away, yaw: Math.PI })

// ───────────────────────────── el lugar ─────────────────────────────

interface Ground { pads: Place[]; tree: Place & { kind: number; scale: number; around: number } }

/** Siete lugares llanos y sin nada cerca, y el árbol con más árboles alrededor. Se buscan una vez por carpeta. */
async function ground(): Promise<Ground> {
  const file = join(folder, 'lugares.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Ground
  const { biomeAt, createWorld, generateSector, heightAt, sitesOf, reservedSitesOf, waterLevelAt } = await import('../../mundo/index.ts')
  const world = createWorld({ seed: 7, size: 2048 })
  const busy = [...sitesOf(world), ...reservedSitesOf(world)]
  const props: { kind: number; x: number; y: number; z: number; scale: number }[] = []
  for (let sz = 0; sz < 32; sz++) for (let sx = 0; sx < 32; sx++) {
    const { props: p } = generateSector(world, sx, sz)
    for (let i = 0; i < p.count; i++) props.push({ kind: p.kind[i]!, x: p.x[i]!, y: p.y[i]!, z: p.z[i]!, scale: p.scale[i]! })
  }
  const cells = new Map<string, typeof props>()
  const cell = (x: number, z: number): string => `${Math.floor(x / 16)},${Math.floor(z / 16)}`
  for (const p of props) cells.set(cell(p.x, p.z), [...cells.get(cell(p.x, p.z)) ?? [], p])
  const near = (x: number, z: number, reach: number): typeof props => {
    const out: typeof props = []
    for (let dz = -reach; dz < reach + 16; dz += 16) for (let dx = -reach; dx < reach + 16; dx += 16) out.push(...cells.get(cell(x + dx, z + dz)) ?? [])
    return [...new Set(out)].filter((p) => Math.hypot(p.x - x, p.z - z) < reach)
  }
  const free = (x: number, z: number): boolean => !busy.some((s) => Math.hypot(s.x - x, s.z - z) < s.radius + 20)
  const mild = (x: number, z: number): boolean => biomeAt(world, x, z)[0] > 0.6

  /** De lo más bajo a lo más alto de los 4 × 7 m que ocupan la cosa y quien la mira. */
  const range = (x: number, z: number): [low: number, high: number] => {
    const all: number[] = []
    for (let dz = -4; dz <= 3; dz++) for (let dx = -2; dx <= 2; dx++) all.push(heightAt(world, x + dx, z + dz))
    return [Math.min(...all), Math.max(...all)]
  }
  const flat: Place[] = []
  for (let z = -800; z <= 800; z += 8) for (let x = -800; x <= 800; x += 8) {
    const y = heightAt(world, x, z)
    // Ni árboles alrededor: harían sombra encima.
    if (y < 3 || y > 80 || waterLevelAt(world, x, z) !== null || !free(x, z) || !mild(x, z) || near(x, z, 4.5).length > 0 || near(x, z, 12).some((p) => p.kind <= 3)) continue
    const [low, high] = range(x, z)
    if (high - low < 0.8) flat.push({ x, y: high, z })
  }
  // El grupo más junto: así ya está cargado lo que rodea a todos.
  let pads: Place[] = [], best = Infinity
  for (const from of flat) {
    const close = flat.toSorted((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z)).slice(0, NAMES.length)
    const spread = Math.hypot(close.at(-1)!.x - from.x, close.at(-1)!.z - from.z)
    if (spread < best) [pads, best] = [close, spread]
  }
  let tree: Ground['tree'] | null = null
  for (const p of props) {
    if (p.kind !== 0 || !free(p.x, p.z) || !mild(p.x, p.z) || Math.max(Math.abs(p.x), Math.abs(p.z)) > 850) continue
    const spot = stand(p)
    if (Math.abs(heightAt(world, spot.x, spot.z) - p.y) > 0.4 || near(spot.x, spot.z, 1.5).length > (Math.hypot(spot.x - p.x, spot.z - p.z) < 1.5 ? 1 : 0)) continue
    const around = near(p.x, p.z, 45).filter((q) => q.kind <= 3).length
    if (around > (tree?.around ?? 0)) tree = { ...p, around }
  }
  if (pads.length < NAMES.length || !tree) throw new Error('no hay lugar en esta isla')
  const out = { pads, tree }
  writeFileSync(file, JSON.stringify(out))
  return out
}
const stand = (p: Place & { scale: number }): Spot => ({ x: p.x, y: p.y + 0.5, z: p.z + 0.24 * p.scale + 0.8, yaw: 0 })

/** Deja la partida lista, con el servidor apagado: las siete cosas puestas, y cada jugador donde se pida. */
async function prepare(pads: Place[], players: { name: string; items: number[][] }[]): Promise<Record<Name, Thing>> {
  server.seedPlayers(players.map(({ name }, i) => ({ name, at: { x: i, y: 40, z: 0 }, inventory: createInventory(30) })))
  await server.start()
  await server.stop('SIGTERM')
  return db((d) => {
    const meta = (key: string): number => (d.query('SELECT value FROM meta WHERE key = ?').get(key) as { value: number }).value
    let next = meta('nextId')
    const now = meta('worldMs')
    const add = (piece: number, at: Place, owner: number, items: number[][], hp = 1000): number => {
      d.run('INSERT INTO pieces (id, piece, tier, x, y, z, yaw, hp, owner, state, placed_at, items, extra) VALUES (?, ?, 1, ?, ?, ?, 0, ?, ?, 0, ?, ?, ?)',
        [next, piece, at.x, at.y, at.z, hp, owner, now, JSON.stringify(items), '{}'])
      return next++
    }
    const out = {} as Record<Name, Thing>
    for (const [i, name] of NAMES.entries()) {
      const kind = KINDS[name], pad = pads[i]!
      // Todo va sobre dos cimientos: el pasto no tapa nada, y quien mira se para en el de adelante.
      const y = pad.y, top = y + 0.3
      add(1, { x: pad.x, y, z: pad.z + 1.5 }, 1, [], 200)
      add(1, { x: pad.x, y, z: pad.z - 1.5 }, 1, [], 200)
      const at = { x: pad.x, y: top, z: name === 'puerta' ? pad.z : pad.z + 0.6 }
      let id: number
      if (name === 'bolsa') {
        id = next++
        d.run('INSERT INTO bags VALUES (?, ?, ?, ?, ?, ?, ?)', [id, 'Ana', at.x, at.y, at.z, now + 86_400_000, JSON.stringify(kind.items)])
      } else if (name === 'puerta') {
        // El marco, en el borde que comparten los cimientos; la bisagra, a un costado del hueco.
        add(5, at, 1, [], 200)
        id = add(kind.piece, { ...at, x: at.x - 0.55 }, 1, [], 200)
      } else id = add(kind.piece, at, kind.force > 0 ? 0 : 1, kind.items, kind.force > 0 ? 1000 : 100)
      out[name] = { ...at, name, kind, id }
    }
    d.run("UPDATE meta SET value = ? WHERE key = 'nextId'", [next])
    for (const [i, { items }] of players.entries()) d.run('UPDATE players SET inventory = ? WHERE id = ?', [JSON.stringify(items), i + 1])
    return out
  })
}
/** Muda a un jugador en la partida guardada, sano y con el servidor apagado. */
const put = (player: number, thing: Thing, away: number, side = 0): void => {
  const at = before(thing, away, side)
  db((d) => d.run('UPDATE players SET x = ?, y = ?, z = ?, yaw = ?, hp = 100, dead = 0 WHERE id = ?', [at.x, thing.y + 0.05, at.z, at.yaw, player]))
}
/** Apaga, muda a los jugadores en la partida guardada, prende y vuelve a entrar: `tp` no está en las versiones de antes. */
async function between(change: () => void, people: [page: Page, name: string, port: number][]): Promise<void> {
  await server.stop('SIGTERM')
  change()
  await server.start()
  server.command('time 11')
  for (const [page, name, port] of people) await joinGame(page, name, port)
  await people[0]![0].waitForTimeout(1500)
}
const aim = (page: Page, t: Thing): Promise<void> => lookAt(page, t.x, t.y + t.kind.tall, t.z)

// ───────────────────────────── la página ─────────────────────────────

/** Encima del reloj: también para las animaciones de la interfaz, y deja retener lo que contesta el servidor. */
async function gate(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Hooks
    const arrived: Arrived[] = [], panel: Shown[] = [], keys: Arrived[] = []
    const queue: { id: number; go: () => void }[] = []
    let holding = false
    const native = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage')!
    Object.defineProperty(WebSocket.prototype, 'onmessage', {
      configurable: true, get: native.get!,
      set(this: WebSocket, listen: ((event: MessageEvent<unknown>) => void) | null) {
        native.set!.call(this, listen && ((event: MessageEvent<unknown>) => {
          const id = event.data instanceof ArrayBuffer ? new Uint8Array(event.data)[0] ?? 0 : 0
          const go = (): void => { arrived.push({ at: performance.now(), id }); listen.call(this, event) }
          if (holding) queue.push({ id, go }); else go()
        }))
      },
    })
    const deliver = (): void => { for (const { go } of queue.splice(0)) go() }
    // Con la máquina cargada la caja ya puede estar acá: hasta su momento se entrega solo lo que vino antes.
    const early = (): void => { const box = queue.findIndex((q) => q.id === 85); for (const { go } of queue.splice(0, box < 0 ? queue.length : box)) go() }
    const wire: Wire = { deliver: early, has: (id) => queue.some((q) => q.id === id), hold: (on) => { holding = on; if (!on) deliver() } }

    const clock = w.__clock
    const ours = new Set<Animation>()
    const running = (): Animation[] => document.getAnimations().filter((a) => a.playState !== 'finished')
    const nudge = (ms: number): void => {
      for (const a of running()) {
        if (!ours.has(a)) { a.pause(); a.currentTime ??= 0; ours.add(a); continue }
        const at = Number(a.currentTime ?? 0) + ms, end = Number(a.effect?.getComputedTiming().endTime ?? Infinity)
        if (at >= end) { ours.delete(a); a.finish() } else a.currentTime = at
      }
    }
    w.__clock = {
      freeze: () => { clock.freeze(); nudge(0) },
      step: (ms) => { clock.step(ms); nudge(ms) },
      run: () => { for (const a of ours) if (a.playState === 'paused') a.play(); ours.clear(); clock.run() },
    }
    new MutationObserver(() => {
      const on = document.querySelector('.container') !== null
      if (on !== (panel.at(-1)?.on ?? false)) panel.push({ at: performance.now(), on })
    }).observe(document, { childList: true, subtree: true })
    window.addEventListener('keydown', (e) => { if (!e.repeat) keys.push({ at: performance.now(), id: e.keyCode }) }, true)
    Object.assign(w, { __wire: wire, __arrived: arrived, __panel: panel, __keys: keys })
  })
}
const freeze = (page: Page): Promise<void> => page.evaluate(() => { const w = window as unknown as Hooks; w.__clock.freeze(); w.__wire.hold(true) })
const run = (page: Page): Promise<void> => page.evaluate(() => { const w = window as unknown as Hooks; w.__wire.hold(false); w.__clock.run() })
const has = (page: Page, id: number): Promise<boolean> => page.evaluate((n) => (window as unknown as Hooks).__wire.has(n), id)
const pass = (page: Page, open: boolean): Promise<void> => page.evaluate((all) => { const { __wire: wire } = window as unknown as Hooks; if (all) wire.hold(false); else wire.deliver() }, open)

/** Lo que tarda la respuesta del servidor, en ms del reloj parado: un paso y el viaje. */
const ANSWER = 40

/**
 * La E con el reloj parado. Lo que contesta el servidor se retiene y se entrega en su momento del reloj de la página, tarde lo
 * que tarde la máquina en sacar los cuadros. `at` = ms desde que se apretó.
 */
class Press {
  at = 0
  #events: { at: number; run: () => Promise<void> }[] = []
  constructor(readonly page: Page) {}

  /** `sealed` = hay que mantenerla hasta que ceda. */
  async start(t: Thing, sealed: boolean): Promise<void> {
    await this.page.keyboard.down('e')
    if (!sealed) await this.page.keyboard.up('e')
    this.#reply(t, sealed)
  }
  #reply(t: Thing, sealed: boolean): void {
    const id = t.name === 'puerta' ? Reply.update : t.name === 'bolsa' ? 0 : Reply.container
    // Primero avisa que se está forzando, así corre el anillo; al cumplirse, la caja.
    if (sealed) this.#events.push({ at: ANSWER, run: async () => { await Bun.sleep(150); await pass(this.page, false) } })
    this.#events.push({ at: ANSWER + (sealed ? t.kind.force : 0), run: async () => {
      if (id === 0) await Bun.sleep(250)
      else for (let i = 0; i < 100 && !await has(this.page, id); i++) await Bun.sleep(50)
      if (id !== 0) check(`${t.name}: el servidor contesta`, await has(this.page, id))
      await pass(this.page, true)
      if (sealed) await this.page.keyboard.up('e')
    } })
  }
  /** Adelanta la página hasta ese ms, de a `step`. */
  async to(ms: number, step = 10): Promise<void> {
    while (this.at < ms - 0.01) {
      const event = this.#events[0]
      if (event && this.at >= event.at - 0.01) { this.#events.shift(); await event.run(); continue }
      const until = Math.min(ms, event?.at ?? Infinity, this.at + 100)
      const times = Math.max(1, Math.round((until - this.at) / step))
      await this.page.evaluate(([n, dt]) => { for (let i = 0; i < n!; i++) (window as unknown as Hooks).__clock.step(dt!) }, [times, step])
      this.at += times * step
    }
  }
}

/** Mira la cosa y espera a que la E la ofrezca. Devuelve si hay que forzarla. */
async function offered(page: Page, t: Thing): Promise<boolean> {
  await aim(page, t)
  if (t.name === 'bolsa') { await page.waitForTimeout(400); return false }
  const s = await eventually(`${t.name}: la E la ofrece`, () => seen(page), (v) => v.target?.id === t.id && v.target.tap !== null, 6000, (v) => v.target)
  return s.target?.tap === 'force'
}
/** Lo de cerrar. La hoja abierta quedó de canto, hacia adentro del lado de la bisagra: hay que mirarla ahí. */
async function second(page: Page, t: Thing): Promise<Press> {
  if (t.name === 'puerta') await lookAt(page, t.x - 0.5, t.y + t.kind.tall, t.z + 0.4)
  const press = new Press(page)
  await press.to(100)
  await page.evaluate(() => { (window as unknown as Hooks).__wire.hold(true) })
  return new Press(page)
}
const frameOf = (name: string, k: number): string => join(folder, `${name}-${String(k).padStart(3, '0')}.jpg`)
const snap = (page: Page, name: string, k: number): Promise<unknown> => page.screenshot({ path: frameOf(name, k), type: 'jpeg', quality: 88 })

// ───────────────────────────── tiras y video ─────────────────────────────

/** Milisegundos desde que se apretó; en las que se fuerzan, desde 200 antes de que cedan. */
const FRAMES = [0, 60, 120, 180, 240, 300, 380, 460, 560, 700, 900, 1200]
const CLOSING = [0, 60, 140, 240, 360, 560]
/** Metros por el piso: desde los ojos dan alrededor de 1,6. */
const AWAY: Record<Name, number> = { puerta: 2.1, cofre: 1.05, 'cofre-grande': 1.25, chatarra: 1.1, militar: 1.1, elite: 1.1, bolsa: 1.05 }
const wanted = (): Name[] => { const list = only.filter(isName); return list.length === 0 ? NAMES : NAMES.filter((n) => list.includes(n)) }

/** Manos vacías, para que nada tape. */
const POCKETS = [[6, Item.wood, 300, 0], [7, Item.stone, 120, 0], [8, Item.bandage, 4, 0]]

async function strips(things: Record<Name, Thing>): Promise<void> {
  const list = wanted()
  put(1, things[list[0]!], AWAY[list[0]!])
  await server.start()
  server.command('time 11')
  const page = await enter('Ana', 1, server.port, { after: gate })
  await page.waitForTimeout(2500)
  for (const name of list) {
    const thing = things[name]
    if (name !== list[0]) await between(() => { put(1, thing, AWAY[name]) }, [[page, 'Ana', server.port]])
    const sealed = await offered(page, thing)
    await page.waitForTimeout(500)
    await freeze(page)
    const press = new Press(page)
    await press.start(thing, sealed)
    const from = sealed ? thing.kind.force - 200 : 0
    let k = 0
    for (const ms of FRAMES) {
      await press.to(from + ms)
      await snap(page, name, k++)
    }
    if (thing.kind.piece > 11) check(`${name}: se abrió`, (await seen(page)).container?.pieceId === thing.id)
    if (name !== 'bolsa') {
      const close = await second(page, thing)
      if (name === 'puerta') await close.start(thing, false)
      else { await page.keyboard.press('Tab'); await Bun.sleep(200) }
      for (const ms of CLOSING) {
        await close.to(ms)
        if (name !== 'puerta' && ms === 60) await pass(page, true)
        await snap(page, name, k++)
      }
    }
    await run(page)
    const strip = join(folder, `tira-${name}.jpg`), detail = join(folder, `cerca-${name}.jpg`)
    const tile = `tile=${k > 12 ? '6x3' : '4x3'}:padding=3`
    // La de cerca es el medio del cuadro sin achicar: ahí se ve la tapa.
    const made = Bun.spawnSync(['bash', '-c', `ffmpeg -v error -y -i '${folder}/${name}-%03d.jpg' -vf 'scale=480:-1,${tile}' -frames:v 1 '${strip}' && ffmpeg -v error -y -i '${folder}/${name}-%03d.jpg' -vf 'crop=640:480,scale=480:-1,${tile}' -frames:v 1 '${detail}' && rm '${folder}/${name}'-[0-9][0-9][0-9].jpg`])
    check(`tira de ${name}`, made.exitCode === 0 && existsSync(strip))
    await page.waitForTimeout(700)
  }
}

async function film(things: Record<Name, Thing>): Promise<void> {
  const name = wanted()[0]!
  const thing = things[name]
  put(1, thing, AWAY[name])
  await server.start()
  server.command('time 11')
  const page = await enter('Ana', 1, server.port, { after: gate })
  await page.waitForTimeout(2500)
  const sealed = await offered(page, thing)
  await page.waitForTimeout(500)
  await freeze(page)
  const FRAME = 1000 / 30
  let k = 0
  const roll = async (press: Press, ms: number): Promise<void> => {
    for (const end = press.at + ms; press.at < end - 1;) { await press.to(press.at + FRAME, FRAME); await snap(page, name, k++) }
  }
  await roll(new Press(page), 400)
  const press = new Press(page)
  await press.start(thing, sealed)
  await roll(press, (sealed ? thing.kind.force : 0) + 1600)
  if (thing.kind.piece > 11) {
    const slots = (await seen(page)).container?.slots ?? []
    const slot = slots.findIndex((s) => s.count > 0)
    await call(page, 'transfer', 1, slot, 0, 255, slots[slot]?.count ?? 0)
    await roll(new Press(page), 900)
    check(`${name}: tomó lo primero`, slot >= 0 && (await seen(page)).container?.slots[slot]?.count === 0)
    await page.keyboard.press('Tab')
  } else if (name === 'puerta') {
    const close = await second(page, thing)
    await close.start(thing, false)
    await roll(close, 200)
  }
  await roll(new Press(page), 1100)
  const file = join(folder, `${name}.mp4`)
  const made = Bun.spawnSync(['bash', '-c', `ffmpeg -v error -y -framerate 30 -i '${folder}/${name}-%03d.jpg' -c:v libx264 -crf 21 -pix_fmt yuv420p '${file}' && rm '${folder}/${name}'-[0-9][0-9][0-9].jpg`])
  check(`video de ${name}`, made.exitCode === 0 && existsSync(file), `${k} cuadros`)
}

/** Poner y mejorar: sin retener la red, porque lo que se mira arranca cuando la pieza llega. */
async function build(things: Record<Name, Thing>): Promise<void> {
  const pad = things.bolsa
  put(1, pad, 0.6)
  db((d) => d.run('UPDATE players SET inventory = ? WHERE id = 1', [JSON.stringify([[0, 3, 1, 0], [1, 35, 1, 0], [2, 14, 1, 0], [6, Item.wood, 900, 0], [7, Item.stone, 900, 0], [8, Item.metal, 900, 0]])]))
  await server.start()
  server.command('time 11')
  const page = await enter('Ana', 1, server.port, { after: gate })
  await page.waitForTimeout(2500)
  const reel = async (name: string, act: () => Promise<void>): Promise<void> => {
    await page.evaluate(() => { (window as unknown as Hooks).__clock.freeze() })
    await act()
    await Bun.sleep(350)
    const clip = new Press(page)
    let k = 0
    for (const ms of [0, 30, 60, 90, 120, 150, 180, 220, 280, 360, 480, 700]) { await clip.to(ms); await snap(page, name, k++) }
    await page.evaluate(() => { (window as unknown as Hooks).__clock.run() })
    const made = Bun.spawnSync(['bash', '-c', `ffmpeg -v error -y -i '${folder}/${name}-%03d.jpg' -vf 'scale=480:-1,tile=4x3:padding=3' -frames:v 1 '${folder}/tira-${name}.jpg' && rm '${folder}/${name}'-[0-9][0-9][0-9].jpg`])
    check(`tira de ${name}`, made.exitCode === 0)
    await page.waitForTimeout(900)
  }
  const mine = async (piece: number): Promise<Live | undefined> => (await seen(page)).pieces.filter((p) => p.piece === piece && Math.hypot(p.pos.x - pad.x, p.pos.z - pad.z) < 4).at(-1)
  await select(page, 0)
  await call(page, 'piece', 2)
  await lookAt(page, pad.x, pad.y, pad.z + 2.3)
  await eventually('la pared encastra', () => seen(page) as unknown as Promise<{ build: { code: number } | null }>, (s) => s.build?.code === 0, 4000, (s) => s.build)
  await reel('pared', () => call(page, 'place'))
  const wall = await mine(2)
  check('la pared está', wall !== undefined)
  await select(page, 2)
  await page.waitForTimeout(500)
  for (const [name, tier] of [['a-piedra', 3], ['a-metal', 4]] as const) await reel(name, () => call(page, 'upgrade', wall!.id, tier))
  await select(page, 1)
  await lookAt(page, pad.x - 0.6, pad.y, pad.z - 0.4)
  await page.waitForTimeout(600)
  await reel('poner-cofre', () => call(page, 'place'))
}

// ───────────────────────────── medir ─────────────────────────────

const bits = (page: Page, t: Thing, bit: number, on: boolean, what: string, ms = 2500): Promise<Seen> =>
  eventually(what, () => seen(page), (s) => live(s, t.id) >= 0 && (live(s, t.id) & bit) === (on ? bit : 0), ms, (s) => ({ estado: live(s, t.id) }))
const holds = (s: Seen, t: Thing): boolean => s.container?.pieceId === t.id
/** ms del reloj de la página: de la E a `Container`, y de `Container` al panel. −1 = no pasó. */
interface Took { reply: number; panel: number }
const took = (page: Page): Promise<Took> => page.evaluate((container) => {
  const { __arrived: arrived, __keys: keys, __panel: panel } = window as unknown as Hooks
  const key = keys.findLast((k) => k.id === 69)?.at ?? Infinity
  const reply = arrived.find((m) => m.id === container && m.at >= key)?.at
  const shown = reply === undefined ? undefined : panel.find((p) => p.on && p.at >= reply)?.at
  return { reply: reply === undefined ? -1 : Math.round(reply - key), panel: reply === undefined || shown === undefined ? -1 : Math.round(shown - reply) }
}, Reply.container)

/** Aprieta la E como un jugador: la mantiene hasta que la caja se abre, con tope, o la suelta a los `letGo` ms. */
async function pressE(page: Page, t: Thing, letGo = 0): Promise<Took> {
  await page.keyboard.down('e')
  if (letGo > 0) { await page.waitForTimeout(letGo); await page.keyboard.up('e'); return { reply: -1, panel: -1 } }
  // Lo propio se abre al soltarla: mantenerla es para levantarlo.
  if (t.kind.force === 0) await page.keyboard.up('e')
  for (const until = Date.now() + 5000; Date.now() < until && !holds(await seen(page), t);) await Bun.sleep(30)
  if (t.kind.force > 0) await page.keyboard.up('e')
  await page.waitForFunction(() => document.querySelector('.container') !== null, undefined, { timeout: 2000 }).catch(() => undefined)
  return took(page)
}
async function shut(page: Page): Promise<void> {
  if ((await seen(page)).panel !== 'none') await page.keyboard.press('Tab')
  await page.waitForTimeout(350)
}

async function measure(things: Record<Name, Thing>): Promise<void> {
  const chest = things['cofre-grande'], crate = things.militar
  put(1, chest, 1.5, 0.5)
  put(2, chest, 1.5, -0.6)
  await server.start()
  server.command('time 11')
  const wire = await slowWire(server.port, 50)
  const ana = await enter('Ana', 1, wire, { after: gate })
  const beto = await enter('Beto', 2, server.port, { after: gate })
  await ana.waitForTimeout(1500)
  const panel: Partial<Record<Name, Took>> = {}

  console.log('— (a) la tapa la ven los dos')
  await offered(ana, chest)
  await offered(beto, chest)
  check('empieza cerrada', (live(await seen(beto), chest.id) & OPEN) === 0)
  panel['cofre-grande'] = await pressE(ana, chest)
  check('Ana lo abre', holds(await seen(ana), chest))
  await bits(beto, chest, OPEN, true, 'Beto ve la tapa abierta')
  await pressE(beto, chest)
  check('Beto lo abre a la vez', holds(await seen(beto), chest))
  await shut(ana)
  await ana.waitForTimeout(500)
  check('se va Ana y sigue abierta: queda Beto', (live(await seen(ana), chest.id) & OPEN) !== 0, { estado: live(await seen(ana), chest.id) })
  await shut(beto)
  await bits(ana, chest, OPEN, false, 'se va el último y se cierra')

  await offered(ana, chest)
  await pressE(ana, chest)
  await bits(beto, chest, OPEN, true, 'abierta otra vez')
  // Con el panel abierto no se camina: es el cuerpo el que se corre, para atrás.
  await call(ana, 'press', 2, 1200)
  await bits(beto, chest, OPEN, false, 'Ana se aleja y se cierra')
  await eventually('y a Ana se le va el panel', () => seen(ana), (s) => s.container === null)
  await shut(ana)

  await walkTo(ana, chest.x + 0.5, chest.z - 1.5, 0.3, 5000)
  await offered(ana, chest)
  await pressE(ana, chest)
  await bits(beto, chest, OPEN, true, 'abierta antes del corte')
  // En la página en blanco no hay `localStorage`: ese aviso no cuenta.
  await ana.goto('about:blank')
  await bits(beto, chest, OPEN, false, 'a Ana se le corta la conexión y se cierra', 8000)
  await joinGame(ana, 'Ana', wire)
  await ana.waitForTimeout(1200)

  await offered(ana, chest)
  await pressE(ana, chest)
  await bits(beto, chest, OPEN, true, 'abierta antes de morir')
  await select(beto, 0)
  for (let i = 0; i < 14 && !(await seen(ana)).dead; i++) {
    const at = await seen(ana)
    await lookAt(beto, at.x, at.y + 1.15, at.z)
    await use(beto)
    await beto.waitForTimeout(160)
  }
  check('Beto mata a Ana', (await seen(ana)).dead, { hp: (await seen(ana)).hp })
  await bits(beto, chest, OPEN, false, 'muere quien la tenía abierta y se cierra')

  console.log('— (b) forzar')
  const both: [Page, string, number][] = [[ana, 'Ana', wire], [beto, 'Beto', server.port]]
  await between(() => { put(1, crate, 1.5, 0.4); put(2, crate, 1.5, -0.6) }, both)
  check('la caja militar pide forzarla', await offered(ana, crate), { E: (await seen(ana)).target?.tap })
  await pressE(ana, crate, 600)
  await ana.waitForTimeout(1500)
  let s = await seen(ana)
  check('soltar a los 600 ms no la abre', s.container === null && (live(s, crate.id) & (OPEN | FORCED)) === 0, { estado: live(s, crate.id), panel: s.panel })
  await shut(ana)
  await call(ana, 'open', crate.id)
  await ana.waitForTimeout(700)
  s = await seen(ana)
  check('pedir OPEN sin forzarla no la abre', s.container === null, { estado: live(s, crate.id) })
  await shut(ana)
  await offered(ana, crate)
  panel.militar = await pressE(ana, crate)
  s = await seen(ana)
  check('mantener la E la abre', holds(s, crate), panel.militar)
  check('tarda 1,2 s más el viaje', panel.militar.reply >= 1200 && panel.militar.reply < 1600, panel.militar.reply)
  check('queda forzada', live(s, crate.id) === (OPEN | FORCED), live(s, crate.id))
  await shut(ana)
  await bits(beto, crate, OPEN, false, 'Beto ve que se cierra')
  await offered(ana, crate)
  const again = await pressE(ana, crate)
  check('la segunda vez abre al toque', again.reply >= 0 && again.reply < 450, again)
  await shut(ana)
  await offered(beto, crate)
  const other = await pressE(beto, crate)
  check('y a Beto también', other.reply >= 0 && other.reply < 350, other)
  await shut(beto)

  console.log('— (d) la F vacía la caja')
  await offered(ana, crate)
  await pressE(ana, crate)
  s = await seen(ana)
  const inside = (s.container?.slots ?? []).filter((c) => c.count > 0)
  const had = s.inventory
  await ana.keyboard.press('f')
  const after = await eventually('la F la deja vacía', () => seen(ana), (v) => inside.length > 0 && holds(v, crate) && v.container!.slots.every((c) => c.count === 0), 2500, (v) => v.container?.slots.filter((c) => c.count > 0).length)
  check('y todo pasó a Ana', inside.length > 0 && inside.every((c) => count(after.inventory, c.item) - count(had, c.item) === c.count), inside.map((c) => [c.item, c.count]))

  console.log('— (e) reiniciar con la caja abierta')
  if (!holds(await seen(ana), crate)) { await shut(ana); await offered(ana, crate); await pressE(ana, crate) }
  check('está abierta al apagar', holds(await seen(ana), crate))
  await between(() => { console.log('  guardada con estado', db((d) => (d.query('SELECT state FROM pieces WHERE id = ?').get(crate.id) as { state: number }).state)) }, both)
  s = await seen(ana)
  check('vuelve cerrada y sigue forzada', live(s, crate.id) === FORCED, live(s, crate.id))
  await offered(ana, crate)
  const back = await pressE(ana, crate)
  check('y abre al toque', back.reply >= 0 && back.reply < 450, back)
  await shut(ana)

  console.log('— (c) de Container al panel')
  for (const name of ['cofre', 'chatarra', 'elite'] as const) {
    await between(() => { put(1, things[name], 1.5) }, both)
    await offered(ana, things[name])
    panel[name] = await pressE(ana, things[name])
    await shut(ana)
  }
  for (const [name, ms] of Object.entries(panel) as [Name, Took][]) {
    const { lid, force } = KINDS[name]
    check(`${name}: el panel entra cuando la tapa llega arriba (${lid} ms)`, ms.panel >= lid - 20 && ms.panel <= lid + 80, { ...ms, fuerza: force })
  }
  console.log(JSON.stringify({ msDeLaEaContainer: Object.fromEntries(Object.entries(panel).map(([k, v]) => [k, v.reply])), msDeContainerAlPanel: Object.fromEntries(Object.entries(panel).map(([k, v]) => [k, v.panel])) }))
}

// ───────────────────────────── cuadros por segundo ─────────────────────────────

/** ms entre cuadros, de JavaScript y wasm en cada uno, y de placa. A 60 Hz los primeros no bajan de 16,7: lo que sobra se ve en los otros dos. */
interface Meter { frames: number[]; cpu: number[]; gpu: number[]; clear: () => void }
/** Va antes que el reloj: así ve la marca de tiempo de la pantalla y no la de la página. Si Chrome lo deja, mide también la placa. */
async function meter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const TIME_ELAPSED = 0x88bf, DISJOINT = 0x8fbb
    const frames: number[] = [], cpu: number[] = [], gpu: number[] = []
    const real = performance.now.bind(performance)
    let gl: WebGL2RenderingContext | null = null, timed = false, last = 0
    const pending: WebGLQuery[] = []
    const make = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, options?: unknown) => RenderingContext | null
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: unknown) {
      const made = make.call(this, kind, options)
      if (kind === 'webgl2' && made && !gl) { gl = made as WebGL2RenderingContext; timed = gl.getExtension('EXT_disjoint_timer_query_webgl2') !== null }
      return made
    } as typeof HTMLCanvasElement.prototype.getContext
    const collect = (g: WebGL2RenderingContext): void => {
      while (pending.length > 0 && g.getQueryParameter(pending[0]!, g.QUERY_RESULT_AVAILABLE) === true) {
        const query = pending.shift()!
        if (g.getParameter(DISJOINT) !== true) gpu.push((g.getQueryParameter(query, g.QUERY_RESULT) as number) / 1e6)
        g.deleteQuery(query)
      }
    }
    const next = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (call) => next((time) => {
      if (last > 0 && time > last) frames.push(time - last)
      last = time
      if (gl) collect(gl)
      const query = gl && timed && pending.length < 8 ? gl.createQuery() : null
      if (gl && query) gl.beginQuery(TIME_ELAPSED, query)
      const from = real()
      call(time)
      cpu.push(real() - from)
      if (gl && query) { gl.endQuery(TIME_ELAPSED); pending.push(query) }
    })
    Object.assign(window, { __meter: { frames, cpu, gpu, clear: () => { frames.length = 0; cpu.length = 0; gpu.length = 0 } } })
  })
}
interface Spread { mean: number; p95: number; p99: number; max: number; n: number }
function spread(list: readonly number[]): Spread | null {
  if (list.length === 0) return null
  const s = list.toSorted((a, b) => a - b)
  const at = (q: number): number => s[Math.min(s.length - 1, Math.floor(q * s.length))]!
  const [mean, p95, p99, max] = [s.reduce((n, v) => n + v, 0) / s.length, at(0.95), at(0.99), s.at(-1)!].map((v) => Math.round(v * 100) / 100) as [number, number, number, number]
  return { mean, p95, p99, max, n: s.length }
}

async function rate({ tree }: Ground): Promise<void> {
  const SECONDS = 12
  // Con la piedra un pino grande aguanta quince golpes: los doce segundos son todos de talar.
  const bag = createInventory(30).map((slot, i) => i === 0 ? { ...slot, item: ItemId.Rock, count: 1 } : slot)
  server.seedPlayers([{ name: 'Ana', at: stand(tree), inventory: bag }])
  const load = loadavg()[0]!
  await server.start()
  server.command('time 11')
  const page = await enter('Ana', 1, server.port, { before: meter })
  await select(page, 0)
  await lookAt(page, tree.x, tree.y + 1.25, tree.z)
  // Que termine de cargar todo el bosque.
  await page.waitForTimeout(8000)
  const watch = async (): Promise<Record<'cuadro' | 'procesador' | 'placa', Spread | null>> => {
    await page.evaluate(() => { (window as unknown as { __meter: Meter }).__meter.clear() })
    await page.waitForTimeout(SECONDS * 1000)
    const { frames, cpu, gpu } = await page.evaluate(() => { const { frames: f, cpu: c, gpu: g } = (window as unknown as { __meter: Meter }).__meter; return { frames: [...f], cpu: [...c], gpu: [...g] } })
    return { cuadro: spread(frames), procesador: spread(cpu), placa: spread(gpu) }
  }
  const still = await watch()
  const wood = count((await seen(page)).inventory, Item.wood)
  // Sin el mouse tomado, un clic de verdad no llega al juego.
  await call(page, 'hold', SECONDS * 1000)
  const chopping = await watch()
  const hits = (count((await seen(page)).inventory, Item.wood) - wood) / 8
  await page.screenshot({ path: join(folder, 'fps.jpg'), type: 'jpeg', quality: 85 })
  const stats = await page.evaluate(() => (window as unknown as Hooks).__amon.stats?.() ?? null)
  check('taló los doce segundos', hits >= 11, `${hits} golpes`)
  console.log(JSON.stringify({ quieto: still, talando: chopping, golpes: hits, arbolesA45m: tree.around, carga: { antes: load, despues: loadavg()[0] }, stats }))
}

// ───────────────────────────── ─────────────────────────────

const land = await ground()
await scenario(`tocar ${mode}`, [server], async () => {
  if (mode === 'fps') await rate(land)
  else {
    const things = await prepare(land.pads, [{ name: 'Ana', items: POCKETS }, { name: 'Beto', items: [[0, Item.rifle, 1, 30], [6, Item.ammo762, 60, 0]] }])
    if (mode === 'medir') await measure(things)
    else if (mode === 'video') await film(things)
    else if (mode === 'colocar') await build(things)
    else await strips(things)
  }
  await closeAll()
  check('sin errores en el navegador', browserErrors.filter((e) => !/404|WebSocket|ERR_|'localStorage'/.test(e)).length === 0, browserErrors.slice(0, 4))
})
