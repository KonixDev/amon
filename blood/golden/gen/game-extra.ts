/**
 * Casos de las reglas del juego: todas las tablas y funciones con entradas al azar de semilla fija. Desde la
 * raíz del repo: `bun blood/golden/gen/game-extra.ts [multiplicador] [salida]`. Los lee `game/golden_tests.blood`
 * y, los de `validate_placement`, `game/building_tests.blood`.
 *
 * Van encadenados, para no repetir el estado: `fire` deja estado e inventario y cada paso siguiente arranca de
 * lo que dejó el anterior; lo mismo `structures` (una obra vacía) y `site` (un mundo) con lo que les sigue.
 * Lo que pasa por seno, coseno o `hypot` puede diferir en la última cifra: quien lee compara con margen.
 */
import {
  CONTAINER_SLOTS, EXPLOSIVES, HEALS, ITEMS, PIECES, PLACES, RECIPES, RESOURCES, Structures, TIER_ORDER, WEAPONS, addAll, addItem, applySpread,
  applyTransfer, buildTierOf, canPlaceCupboard, canUpgrade, cancel, cancelAll, claimAt, computeDamage, computePieceDamage, countItem,
  createFireState, createInventory, createStarterInventory, decayDamage, distanceToPiece, enqueue, explosionPieceDamage,
  explosionPlayerDamage, fillScrapCrate, flatDistanceTo, gatherHit, isFirearm, isKept, knowsRecipe, learn, materialCost, moveItem,
  nearestSocket, openSlots, payFor, payUpkeep, pieceCollider, pieceColliders, pieceCost, pieceMaxHp, pieceVolumes, recycle, repairCost,
  resourceHpByte, selectSlot, shapesOverlap, socketTransform, startReload, stepCraft, stepOven, stepRecycler, takeFromSlot, takeItem,
  tickFire, transfer, transferAll, tryFire, trySwing, upkeepPerHour, upkeepSeconds, workbenchLevelOf,
} from '../../../shared/src/game/index.ts'
import type { Amounts, Cost, CraftJob, FireState, Inventory, PlacedPiece, Transform } from '../../../shared/src/game/index.ts'
import {
  ANY_SLOT, ActionCode, FREE_SOCKET, HitZone, ItemId, PieceKind, PieceState, Side, Tier,
} from '../../../shared/src/protocol/index.ts'
import type { Collider } from '../../../shared/src/sim/index.ts'
import { PropKind } from '../../../shared/src/worldgen/index.ts'
import { cylinder } from '../../../shared/test/sim-world.ts'
import { Site } from '../../../shared/test/site.ts'
import { Cases, Rand, b, f, list, n, near, option } from './formato.ts'

const times = Number(process.argv[2] ?? 1)
const output = process.argv[3] ?? new URL('../casos/game-extra.txt', import.meta.url).pathname
const cases = new Cases('game-extra')
const rand = new Rand(20262)
const add = (name: string, input: string[], out: string[]): void => cases.add(name, input, out)
const repeat = (count: number, run: () => void): void => { for (let i = 0; i < count * times; i++) run() }

const items = Object.values(ItemId)
const things = items.filter((item) => item !== ItemId.None)
const pieces = Object.values(PieceKind)
const tiers = Object.values(Tier)
const zones = Object.values(HitZone)
const CATEGORIES = ['none', 'tool', 'weapon', 'plan', 'ammo', 'medical', 'resource', 'placeable', 'lock']
const GROUPS = ['structure', 'placeable', 'world']
const SUBSTANCES = ['wood', 'ore', 'plant']
const KINDS = ['cylinder', 'box', 'prism']

const inv = (v: Inventory): string => list(v, (s) => `${s.item} ${s.count} ${s.extra}`)
const costs = (v: readonly Cost[]): string => list(v, (c) => `${c.item} ${c.count}`)
const amounts = (v: Amounts): string => list(items.filter((i) => v[i]), (i) => `${i} ${f(v[i] ?? 0)}`)
const queueOf = (v: readonly CraftJob[]): string => list(v, (j) => `${j.item} ${j.count} ${f(j.leftMs)}`)
const ids = (v: readonly number[]): string => list(v, n)
const clean = (v: number): number => (Math.abs(v) < 1e-9 ? 0 : Math.fround(v))
const cleanAt = (t: Transform): Transform => ({ x: clean(t.x), y: clean(t.y), z: clean(t.z), yaw: clean(t.yaw) })
const cleanCollider = (c: Collider): Collider =>
  c.kind === 'cylinder' ? { ...c, x: clean(c.x), y: clean(c.y), z: clean(c.z) }
    : { ...c, x: clean(c.x), y: clean(c.y), z: clean(c.z), yaw: clean(c.yaw) }
const xyz = (v: { x: number; y: number; z: number }): string => [v.x, v.y, v.z].map(f).join(' ')
const xyzNear = (v: { x: number; y: number; z: number }): string => [v.x, v.y, v.z].map(near).join(' ')
const at = (t: Transform): string => `${xyz(t)} ${f(t.yaw)}`
const atNear = (t: Transform): string => `${xyzNear(t)} ${near(t.yaw)}`
const placed = (p: PlacedPiece): string => `${p.id} ${p.piece} ${xyz(p.pos)} ${f(p.yaw)} ${p.state ?? 0}`
function shape(c: Collider, num = f): string {
  const [radius, height] = c.kind === 'cylinder' ? [c.radius, c.height] : [0, 0]
  const [yaw, hy] = c.kind === 'cylinder' ? [0, 0] : [c.yaw, c.hy]
  const [hx, hz, passable] = c.kind === 'box' ? [c.hx, c.hz, c.passable ?? false] : [0, 0, false]
  const inner = c.kind === 'prism' ? c.inner : 0
  return `${KINDS.indexOf(c.kind)} ${[c.x, c.y, c.z].map(num).join(' ')} ${[yaw, radius, height, hx, hy, hz, inner].map(num).join(' ')} ${c.id} ${b(passable)}`
}
const shapeNear = (c: Collider): string => shape(c, near)

// Tablas
for (const item of items) {
  const { id, category, maxStack } = ITEMS[item]
  add('item_def', [n(item)], [n(id), n(CATEGORIES.indexOf(category)), n(maxStack)])
  add('places', [n(item)], [option(PLACES[item], n)])
  add('heal_of', [n(item)], [option(HEALS[item], (h) => `${h.hp} ${f(h.useMs)}`)])
  add('recipe_of', [n(item)], [option(RECIPES[item], (r) =>
    `${r.item} ${r.yields} ${costs(r.cost)} ${f(r.craftMs)} ${r.workbench} ${r.learnCost}`)])
  add('weapon_of', [n(item)], [option(WEAPONS[item], (w) => {
    const base = `${w.item} ${b(w.kind === 'ranged')} ${[w.damage, w.intervalMs, w.deployMs].map(f).join(' ')}`
    if (w.kind === 'melee') return `${base} ${f(w.range)}`
    return [
      base, w.ammo, w.magazine, f(w.reloadMs), b(w.autoReload), b(w.automatic), w.pellets, f(w.speed),
      ...[w.projectile.gravity, w.projectile.drag, w.projectile.life, w.spreadHip, w.spreadAim, w.recoilPitch, w.recoilYaw,
        w.falloffStart, w.falloffEnd, w.falloffMin].map(f),
    ].join(' ')
  })])
  add('is_firearm', [n(item)], [b(isFirearm(item))])
  add('recycle', [n(item)], [option(recycle(item), costs)])
}
for (const kind of Object.values(PropKind)) {
  const { item, total, substance } = RESOURCES[kind]
  add('resource_def', [n(kind)], [n(item), n(total), n(SUBSTANCES.indexOf(substance))])
  for (const tool of items) for (const left of [1000, rand.int(0, 40)]) {
    const r = gatherHit(kind, tool, left)
    add('gather_hit', [n(kind), n(tool), n(left)], [n(r.item), n(r.gained), n(r.remaining)])
  }
  for (let left = 0; left <= total; left += 7) add('resource_hp_byte', [n(kind), n(left)], [n(resourceHpByte(kind, left))])
}
for (const tier of tiers) add('tier_rank', [n(tier)], [n(TIER_ORDER.indexOf(tier))])
for (const kit of ['normal', 'prueba'] as const) add('create_starter_inventory', [b(kit === 'prueba')], [inv(createStarterInventory(kit))])
for (const piece of pieces) {
  const d = PIECES[piece]
  add('piece_def', [n(piece)], [
    n(GROUPS.indexOf(d.group)), ...[d.hx, d.hy, d.hz, d.centerX, d.centerY, d.centerZ].map(f), b(d.onTerrain)])
  add('socket_count', [n(piece)], [n(d.sockets.length)])
  d.sockets.forEach((socket, i) => {
    for (const other of pieces) add('socket_local', [n(piece), n(i), n(other)], [option(socket[other], atNear)])
  })
  add('build_tier_of', [n(piece)], [n(buildTierOf(piece))])
  add('container_slots', [n(piece)], [n(CONTAINER_SLOTS[piece] ?? 0)])
  add('open_slots', [n(piece)], [n(openSlots(piece))])
  add('workbench_level_of', [n(piece)], [n(workbenchLevelOf(piece))])
  add('explosive_def', [n(piece)], [option(EXPLOSIVES[piece], (e) => `${f(e.fuseMs)} ${e.contact} ${e.splash} ${f(e.radius)} ${f(e.player)}`)])
  for (const tier of tiers) {
    add('piece_max_hp', [n(piece), n(tier)], [n(pieceMaxHp(piece, tier))])
    add('piece_cost', [n(piece), n(tier)], [option(pieceCost(piece, tier), costs)])
    add('material_cost', [n(piece), n(tier)], [costs(materialCost(piece, tier))])
    for (const to of tiers) add('can_upgrade', [n(piece), n(tier), n(to)], [b(canUpgrade(piece, tier, to))])
    const max = pieceMaxHp(piece, tier)
    for (let i = 0; i < 4; i++) {
      const hp = rand.int(0, max + 3)
      add('repair_cost', [n(piece), n(tier), n(hp)], [costs(repairCost(piece, tier, hp))])
    }
    const ms = rand.between(0, 1e8)
    add('decay_damage', [n(piece), n(tier), f(ms)], [f(decayDamage(piece, tier, ms))])
    const unpaid = things.filter(() => rand.chance(0.1))
    add('is_kept', [n(piece), n(tier), ids(unpaid)], [b(isKept(piece, tier, unpaid))])
  }
}

// Inventario
const COMMON = [ItemId.Wood, ItemId.Stone, ItemId.Metal, ItemId.Scrap, ItemId.Cloth, ItemId.Arrow, ItemId.Ammo9mm]
const some = (): ItemId => rand.pick(rand.chance(0.6) ? COMMON : things)
function bag(size: number, fill = 0.6): Inventory {
  return createInventory(size).map((empty) => {
    if (!rand.chance(fill)) return empty
    const item = some()
    const { maxStack } = ITEMS[item]
    return { item, count: rand.chance(0.2) ? maxStack : rand.int(1, maxStack), extra: maxStack === 1 && rand.chance(0.3) ? rand.int(1, 24) : 0 }
  })
}
const size = (): number => rand.pick([2, 4, 6, 6, 9, 12])
/** Una cantidad que a veces es la de la casilla justa y a veces se pasa. */
const amount = (v: Inventory, slot: number): number =>
  rand.chance(0.4) ? v[slot]?.count ?? 1 : rand.chance(0.1) ? rand.pick([0, 65_535]) : rand.int(1, 400)
/** En los que fallan no cambia nada: la salida es lo mismo que entró. */
const done = (ok: boolean, ...after: Inventory[]): string[] => [b(ok), ...after.map(inv)]

repeat(150, () => {
  const v = bag(size())
  const item = rand.pick([v[rand.int(0, v.length - 1)].item, some()])
  const count = rand.pick([rand.int(0, 3), rand.int(0, 2500)])
  const extra = rand.int(0, 1) * rand.int(0, 30)
  const r = addItem(v, item, count, extra)
  add('add_item', [inv(v), n(item), n(count), n(extra)], [n(r.added), inv(r.inventory)])
  const [start, end] = [rand.int(0, v.length), rand.int(0, v.length)]
  const part = addItem(v, item, count, extra, start, end)
  add('add_item_in', [inv(v), n(item), n(count), n(extra), n(start), n(end)], [n(part.added), inv(part.inventory)])
  const taken = takeItem(v, item, count)
  add('take_item', [inv(v), n(item), n(count)], done(taken !== null, taken ?? v))
  add('count_item', [inv(v), n(item)], [n(item === ItemId.None ? 0 : countItem(v, item))])
})
repeat(80, () => {
  const v = bag(size())
  const wanted = Array.from({ length: rand.int(0, 4) }, () => ({ item: some(), count: rand.int(1, 1500) }))
  const r = addAll(v, wanted)
  add('add_all', [inv(v), costs(wanted)], [costs(r.rest), inv(r.inventory)])
})
repeat(190, () => {
  const v = bag(size(), 0.8)
  const [from, to] = [rand.int(0, v.length), rand.int(0, v.length)]
  const count = amount(v, from)
  const moved = moveItem(v, from, to, count)
  add('move_item', [inv(v), n(from), n(to), n(count)], done(moved !== null, moved ?? v))
  const taken = takeFromSlot(v, from, count)
  add('take_from_slot', [inv(v), n(from), n(count)], done(taken !== null, taken ?? v))
  const w = bag(size(), 0.8)
  const other = rand.chance(0.3) ? ANY_SLOT : rand.int(0, w.length)
  const r = transfer(v, w, from, other, count)
  add('transfer', [inv(v), inv(w), n(from), n(other), n(count)], done(r !== null, r?.from ?? v, r?.to ?? w))
})
repeat(60, () => {
  const [v, w] = [bag(size(), 0.8), bag(size(), 0.4)]
  const r = transferAll(v, w)
  add('transfer_all', [inv(v), inv(w)], [inv(r.from), inv(r.to)])
})

// Contenedores y máquinas
const boxes = pieces.filter((piece) => CONTAINER_SLOTS[piece] !== undefined)
repeat(250, () => {
  const piece = rand.pick(boxes)
  const own = bag(8, 0.7)
  const container = bag(CONTAINER_SLOTS[piece] ?? 0, 0.6)
  const [fromSide, toSide] = [rand.pick([Side.Own, Side.Container]), rand.pick([Side.Own, Side.Container])]
  const source = fromSide === Side.Own ? own : container
  const full = source.flatMap((slot, i) => (slot.count > 0 ? [i] : []))
  const from = full.length > 0 && rand.chance(0.9) ? rand.pick(full) : rand.int(0, source.length)
  const to = rand.chance(0.2) ? ANY_SLOT : rand.int(0, toSide === Side.Own ? own.length : container.length)
  const count = amount(source, from)
  const r = applyTransfer(own, container, piece, { fromSide, from, toSide, to, count })
  add('apply_transfer', [inv(own), inv(container), n(piece), n(fromSide), n(from), n(toSide), n(to), n(count)],
    done(r !== null, r?.own ?? own, r?.container ?? container))
})
repeat(60, () => {
  const values = Array.from({ length: 4 }, () => rand.next())
  let next = 0
  const crate = fillScrapCrate(() => values[next++])
  add('fill_scrap_crate', [list(values, f)], [inv(crate), n(next)])
})
const FUEL = [ItemId.Wood, ItemId.MetalOre, ItemId.Sulfur, ItemId.Charcoal, ItemId.Metal, ItemId.SulfurPowder]
repeat(250, () => {
  const piece = rand.pick([PieceKind.Campfire, PieceKind.Furnace])
  const slots = createInventory(CONTAINER_SLOTS[piece]).map((empty) =>
    rand.chance(0.75) ? { item: rand.pick(FUEL), count: rand.pick([1, 5, 999, 1000]), extra: 0 } : empty)
  const on = rand.chance(0.95)
  const ms = rand.chance(0.9) ? rand.int(0, 60) * 2000 : rand.int(0, 60_000)
  const r = stepOven(piece, slots, on, ms)
  add('step_oven', [n(piece), inv(slots), b(on), f(ms)], [b(r.on), inv(r.slots)])
})
repeat(250, () => {
  const slots = bag(12, rand.pick([0.3, 0.6, 0.95]))
  const on = rand.chance(0.95)
  const ms = rand.chance(0.9) ? rand.int(0, 60) * 5000 : rand.int(0, 60_000)
  const r = stepRecycler(slots, on, ms)
  add('step_recycler', [inv(slots), b(on), f(ms)], [b(r.on), inv(r.slots)])
})

// Fabricación
const craftable = things.filter((item) => RECIPES[item])
function jobs(): CraftJob[] {
  return Array.from({ length: rand.pick([0, 1, 2, 3, 8]) }, () => {
    const item = rand.pick(craftable)
    return { item, count: rand.int(1, 20), leftMs: rand.between(1, RECIPES[item]?.craftMs ?? 1) }
  })
}
const rich = (): Inventory => addAll(createInventory(12), COMMON.map((item) => ({ item, count: rand.int(1, 1000) }))).inventory
repeat(140, () => {
  const queue = jobs()
  const v = rand.chance(0.8) ? rich() : bag(6)
  const item = rand.chance(0.9) ? rand.pick(craftable) : rand.pick(items)
  const learned = things.filter((thing) => rand.chance(thing === item ? 0.6 : 0.1))
  const count = rand.pick([1, 1, 1, 1, 2, 3, 20, 21, 0])
  const bench = rand.pick([0, 1, 2, 3, 3, 3])
  const r = enqueue(queue, v, learned, item, count, bench)
  add('enqueue', [queueOf(queue), inv(v), ids(learned), n(item), n(count), n(bench)], [n(r.code), queueOf(r.queue), inv(r.inventory)])
  add('knows_recipe', [ids(learned), n(item)], [b(knowsRecipe(learned, item))])
  const l = learn(learned, v, item, bench)
  add('learn', [ids(learned), inv(v), n(item), n(bench)], [n(l.code), ids(l.learned), inv(l.inventory)])
})
repeat(150, () => {
  const queue = jobs()
  const ms = rand.pick([0, rand.between(0, 5000), rand.between(0, 400_000)])
  const r = stepCraft(queue, ms)
  add('step_craft', [queueOf(queue), f(ms)], [costs(r.made), queueOf(r.queue)])
  const index = rand.int(0, queue.length)
  const c = cancel(queue, index)
  add('cancel_craft', [queueOf(queue), n(index)], [option(c?.refund, costs), queueOf(c?.queue ?? queue)])
  add('cancel_all', [queueOf(queue)], [costs(cancelAll(queue))])
})

// Armas y daño
const fires = things.filter((item) => WEAPONS[item])
function direction(): { x: number; y: number; z: number } {
  const [yaw, pitch] = [rand.between(-3.2, 3.2), rand.between(-1.6, 1.6)]
  return { x: clean(-Math.sin(yaw) * Math.cos(pitch)), y: clean(Math.sin(pitch)), z: clean(-Math.cos(yaw) * Math.cos(pitch)) }
}
repeat(250, () => {
  const dir = direction()
  const spread = rand.between(0, 0.09)
  const seed = Math.floor(rand.next() * 2 ** 32)
  const pellet = rand.int(0, 11)
  const out = { x: 0, y: 0, z: 0 }
  applySpread(dir, spread, seed, out, pellet)
  add('apply_spread', [xyz(dir), f(spread), n(seed), n(pellet)], [xyzNear(out)])
  const item = rand.chance(0.95) ? rand.pick(fires) : some()
  const zone = rand.pick(zones)
  const distance = rand.pick([rand.between(0, 10), rand.between(0, 450)])
  add('compute_damage', [n(item), n(zone), f(distance)], [n(computeDamage(item, zone, distance))])
  const tier = rand.pick(tiers)
  const roll = rand.pick([rand.next(), 0, 1])
  add('compute_piece_damage', [n(item), n(tier), f(roll)], [n(computePieceDamage(item, tier, roll))])
  const bomb = rand.pick([PieceKind.HomemadeBomb, PieceKind.ExplosiveCharge, PieceKind.Furnace])
  const target = rand.pick(pieces)
  const away = rand.pick([rand.between(0, 6), 3, 4])
  const touched = rand.chance(0.2)
  add('explosion_piece_damage', [n(bomb), n(target), f(away), b(touched)], [n(explosionPieceDamage(bomb, target, away, touched))])
  add('explosion_player_damage', [n(bomb), f(away)], [n(explosionPlayerDamage(bomb, away))])
})
const fireState = (s: FireState): string => `${s.slot} ${s.item} ${f(s.readyAt)} ${option(s.reloadAt, f)}`
repeat(12, () => {
  const weapon = (): { item: ItemId; count: number; extra: number } => ({ item: rand.pick(fires), count: 1, extra: rand.int(0, 2) })
  let v: Inventory = [
    weapon(), { item: ItemId.Bow, count: 1, extra: rand.int(0, 1) }, weapon(), weapon(), { item: ItemId.Wood, count: 5, extra: 0 },
    { item: ItemId.Arrow, count: rand.int(1, 9), extra: 0 }, { item: ItemId.Ammo9mm, count: rand.int(1, 60), extra: 0 },
    { item: ItemId.Shell, count: rand.int(1, 9), extra: 0 }, { item: ItemId.Ammo762, count: rand.int(1, 9), extra: 0 },
  ]
  let now = rand.between(0, 5000)
  const first = rand.int(0, 3)
  let s = createFireState(v, first, now)
  add('create_fire_state', [inv(v), n(first), f(now)], [fireState(s)])
  for (let i = 0; i < 60; i++) {
    now += rand.pick([10, 100, 400, 1000, 3000])
    const tolerance = rand.pick([0, 50])
    const act = rand.int(0, 9)
    if (act === 0) {
      const slot = rand.pick([0, 1, 2, 3, 4, 99])
      s = selectSlot(s, v, slot, now)
      add('select_slot', [n(slot), f(now)], [fireState(s)])
      continue
    }
    if (act === 1) {
      const [from, to] = [rand.int(0, 3), rand.int(0, 4)]
      v = moveItem(v, from, to, v[from].count) ?? v
      add('swap_held', [n(from), n(to)], [inv(v), n(i)])
      continue
    }
    const r = act === 2 ? tickFire(s, v, now) : act <= 4 ? startReload(s, v, now) : act <= 7 ? tryFire(s, v, now, tolerance) : trySwing(s, v, now, tolerance)
    ;({ state: s, inventory: v } = r)
    const name = act === 2 ? 'tick_fire' : act <= 4 ? 'start_reload' : act <= 7 ? 'try_fire' : 'try_swing'
    // El número de paso evita que dos renglones iguales se escriban una sola vez: van encadenados.
    add(name, [f(now), ...(act > 4 ? [f(tolerance)] : [])], [n(r.code), fireState(s), inv(v), n(i)])
  }
})

// Armario
const people = [1, 2, 3, 4]
const spot = (): { x: number; y: number; z: number } => ({ x: rand.between(-60, 60), y: rand.between(-20, 20), z: rand.between(-60, 60) })
repeat(70, () => {
  const where = spot()
  const cupboards = Array.from({ length: rand.int(0, 6) }, (_, i) => ({ id: 10 + i, pos: spot(), authorized: people.filter(() => rand.chance(0.5)) }))
  const who = rand.pick(people)
  const input = [xyz(where), n(who), list(cupboards, (c) => `${c.id} ${xyz(c.pos)} ${ids(c.authorized)}`)]
  const r = claimAt(where, who, cupboards)
  add('claim_at', input, [n(r.state), n(r.cupboard?.id ?? 0)])
  add('can_place_cupboard', input, [b(canPlaceCupboard(where, who, cupboards))])
})
repeat(100, () => {
  const built = Array.from({ length: rand.int(0, 12) }, () => ({ piece: rand.pick(pieces), tier: rand.pick(tiers) }))
  const perHour = upkeepPerHour(built)
  add('upkeep_per_hour', [list(built, (p) => `${p.piece} ${p.tier}`)], [amounts(perHour)])
  const stock = rand.chance(0.7) ? rich() : bag(6)
  add('upkeep_seconds', [inv(stock), amounts(perHour)], [f(upkeepSeconds(stock, perHour))])
  const owed = Object.fromEntries(items.filter((i) => perHour[i] && rand.chance(0.6)).map((i) => [i, rand.pick([rand.next(), rand.between(0, 900)])])) as Amounts
  const r = payUpkeep(stock, perHour, owed)
  add('pay_upkeep', [inv(stock), amounts(perHour), amounts(owed)], [ids(r.unpaid), inv(r.stock), amounts(r.owed)])
})

// Formas
let lastId = 0
function anywhere(piece: PieceKind = rand.pick(pieces), reach = 2): PlacedPiece {
  return {
    id: ++lastId, piece, pos: { x: rand.between(-reach, reach), y: rand.between(-reach, reach), z: rand.between(-reach, reach) },
    yaw: rand.pick([0, Math.PI / 2, rand.between(-4, 4)]), state: rand.chance(0.3) ? PieceState.Open : 0,
  }
}
for (const piece of pieces) for (let i = 0; i < 3 * times; i++) {
  const p = anywhere(piece, 900)
  add('piece_colliders', [placed(p)], [list(pieceColliders(p), shapeNear)])
  add('piece_volumes', [placed(p)], [list(pieceVolumes(p), shapeNear)])
  const where = { ...p.pos, yaw: p.yaw }
  add('piece_collider', [n(piece), at(where), n(p.id)], [shapeNear(pieceCollider(piece, where, p.id))])
}
repeat(140, () => {
  const [p, q] = [anywhere(undefined, 1.2), anywhere(undefined, 1.2)]
  const [a, c] = [cleanCollider(rand.pick(pieceVolumes(p))), cleanCollider(rand.pick(pieceVolumes(q)))]
  const slack = rand.pick([0, 0.12, rand.between(0, 0.5)])
  add('shapes_overlap', [shape(a), shape(c), f(slack)], [b(shapesOverlap(a, c, slack))])
  const where = spot()
  const [x, y, z] = [where.x / 20, where.y / 5, where.z / 20]
  add('flat_distance_to', [shape(a), f(x), f(z)], [near(flatDistanceTo(a, x, z))])
  add('distance_to_piece', [placed(p), f(x), f(y), f(z)], [near(distanceToPiece(p, x, y, z))])
})
const hosts = pieces.filter((piece) => PIECES[piece].sockets.length > 0)
const parts = pieces.filter((piece) => PIECES[piece].group === 'structure')
repeat(180, () => {
  const target = anywhere(rand.pick(hosts), 900)
  const piece = rand.pick(parts)
  const socket = rand.pick([rand.int(0, 7), rand.int(0, 7), FREE_SOCKET])
  add('socket_transform', [n(piece), placed(target), n(socket)], [option(socketTransform(piece, target, socket), atNear)])
  const point = { x: target.pos.x + rand.between(-3, 3), y: target.pos.y + rand.between(-3, 3), z: target.pos.z + rand.between(-3, 3) }
  add('nearest_socket', [n(piece), placed(target), xyz(point)],
    [option(nearestSocket(piece, target, point), (fit) => `${fit.socket} ${atNear(fit.transform)} ${near(fit.distance)}`)])
})

// Estabilidad: se arma encastrando al azar, sin validar, y se saca de a poco.
for (let round = 0; round < 14 * times; round++) {
  const all = new Structures()
  const live = new Map<number, PlacedPiece>()
  let id = 0
  add('structures', [n(round)], [])
  const put = (piece: PieceKind, t: Transform): void => {
    const p: PlacedPiece = { id: ++id, piece, pos: { x: t.x, y: t.y, z: t.z }, yaw: t.yaw }
    all.add(p)
    live.set(id, p)
    add('Structures.add', [n(round), placed(p)], [n(all.of(id))])
  }
  put(PieceKind.Foundation, { x: 100, y: 2, z: -300, yaw: Math.fround(rand.between(-3, 3)) })
  for (let i = 0; i < 90; i++) {
    const host = rand.pick([...live.values()])
    const piece = rand.pick(rand.chance(0.75) ? parts : pieces)
    if (PIECES[piece].group !== 'structure') {
      const c = rand.pick(pieceColliders(host))
      const hy = c.hy
      put(piece, { x: Math.fround(c.x), y: Math.fround(c.y + hy), z: Math.fround(c.z), yaw: host.yaw })
      continue
    }
    const fits = PIECES[host.piece].sockets.flatMap((s, k) => (s[piece] ? [k] : []))
    if (fits.length === 0) continue
    const rawT = socketTransform(piece, host, rand.pick(fits))
    if (!rawT) continue
    const t = cleanAt(rawT)
    if (rand.chance(0.3)) add('Structures.at', [n(piece), at(t)], [n(all.at(piece, t))])
    put(piece, t)
    if (rand.chance(0.2)) add('Structures.rests_on', [n(id), n(host.piece)], [b(all.restsOn(id, host.piece))])
  }
  while (live.size > 0) {
    let out = rand.pick([[rand.pick([...live.keys()])], [...live.keys()].filter(() => rand.chance(0.06))])
    if (out.length === 0) continue
    // Se repite con lo que cae hasta que no cae nada más, como el servidor. A veces queda en el aire.
    while (out.length > 0) {
      const fallen = all.remove(out)
      for (const gone of out) live.delete(gone)
      const values = [...live.keys()].map((k) => all.of(k))
      add('Structures.remove', [n(round), ids(out)], [ids(fallen), n(values.length), n(values.reduce((sum, v, k) => (sum * 31 + v + k) % 1_000_003, 7))])
      if (rand.chance(0.1)) break
      out = fallen
    }
  }
}

// Validar: obras hechas con las mismas reglas, con árboles, gente, agua y laderas.
const GROUNDS: ((x: number, z: number) => number | null)[] = [
  () => 0, (x, z) => x * 0.1 - z * 0.12, (x, z) => (x > 22 ? null : Math.abs((x + z) % 9) * 0.22),
]
const WATERS: ((x: number, z: number) => number | null)[] = [() => null, (x) => (x < -9 ? 0.4 : null), () => null]
for (let round = 0; round < 9 * times; round++) {
  const site = new Site(GROUNDS[round % 3], WATERS[round % 3])
  add('site', [n(round % 3), n(round)], [])
  for (let i = 0; i < 6; i++) {
    const [x, z] = [rand.between(-14, 14), rand.between(-14, 14)]
    const c = cylinder(x, (site.world.ground(x, z) ?? 0) - rand.between(0, 0.5), z, rand.between(0.2, 0.9), rand.between(0.3, 8), 0)
    site.colliders.push(c)
    add('cylinder', [shape(c)], [])
  }
  site.inventory = addAll(createInventory(), [{ item: ItemId.Wood, count: 5000 }, ...things.filter((item) => PLACES[item]).map((item) => ({ item, count: 1 }))]).inventory
  add('stock', [n(round), inv(site.inventory)], [])
  let id = 0
  for (let i = 0; i < 110; i++) {
    const live = [...site.pieces.values()]
    const host = live.length > 0 && rand.chance(0.85) ? rand.pick(live) : null
    const fitting = host ? parts.filter((part) => PIECES[host.piece].sockets.some((s) => s[part])) : [PieceKind.Foundation, PieceKind.FoundationTri]
    const piece = rand.pick(fitting.length > 0 && rand.chance(0.75) ? fitting : pieces)
    const loose = PIECES[piece].group !== 'structure'
    let pos = { x: rand.between(-12, 12), y: rand.between(-1, 1), z: rand.between(-12, 12) }
    if (host && loose) {
      const c = rand.pick(pieceColliders(host))
      const [ox, oz] = [rand.between(-1, 1), rand.between(-1, 1)]
      pos = { x: clean(c.x + ox), y: clean(c.y + c.hy + rand.between(-0.2, 0.2) * rand.int(0, 1)), z: clean(c.z + oz) }
    }
    const fits = host ? PIECES[host.piece].sockets.flatMap((s, k) => (s[piece] ? [k] : [])) : []
    const socket = loose ? FREE_SOCKET : fits.length > 0 && rand.chance(0.95) ? rand.pick(fits) : rand.int(0, 7)
    const target = host ?? null
    const near = target?.pos ?? pos
    site.builder = rand.chance(0.9) ? { x: near.x + rand.between(-2, 2), y: near.y, z: near.z + rand.between(-2, 2) } : { x: 0, y: 0, z: 0 }
    site.players.length = 0
    site.players.push({ ...site.builder, crouching: rand.chance(0.3) })
    const yaw = rand.pick([0, rand.between(-7, 7)])
    const full = site.inventory
    const broke = rand.chance(0.05)
    if (broke) site.inventory = createInventory()
    const r = site.check(piece, target?.id ?? 0, socket, pos.x, pos.z, yaw, pos.y)
    site.inventory = full
    add('validate_placement', [
      n(piece), n(target?.id ?? 0), n(socket), xyz(pos), f(yaw), xyz(site.builder), b(site.players[0].crouching), b(broke), n(i)],
    [n(r.ok ? ActionCode.Ok : r.code), option(r.transform, atNear)])
    if (!r.ok || !rand.chance(0.9)) continue
    const rt = cleanAt(r.transform)
    const p: PlacedPiece = { id: ++id, piece, pos: { x: rt.x, y: rt.y, z: rt.z }, yaw: rt.yaw }
    site.put(p)
    add('put', [n(round), placed(p)], [])
  }
}
repeat(60, () => {
  const [v, piece, tier] = [bag(6), rand.pick(pieces), rand.pick(tiers)]
  const paid = payFor(v, piece, tier)
  add('pay_for', [inv(v), n(piece), n(tier)], done(paid !== null, paid ?? v))
})

await Bun.write(output, cases.text())
if (process.argv.includes('--detalle')) for (const [name, count] of cases.counts) console.log(name, count)
