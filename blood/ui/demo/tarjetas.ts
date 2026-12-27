/**
 * Las tarjetas en una partida de verdad: servidor Blood y dos Chrome.
 *
 *   AMON_SERVIDOR=<binario> bun blood/ui/demo/tarjetas.ts <carpeta> cadena|tren|reinicio
 *
 * - `cadena`: verde (estación de servicio y faro) → cantera → azul → frigorífico → roja → radar → caja élite, con las
 *   trampas de paso y el servidor apagado y prendido a mitad del puzzle del radar.
 * - `tren`: el interruptor lo acciona una y la tarjeta la pasa el otro, corriendo.
 * - `reinicio`: con el reloj de la partida adelantado: aviso, radiación, cierre, todo repuesto y nadie encerrado.
 *
 * Adentro de cada lugar se camina; de un lugar a otro se muda a los jugadores en la partida guardada, con el servidor
 * apagado. Cada tanda es una partida aparte: se pueden correr a la vez.
 */
import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'

process.env['AMON_CLIENT'] ??= resolve(import.meta.dir, '../../dist/client')
if (!process.env['AMON_SERVIDOR']) throw new Error('falta AMON_SERVIDOR: el binario del servidor Blood')
const { createInventory } = await import('../../../shared/src/game/index.ts')
const { TestServer, browserErrors, check, eventually, lookAt, openChrome, scenario, select, stateOf, submitEntry, use, waitForGame, walkTo } = await import('../../../tools/e2e/src/lib.ts')

const folder = resolve(process.argv[2] ?? '/tmp/amon-tarjetas')
const part = process.argv[3] ?? 'cadena'
mkdirSync(folder, { recursive: true })

const Item = { green: 48, blue: 49, red: 50, fuse: 51, rifle: 52, iodine: 53, ammo762: 27, scrap: 30 }
const Piece = { scrap: 65, military: 66, elite: 67, reader: 68, door: 69, box: 70, switch: 71, exit: 72, pickup: 73, beacon: 74 }
const Site = { lighthouse: 0, fuel: 1, rail: 2, meat: 3, quarry: 4, radar: 5 }
const [OPEN, LOCKED, ON] = [1, 4, 8]

interface Row { id: number; piece: number; tier: number; x: number; y: number; z: number; yaw: number; state: number; items: string; extra: string }
interface Live { id: number; piece: number; tier: number; pos: { x: number; y: number; z: number }; yaw: number; state: number }
interface Seen {
  x: number; y: number; z: number; hp: number; dead: boolean; pieces: Live[]; inventory: { item: number; count: number; extra: number }[]
  target: { id: number; tap: string | null; missing: string | null; level: number } | null; chat: { text: string }[]
  container: { pieceId: number; slots: { item: number; count: number }[] } | null
  radiation: { rate: number; dose: number; shielded: boolean }; clocks: { pieceId?: number; id?: number; leftMs: number }[]
}
type Test = Record<string, (...args: unknown[]) => unknown>
const seen = (page: Page): Promise<Seen> => stateOf(page) as unknown as Promise<Seen>
const call = (page: Page, name: string, ...args: unknown[]): Promise<void> =>
  page.evaluate(([n, a]) => { (window as unknown as { __amon: { test: Test } }).__amon.test[n as string]!(...a as unknown[]) }, [name, args] as const)
const notice = (page: Page): Promise<string> => page.evaluate(() => document.querySelector('.notice')?.textContent ?? '')
const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${part}-${name}.png`) })
const count = (s: Seen, item: number): number => s.inventory.reduce((n, slot) => n + (slot.item === item ? slot.count : 0), 0)
const usesOf = (s: Seen, item: number): number => s.inventory.find((slot) => slot.item === item)?.extra ?? 0
const live = (s: Seen, id: number): Live => s.pieces.find((p) => p.id === id)!

const server = new TestServer(7, 2048)
const db = <T>(run: (d: Database) => T): T => {
  const d = new Database(join(server.dir, 'world.sqlite'))
  try { return run(d) } finally { d.close() }
}
let rows: Row[] = []
/** La pieza `n` de esa clase en ese lugar (la semilla 7 de 2 km tiene uno de cada uno). */
let siteOf: number[] = []
const find = (site: number, piece: number, tier = 0, n = 0): Row => {
  const at = siteOf.indexOf(site)
  const all = rows.filter((r) => r.piece === piece && (tier === 0 || r.tier === tier) && Math.floor((JSON.parse(r.extra).spot - 1_000_000) / 32) === at)
  if (!all[n]) throw new Error(`no está la pieza ${piece} de color ${tier} en el lugar ${site}`)
  return all[n]
}
/** A `away` metros del frente de la pieza, mirándola; `side` corre hacia la izquierda de quien mira. */
const before = (r: Row, away: number, side = 0) => ({
  x: r.x - Math.sin(r.yaw) * away + Math.cos(r.yaw) * side, z: r.z - Math.cos(r.yaw) * away - Math.sin(r.yaw) * side,
  yaw: r.yaw + Math.PI,
})
const slot = (item: number, n: number, extra = 0) => ({ item, count: n, extra })

function put(player: number, at: { x: number; z: number; yaw: number }, y: number, items?: ReturnType<typeof slot>[]): void {
  db((d) => {
    d.run('UPDATE players SET x = ?, y = ?, z = ?, yaw = ? WHERE id = ?', [at.x, y, at.z, at.yaw, player])
    if (items) d.run('UPDATE players SET inventory = ? WHERE id = ?', [JSON.stringify(items.map((s, i) => [i, s.item, s.count, s.extra])), player])
  })
}

const pages: Record<string, Page> = {}
const people = ['Ana', 'Beto']
async function enter(names = people): Promise<void> {
  await Promise.all(names.map(async (name) => {
    pages[name] ??= await openChrome(name, `localhost:${server.port}`, people.indexOf(name) + 1)
    await pages[name].goto(`http://localhost:${server.port}/?prueba=1&calidad=${process.env['AMON_CALIDAD'] ?? 'low'}`)
    await submitEntry(pages[name], name)
    await waitForGame(pages[name], name, 120_000)
  }))
  await Bun.sleep(900)
}
/** Apaga, cambia la partida guardada y prende. */
async function between(change: () => void, names = people): Promise<void> {
  await server.stop('SIGTERM')
  change()
  await server.start()
  await enter(names)
}

/** Mira la pieza, espera a que la E la ofrezca y la usa como un jugador. Una caja (`force`) se abre sola cuando cede. */
async function useIt(page: Page, r: Row, tap: string, what: string): Promise<Seen> {
  await lookAt(page, r.x, r.y + (r.piece === Piece.pickup ? 0.05 : r.piece >= Piece.scrap && r.piece <= Piece.elite ? 0.4 : 0.15), r.z)
  const s = await eventually(`${what}: la E la ofrece`, () => seen(page), (v) => v.target?.id === r.id && v.target.tap === tap, 4000, (v) => v.target)
  if (tap === 'force') await call(page, 'useAction', r.id, 15)
  else await call(page, 'interact')
  return s
}
const until = (page: Page, r: Row, bits: number, on: boolean, what: string, ms = 4000): Promise<Seen> =>
  eventually(what, () => seen(page), (s) => ((live(s, r.id)?.state ?? 0) & bits) === (on ? bits : 0), ms, (s) => ({ estado: live(s, r.id)?.state }))
async function goTo(page: Page, at: { x: number; z: number }, near = 0.35, ms = 9000): Promise<void> {
  const left = await walkTo(page, at.x, at.z, near, ms)
  if (left > near + 0.2) check(`llega caminando (quedó a ${left.toFixed(2)} m)`, false, at)
}
const midDoor = (door: Row, inward: number) => ({
  x: door.x + Math.cos(door.yaw) * 0.6 + Math.sin(door.yaw) * inward, z: door.z - Math.sin(door.yaw) * 0.6 + Math.cos(door.yaw) * inward,
})

/** Arranca una partida vacía, la cierra y lee dónde quedó cada cosa. */
async function prepare(): Promise<void> {
  const empty = createInventory(30)
  server.seedPlayers(people.map((name, i) => ({ name, at: { x: i, y: 40, z: 0 }, inventory: empty })))
  await server.start()
  await server.stop('SIGTERM')
  rows = db((d) => d.query('SELECT id, piece, tier, x, y, z, yaw, state, items, extra FROM pieces').all() as Row[]).filter((r) => JSON.parse(r.extra).spot >= 1_000_000)
  const { createWorld, sitesOf } = await import('../../mundo/index.ts')
  const kinds = ['Lighthouse', 'FuelStop', 'RailStation', 'MeatPlant', 'Quarry', 'RadarBase']
  siteOf = sitesOf(createWorld({ seed: 7, size: 2048 })).map((s) => kinds.indexOf(s.kind))
  check('hay salas en los seis lugares', new Set(rows.map((r) => Math.floor((JSON.parse(r.extra).spot - 1_000_000) / 32))).size === 6, rows.length)
}

async function chain(): Promise<void> {
  // ——— Verde: una en cada lugar, con su fusible.
  const [deskA, deskB] = [find(Site.fuel, Piece.pickup, 1), find(Site.lighthouse, Piece.pickup, 1)]
  put(1, { ...before(deskA, 1.5), ...facing(deskA, 0, -1.3) }, deskA.y - 0.6)
  put(2, { ...before(deskB, 1.5), ...facing(deskB, 0, -1.2) }, deskB.y - 0.6)
  await server.start()
  await enter()
  const [ana, beto] = [pages['Ana']!, pages['Beto']!]
  await Promise.all([[ana, deskA, 'servicio'], [beto, deskB, 'faro']].map(async ([page, desk, name]) => {
    await useItShot(page as Page, desk as Row, 'takeLoose', `tarjeta verde (${name as string})`, `1-verde-${name as string}`)
    await eventually(`${name as string}: tiene la verde con 4 usos`, () => seen(page as Page), (s) => usesOf(s, Item.green) === 4, 3000, (s) => s.inventory.slice(0, 3))
    await call(page as Page, 'useAction', (desk as Row).id, 9)
    await Bun.sleep(300)
    check(`${name as string}: no se la lleva dos veces`, count(await seen(page as Page), Item.green) === 1)
  }))

  // ——— Cantera: Ana pone el fusible, Beto pasa la tarjeta.
  const [box, reader, door] = [find(Site.quarry, Piece.box), find(Site.quarry, Piece.reader), find(Site.quarry, Piece.door)]
  const inside = before(find(Site.quarry, Piece.military), 1.4)
  await between(() => {
    put(1, before(box, 1.3), box.y - 0.6)
    put(2, before(reader, 1.6), reader.y - 0.9)
    db((d) => { for (const id of [1, 2]) d.run("UPDATE players SET inventory = json_insert(inventory, '$[#]', json('[5,51,1,0]')) WHERE id = ?", [id]) })
  })
  await lookAt(beto, door.x, door.y + 1.4, door.z)
  await Bun.sleep(900)
  await shot(beto, '2-cantera-cerrada')
  await call(beto, 'useAction', reader.id, 11)
  await Bun.sleep(400)
  check('sin corriente el lector rechaza y no gasta la tarjeta', usesOf(await seen(beto), Item.green) === 4 && (live(await seen(beto), door.id).state & OPEN) === 0, await notice(beto))
  await call(ana, 'useAction', reader.id, 11)
  await Bun.sleep(400)
  check('pasar la tarjeta de lejos no hace nada', usesOf(await seen(ana), Item.green) === 4, await notice(ana))
  await useItShot(ana, box, 'insertFuse', 'tablero de la cantera', '3-tablero')
  await call(ana, 'useAction', box.id, 12)
  await until(ana, box, ON, true, 'el tablero queda prendido')
  check('el fusible se gastó una sola vez', count(await seen(ana), Item.fuse) === 0)
  await Bun.sleep(500)
  await shot(ana, '4-tablero-prendido')
  await call(ana, 'useAction', box.id, 12)
  await until(beto, reader, ON, true, 'al otro lado de la cantera, el lector se prende')
  await useItShot(beto, reader, 'swipeCard', 'lector de la cantera', '5-lector-listo')
  await until(beto, door, OPEN, true, 'la tarjeta verde abre la puerta')
  check('gastó un uso', usesOf(await seen(beto), Item.green) === 3)
  await lookAt(beto, door.x, door.y + 1.4, door.z)
  await Bun.sleep(900)
  await shot(beto, '6-cantera-abierta')
  await goTo(beto, midDoor(door, -0.9))
  await goTo(beto, midDoor(door, 1.2))
  await lookAt(beto, find(Site.quarry, Piece.military).x, door.y + 0.6, find(Site.quarry, Piece.military).z)
  await Bun.sleep(500)
  await shot(beto, '7-cantera-adentro')
  const blueCard = find(Site.quarry, Piece.pickup, 2)
  await goTo(beto, facing(blueCard, 0, -1.2), 0.5)
  await useItShot(beto, blueCard, 'takeLoose', 'tarjeta azul', '8-azul')
  await eventually('tiene la azul con 4 usos', () => seen(beto), (s) => usesOf(s, Item.blue) === 4)
  await goTo(beto, inside, 0.5)
  await until(beto, door, OPEN, false, 'la puerta se cierra sola con Beto adentro', 20_000)
  await useIt(beto, find(Site.quarry, Piece.military), 'force', 'caja militar')
  const loot = await eventually('la caja militar trae botín', () => seen(beto), (s) => (s.container?.slots.filter((c) => c.count > 0).length ?? 0) >= 4, 4000, (s) => s.container?.slots.filter((c) => c.count > 0))
  await Bun.sleep(300)
  await shot(beto, '9-caja-militar')
  const scrap = loot.container!.slots.findIndex((c) => c.item === Item.scrap)
  await call(beto, 'transfer', 1, scrap, 0, 255, loot.container!.slots[scrap]!.count)
  await eventually('se lleva la chatarra', () => seen(beto), (s) => count(s, Item.scrap) >= 40)
  await beto.keyboard.press('Tab')
  const exit = find(Site.quarry, Piece.exit)
  await goTo(beto, before(exit, 1.0), 0.45)
  await useItShot(beto, exit, 'exitRoom', 'botón de salida', '10-salida')
  await until(beto, door, OPEN, true, 'desde adentro siempre se abre')
  await goTo(beto, midDoor(door, 0.8))
  await goTo(beto, midDoor(door, -2))

  // ——— Frigorífico: Ana, el interruptor; Beto, el tablero y la tarjeta azul.
  const [mBox, mReader, mDoor, mSwitch] = [find(Site.meat, Piece.box), find(Site.meat, Piece.reader), find(Site.meat, Piece.door), find(Site.meat, Piece.switch)]
  await between(() => { put(1, before(mSwitch, 1.3), mSwitch.y - 0.7); put(2, before(mBox, 1.2), mBox.y - 0.6) })
  await lookAt(ana, mSwitch.x, mSwitch.y + 0.2, mSwitch.z)
  await eventually('sin fusible, el interruptor avisa que no hay corriente', () => seen(ana), (s) => s.target?.missing === 'power', 3000, (s) => s.target)
  await useIt(beto, mBox, 'insertFuse', 'tablero del frigorífico')
  await until(ana, mBox, ON, true, 'hay corriente')
  // Con el servidor apagado la cuenta no corre: se muda a Beto a la puerta y sigue.
  await between(() => { put(2, before(mReader, 1.3), mReader.y - 0.9) })
  await until(beto, mBox, ON, true, 'después de reiniciar sigue la corriente')
  await lookAt(beto, mDoor.x + Math.cos(mDoor.yaw) * 0.6, mDoor.y + 1.3, mDoor.z - Math.sin(mDoor.yaw) * 0.6)
  await Bun.sleep(700)
  await shot(beto, '11-frigorifico-cerrado')
  await useItShot(ana, mSwitch, 'pullSwitch', 'interruptor del frigorífico', '12-interruptor')
  await until(beto, mReader, ON, true, 'el lector se prende del otro lado')
  await useItShot(beto, mReader, 'swipeCard', 'lector del frigorífico', '13-lector-azul')
  await until(beto, mDoor, OPEN, true, 'la azul abre el frigorífico')
  await goTo(beto, midDoor(mDoor, -0.7), 0.3)
  await goTo(beto, midDoor(mDoor, 1.2), 0.4)
  const redCard = find(Site.meat, Piece.pickup, 3)
  await lookAt(beto, find(Site.meat, Piece.military, 0, 1).x, mDoor.y + 0.6, find(Site.meat, Piece.military, 0, 1).z)
  await Bun.sleep(500)
  await shot(beto, '14-frigorifico-adentro')
  await goTo(beto, facing(redCard, 0, -1.1), 0.5, 5000)
  await useItShot(beto, redCard, 'takeLoose', 'tarjeta roja', '15-roja')
  await eventually('tiene la roja con 2 usos', () => seen(beto), (s) => usesOf(s, Item.red) === 2)

  // ——— Radar: el fusible, dos interruptores a la vez y la roja.
  const [rBox, rReader, rDoor] = [find(Site.radar, Piece.box), find(Site.radar, Piece.reader), find(Site.radar, Piece.door)]
  const [hut, guard] = [find(Site.radar, Piece.switch, 0, 0), find(Site.radar, Piece.switch, 0, 1)]
  await between(() => {
    put(1, before(rBox, 1.1), rBox.y - 0.7)
    put(2, before(rReader, 1.3), rReader.y - 0.9)
    db((d) => d.run("UPDATE players SET inventory = json_insert(inventory, '$[#]', json('[5,51,1,0]')) WHERE id = 1"))
  })
  await lookAt(beto, rDoor.x + Math.cos(rDoor.yaw) * 0.6, rDoor.y + 1.3, rDoor.z - Math.sin(rDoor.yaw) * 0.6)
  await eventually('en el búnker hay radiación y el medidor la muestra', () => seen(beto), (s) => s.radiation.rate > 0 && s.radiation.dose > 0, 6000, (s) => s.radiation)
  // El modelo del edificio termina de bajar después de entrar.
  await Bun.sleep(5000)
  await shot(beto, '16-radar-cerrado')
  await useIt(ana, rBox, 'insertFuse', 'tablero del radar')
  await until(ana, rBox, ON, true, 'el radar tiene corriente')
  await between(() => { put(1, before(hut, 1.1), hut.y - 0.7); put(2, before(guard, 1.1), guard.y - 0.7) })
  await useItShot(ana, hut, 'pullSwitch', 'interruptor de la casilla', '17-casilla')
  await until(ana, hut, ON, true, 'uno prendido')
  check('con uno solo, el lector sigue apagado', (live(await seen(ana), rReader.id).state & ON) === 0)
  await useIt(beto, guard, 'pullSwitch', 'interruptor de la guardia')
  await until(beto, rReader, ON, true, 'con los dos a la vez, el lector se prende')
  await between(() => { put(1, before(rReader, 2.2, 0.4), rReader.y - 0.9); put(2, before(rReader, 1.2), rReader.y - 0.9) })
  await until(beto, rReader, ON, true, 'apagar y prender el servidor a mitad del puzzle no lo apaga')
  await call(ana, 'useAction', rReader.id, 11)
  await Bun.sleep(400)
  check('sin la tarjeta roja no abre', (live(await seen(ana), rDoor.id).state & OPEN) === 0, await notice(ana))
  await useItShot(beto, rReader, 'swipeCard', 'lector del radar', '18-lector-rojo')
  await until(beto, rDoor, OPEN, true, 'la roja abre la sala de control')
  await goTo(beto, midDoor(rDoor, -0.7), 0.3)
  await goTo(beto, midDoor(rDoor, 1.0), 0.4)
  const elite = find(Site.radar, Piece.elite)
  await lookAt(beto, elite.x, elite.y + 0.4, elite.z)
  await Bun.sleep(500)
  await shot(beto, '19-radar-adentro')
  await goTo(beto, before(elite, 1.3), 0.5)
  await useIt(beto, elite, 'force', 'caja élite')
  const best = await eventually('la caja élite trae un arma larga', () => seen(beto), (s) => s.container?.slots.some((c) => [24, 25, Item.rifle].includes(c.item)) ?? false, 4000, (s) => s.container?.slots.filter((c) => c.count > 0))
  await Bun.sleep(300)
  await shot(beto, '20-caja-elite')
  await call(beto, 'transfer', 1, best.container!.slots.findIndex((c) => [24, 25, Item.rifle].includes(c.item)), 0, 255, 1)
  await eventually('se la lleva', () => seen(beto), (s) => s.inventory.some((c) => [24, 25, Item.rifle].includes(c.item)))
  await beto.keyboard.press('Tab')
  // El fusil en la mano, tirando.
  server.command('give Beto AssaultRifle 1')
  server.command('give Beto Ammo762 60')
  await eventually('fusil en la barra', () => seen(beto), (s) => s.inventory.slice(0, 6).some((c) => c.item === Item.rifle))
  await select(beto, (await seen(beto)).inventory.findIndex((c) => c.item === Item.rifle))
  await call(beto, 'reload')
  await Bun.sleep(3600)
  await shot(beto, '21-fusil')
  await use(beto)
  await eventually('el fusil tira', () => seen(beto), (s) => (s.inventory.find((c) => c.item === Item.rifle)?.extra ?? 30) < 30, 3000)
}

/** Un lugar corrido desde la pieza en los ejes del edificio: `dz` negativo es hacia el frente del sitio. */
function facing(r: Row, dx: number, dz: number): { x: number; z: number; yaw: number } {
  // El giro del edificio: el de la pieza menos el que tiene en su tabla (los renglones sueltos van apenas girados).
  const own: Record<string, number> = { [`${Site.fuel}`]: 0.35, [`${Site.lighthouse}`]: 0.62, [`${Site.quarry}`]: -0.371, [`${Site.meat}`]: -1.94, [`${Site.rail}`]: 0.4 }
  const site = siteOf[Math.floor((JSON.parse(r.extra).spot - 1_000_000) / 32)]!
  const yaw = r.yaw - own[`${site}`]!
  // En la cantera el polvorín mira a +x; en el frigorífico, la nave está girada.
  const [lx, lz] = site === Site.quarry ? [dz * -1, dx] : site === Site.meat ? [Math.cos(0.698) * -dz, Math.sin(0.698) * -dz] : [dx, dz]
  return { x: r.x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z: r.z + lz * Math.cos(yaw) - lx * Math.sin(yaw), yaw }
}

async function useItShot(page: Page, r: Row, tap: string, what: string, name: string): Promise<Seen> {
  await lookAt(page, r.x, r.y + (r.piece === Piece.pickup ? 0.05 : 0.15), r.z)
  await Bun.sleep(500)
  await shot(page, name)
  return useIt(page, r, tap, what)
}

async function train(): Promise<void> {
  const [lever, reader, door] = [find(Site.rail, Piece.switch), find(Site.rail, Piece.reader), find(Site.rail, Piece.door)]
  put(1, before(lever, 1.2), lever.y - 0.7, [slot(Item.green, 1, 1)])
  put(2, before(reader, 1.4), reader.y - 0.8, [slot(Item.green, 1, 1), slot(Item.blue, 1, 4)])
  await server.start()
  await enter()
  const [ana, beto] = [pages['Ana']!, pages['Beto']!]
  await lookAt(beto, door.x + Math.cos(door.yaw) * 0.6, door.y + 1.3, door.z - Math.sin(door.yaw) * 0.6)
  await Bun.sleep(700)
  await shot(beto, '1-cerrada')
  await useItShot(ana, lever, 'pullSwitch', 'interruptor del vagón', '2-interruptor')
  await until(beto, reader, ON, true, 'el lector se prende en la otra punta')
  await Bun.sleep(300)
  await shot(beto, '3-lector-y-reloj')
  await until(beto, reader, ON, false, 'a los 10 s se apaga solo', 12_000)
  await call(beto, 'useAction', reader.id, 11)
  await Bun.sleep(300)
  check('tarde: no abre ni gasta', usesOf(await seen(beto), Item.green) === 1, await notice(beto))
  // Ahora los dos quieren pasarla en el mismo momento: abre una vez y gasta una sola tarjeta.
  await useIt(ana, lever, 'pullSwitch', 'otra vez el interruptor')
  await until(beto, reader, ON, true, 'se prende de nuevo')
  await Promise.all([call(beto, 'useAction', reader.id, 11), call(beto, 'useAction', reader.id, 11)])
  await until(beto, door, OPEN, true, 'abre')
  await eventually('la tarjeta de un uso se fue y la azul quedó igual', () => seen(beto), (s) => count(s, Item.green) === 0 && usesOf(s, Item.blue) === 4)
  await lookAt(beto, door.x + Math.cos(door.yaw) * 0.6, door.y + 1.3, door.z - Math.sin(door.yaw) * 0.6)
  await Bun.sleep(800)
  await shot(beto, '4-abierta')
  await goTo(beto, midDoor(door, -0.7), 0.3)
  await goTo(beto, midDoor(door, 0.9), 0.35)
  const military = find(Site.rail, Piece.military)
  await lookAt(beto, military.x, military.y + 0.4, military.z)
  await Bun.sleep(400)
  await shot(beto, '5-adentro')
  await until(beto, door, OPEN, false, 'se cierra sola', 20_000)
  const exit = find(Site.rail, Piece.exit)
  await goTo(beto, before(exit, 0.9), 0.4)
  await useIt(beto, exit, 'exitRoom', 'botón de salida')
  await until(beto, door, OPEN, true, 'y desde adentro abre sin corriente')
}

async function reset(): Promise<void> {
  const [door, beacon, military, card, exit] = [find(Site.quarry, Piece.door), find(Site.quarry, Piece.beacon), find(Site.quarry, Piece.military), find(Site.quarry, Piece.pickup, 2), find(Site.quarry, Piece.exit)]
  const forward = (minutes: number): void => { db((d) => d.run("UPDATE meta SET value = value + ? WHERE key = 'worldMs'", [minutes * 60_000])) }
  // Beto está adentro con la puerta abierta; Ana mira de afuera.
  db((d) => {
    const now = (d.query("SELECT value FROM meta WHERE key = 'worldMs'").get() as { value: number }).value
    d.run('UPDATE pieces SET state = ?, extra = json_set(extra, \'$.until\', ?) WHERE id = ?', [OPEN | ON, now + 15_000, door.id])
  })
  put(2, before(military, 1.5), door.y + 0.1, [slot(Item.iodine, 2)])
  put(1, before(find(Site.quarry, Piece.reader), 5, 1.5), door.y + 0.2)
  await server.start()
  await enter()
  const [ana, beto] = [pages['Ana']!, pages['Beto']!]
  await useIt(beto, military, 'force', 'caja militar')
  const full = await eventually('hay botín', () => seen(beto), (s) => (s.container?.slots.filter((c) => c.count > 0).length ?? 0) >= 4)
  await call(beto, 'transfer', 1, 0, 0, 255, full.container!.slots[0]!.count)
  await eventually('saca la chatarra: desde acá corre el reloj', () => seen(beto), (s) => count(s, Item.scrap) >= 40)
  await beto.keyboard.press('Tab')
  await goTo(beto, facing(card, 0, -1.2), 0.5)
  await useIt(beto, card, 'takeLoose', 'tarjeta azul')
  await eventually('la tiene', () => seen(beto), (s) => usesOf(s, Item.blue) === 4)

  // A los 25 minutos avisa y empieza la radiación. Beto quedó adentro: al volver aparece afuera y entra otra vez.
  await between(() => { forward(25.2) })
  await until(ana, beacon, LOCKED, true, 'la luz de la puerta entra en alarma')
  await eventually('el aviso del chat dice qué pasa', () => seen(ana), (s) => s.chat.some((l) => /radiaci/i.test(l.text)), 4000, (s) => s.chat.map((l) => l.text))
  const out = await seen(beto)
  const [dx, dz] = [out.x - door.x, out.z - door.z]
  check('quien vuelve adentro de una sala cerrada aparece afuera', dx * Math.sin(door.yaw) + dz * Math.cos(door.yaw) < -0.6, { x: dx, z: dz })
  await lookAt(ana, door.x, door.y + 1.6, door.z)
  await Bun.sleep(700)
  await shot(ana, '1-alarma')

  await between(() => {
    db((d) => {
      const now = (d.query("SELECT value FROM meta WHERE key = 'worldMs'").get() as { value: number }).value
      d.run('UPDATE pieces SET state = ?, extra = json_set(extra, \'$.until\', ?) WHERE id = ?', [OPEN | ON, now + 6000, door.id])
    })
    put(2, before(exit, 1.0), door.y + 0.1)
    forward(0)
  })
  const hot = await eventually('adentro sube la radiación', () => seen(beto), (s) => s.radiation.dose > 3 && s.radiation.rate > 0, 9000, (s) => s.radiation)
  await shot(beto, '2-radiacion-adentro')
  await select(beto, 0)
  await use(beto)
  await eventually('el yodo la baja y protege', () => seen(beto), (s) => s.radiation.shielded && s.radiation.dose < hot.radiation.dose + 1, 5000, (s) => s.radiation)
  await until(beto, door, OPEN, false, 'la puerta se cierra con Beto adentro y la alarma sonando', 14_000)
  await useIt(beto, exit, 'exitRoom', 'botón en plena alarma')
  await until(beto, door, OPEN, true, 'abre igual')
  await goTo(beto, midDoor(door, 0.7), 0.35)
  await goTo(beto, midDoor(door, -2.5), 0.5)

  await between(() => { forward(5) })
  await until(ana, beacon, LOCKED, false, 'a los 30 minutos se cierra y la alarma calla', 6000)
  await until(ana, card, OPEN, false, 'la tarjeta azul volvió')
  await server.stop('SIGTERM')
  const after = db((d) => d.query('SELECT items, state, extra FROM pieces WHERE id = ?').get(military.id) as Row)
  const shut = db((d) => d.query('SELECT state, extra FROM pieces WHERE id = ?').get(door.id) as Row)
  check('la caja militar está llena de nuevo, y sellada', JSON.parse(after.items).length >= 4 && after.state === 0, after)
  check('puerta cerrada y reloj en cero', shut.state === 0 && !('lootAt' in JSON.parse(shut.extra)), shut)
}

await scenario(`tarjetas ${part}`, [server], async () => {
  await prepare()
  if (part === 'tren') await train()
  else if (part === 'reinicio') await reset()
  else await chain()
  check('sin errores en el navegador', browserErrors.filter((e) => !/404|WebSocket|ERR_/.test(e)).length === 0, browserErrors.slice(0, 4))
})
