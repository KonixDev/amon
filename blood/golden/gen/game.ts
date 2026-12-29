/** Casos de `amon.game`: inventario, fabricación, armas, piezas, encastre, estabilidad, armario y desgaste. */
import * as game from '../../../shared/src/game/index.ts'
import type {
  Cost, CraftJob, Cupboard, FireResult, FireState, Inventory, Occupant, PieceCollider, PlacedPiece, Placement, PlacementContext,
  PlacementRequest, Transform, TransferRequest,
} from '../../../shared/src/game/index.ts'
import { ActionCode, HitZone, ItemId, PieceKind, Side, Tier } from '../../../shared/src/protocol/index.ts'
import type { InventorySlot, Vec3 } from '../../../shared/src/protocol/index.ts'
import type { Collider } from '../../../shared/src/sim/index.ts'
import { PropKind } from '../../../shared/src/worldgen/index.ts'
import { TERRAIN_NOTES, plane, realGround, terrain, worldOf, writeCollider, writeColliders, writeTerrain } from './escenas.ts'
import type { Terrain } from './escenas.ts'
import { Cases, Rand, b, f, list, n, near, none, option } from './formato.ts'

const I = ItemId
const K = PieceKind
const ITEMS = Object.values(ItemId)
const PIECES = Object.values(PieceKind)
const TIERS = Object.values(Tier)
const CATEGORIES = ['none', 'tool', 'weapon', 'plan', 'ammo', 'medical', 'resource', 'placeable', 'lock']
const HALF_PI = Math.PI / 2

// --- Cómo se escribe cada cosa ---
const slotOf = (item: ItemId = I.None, count = 0, extra = 0): InventorySlot => ({ item, count, extra })
const writeSlot = (v: Readonly<InventorySlot>): string => `${n(v.item)} ${n(v.count)} ${n(v.extra)}`
/** Cantidad de casillas y después solo las que no están vacías: índice, objeto, unidades y extra; cierra `-`. */
const inv = (v: Inventory): string => [
  n(v.length), ...v.flatMap((slot, i) => (slot.item === I.None && slot.count === 0 && slot.extra === 0 ? [] : [`${n(i)} ${writeSlot(slot)}`])), none,
].join(' ')
const costs = (v: readonly Cost[]): string => list(v, ({ item, count }) => `${n(item)} ${n(count)}`)
const items = (v: readonly number[]): string => list(v, n)
const queue = (v: readonly CraftJob[]): string => list(v, (job) => `${n(job.item)} ${n(job.count)} ${f(job.leftMs)}`)
const fire = (v: FireState): string => `${n(v.slot)} ${n(v.item)} ${f(v.readyAt)} ${option(v.reloadAt, f)}`
const vec = (v: Vec3): string => `${f(v.x)} ${f(v.y)} ${f(v.z)}`
const clean = (v: number): number => (Math.abs(v) < 1e-9 ? 0 : Math.fround(v))
const cleanAt = (t: Transform): Transform => ({ x: clean(t.x), y: clean(t.y), z: clean(t.z), yaw: clean(t.yaw) })
const transform = (v: Transform, num = f): string => [v.x, v.y, v.z, v.yaw].map(num).join(' ')
const placed = (p: PlacedPiece): string => `${n(p.id)} ${n(p.piece)} ${vec(p.pos)} ${f(p.yaw)} ${n(p.state ?? 0)}`
type Amounts = ReturnType<typeof game.upkeepPerHour>
/** Por objeto y en su orden; lo que es 0 no va. */
const amounts = (v: Amounts): string => list(ITEMS.filter((item) => v[item]), (item) => `${n(item)} ${f(v[item]!)}`)

/** El xorshift32 de siempre (13, 17, 5), dividido por 2^32. */
class Xorshift {
  constructor(public state: number) {}
  next = (): number => {
    let x = this.state
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    this.state = x >>> 0
    return this.state / 4294967296
  }
}

export function build(): Cases {
  const rand = new Rand(48879)
  const cases = new Cases('game', [
    'Inventario: cantidad de casillas, y de las ocupadas índice objeto unidades extra; cierra -. Cost: objeto cantidad.',
    'FireState: casilla objeto listo recarga (o -). Pieza puesta: id pieza x y z yaw state. Cantidades con decimales: solo las que no son 0.',
    'obra: número, terreno, colliders sueltos y piezas en orden. Donde la firma pide un mundo o unas Structures va su número; en validate_placement, uno solo para los dos.',
    'Structures.add: la obra sin una pieza, y esa pieza al final; sale la estabilidad de todas, en orden. Structures.remove: lo que cae, en orden de id, y (después de sacar también eso, hasta que no cae más) id y estabilidad de lo que queda.',
    'validate_placement: pieza, a cuál, encastre, x y z yaw | pies del que construye | inventario | obra | jugadores (x y z agachado) = código y - o x y z yaw.',
    ...TERRAIN_NOTES,
  ])
  tables(cases, rand)
  inventories(cases, rand)
  containers(cases, rand)
  crafting(cases, rand)
  weapons(cases, rand)
  shapes(cases, rand)
  buildings(cases, rand)
  claims(cases, rand)
  return cases
}

function tables(cases: Cases, rand: Rand): void {
  for (const item of ITEMS) {
    const def = game.ITEMS[item]
    cases.add('item_def', [n(item)], [n(def.id), n(CATEGORIES.indexOf(def.category)), n(def.maxStack)])
  }
  for (const item of [...ITEMS, 48, 255] as ItemId[]) {
    const i = n(item)
    cases.add('places', [i], [option(game.PLACES[item], n)])
    cases.add('heal_of', [i], [option(game.healOf(item), (v) => `${n(v.hp)} ${f(v.useMs)}`)])
    cases.add('recipe_of', [i], [option(game.recipeOf(item), (v) => [n(v.item), n(v.yields), costs(v.cost), f(v.craftMs), n(v.workbench), n(v.learnCost)].join(' '))])
    if (item <= 47) cases.add('recycle', [i], [option(game.recycle(item), costs)])
    const weapon = game.weaponOf(item)
    const base = (v: NonNullable<typeof weapon>): string => [n(v.item), b(v.kind === 'ranged'), f(v.damage), f(v.intervalMs), f(v.deployMs)].join(' ')
    const whole = option(weapon, (v) => (v.kind === 'melee' ? `${base(v)} ${f(v.range)}` : [
      base(v), n(v.ammo), n(v.magazine), f(v.reloadMs), b(v.autoReload), b(v.automatic), n(v.pellets), f(v.speed),
      f(v.projectile.gravity), f(v.projectile.drag), f(v.projectile.life),
      ...[v.spreadHip, v.spreadAim, v.recoilPitch, v.recoilYaw, v.falloffStart, v.falloffEnd, v.falloffMin].map(f),
    ].join(' ')))
    cases.add('weapon_of', [i], [whole])
    cases.add('ranged_of', [i], [weapon?.kind === 'ranged' ? whole : none])
    cases.add('is_firearm', [i], [b(game.isFirearm(item))])
  }
  for (const piece of PIECES) {
    const p = n(piece)
    const def = game.PIECES[piece]
    cases.add('piece_def', [p], [
      n(['structure', 'placeable', 'world'].indexOf(def.group)), ...[def.hx, def.hy, def.hz, def.centerX, def.centerY, def.centerZ].map(f), b(def.onTerrain),
    ])
    cases.add('build_tier_of', [p], [n(game.buildTierOf(piece))])
    cases.add('explosive_def', [p], [option(game.EXPLOSIVES[piece], (v) => [f(v.fuseMs), n(v.contact), n(v.splash), f(v.radius), f(v.player)].join(' '))])
    for (const tier of TIERS) {
      const at = [p, n(tier)]
      const max = game.pieceMaxHp(piece, tier)
      cases.add('piece_max_hp', at, [n(max)])
      cases.add('piece_cost', at, [option(game.pieceCost(piece, tier), costs)])
      cases.add('material_cost', at, [costs(game.materialCost(piece, tier))])
      for (const to of TIERS) cases.add('can_upgrade', [...at, n(to)], [b(game.canUpgrade(piece, tier, to))])
      for (const hp of max === 0 ? [0, 10] : [0, 1, Math.floor(max / 2), Math.floor(max / 3), max - 1, max, max + 1, 65535]) {
        cases.add('repair_cost', [...at, n(hp)], [costs(game.repairCost(piece, tier, hp))])
      }
      for (const elapsed of [30_000, rand.between(0, 9e6)]) cases.add('decay_damage', [...at, f(elapsed)], [f(game.decayDamage(piece, tier, elapsed))])
    }
  }
  for (const piece of [...PIECES, 0, 12, 31, 255] as PieceKind[]) {
    cases.add('container_slots', [n(piece)], [n(game.CONTAINER_SLOTS[piece] ?? 0)])
    cases.add('open_slots', [n(piece)], [n(game.openSlots(piece))])
    cases.add('workbench_level_of', [n(piece)], [n(game.workbenchLevelOf(piece))])
  }
  for (const tier of TIERS) cases.add('tier_rank', [n(tier)], [n(game.TIER_ORDER.indexOf(tier))])
  for (const index of [0, 1, 5, 6, 29, 30, 31, 128, 255]) cases.add('is_slot', [n(index)], [b(game.isSlot(index))])
  for (const slots of [0, 1, 12, 30, 48]) cases.add('create_inventory', [n(slots)], [inv(game.createInventory(slots))])
  cases.add('create_starter_inventory', ['0'], [inv(game.createStarterInventory('normal'))])
  cases.add('create_starter_inventory', ['1'], [inv(game.createStarterInventory('prueba'))])

  for (const kind of Object.values(PropKind)) {
    const def = game.RESOURCES[kind]
    cases.add('resource_def', [n(kind)], [n(def.item), n(def.total), n(['wood', 'ore', 'plant'].indexOf(def.substance))])
    for (const tool of [I.None, I.Rock, I.StoneHatchet, I.StonePickaxe, I.MetalHatchet, I.MetalPickaxe, I.Machete, I.Torch, I.Bow, 48 as ItemId]) {
      for (const remaining of [0, 1, rand.int(2, 40), def.total]) {
        const r = game.gatherHit(kind, tool, remaining)
        cases.add('gather_hit', [n(kind), n(tool), n(remaining)], [n(r.item), n(r.gained), n(r.remaining)])
      }
    }
    for (const remaining of [0, 1, 2, Math.floor(def.total / 2), def.total - 1, def.total, def.total + 5, 1000]) {
      cases.add('resource_hp_byte', [n(kind), n(remaining)], [n(game.resourceHpByte(kind, remaining))])
    }
  }
}

/** Con pilas a medio llenar, llenas, pasadas de su tope y armas cargadas; `fullness` es qué parte está ocupada. */
function randomInventory(rand: Rand, slots: number, fullness: number, from: readonly ItemId[]): Inventory {
  return Array.from({ length: slots }, () => {
    if (!rand.chance(fullness)) return slotOf()
    const item = rand.pick(from)
    const max = game.ITEMS[item].maxStack
    const count = rand.pick([1, max, max - 1, rand.int(1, max), rand.chance(0.15) ? max + 2 : max])
    return slotOf(item, Math.max(1, count), game.rangedOf(item) ? rand.int(0, 3) : 0)
  })
}
const COMMON: readonly ItemId[] = [I.Wood, I.Wood, I.Stone, I.Arrow, I.Bandage, I.Bow, I.Rock, I.CodeLock, I.Syringe, I.Smg]

function inventories(cases: Cases, rand: Rand): void {
  const some = (slots = 30): Inventory => randomInventory(rand, slots, rand.pick([0, 0.5, 0.9, 0.97, 1]), COMMON)
  const small = (): Inventory => some(rand.pick([1, 3, 6, 12]))
  for (let i = 0; i < 60; i++) {
    const v = i % 5 === 0 ? some() : small()
    const item = rand.pick([...COMMON, I.None, I.Metal])
    const max = game.ITEMS[item].maxStack
    cases.add('count_item', [inv(v), n(item)], [n(game.countItem(v, item))])
    cases.add('is_empty', [inv(v)], [b(game.isEmpty(v))])

    const count = rand.pick([0, 1, 2, max, max + 1, rand.int(1, 2500), 70_000])
    const extra = rand.pick([0, 0, 5])
    const added = game.addItem(v, item, count, extra)
    cases.add('add_item', [inv(v), n(item), n(count), n(extra)], [n(added.added), inv(added.inventory)])

    const batch = Array.from({ length: rand.int(0, 4) }, () => ({ item: rand.pick(COMMON), count: rand.int(1, 1500) }))
    const all = game.addAll(v, batch)
    cases.add('add_all', [inv(v), costs(batch)], [costs(all.rest), inv(all.inventory)])

    const has = game.countItem(v, item)
    for (const want of [rand.pick([0, 1, has]), rand.pick([has + 1, Math.max(1, has - 1), rand.int(1, 1200)])]) {
      const taken = game.takeItem(v, item, want)
      cases.add('take_item', [inv(v), n(item), n(want)], [b(taken !== null), inv(taken ?? v)])
    }
    const index = rand.pick([rand.int(0, v.length - 1), rand.int(0, v.length - 1), v.length, 255])
    const there = v[index]?.count ?? 1
    const less = rand.pick([0, 1, there, there + 1, Math.max(1, there - 1)])
    const cut = game.takeFromSlot(v, index, less)
    cases.add('take_from_slot', [inv(v), n(index), n(less)], [b(cut !== null), inv(cut ?? v)])
    if (index < v.length) cases.add('set_loaded', [inv(v), n(index), n(less)], [inv(game.withLoaded(v, index, less))])
  }
  // Mover: que toque pilas iguales, distintas, vacías, llenas y casillas que no existen.
  for (let i = 0; i < 190; i++) {
    const v = small()
    const [from, to] = [rand.int(0, v.length - 1), rand.pick([rand.int(0, v.length - 1), rand.int(0, v.length - 1), rand.int(0, v.length - 1), v.length, 255])]
    const count = rand.pick([v[from]!.count, v[from]!.count, 1, v[from]!.count + 1, 0, rand.int(1, 1000)])
    const moved = game.moveItem(v, from, to, count)
    cases.add('move_item', [inv(v), n(from), n(to), n(count)], [b(moved !== null), inv(moved ?? v)])

    const other = small()
    const target = rand.pick([255, 255, rand.int(0, other.length - 1), rand.int(0, other.length - 1), other.length])
    const passed = game.transfer(v, other, from, target, count)
    cases.add('transfer', [inv(v), inv(other), n(from), n(target), n(count)], [b(passed !== null), inv(passed?.from ?? v), inv(passed?.to ?? other)])
    if (i < 60) {
      const all = game.transferAll(v, other)
      cases.add('transfer_all', [inv(v), inv(other)], [inv(all.from), inv(all.to)])
    }
  }
}

function containers(cases: Cases, rand: Rand): void {
  const sides = Object.values(Side)
  for (const piece of [K.SmallBox, K.Recycler, K.ScrapCrate, K.Campfire, K.ToolCupboard]) {
    let done = 0
    for (let i = 0; i < 38; i++) {
      const own = randomInventory(rand, 8, rand.pick(piece === K.ScrapCrate ? [0.1, 0.3, 0.9] : [0.4, 0.9, 1]), COMMON)
      const box = randomInventory(rand, game.CONTAINER_SLOTS[piece]!, rand.pick([0.4, 0.9, 1]), COMMON)
      const req: TransferRequest = { fromSide: rand.pick(sides), from: 0, toSide: rand.pick(sides), to: 0, count: 0 }
      // De la caja de chatarra solo se saca.
      if (piece === K.ScrapCrate && rand.chance(0.5)) [req.fromSide, req.toSide] = [Side.Container, Side.Own]
      const [from, to] = [req.fromSide === Side.Own ? own : box, req.toSide === Side.Own ? own : box]
      req.from = rand.pick([rand.int(0, from.length - 1), rand.int(0, from.length - 1), rand.int(0, from.length - 1), from.length])
      req.to = rand.pick([rand.int(0, to.length - 1), rand.int(0, to.length - 1), rand.int(0, to.length - 1), 255, to.length])
      const has = from[req.from]?.count ?? 1
      req.count = rand.pick([has, has, has, 1, has + 1, 0])
      const r = game.applyTransfer(own, box, piece, req)
      if (r) done++
      cases.add('apply_transfer', [inv(own), inv(box), n(piece), n(req.fromSide), n(req.from), n(req.toSide), n(req.to), n(req.count)], [b(r !== null), inv(r?.own ?? own), inv(r?.container ?? box)])
    }
    if (done < 4) throw new Error(`apply_transfer con ${piece}: solo ${done} salen bien`)
  }
  // Reciclador: la última casilla de entrada y la primera de salida, ocupadas o no, en todos los sentidos.
  const full = (item: ItemId): Inventory => Array.from({ length: 12 }, () => slotOf(item, 5))
  for (const [own, box] of [[full(I.Wood), full(I.Stone)], [full(I.Wood), game.createInventory(12)], [game.createInventory(12), full(I.Stone)], [full(I.Wood), full(I.Wood)]] as const) {
    for (const fromSide of sides) for (const toSide of sides) for (const [from, to] of [[5, 6], [6, 5], [6, 7], [5, 4]] as const) {
      const r = game.applyTransfer(own, box, K.Recycler, { fromSide, from, toSide, to, count: 5 })
      cases.add('apply_transfer', [inv(own), inv(box), n(K.Recycler), n(fromSide), n(from), n(toSide), n(to), '5'], [b(r !== null), inv(r?.own ?? own), inv(r?.container ?? box)])
    }
  }
  for (const start of [1, 2, 12345, 4294967295, 2147483648, ...Array.from({ length: 35 }, () => rand.int(1, 4294967295))]) {
    const random = new Xorshift(start)
    cases.add('Random.next', [n(start)], [f(random.next()), n(random.state)])
    random.state = start
    const crate = game.fillScrapCrate(random.next)
    cases.add('fill_scrap_crate', [n(start)], [inv(crate), n(random.state)])
  }

  const fuel: readonly ItemId[] = [I.Wood, I.Wood, I.MetalOre, I.Sulfur, I.Metal, I.Charcoal, I.SulfurPowder, I.Stone]
  for (let i = 0; i < 130; i++) {
    const piece = rand.pick([K.Furnace, K.Furnace, K.Campfire])
    const v = randomInventory(rand, piece === K.Furnace ? 6 : 4, rand.pick([0.5, 0.9, 1]), fuel).map((slot) => (slot.item !== I.None && rand.chance(0.35) ? { ...slot, count: 1 } : slot))
    const on = rand.chance(0.94)
    const elapsed = rand.pick([1000, 2000, 2000, 4000, 6000, 8000, 10_000, 20_000, 14_000, 3000, 1999, 2500, 1_000_000])
    const r = game.stepOven(piece, v, on, elapsed)
    cases.add('step_oven', [n(piece), inv(v), b(on), f(elapsed)], [b(r.on), inv(r.slots)])
  }
  const scrap: readonly ItemId[] = [I.Pistol9mm, I.Smg, I.BoltRifle, I.StoneHatchet, I.Wood, I.Syringe, I.Lantern, I.Medkit, I.Bow, I.Arrow, I.Rock, I.CodeLock, I.Torch]
  const outputs: readonly ItemId[] = [I.Metal, I.Scrap, I.Wood, I.Cloth, I.Stone, I.Rock]
  for (let i = 0; i < 110; i++) {
    const v = [...randomInventory(rand, 6, rand.pick([0.2, 0.7]), scrap), ...randomInventory(rand, 6, rand.pick([0, 0.6, 0.9, 1]), outputs)]
    const on = rand.chance(0.94)
    const elapsed = rand.pick([5000, 5000, 10_000, 5500, 1000, 4000, 4999, 15_000, 6000])
    const r = game.stepRecycler(v, on, elapsed)
    cases.add('step_recycler', [inv(v), b(on), f(elapsed)], [b(r.on), inv(r.slots)])
  }
}

function crafting(cases: Cases, rand: Rand): void {
  const recipes = ITEMS.filter((item) => game.recipeOf(item))
  const codes = new Set<number>()
  const known = (): ItemId[] => recipes.filter(() => rand.chance(0.4))
  for (let i = 0; i < 40; i++) {
    const learned = known().slice(0, 6)
    const item = rand.pick([...recipes, I.Wood, I.None])
    cases.add('knows_recipe', [items(learned), n(item)], [b(game.knowsRecipe(learned, item))])
  }
  const job = (): CraftJob => {
    const item = rand.pick(recipes)
    return { item, count: rand.int(1, 4), leftMs: rand.pick([game.recipeOf(item)!.craftMs, rand.between(1, 3000), 1000]) }
  }
  for (let i = 0; i < 170; i++) {
    const item = rand.pick(i % 9 === 0 ? [I.Wood, I.None, I.Rock, I.Scrap] : recipes)
    const recipe = game.recipeOf(item)
    const count = rand.pick([1, 1, 2, 3, 20, 21, 0])
    // Con lo justo, con uno menos y con de sobra.
    let v = game.createInventory(12)
    const short = rand.chance(0.3)
    for (const [k, cost] of (recipe?.cost ?? []).entries()) {
      v = game.addItem(v, cost.item, Math.max(1, cost.count * Math.min(count || 1, 5) - (short && k === (recipe?.cost.length ?? 1) - 1 ? 1 : 0))).inventory
    }
    if (rand.chance(0.3)) v = game.addItem(v, I.Scrap, 300).inventory
    const learned = rand.chance(0.75) ? [...known().slice(0, 3), item] : []
    const workbench = rand.pick([0, 1, 2, 3, 3, 3])
    const jobs = Array.from({ length: rand.pick([0, 1, 3, 7, 7, 8]) }, job)
    const r = game.enqueue(jobs, v, learned, item, count, workbench)
    codes.add(r.code)
    cases.add('enqueue', [queue(jobs), inv(v), items(learned), n(item), n(count), n(workbench)], [n(r.code), queue(r.queue), inv(r.inventory)])

    const wallet = game.addItem(v, I.Scrap, rand.pick([1, 19, 20, 40, 100, 300])).inventory
    const already = rand.chance(0.2) ? learned : []
    const l = game.learn(already, wallet, item, workbench)
    cases.add('learn', [items(already), inv(wallet), n(item), n(workbench)], [n(l.code), items(l.learned), inv(l.inventory)])

    if (i % 2 === 1) continue
    const elapsed = rand.pick([0, -5, NaN, 33.4, 1000, jobs[0]?.leftMs ?? 1, (jobs[0]?.leftMs ?? 1) - 0.001, 20_000, 1e9])
    const s = game.stepCraft(jobs, elapsed)
    cases.add('step_craft', [queue(jobs), f(elapsed)], [costs(s.made), queue(s.queue)])
    const index = rand.pick([0, 0, 1, jobs.length - 1, jobs.length, 1000].filter((v2) => v2 >= 0))
    const c = game.cancel(jobs, index)
    cases.add('cancel_craft', [queue(jobs), n(index)], [option(c, (v2) => costs(v2.refund)), queue(c?.queue ?? jobs)])
    cases.add('cancel_all', [queue(jobs)], [costs(game.cancelAll(jobs)), '0'])
  }
  for (const code of [ActionCode.Ok, ActionCode.Invalid, ActionCode.NotLearned, ActionCode.NeedsWorkbench, ActionCode.QueueFull, ActionCode.NoResources]) {
    if (!codes.has(code)) throw new Error(`fabricación: ningún caso da ${code}`)
  }
}

function weapons(cases: Cases, rand: Rand): void {
  const armed = ITEMS.filter((item) => game.weaponOf(item))
  for (const item of [...armed, I.None, I.Wood, 200 as ItemId]) {
    const def = game.rangedOf(item)
    const far = def ? [0, def.falloffStart, def.falloffEnd, (def.falloffStart + def.falloffEnd) / 2, def.falloffEnd + 1, rand.between(def.falloffStart, def.falloffEnd)] : [0, 2.2]
    for (const zone of Object.values(HitZone)) for (const distance of far) {
      cases.add('compute_damage', [n(item), n(zone), f(distance)], [n(game.computeDamage(item, zone, distance))])
    }
    for (const tier of TIERS) for (const roll of [0, 0.5, 0.75, 0.999999, 1, rand.next()]) {
      cases.add('compute_piece_damage', [n(item), n(tier), f(roll)], [n(game.computePieceDamage(item, tier, roll))])
    }
  }
  for (let i = 0; i < 150; i++) {
    const raw = i < 6 ? [[0, 1, 0], [0, -1, 0], [1, 0, 0], [0, 0, -1], [0, 0.9, Math.sqrt(1 - 0.81)], [0, 0.91, Math.sqrt(1 - 0.91 * 0.91)]][i]! : [rand.between(-1, 1), rand.between(-1, 1), rand.between(-1, 1)]
    const [x, y, z] = raw as [number, number, number]
    const k = 1 / Math.sqrt(x * x + y * y + z * z)
    const dir = i < 6 ? { x, y, z } : { x: x * k, y: y * k, z: z * k }
    const spread = rand.pick([0, 0.0008, 0.03, 0.085, 0.3])
    const [seed, pellet] = [rand.pick([0, 1, i, 4294967295, rand.int(0, 4294967295)]), rand.pick([0, 0, 1, 11])]
    const out = { x: 0, y: 0, z: 0 }
    game.applySpread(dir, spread, seed, out, pellet)
    cases.add('apply_spread', [vec(dir), f(spread), n(seed), n(pellet)], [near(out.x), near(out.y), near(out.z)])
  }

  // Cada arma vacía, a medias y llena, con y sin munición, antes, justo y después de estar lista.
  const seen = new Set<string>()
  const result = (name: string, before: string[], r: FireResult, withCode = true): void => {
    seen.add(`${name} ${r.code}`)
    cases.add(name, before, [...(withCode ? [n(r.code)] : []), fire(r.state), inv(r.inventory)])
  }
  for (let i = 0; i < 165; i++) {
    const item = rand.pick([...armed.filter((v) => game.rangedOf(v)), I.Bow, I.Bow, I.Rock, I.Spear, I.None, I.Wood])
    const def = game.rangedOf(item)
    const slot = rand.int(0, 5)
    const v = Array.from({ length: 30 }, () => slotOf())
    if (item !== I.None) v[slot] = slotOf(item, 1, def ? rand.pick([0, 0, 1, def.magazine, Math.max(0, def.magazine - 1)]) : 0)
    if (def) for (let k = rand.int(0, 2); k > 0; k--) v[rand.int(8, 29)] = slotOf(def.ammo, rand.pick([1, 2, 30]))
    const other = rand.int(0, 5)
    if (other !== slot) v[other] = slotOf(rand.pick([I.Bow, I.Rock, I.Bandage, I.Smg]), 1)
    const now = rand.pick([0, 10_000, 123_456.75])
    const readyAt = now + rand.pick([0, 0, -1000, 0.5, 50, 51, 400])
    const held = rand.chance(0.12) ? rand.pick([I.Rock, I.Smg, I.None]) : item
    const state: FireState = { slot, item: held, readyAt, reloadAt: rand.pick([null, null, null, now, now + 1, now - 500]) }
    const at = [fire(state), inv(v), f(now)]
    const created = game.createFireState(v, slot, now)
    if (i < 90) cases.add('create_fire_state', [inv(v), n(slot), f(now)], [fire(created)])
    const next = rand.pick([slot, other, other, 29, 30, 255])
    if (i < 170) cases.add('select_slot', [fire(state), inv(v), n(next), f(now)], [fire(game.selectSlot(state, v, next, now))])
    result('tick_fire', at, game.tickFire(state, v, now))
    result('start_reload', at, game.startReload(state, v, now))
    const tolerance = rand.pick([0, 50, 50])
    result('try_fire', [...at, f(tolerance)], game.tryFire(state, v, now, tolerance))
    if (i < 200 || def === null) result('try_swing', [...at, f(tolerance)], game.trySwing(state, v, now, tolerance))
  }
  const { Ok, Invalid, TooFast, NoAmmo } = ActionCode
  for (const [name, codes] of [['start_reload', [Ok, Invalid, TooFast, NoAmmo]], ['try_fire', [Ok, Invalid, TooFast, NoAmmo]], ['try_swing', [Ok, Invalid, TooFast]]] as const) {
    for (const code of codes) if (!seen.has(`${name} ${code}`)) throw new Error(`${name}: ningún caso da ${code}`)
  }

  for (const explosive of [K.HomemadeBomb, K.ExplosiveCharge, K.Wall]) {
    for (const distance of [0, 0.5, 1.5, 2.999, 3, 3.001, 4, 4.001, 50]) {
      cases.add('explosion_player_damage', [n(explosive), f(distance)], [n(game.explosionPlayerDamage(explosive, distance))])
      for (const target of [K.Wall, K.Door, K.LargeBox, K.Recycler, K.ScrapCrate]) for (const touched of [false, true]) {
        cases.add('explosion_piece_damage', [n(explosive), n(target), f(distance), b(touched)], [n(game.explosionPieceDamage(explosive, target, distance, touched))])
      }
    }
  }
}

function shapes(cases: Cases, rand: Rand): void {
  const yaws = [0, HALF_PI, Math.fround(Math.PI), -2.2, 0.4]
  for (const piece of PIECES) for (const [i, yaw] of yaws.entries()) {
    const p: PlacedPiece = { id: rand.int(0, 4294967295), piece, pos: { x: rand.between(-9, 9), y: rand.between(-1, 9), z: rand.between(-9, 9) }, yaw, state: 0 }
    if (i >= 3 || i === (piece % 3)) {
      cases.add('piece_colliders', [placed(p)], [list(game.pieceColliders(p), (c) => writeCollider(c, near))])
      cases.add('piece_volumes', [placed(p)], [list(game.pieceVolumes(p), (c) => writeCollider(c, near))])
    }
    if (piece === K.Door || i === 0) for (const state of [1, 2, 9, 14]) {
      const other = { ...p, state }
      cases.add('piece_colliders', [placed(other)], [list(game.pieceColliders(other), (c) => writeCollider(c, near))])
    }
    const at = { ...p.pos, yaw }
    cases.add('piece_collider', [n(piece), transform(at), n(p.id)], [writeCollider(game.pieceCollider(piece, at, p.id), near)])
    const [x, y, z] = [p.pos.x + rand.between(-2.5, 2.5), p.pos.y + rand.between(-1.5, 3.5), p.pos.z + rand.between(-2.5, 2.5)]
    cases.add('distance_to_piece', [placed(p), f(x), f(y), f(z)], [near(game.distanceToPiece(p, x, y, z))])
  }
  const shape = (spread: number, yaw = rand.between(-4, 4)): PieceCollider => {
    const at = { x: rand.between(-spread, spread), y: rand.between(-0.6, 0.6), z: rand.between(-spread, spread), yaw, id: 0 }
    return rand.chance(0.35) ? { kind: 'prism', ...at, inner: rand.between(0.2, 1), hy: rand.between(0.1, 1) }
      : { kind: 'box', ...at, hx: rand.between(0.1, 1.6), hy: rand.between(0.1, 1), hz: rand.between(0.05, 1.6) }
  }
  let overlaps = 0
  for (let i = 0; i < 105; i++) {
    const [a, c] = [shape(1.4), shape(1.4)]
    const slack = rand.pick([0, 0.12, 0.12, 0.5])
    const yes = game.shapesOverlap(a, c, slack)
    if (yes) overlaps++
    cases.add('shapes_overlap', [writeCollider(a), writeCollider(c), f(slack)], [b(yes)])
    const [x, z] = [rand.between(-3, 3), rand.between(-3, 3)]
    cases.add('flat_distance_to', [writeCollider(a), f(x), f(z)], [near(game.flatDistanceTo(a, x, z))])
  }
  if (overlaps < 25 || overlaps > 100) throw new Error(`formas que se pisan: ${overlaps}`)
  // Sin girar, justo en el tope: se pisan 0,125 en un eje.
  const cube = (x: number, y = 0, z = 0): PieceCollider => ({ kind: 'box', x, y, z, yaw: 0, hx: 1, hy: 1, hz: 1, id: 0 })
  for (const at of [cube(1.875), cube(0, 1.875), cube(0, 0, -1.875), cube(2), cube(0)]) for (const slack of [0.125, 0.12, 0.13, 0]) {
    cases.add('shapes_overlap', [writeCollider(cube(0)), writeCollider(at), f(slack)], [b(game.shapesOverlap(cube(0), at, slack))])
  }
  for (const [x, z] of [[0, 0], [1, 0], [1.5, 0], [2, 2], [-1, -1], [0, -3]] as const) cases.add('flat_distance_to', [writeCollider(cube(0)), f(x), f(z)], [near(game.flatDistanceTo(cube(0), x, z))])
}

/** Obra: lo que en el servidor son el mundo, las piezas y la gente. */
class Work {
  readonly pieces = new Map<number, PlacedPiece>()
  structures = new game.Structures()
  constructor(readonly id: number, readonly terrain: Terrain, readonly loose: readonly Collider[] = []) {}

  put(piece: PieceKind, target: number, socket: number, at?: Transform, state = 0): number {
    const raw = at ?? game.socketTransform(piece, this.get(target), socket)
    if (!raw) throw new Error(`obra ${this.id}: ${piece} no encastra en ${target}/${socket}`)
    const { x, y, z, yaw } = at ? raw : cleanAt(raw)
    const placedPiece = { id: this.pieces.size + 1, piece, pos: { x, y, z }, yaw, state }
    this.pieces.set(placedPiece.id, placedPiece)
    this.structures.add(placedPiece)
    return placedPiece.id
  }
  get(id: number): PlacedPiece {
    const p = this.pieces.get(id)
    if (!p) throw new Error(`obra ${this.id}: no existe la pieza ${id}`)
    return p
  }
  /** Los sueltos primero y después las formas de cada pieza, en orden de id. */
  context(builder: Vec3, inventory: Inventory, players: readonly Occupant[]): PlacementContext {
    const colliders = [...this.loose, ...[...this.pieces.values()].flatMap((p) => game.pieceColliders(p))]
    return {
      world: worldOf(this.terrain, colliders), builder, inventory, structures: this.structures,
      piece: (id) => this.pieces.get(id) ?? null,
      forEachPiece: (x, z, reach, cb) => { for (const p of this.pieces.values()) if (Math.abs(p.pos.x - x) <= reach && Math.abs(p.pos.z - z) <= reach) cb(p) },
      forEachPlayer: (cb) => { for (const p of players) cb(p) },
    }
  }
}

/** Casa de `side` × `side` cuadrados y `floors` plantas, con escalera, puerta, techos, muebles y un triángulo. */
function house(work: Work, side: number, floors: number, yaw: number, y = 0): void {
  const grid: number[][] = []
  const first = work.put(K.Foundation, 0, 0, { x: 0, y, z: 0, yaw })
  for (let row = 0; row < side; row++) {
    grid.push([])
    for (let col = 0; col < side; col++) {
      const id = row === 0 && col === 0 ? first : col === 0 ? work.put(K.Foundation, grid[row - 1]![0]!, 2) : work.put(K.Foundation, grid[row]![col - 1]!, 3)
      grid[row]!.push(id)
    }
  }
  const tri = work.put(K.FoundationTri, grid[0]![0]!, 1)
  work.put(K.Wall, tri, 1)
  /** Un piso puesto desde una pared queda girado como ella: qué encastre suyo mira para ese lado de la casa. */
  const facing = (id: number, edge: number): number => {
    const { pos } = work.get(id)
    const turn = yaw + edge * HALF_PI
    const distances = [0, 1, 2, 3].map((socket) => {
      const at = game.socketTransform(K.Wall, work.get(id), socket)!
      return Math.hypot(at.x - pos.x + Math.sin(turn) * 1.5, at.z - pos.z + Math.cos(turn) * 1.5)
    })
    return distances.indexOf(Math.min(...distances))
  }
  let level = grid
  for (let floor = 0; floor < floors; floor++) {
    const above: number[][] = level.map(() => [])
    let door = 0
    for (let row = 0; row < side; row++) for (let col = 0; col < side; col++) {
      const base = level[row]![col]!
      const walls: number[] = []
      for (const [edge, outside] of [[0, row === 0], [1, col === 0], [2, row === side - 1], [3, col === side - 1]] as const) {
        if (!outside) continue
        const kind = edge === 0 && floor === 0 && !door ? K.DoorFrame : edge === 3 ? K.WindowFrame : K.Wall
        const wall = work.put(kind, base, facing(base, edge))
        if (kind === K.DoorFrame) door = work.put(K.Door, wall, 6, undefined, floor)
        walls.push(wall)
      }
      // Un piso va hacia adentro (4, +z de la pared), o al lado del de adelante si ese cuadrado no tiene pared.
      const last = floor === floors - 1
      if (walls.length > 0) above[row]!.push(last && row > 0 ? work.put(K.Roof, walls[0]!, 4) : work.put(K.Floor, walls[0]!, 4))
      else above[row]!.push(work.put(K.Floor, above[row - 1]![col]!, facing(above[row - 1]![col]!, 2)))
    }
    level = above
  }
  const base = work.get(first)
  const top = base.pos.y + game.FLOOR_HEIGHT
  const furniture = (piece: PieceKind, dx: number, height: number, dz: number): number =>
    work.put(piece, 0, 0, { x: base.pos.x + dx, y: Math.fround(top + height), z: base.pos.z + dz, yaw: 0.3 })
  furniture(K.LargeBox, 0.2, 0, 0.6)
  furniture(K.SmallBox, 0.2, 0.8, 0.6)
  furniture(K.Lantern, 0.2, 1.3, 0.6)
  furniture(K.ToolCupboard, 0.3, 0, -0.7)
}

/** Una base con lo que tienen de raro las reglas: medias paredes, cosas del mundo, un explosivo y un balcón largo. */
function oddities(work: Work): void {
  const base = work.put(K.Foundation, 0, 0, { x: 0, y: 0, z: 0, yaw: 0 })
  const half = work.put(K.HalfWall, base, 0)
  const low = work.put(K.HalfWall, base, 2)
  work.put(K.HalfWall, low, 4)
  const frame = work.put(K.DoorFrame, base, 1)
  work.put(K.Door, frame, 6)
  const wall = work.put(K.Wall, base, 3)
  work.put(K.HomemadeBomb, 0, 0, { x: 1.7, y: 1.2, z: 0.4, yaw: 0 })
  let floor = work.put(K.Floor, wall, 5)
  // Cada piso que cuelga de otro sostiene menos: el que sigue ya no se puede poner.
  for (let i = 0; i < 2; i++) floor = work.put(K.Floor, floor, 3)
  work.put(K.FloorTri, floor, 0)
  work.put(K.Recycler, 0, 0, { x: -6, y: 0, z: 0, yaw: 0.5 })
  work.put(K.ScrapCrate, 0, 0, { x: -6, y: 0, z: 4, yaw: 0 })
  work.put(K.Campfire, 0, 0, { x: 0.8, y: Math.fround(0.3), z: 0.2, yaw: 1 })
  if (work.structures.of(half) !== 90) throw new Error('la media pared tendría que dar 90')
}

function buildings(cases: Cases, rand: Rand): void {
  const homes: [Terrain, number, number, number][] = [[terrain(), 2, 1, 0], [terrain(plane(0.1, 0.03, -0.02)), 2, 2, 0.7], [terrain(), 3, 2, Math.fround(-HALF_PI)]]
  const works: Work[] = homes.map(([ground, side, floors, yaw], i) => {
    const work = new Work(i, ground)
    house(work, side, floors, yaw, i === 1 ? 0.2 : 0)
    return work
  })
  const odd = new Work(works.length, terrain())
  oddities(odd)
  works.push(odd)
  const alone = new Work(works.length, terrain())
  alone.put(K.Foundation, 0, 0, { x: 0, y: 0, z: 0, yaw: 0 })
  works.push(alone)
  // Encastres corridos un poco: a 5 cm o menos es el mismo punto; más lejos, no, aunque quede en el mismo casillero.
  const shifted = new Work(works.length, terrain())
  const nudges = [[0.04, 0, 0], [0.07, 0, 0], [0, 0.04, 0], [0, 0.07, 0], [0, 0, 0.04], [0, 0, -0.07], [0.2, 0.1, 0]] as const
  nudges.forEach(([dx, dy, dz], i) => {
    const base = shifted.put(K.Foundation, 0, 0, { x: i * 9, y: 0, z: 0, yaw: 0 })
    const nudge = (at: Transform): Transform => ({ x: Math.fround(at.x + dx), y: Math.fround(at.y + dy), z: Math.fround(at.z + dz), yaw: clean(at.yaw) })
    const wall = shifted.put(K.Wall, 0, 0, nudge(game.socketTransform(K.Wall, shifted.get(base), 0)!))
    shifted.put(K.Floor, 0, 0, nudge(game.socketTransform(K.Floor, shifted.get(wall), 4)!))
    shifted.put(K.LargeBox, 0, 0, { x: i * 9, y: Math.fround(0.3 + [0, 0.02, 0.029, 0.031, -0.02, 0.05, 0.1][i]!), z: 0.4, yaw: 0 })
  })
  works.push(shifted)
  // Sin piezas: laderas alrededor de los topes, agua, árboles, bordes y un terreno de verdad.
  const tree = (x: number, z: number, radius: number, y = -0.3, height = 9): Collider => ({ kind: 'cylinder', x, y, z, radius, height, id: 5 })
  const empty: [Terrain, Collider[]][] = [
    [terrain(plane(0, 0.2, 0.1)), []], [terrain(plane(3, 0.5, 0.15)), []], [terrain({ kind: 'step', at: 0, low: 0, high: 1.19 }), []],
    [terrain({ kind: 'step', at: 0, low: 0, high: 1.21 }), []], [terrain(plane(0, 0.1, 0), { water: { level: 0, to: 100 } }), []],
    [terrain(plane(), { size: 20, loadedTo: 4 }), []], [terrain(realGround(30, 25)), [tree(3, 3, 0.24), tree(-5, 2, 1.05)]],
    [terrain(), [tree(2, 0, 0.24), tree(0, 4, 0.5, -0.4, 0.5), tree(-3, -3, 1.7, -1.6, 4), tree(5, 5, 0.9, -0.9, 1.15)]],
  ]
  for (const [ground, loose] of empty) works.push(new Work(works.length, ground, loose))
  const write = (w: Work): void => cases.add('obra', [n(w.id), writeTerrain(w.terrain), writeColliders(w.loose), list([...w.pieces.values()], placed)], [])
  works.forEach(write)

  // --- Encastre ---
  const everySocket = [0, 1, 2, 3, 4, 5, 6, 7, 8, 255]
  const point = (p: PlacedPiece, spread: number): Vec3 => ({ x: p.pos.x + rand.between(-spread, spread), y: p.pos.y + rand.between(-1, 4), z: p.pos.z + rand.between(-spread, spread) })
  for (const target of PIECES) for (const yaw of [HALF_PI, Math.fround(Math.PI), rand.between(-3, 3)]) {
    const p: PlacedPiece = { id: 7, piece: target, pos: { x: rand.between(-99, 99), y: rand.between(-5, 50), z: rand.between(-99, 99) }, yaw }
    let missing = 0
    for (const piece of PIECES) {
      for (const socket of everySocket) {
        const at = game.socketTransform(piece, p, socket)
        if (!at && missing++ > 3) continue
        if (at && !rand.chance(0.18)) continue
        cases.add('socket_transform', [n(piece), placed(p), n(socket)], [option(at, (v) => transform(v, near))])
      }
      const at = game.nearestSocket(piece, p, p.pos)
      if (!at && rand.chance(0.98)) continue
      const from = point(p, 3)
      cases.add('nearest_socket', [n(piece), placed(p), vec(from)], [option(game.nearestSocket(piece, p, from), (v) => `${n(v.socket)} ${transform(v.transform, near)} ${near(v.distance)}`)])
    }
  }

  // --- Costo ---
  const wallets: Inventory[] = [game.createInventory(), ...[19, 20, 60, 120, 179, 1000].map((count) =>
    [I.Wood, I.Stone, I.Metal].reduce<Inventory>((v, item) => game.addItem(v, item, count).inventory, game.addItem(game.createInventory(), I.SmallBox, 1).inventory))]
  for (const piece of PIECES) for (const tier of TIERS) for (const v of [rand.pick(wallets), rand.pick(wallets)]) {
    const paid = game.payFor(v, piece, tier)
    cases.add('can_afford', [inv(v), n(piece), n(tier)], [b(game.canAfford(v, piece, tier))])
    cases.add('pay_for', [inv(v), n(piece), n(tier)], [b(paid !== null), inv(paid ?? v)])
  }

  // --- Estabilidad ---
  for (const w of works) {
    if (w.pieces.size === 0) continue
    const ids = [...w.pieces.keys()]
    const rebuilt = (without?: number): InstanceType<typeof game.Structures> => {
      const all = new game.Structures()
      for (const p of w.pieces.values()) if (p.id !== without) all.add(p)
      return all
    }
    for (const id of [...ids, 0, 9999]) {
      cases.add('Structures.of', [n(w.id), n(id)], [n(w.structures.of(id))])
      for (const piece of [K.Foundation, K.Wall, K.HalfWall, K.LargeBox]) cases.add('Structures.rests_on', [n(w.id), n(id), n(piece)], [b(w.structures.restsOn(id, piece))])
    }
    for (const id of ids) {
      const again = rebuilt(id)
      again.add(w.get(id))
      cases.add('Structures.add', [n(w.id), n(id)], [items(ids.map((other) => again.of(other)))])
    }
    const remove = (gone: number[]): void => {
      const s = rebuilt()
      const fallen = s.remove(gone)
      const left = new Set(ids.filter((id) => !gone.includes(id)))
      for (let next = fallen; next.length > 0; next = s.remove(next)) for (const id of next) left.delete(id)
      cases.add('Structures.remove', [n(w.id), items(gone)], [items([...fallen].sort((p, q) => p - q)), list([...left], (id) => `${n(id)} ${n(s.of(id))}`)])
    }
    for (const id of ids) remove([id])
    remove([])
    remove([9999])
    for (let i = 0; i < 12; i++) remove([...new Set([rand.pick(ids), rand.pick(ids), rand.pick(ids)])])
    for (let i = 0; i < 60; i++) {
      const target = rand.pick([...w.pieces.values()])
      const options = PIECES.flatMap((piece) => everySocket.flatMap((socket) => {
        const at = game.socketTransform(piece, target, socket)
        return at ? [{ piece, at }] : []
      }))
      if (options.length === 0) continue
      const { piece, at } = rand.pick(options)
      const where = cleanAt(i % 5 === 0 ? { ...at, x: at.x + rand.pick([0.04, 0.06, 0.3]) } : at)
      cases.add('Structures.at', [n(w.id), n(piece), transform(where)], [n(w.structures.at(piece, where))])
    }
    cases.add('Structures.at', [n(w.id), n(K.Foundation), transform({ x: 50, y: 0, z: 50, yaw: 0 })], ['100'])
    cases.add('Structures.at', [n(w.id), n(K.Wall), transform({ x: 50, y: 0, z: 50, yaw: 0 })], ['0'])
  }

  // --- ¿Se puede poner? ---
  const codes = new Map<ActionCode, number>()
  /** Lo justo para esa pieza: también es un caso que alcance sin que sobre. */
  const enough = (piece: PieceKind): Inventory => game.addAll(game.createInventory(4), [...(game.PIECES[piece] ? game.pieceCost(piece) ?? [] : [])]).inventory
  const place = (w: Work, req: PlacementRequest, builder?: Vec3, players: readonly Occupant[] = [], wallet = enough(req.piece)): Placement => {
    const feet = builder ?? req.pos
    const r = game.validatePlacement(req, w.context(feet, wallet, players))
    const code = r.ok ? ActionCode.Ok : r.code
    codes.set(code, (codes.get(code) ?? 0) + 1)
    cases.add('validate_placement', [
      n(req.piece), n(req.targetId), n(req.socket), vec(req.pos), f(req.yaw), vec(feet), inv(wallet), n(w.id),
      list(players, (p) => `${vec(p)} ${b(p.crouching)}`),
    ], [n(code), option(r.transform, (v) => transform(v, near))])
    return r
  }
  const free = (piece: PieceKind, x: number, z: number, yaw = 0, y = 0): PlacementRequest =>
    ({ piece, targetId: 0, socket: game.PIECES[piece].group === 'placeable' ? 255 : 0, pos: { x, y, z }, yaw })
  const onto = (piece: PieceKind, targetId: number, pos: Vec3, socket = 255, yaw = 0): PlacementRequest => ({ piece, targetId, socket, pos, yaw })
  const structure = PIECES.filter((piece) => game.PIECES[piece].group === 'structure')
  const furniture = PIECES.filter((piece) => game.PIECES[piece].group === 'placeable')

  for (const w of works) {
    const built = [...w.pieces.values()]
    // Encastres al azar de una casa: con gente cerca, sin plata, lejos.
    for (let i = 0; i < (built.length > 0 ? 43 : 0); i++) {
      const target = rand.pick(built)
      const options = structure.flatMap((piece) => everySocket.flatMap((socket) => (game.socketTransform(piece, target, socket) ? [{ piece, socket }] : [])))
      if (options.length === 0) continue
      const { piece, socket } = rand.pick(options)
      const at = cleanAt(game.socketTransform(piece, target, socket)!)
      const near = { x: at.x + rand.between(-1.5, 1.5), y: at.y + rand.pick([0, 0.3, -1]), z: at.z + rand.between(-1.5, 1.5) }
      const builder = i % 12 === 0 ? { ...near, x: near.x + 7 } : near
      const players = i % 4 === 0 ? [{ ...near, crouching: rand.chance(0.5) }, { ...near, x: near.x + 1, crouching: false }] : []
      place(w, { piece, targetId: target.id, socket, pos: near, yaw: 0 }, builder, players, i % 9 === 0 ? game.createInventory(4) : undefined)
    }
    // Objetos sobre cada pieza y en el suelo.
    for (let i = 0; i < 20; i++) {
      const piece = rand.pick(furniture)
      if (built.length === 0 || i % 3 === 0) {
        const pos = { x: rand.between(-7, 7), z: rand.between(-7, 7) }
        place(w, free(piece, pos.x, pos.z, rand.between(-9, 9)), { ...pos, y: w.terrain.ground.kind === 'plane' ? w.terrain.ground.a : 0 })
        continue
      }
      const target = rand.pick(built)
      const c = rand.pick(game.pieceColliders(target))
      const explosive = game.EXPLOSIVES[piece]
      const rawPos = c.kind === 'box' && explosive
        ? { x: c.x + Math.sin(c.yaw) * (c.hz + rand.pick([0, 0.01, 0.05])), y: c.y, z: c.z + Math.cos(c.yaw) * (c.hz + rand.pick([0, 0.01])) }
        : { x: c.x + rand.between(-0.6, 0.6), y: c.y + c.hy + rand.pick([0, 0.02, -0.02, 0.2, 0.31, -0.31]), z: c.z + rand.between(-0.6, 0.6) }
      const pos = { x: clean(rawPos.x), y: clean(rawPos.y), z: clean(rawPos.z) }
      place(w, onto(piece, target.id, pos, 255, rand.between(-4, 4)))
    }
    // Piezas sueltas en el terreno.
    for (let i = 0; i < 14; i++) {
      const [x, z] = [rand.between(-8, 8), rand.between(-8, 8)]
      const ground = w.context({ x: 0, y: 0, z: 0 }, [], []).world.ground(x, z) ?? 0
      const players = i % 5 === 0 ? [{ x: x + 0.4, y: ground, z, crouching: false }] : []
      place(w, free(rand.pick([K.Foundation, K.Foundation, K.FoundationTri]), x, z, rand.between(-9, 9), ground), { x, y: ground, z }, players)
    }
  }
  const [first] = works as [Work]
  const last = (i: number): Work => works[shifted.id + i]!
  const ids = (piece: PieceKind): number[] => [...odd.pieces.values()].filter((p) => p.piece === piece).map((p) => p.id)
  const origin = { x: 0, y: 0, z: 0 }
  for (const bad of [NaN, Infinity, -Infinity]) {
    place(first, { ...free(K.Foundation, 30, 30), pos: { x: bad, y: 0, z: 0 } }, origin)
    place(first, { ...free(K.Foundation, 30, 30), yaw: bad }, origin)
  }
  for (const piece of [0, 12, 31, 255] as unknown as PieceKind[]) {
    if (game.PIECES[piece]) throw new Error('esa pieza existe')
    place(first, { piece, targetId: 0, socket: 0, pos: origin, yaw: 0 })
  }
  // Las del mundo no se construyen; lo que no va suelto; encastres que no son.
  for (const piece of [K.Recycler, K.Wall, K.Floor, K.Door, K.Stairs]) place(first, free(piece, 20, 20))
  place(first, onto(K.Wall, 9999, origin, 0))
  place(first, onto(K.Wall, 1, origin, 77))
  place(first, onto(K.SmallBox, 1, { x: 0, y: 0.3, z: 0 }, 0))
  place(first, onto(K.SmallBox, 9999, origin))
  // Un piso no va sobre una media pared sola; sobre dos, sí.
  for (const id of ids(K.HalfWall)) for (const socket of [4, 5]) for (const piece of [K.Floor, K.FloorTri, K.Roof]) place(odd, onto(piece, id, odd.get(id).pos, socket))
  // El balcón: el primero que no aguanta es Unstable.
  for (const id of [...ids(K.Floor), ...ids(K.FloorTri)]) for (let socket = 0; socket < 4; socket++) for (const piece of [K.Floor, K.Wall]) place(odd, onto(piece, id, odd.get(id).pos, socket))
  for (const piece of [K.Door, K.HomemadeBomb, K.Recycler, K.ScrapCrate, K.Campfire]) {
    for (const id of ids(piece)) for (const thing of [K.Lantern, K.HomemadeBomb]) {
      const { pos, yaw } = odd.get(id)
      const top = game.PIECES[piece].hy * 2
      place(odd, onto(thing, id, { x: pos.x + 0.02, y: pos.y + top, z: pos.z }, 255, yaw))
      place(odd, onto(thing, id, { x: pos.x + 0.3, y: pos.y + top / 2, z: pos.z - 0.04 }, 255, yaw))
    }
  }
  // Una piedra baja estorba a lo que no lleva pilotes.
  for (const x of [0, 0.4, 1.2]) for (const piece of [K.LargeBox, K.Foundation, K.Lantern]) place(last(8), free(piece, x, 4), { x, y: 0, z: 4 })
  // Una torre de paredes: 90, 81… 25, 22. Un piso sobre la de 25 da justo 20, que alcanza; sobre la de 22, no.
  const tower = new Work(works.length, terrain())
  for (let i = 0, top = tower.put(K.Foundation, 0, 0, { x: 0, y: 0, z: 0, yaw: 0 }); i < 13; i++) top = tower.put(K.Wall, top, i === 0 ? 0 : 4)
  write(tower)
  for (const id of [12, 13, 14]) for (const piece of [K.Floor, K.Wall]) place(tower, onto(piece, id, tower.get(id).pos, 4))
  // Justo a 6 m y a un pelo más.
  for (const x of [6, 6.0001, 5.9999]) place(first, free(K.Foundation, 0, 30), { x, y: 0, z: 30 })
  // El desnivel en cada tope, a los dos lados del escalón.
  for (const i of [3, 4]) for (const x of [-1.6, -1.4, 0, 1.4, 1.6]) for (const piece of [K.Foundation, K.LargeBox, K.Lantern]) place(last(i), free(piece, x, 0), { x, y: 0, z: 0 })
  for (const x of [-2, -1.6, -1.4, 1.4, 1.6, 5]) for (const piece of [K.Foundation, K.SmallBox]) place(last(5), free(piece, x, 0), { x, y: 0, z: 0 })
  for (const x of [-7.1, -6.9, 2.4, 2.6, 6.9, 7.1, 0]) for (const piece of [K.Foundation, K.SmallBox]) place(last(6), free(piece, x, 0), { x, y: 0, z: 0 })
  for (const x of [0.2, 0.3, 0.4, 0, 3.7, 3.8, 5]) for (const z of [0, 2.4, 4]) place(last(8), free(K.Foundation, x, z), { x, y: 0, z })
  // Quien construye parado adentro: sobre el cimiento sube solo; en la pared estorba, según el alto.
  for (const y of [0, -0.1, -0.16, -0.5, 1]) for (const crouching of [false, true]) place(last(8), free(K.Foundation, 9, -9), { x: 9, y: 0, z: -9 }, [{ x: 9, y, z: -9, crouching }])
  for (const y of [0, 0.3, 2, 3.29, 3.3, 3.31, -1.4, -1.6, -0.8]) for (const dz of [0, 0.3, 0.43, 0.46]) {
    place(alone, onto(K.Wall, 1, origin, 0), origin, [{ x: 0, y, z: -1.5 + dz, crouching: false }])
    place(alone, onto(K.DoorFrame, 1, origin, 2), origin, [{ x: dz, y, z: 1.5, crouching: true }])
    place(last(8), free(K.LargeBox, 9, 9), { x: 9, y: 0, z: 9 }, [{ x: 9, y: y - 1, z: 9 + dz + 0.3, crouching: dz > 0.4 }])
  }
  // El orden de los motivos: con dos a la vez, gana el primero de la lista.
  place(last(5), free(K.Foundation, -1, 0), { x: 9, y: 0, z: 0 })
  place(last(4), free(K.Foundation, 0, 0), origin, [{ ...origin, crouching: false }], game.createInventory(4))
  place(last(8), free(K.Foundation, 2, 0), origin, [{ x: 2, y: 1, z: 0, crouching: false }], game.createInventory(4))
  place(first, free(K.Foundation, 40, 40), undefined, [{ x: 40, y: 0.1, z: 40, crouching: false }], game.createInventory(4))
  place(first, free(K.Foundation, 40, 40), undefined, [], game.createInventory(4))
  for (const code of [
    ActionCode.Ok, ActionCode.Invalid, ActionCode.NoSnap, ActionCode.TooFar, ActionCode.Water, ActionCode.Slope, ActionCode.Occupied, ActionCode.Obstructed,
    ActionCode.PlayerInWay, ActionCode.Unstable, ActionCode.NoResources,
  ]) if ((codes.get(code) ?? 0) < 4) throw new Error(`validate_placement: el código ${code} sale ${codes.get(code) ?? 0} veces`)
}

function claims(cases: Cases, rand: Rand): void {
  const states = [0, 0, 0]
  const check = (at: Vec3, who: number, cupboards: (Cupboard<number> & { id: number })[]): void => {
    const text = [vec(at), n(who), list(cupboards, (c) => `${n(c.id)} ${vec(c.pos)} ${items(c.authorized)}`)]
    const r = game.claimAt(at, who, cupboards)
    states[r.state]!++
    cases.add('claim_at', text, [n(r.state), n(r.cupboard?.id ?? 0)])
    cases.add('can_place_cupboard', text, [b(game.canPlaceCupboard(at, who, cupboards))])
  }
  for (let i = 0; i < 80; i++) {
    const at = { x: rand.between(-500, 500), y: rand.between(0, 50), z: rand.between(-500, 500) }
    const spread = rand.pick([14, 20, 35])
    check(at, rand.int(1, 4), Array.from({ length: rand.int(0, 5) }, (_, k) => ({
      id: 100 + k, pos: { x: at.x + rand.between(-spread, spread), y: at.y + rand.between(-6, 6), z: at.z + rand.between(-spread, spread) },
      authorized: [1, 2, 3, 4].filter(() => rand.chance(0.45)),
    })))
  }
  // Justo en 25 y en 50, y dos a la misma distancia: gana el primero.
  const at = { x: 0, y: 0, z: 0 }
  for (const x of [24.999, 25, 25.001, 49.999, 50, 50.001]) for (const authorized of [[7], [8], []]) {
    check(at, 7, [{ id: 1, pos: { x, y: 0, z: 0 }, authorized }])
    check(at, 7, [{ id: 1, pos: { x: 0, y: -x, z: 0 }, authorized }, { id: 2, pos: { x: 0, y: 0, z: x }, authorized: [7] }])
    check(at, 7, [{ id: 1, pos: { x: 3, y: 0, z: 0 }, authorized: [7] }, { id: 2, pos: { x: 0, y: 0, z: -x }, authorized }, { id: 3, pos: { x: -3, y: 0, z: 0 }, authorized: [7] }])
  }
  if (Math.min(...states) < 15) throw new Error(`claim_at: estados ${states.join(' ')}`)

  const stockItems: readonly ItemId[] = [I.Wood, I.Stone, I.Metal, I.Cloth, I.Scrap, I.Gunpowder]
  for (let i = 0; i < 80; i++) {
    const built = Array.from({ length: rand.pick([0, 1, 5, 30]) }, () => {
      const piece = rand.pick(PIECES)
      return { piece, tier: rand.pick(TIERS.filter((tier) => game.pieceMaxHp(piece, tier) > 0)) }
    })
    const perHour = game.upkeepPerHour(built)
    cases.add('upkeep_per_hour', [list(built, (v) => `${n(v.piece)} ${n(v.tier)}`)], [amounts(perHour)])
    let stock: Inventory = randomInventory(rand, 12, rand.pick([0, 0.3, 0.8]), stockItems).map((slot) => (slot.item !== I.None && rand.chance(0.4) ? { ...slot, count: rand.int(1, 3) } : slot))
    let owed: Amounts = rand.chance(0.5) ? {} : Object.fromEntries(stockItems.filter(() => rand.chance(0.6)).map((item) => [item, rand.pick([rand.next(), 0.9999995, 0.99])]))
    for (let hour = 0; hour < 2; hour++) {
      cases.add('upkeep_seconds', [inv(stock), amounts(perHour)], [f(game.upkeepSeconds(stock, perHour))])
      const before = [inv(stock), amounts(perHour), amounts(owed)]
      const r = game.payUpkeep(stock, perHour, owed)
      cases.add('pay_upkeep', before, [items(r.unpaid), inv(r.stock), amounts(r.owed)])
      stock = r.stock
      owed = r.owed
      const v = rand.pick(PIECES)
      const tier = rand.pick(TIERS)
      cases.add('is_kept', [n(v), n(tier), items(r.unpaid)], [b(game.isKept(v, tier, r.unpaid))])
    }
  }
  // 24 horas de 1/24 son una unidad justa.
  let owed: Amounts = {}
  let stock = game.addItem(game.createInventory(4), I.Wood, 3).inventory
  const perHour = { [I.Wood]: 1 / 24 }
  for (let hour = 0; hour < 26; hour++) {
    const before = [inv(stock), amounts(perHour), amounts(owed)]
    const r = game.payUpkeep(stock, perHour, owed)
    cases.add('pay_upkeep', before, [items(r.unpaid), inv(r.stock), amounts(r.owed)])
    stock = r.stock
    owed = r.owed
  }
}
