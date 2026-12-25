import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { CONTAINER_SLOTS, addAll, createContainer, createInventory } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import { ANY_SLOT, ActionCode, ItemId, PieceKind, PieceState, Side, Tier, UseAction } from '@amon/shared/protocol'
import type { BuildPiece } from '@amon/shared/protocol'
import { ALL_RECIPES, RECIPE_GROUPS, craftCode, groupOf, jobLeftMs, learnCode, materialsFor, maxCraft, nearbyWorkbench, plain } from '../src/game/crafting.ts'
import { USE_OF, lookedPiece, targetOf } from '../src/game/look.ts'
import { previewObject } from '../src/game/placement.ts'
import { dropProblem } from '../src/game/stash.ts'
import { ClientWorld } from '../src/game/world.ts'
import type { WorldView } from '../src/game/world.ts'
import { TEXTOS } from '../src/textos.ts'
import { ICONS } from '../src/ui/icons.tsx'

const bag = (...items: [ItemId, number][]): Inventory => addAll(createInventory(), items.map(([item, count]) => ({ item, count }))).inventory
const flat: WorldView = { ground: () => 0, propsNear: () => {}, world: null }
const at = (id: number, piece: PieceKind, x: number, z: number, state = 0): BuildPiece =>
  ({ id, piece, tier: Tier.Wood, pos: { x, y: 0, z }, yaw: 0, hp: 100, owner: 1, state })
function worldWith(...pieces: BuildPiece[]): ClientWorld {
  const world = new ClientWorld(() => flat)
  for (const piece of pieces) world.addPiece(piece)
  return world
}

test('todo objeto tiene su ícono y su nombre', () => {
  const items = Object.values(ItemId).filter((item) => item !== ItemId.None)
  expect(items).toHaveLength(47)
  for (const item of items) {
    expect(ICONS[item]).toBeDefined()
    expect(existsSync(join(import.meta.dir, `../../assets/${ICONS[item]}`))).toBe(true)
    expect(TEXTOS.items[item].length).toBeGreaterThan(1)
  }
  expect(new Set(Object.values(ICONS)).size).toBe(47)
})

describe('fabricar', () => {
  const context = { queue: [], learned: [], workbench: 0 as const }

  test('cuántos puedo: manda el material que menos alcanza, con el tope de un pedido', () => {
    expect(maxCraft(bag([ItemId.Wood, 350], [ItemId.Stone, 120]), ItemId.StoneHatchet)).toBe(2)
    expect(maxCraft(bag([ItemId.Wood, 350]), ItemId.StoneHatchet)).toBe(0)
    expect(maxCraft(bag([ItemId.Cloth, 1000]), ItemId.Bandage)).toBe(20)
    expect(maxCraft(bag([ItemId.Cloth, 1000]), ItemId.Metal)).toBe(0)
  })

  test('por qué no: sin aprender, sin mesa, cola llena y materiales, en ese orden', () => {
    const inventory = bag([ItemId.Metal, 200], [ItemId.Scrap, 25])
    expect(craftCode({ ...context, inventory }, ItemId.CodeLock, 1)).toBe(ActionCode.NotLearned)
    expect(craftCode({ ...context, inventory, learned: [ItemId.CodeLock] }, ItemId.CodeLock, 1)).toBe(ActionCode.NeedsWorkbench)
    expect(craftCode({ ...context, inventory, learned: [ItemId.CodeLock], workbench: 1 }, ItemId.CodeLock, 3)).toBe(ActionCode.Ok)
    expect(craftCode({ ...context, inventory, learned: [ItemId.CodeLock], workbench: 1 }, ItemId.CodeLock, 4)).toBe(ActionCode.NoResources)
    const queue = Array.from({ length: 8 }, () => ({ item: ItemId.Lantern, count: 1, leftMs: 1, totalMs: 1 }))
    expect(craftCode({ ...context, inventory, queue, workbench: 1 }, ItemId.Lantern, 1)).toBe(ActionCode.QueueFull)
    expect(materialsFor(inventory, ItemId.CodeLock, 4)).toEqual([{ item: ItemId.Metal, need: 240, have: 200, missing: 40 }])
  })

  test('aprender pide la mesa y la chatarra', () => {
    expect(learnCode({ ...context, inventory: bag([ItemId.Scrap, 25]) }, ItemId.CodeLock)).toBe(ActionCode.NeedsWorkbench)
    expect(learnCode({ ...context, inventory: bag([ItemId.Scrap, 5]), workbench: 1 }, ItemId.CodeLock)).toBe(ActionCode.NoResources)
    expect(learnCode({ ...context, inventory: bag([ItemId.Scrap, 25]), workbench: 1 }, ItemId.CodeLock)).toBe(ActionCode.Ok)
  })

  test('el tiempo de la cola cuenta todas las unidades y solo corre el primero', () => {
    const queue = [{ item: ItemId.Arrow, count: 3, leftMs: 1000, totalMs: 3000 }, { item: ItemId.Bow, count: 1, leftMs: 15_000, totalMs: 15_000 }]
    expect([0, 1, 2].map((i) => jobLeftMs(queue, i, 500, 1000))).toEqual([6500, 15_000, 0])
    expect(jobLeftMs(queue, 0, 500, 60_000)).toBe(0)
  })

  test('toda receta cae en una categoría y se encuentra sin acentos', () => {
    for (const { item } of ALL_RECIPES) expect(RECIPE_GROUPS).toContain(groupOf(item))
    expect(groupOf(ItemId.ExplosiveCharge)).toBe('weapons')
    expect(groupOf(ItemId.Workbench1)).toBe('base')
    expect(plain(' Munición ')).toBe('municion')
  })
})

test('mesa cercana: la mejor al alcance y sin una pared en el medio', () => {
  const feet = { x: 0, y: 0, z: 0 }
  expect(nearbyWorkbench(worldWith(), feet, 1.65)).toBe(0)
  expect(nearbyWorkbench(worldWith(at(1, PieceKind.Workbench1, 2, 0), at(2, PieceKind.Workbench2, 0, -3)), feet, 1.65)).toBe(2)
  expect(nearbyWorkbench(worldWith(at(1, PieceKind.Workbench1, 2, 0), at(2, PieceKind.Workbench2, 0, -4.6)), feet, 1.65)).toBe(1)
  // Cuenta hasta el borde de la mesa, no hasta su centro.
  expect(nearbyWorkbench(worldWith(at(2, PieceKind.Workbench2, 0, -4.3)), feet, 1.65)).toBe(2)
  expect(nearbyWorkbench(worldWith(at(2, PieceKind.Workbench2, 0, -3), at(3, PieceKind.Wall, 0, -1.5)), feet, 1.65)).toBe(0)
})

describe('arrastrar entre los dos lados', () => {
  const own = bag([ItemId.Wood, 100], [ItemId.Rock, 1])
  const filled = (piece: PieceKind, item: ItemId, index: number) => {
    const slots = createContainer(piece)!.slice()
    slots[index] = { item, count: 10, extra: 0 }
    return { piece, slots }
  }
  const put = (to: number, from = 0, count = 100) => ({ fromSide: Side.Own, from, toSide: Side.Container, to, count })
  const take = (from: number, to: number, count = 10) => ({ fromSide: Side.Container, from, toSide: Side.Own, to, count })

  test('una caja recibe, parte y rechaza dejar la mitad sobre otra cosa', () => {
    const box = filled(PieceKind.SmallBox, ItemId.Stone, 3)
    expect(dropProblem(own, box, put(0))).toBeNull()
    expect(dropProblem(own, box, put(0, 0, 50))).toBeNull()
    expect(dropProblem(own, box, put(ANY_SLOT))).toBeNull()
    expect(dropProblem(own, box, put(3, 0, 50))).toBe('taken')
    expect(dropProblem(own, box, put(3))).toBeNull()
    expect(dropProblem(own, box, put(0, 5))).toBe('taken')
  })

  test('a la caja de chatarra y a la salida del reciclador no se les pone nada, ni intercambiando', () => {
    const crate = filled(PieceKind.ScrapCrate, ItemId.Scrap, 0)
    for (const to of [0, 3, ANY_SLOT]) expect(dropProblem(own, crate, put(to))).toBe('outOnly')
    expect(dropProblem(own, crate, take(0, 1))).toBe('outOnly')
    expect(dropProblem(own, crate, take(0, 5))).toBeNull()
    expect(dropProblem(own, crate, take(0, ANY_SLOT))).toBeNull()
    const recycler = filled(PieceKind.Recycler, ItemId.Metal, 6)
    expect(CONTAINER_SLOTS[PieceKind.Recycler]).toBe(12)
    expect(dropProblem(own, recycler, put(5, 1, 1))).toBeNull()
    expect(dropProblem(own, recycler, put(7, 1, 1))).toBe('outOnly')
    expect(dropProblem(own, recycler, take(6, 5))).toBeNull()
  })

  test('sin nada abierto solo se mueve lo propio, y soltar donde estaba no es un error', () => {
    expect(dropProblem(own, null, { fromSide: Side.Own, from: 0, toSide: Side.Own, to: 0, count: 100 })).toBeNull()
    expect(dropProblem(own, null, { fromSide: Side.Own, from: 0, toSide: Side.Own, to: 9, count: 50 })).toBeNull()
    expect(dropProblem(own, null, { fromSide: Side.Own, from: 0, toSide: Side.Own, to: 1, count: 50 })).toBe('taken')
  })
})

describe('E según lo que se mira', () => {
  const eye = { x: 0, y: 1.65, z: 0, yaw: 0, pitch: -0.75 }

  test('la pieza que toca la mirada, no la más cercana ni la que está detrás de una pared', () => {
    const box = at(1, PieceKind.SmallBox, 0, -1.7)
    const beside = at(2, PieceKind.SmallBox, 1, 0.4)
    expect(lookedPiece(worldWith(box, beside), eye)?.id).toBe(1)
    expect(lookedPiece(worldWith(beside), eye)).toBeNull()
    expect(lookedPiece(worldWith(box, at(3, PieceKind.Wall, 0, -0.8)), eye)?.id).toBe(3)
    expect(lookedPiece(worldWith(at(1, PieceKind.LargeBox, 0, -5)), { ...eye, pitch: -0.25 })).toBeNull()
  })

  test('qué ofrece cada una', () => {
    const label = (piece: PieceKind, state = 0, held: ItemId = ItemId.Rock) => targetOf(at(1, piece, 0, 0, state), held)
    expect(label(PieceKind.Door)).toMatchObject({ tap: 'openDoor', pickUp: false })
    expect(label(PieceKind.Door, PieceState.Open)?.tap).toBe('closeDoor')
    expect(label(PieceKind.Lantern)).toMatchObject({ tap: 'turnOn', pickUp: true })
    expect(label(PieceKind.Lantern, PieceState.On)?.tap).toBe('turnOff')
    expect(label(PieceKind.Recycler)).toMatchObject({ tap: 'open', pickUp: false })
    expect(label(PieceKind.Workbench1)).toMatchObject({ tap: 'craft', pickUp: true })
    expect(label(PieceKind.SleepingBag)).toMatchObject({ tap: null, pickUp: true })
    for (const piece of [PieceKind.Wall, PieceKind.HomemadeBomb]) expect(label(piece)).toBeNull()
    expect(label(PieceKind.Door, 0, ItemId.CodeLock)?.tap).toBe('addLock')
    expect(label(PieceKind.Door, PieceState.HasLock, ItemId.CodeLock)?.tap).toBe('openDoor')
    for (const piece of Object.keys(CONTAINER_SLOTS)) expect(label(Number(piece) as PieceKind)?.tap).toBe('open')
    expect(USE_OF.open).toBe(UseAction.Open)
  })
})

describe('colocar un objeto', () => {
  const preview = (world: ClientWorld, piece: PieceKind, item: ItemId, pitch: number, turn = 0) => {
    const feet = { x: 0, y: 0, z: 0 }
    return previewObject(piece, { x: 0, y: 1.65, z: 0, yaw: 0, pitch }, turn, {
      world, builder: feet, inventory: bag([item, 1]), piece: (id) => world.piece(id), structures: world.structures,
      forEachPiece: (x, z, reach, cb) => { world.forEachPiece(x, z, reach, cb) }, forEachPlayer: (cb) => { cb({ ...feet, crouching: false }) },
    })
  }

  test('en el piso va suelta y con G gira; encima de otra se apoya; sin tenerla no se puede', () => {
    const world = worldWith()
    const box = preview(world, PieceKind.SmallBox, ItemId.SmallBox, -0.6)
    expect(box.request).toMatchObject({ targetId: 0, socket: 255 })
    expect(box.result.ok).toBe(true)
    expect(preview(world, PieceKind.SmallBox, ItemId.SmallBox, -0.6, Math.PI / 4).result.transform!.yaw).toBeCloseTo(Math.PI / 4)
    expect(preview(world, PieceKind.SmallBox, ItemId.Rock, -0.6).result).toMatchObject({ ok: false, code: ActionCode.NoResources })
    const on = preview(worldWith({ ...at(4, PieceKind.Foundation, 0, -3), pos: { x: 0, y: 0, z: -3 } }), PieceKind.SmallBox, ItemId.SmallBox, -0.45)
    expect(on).toMatchObject({ request: { targetId: 4 }, result: { ok: true } })
    expect(on.result.transform!.y).toBeCloseTo(0.3)
  })

  test('mirando una pared, la caja va al pie y la bomba pegada', () => {
    const world = worldWith(at(5, PieceKind.Wall, 0, -3))
    const box = preview(world, PieceKind.SmallBox, ItemId.SmallBox, 0)
    expect(box).toMatchObject({ request: { targetId: 0 }, result: { ok: true } })
    expect(box.result.transform!.z).toBeGreaterThan(-3)
    const bomb = preview(world, PieceKind.HomemadeBomb, ItemId.HomemadeBomb, 0)
    expect(bomb).toMatchObject({ request: { targetId: 5 }, result: { ok: true } })
    expect(bomb.result.transform!.y).toBeCloseTo(1.65)
  })
})
