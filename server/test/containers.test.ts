import { describe, expect, test } from 'bun:test'
import { addItem, countItem, createContainer, createInventory, takeItem } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import {
  ANY_SLOT, ActionCode, EntityKind, FREE_SOCKET, ItemId, PieceKind, PieceState, Side, Tier, UseAction,
} from '@amon/shared/protocol'
import type { Bag } from '../src/game/entities.ts'
import type { SavedPiece } from '../src/store.ts'
import { Store } from '../src/store.ts'
import type { Client } from './harness.ts'
import { FLAT, Harness, SEED, SIZE, TICK } from './harness.ts'

const PARAMS = { seed: SEED, size: SIZE }
const bagsOf = (h: Harness): Bag[] => [...h.game.core.entities.values()].filter((e): e is Bag => e.kind === EntityKind.Bag)
const fill = (piece: PieceKind, ...items: [ItemId, number][]): Inventory =>
  items.reduce((all, [item, count]) => addItem(all, item, count).inventory, createContainer(piece)!)
/** Una pieza en el piso, puesta a mano. */
function spawn(h: Harness, piece: PieceKind, dx: number, dz: number, more: Partial<SavedPiece> = {}): SavedPiece {
  const [x, z] = [FLAT.x + dx, FLAT.z + dz]
  return h.game.core.addPiece({
    id: h.game.core.newId(), piece, tier: Tier.Wood, pos: { x, y: h.game.core.terrain.ground(x, z)!, z }, yaw: 0, hp: 100,
    owner: 0, state: 0, ...more,
  })
}
const move = (c: Client, fromSide: Side, from: number, toSide: Side, to: number, count: number): void =>
  c.say('Transfer', { fromSide, from, toSide, to, count })

describe('colocar y levantar', () => {
  test('con el objeto en la mano, cuesta ese objeto; con otra cosa en la mano, no', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    c.hold(ItemId.SmallBox)
    const box = c.put(PieceKind.SmallBox)
    expect(countItem(c.player.inventory, ItemId.SmallBox)).toBe(0)
    expect(box).toMatchObject({ owner: c.player.id, hp: 150, tier: Tier.Wood })
    expect(box.items!.length).toBe(12)
    const { x, y, z } = c.player.state
    const tries: [ItemId, PieceKind, number][] = [
      [ItemId.Rock, PieceKind.SmallBox, FREE_SOCKET], [ItemId.SmallBox, PieceKind.LargeBox, FREE_SOCKET],
      [ItemId.SmallBox, PieceKind.Recycler, FREE_SOCKET], [ItemId.SmallBox, PieceKind.Foundation, FREE_SOCKET],
      [ItemId.HomemadeBomb, PieceKind.HomemadeBomb, FREE_SOCKET], [ItemId.SmallBox, PieceKind.SmallBox, 0],
    ]
    const codes = tries.map(([item, piece, socket]) => {
      c.hold(item)
      c.say('Build', { piece, targetId: 0, socket, pos: { x: x + 2, y, z }, yaw: 0 })
      h.run(TICK)
      return c.codes().at(-1)
    })
    expect(codes).toEqual([...Array(5).fill(ActionCode.Invalid), ActionCode.NoSnap])
    expect(h.built.length).toBe(1)
  })

  test('levantar: solo quien la puso, vacía y a mano', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    const b = h.join('Beto', 2, 1, 0)
    a.hold(ItemId.SmallBox)
    const box = a.put(PieceKind.SmallBox)
    h.game.core.setItems(box, fill(PieceKind.SmallBox, [ItemId.Wood, 5]))
    expect(b.use(box, UseAction.PickUp)).toBe(ActionCode.NotAuthorized)
    expect(a.use(box, UseAction.PickUp)).toBe(ActionCode.NotEmpty)
    h.game.core.setItems(box, createContainer(PieceKind.SmallBox)!)
    a.place(FLAT.x, FLAT.z + 3)
    expect(a.use(box, UseAction.PickUp)).toBe(ActionCode.TooFar)
    a.place(FLAT.x, FLAT.z)
    const { inventory } = a.player
    a.player.inventory = createInventory().map(() => ({ item: ItemId.Rock, count: 1, extra: 0 }))
    expect(a.use(box, UseAction.PickUp)).toBe(ActionCode.NoSpace)
    a.player.inventory = inventory
    expect(a.use(box, UseAction.PickUp)).toBe(ActionCode.Ok)
    expect(h.built).toEqual([])
    expect(countItem(a.player.inventory, ItemId.SmallBox)).toBe(1)
    expect(a.use(box, UseAction.PickUp)).toBe(ActionCode.Invalid)
  })

  test('ocho bolsas de dormir por persona; Beds llega al cambiar', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    for (let i = 0; i < 8; i++) spawn(h, PieceKind.SleepingBag, 3 + i, 4, { owner: c.player.id })
    h.run(TICK)
    expect(c.last('Beds').beds.length).toBe(8)
    c.hold(ItemId.SleepingBag)
    expect(() => c.put(PieceKind.SleepingBag)).toThrow(`${ActionCode.NoSpace}`)
    h.game.core.removePiece(h.built[0].id)
    h.run(TICK)
    expect(c.last('Beds').beds.length).toBe(7)
  })

  test('lo que cae o se rompe con cosas adentro deja una bolsa en el piso, con todo', () => {
    const h = new Harness()
    const { core } = h.game
    const c = h.join('Ana', 1, 0, 6)
    const base = spawn(h, PieceKind.Foundation, 0, 0)
    const top = base.pos.y + 0.3
    const at = { x: FLAT.x, y: top, z: FLAT.z }
    const low = spawn(h, PieceKind.LargeBox, 0, 0, { pos: at, items: fill(PieceKind.LargeBox, [ItemId.Wood, 1500]) })
    spawn(h, PieceKind.SmallBox, 0, 0, { pos: { ...at, y: top + 0.8 }, items: fill(PieceKind.SmallBox, [ItemId.Scrap, 7]) })
    c.use(low, UseAction.Open)
    core.removePiece(base.id)
    expect(h.built).toEqual([])
    const bags = bagsOf(h)
    expect(bags.map((bag) => [ItemId.Wood, ItemId.Scrap].map((item) => countItem(bag.inventory, item)))).toEqual([[1500, 0], [0, 7]])
    for (const bag of bags) expect(bag.y).toBeCloseTo(core.terrain.ground(bag.x, bag.z)!, 3)
  })

  test('lo del mundo no se rompe a golpes', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const crate = spawn(h, PieceKind.ScrapCrate, 0, -1.5, { hp: 1000 })
    c.select(1)
    for (let i = 0; i < 5; i++) {
      c.say('Swing', { yaw: 0, pitch: -0.7, time: Math.floor(h.game.core.time) })
      h.run(1000)
    }
    expect(c.all('ImpactFx').length).toBe(5)
    expect(crate.hp).toBe(1000)
  })
})

describe('contenedores', () => {
  test('dos la tienen abierta y ven cada cambio; el que está lejos no abre ni recibe nada', () => {
    const h = new Harness()
    const box = spawn(h, PieceKind.SmallBox, 0, -2, { items: fill(PieceKind.SmallBox, [ItemId.Wood, 100]) })
    const a = h.join('Ana', 1)
    const b = h.join('Beto', 2, 1, 0)
    const far = h.join('Lejos', 3, 0, 5)
    expect([a, b, far].map((c) => c.use(box, UseAction.Open))).toEqual([ActionCode.Ok, ActionCode.Ok, ActionCode.TooFar])
    expect(a.last('Container')).toMatchObject({ pieceId: box.id, piece: PieceKind.SmallBox, on: false })
    move(a, Side.Container, 0, Side.Own, ANY_SLOT, 40)
    h.run(TICK)
    for (const c of [a, b]) expect(c.last('Container').slots[0]).toEqual({ item: ItemId.Wood, count: 60, extra: 0 })
    expect(countItem(a.player.inventory, ItemId.Wood)).toBe(1040)
    const seen = a.all('Container').length
    h.run(1000)
    expect(a.all('Container').length).toBe(seen)
    move(far, Side.Container, 0, Side.Own, ANY_SLOT, 1)
    h.run(TICK)
    expect(far.codes().at(-1)).toBe(ActionCode.Invalid)
    expect(far.all('Container')).toEqual([])
  })

  test('con una pared en el medio no abre', () => {
    const h = new Harness()
    const box = spawn(h, PieceKind.SmallBox, 0, -2)
    spawn(h, PieceKind.Wall, 0, -1)
    const c = h.join('Ana', 1)
    expect(c.use(box, UseAction.Open)).toBe(ActionCode.Obstructed)
    expect(c.player.open).toBeNull()
  })

  test('se cierra al alejarse, al romperse, al morir, al cerrarla y al desconectarse', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const enemy = h.join('Beto', 2, 6, 0)
    let box = spawn(h, PieceKind.SmallBox, 0, -2)
    const reopen = (): void => {
      h.run(400)
      expect(c.use(box, UseAction.Open)).toBe(ActionCode.Ok)
      c.clear()
    }
    const closed = (): void => {
      h.run(TICK * 2)
      expect(c.all('ContainerClosed').length).toBe(1)
      expect(c.player.open).toBeNull()
    }
    reopen()
    c.place(FLAT.x, FLAT.z + 1.2)
    h.run(TICK)
    expect(c.all('ContainerClosed').length).toBe(0)
    c.place(FLAT.x, FLAT.z + 2)
    closed()
    c.place(FLAT.x, FLAT.z)
    reopen()
    c.say('CloseContainer', {})
    closed()
    c.say('CloseContainer', {})
    h.run(TICK)
    expect(c.codes()).toEqual([ActionCode.Ok, ActionCode.Invalid])
    reopen()
    h.game.core.removePiece(box.id)
    closed()
    box = spawn(h, PieceKind.SmallBox, 0, -2)
    reopen()
    c.player.hp = 1
    enemy.select(4)
    enemy.fireAt(c.player.state.x, c.player.state.y + 1.1, c.player.state.z)
    h.run(300)
    closed()
    expect(c.use(box, UseAction.Open)).toBe(ActionCode.Dead)
    const { player } = c
    player.dead = false
    reopen()
    h.game.disconnect(c.session)
    expect(player.open).toBeNull()
  })

  test('dos sacan lo mismo en el mismo paso: uno solo se lo lleva', () => {
    const h = new Harness()
    const box = spawn(h, PieceKind.SmallBox, 0, -2, { items: fill(PieceKind.SmallBox, [ItemId.Scrap, 50]) })
    const both = [h.join('Ana', 1), h.join('Beto', 2, 1, 0)]
    for (const c of both) c.use(box, UseAction.Open)
    for (const c of both) move(c, Side.Container, 0, Side.Own, 29, 50)
    h.run(TICK)
    expect(both.map((c) => c.codes().at(-1))).toEqual([ActionCode.Ok, ActionCode.Invalid])
    expect(both.map((c) => countItem(c.player.inventory, ItemId.Scrap))).toEqual([550, 500])
  })

  test('miles de operaciones al azar de dos jugadores: la cuenta de cada objeto no cambia nunca', () => {
    const h = new Harness()
    const both = [h.join('Ana', 1), h.join('Beto', 2, 1, 0)]
    const boxes = [
      spawn(h, PieceKind.SmallBox, 0, -2, { items: fill(PieceKind.SmallBox, [ItemId.Scrap, 50], [ItemId.Arrow, 90]) }),
      spawn(h, PieceKind.Recycler, 2, -2.2, { items: fill(PieceKind.Recycler, [ItemId.Hammer, 1], [ItemId.Metal, 30]) }),
    ]
    let state = 1234
    const next = (n: number): number => (state = (Math.imul(state, 1103515245) + 12345) >>> 0) % 65536 % n
    const totals = (): string => {
      const count = new Map<string, number>()
      const all = [...both.map((c) => c.player.inventory), ...boxes.map((b) => b.items!), ...bagsOf(h).map((b) => b.inventory)]
      for (const { item, count: n, extra } of all.flat()) {
        count.set(`${item}`, (count.get(`${item}`) ?? 0) + n)
        if (extra > 0) count.set(`cargadas ${item}`, (count.get(`cargadas ${item}`) ?? 0) + extra)
      }
      count.delete('0')
      return JSON.stringify([...count].sort())
    }
    const start = totals()
    let sent = 0
    let done = 0
    // A 20 por segundo entre los dos, sin pasarse del ritmo de `Transfer`.
    h.run(200_000, (tick) => {
      if (tick % 60 === 0) for (const c of both) c.say('Use', { pieceId: boxes[next(2)].id, action: UseAction.Open, code: '' })
      for (const c of both) {
        if (next(3) === 0) continue
        sent++
        if (next(12) === 0) c.say('DropItem', { slot: next(30), count: next(20) })
        else if (next(12) === 0) {
          const [bag] = bagsOf(h)
          if (bag) c.say('Interact', { entityId: bag.id })
        } else move(c, next(2) as Side, next(48), next(2) as Side, next(5) === 0 ? ANY_SLOT : next(30), next(3) === 0 ? 1 : next(120))
      }
      if (tick % 10 !== 0) return
      expect(totals()).toBe(start)
      for (const c of both) {
        done += c.codes().filter((code) => code === ActionCode.Ok).length
        c.clear()
      }
    })
    expect(totals()).toBe(start)
    expect(sent).toBeGreaterThan(5000)
    expect(done).toBeGreaterThan(500)
    expect(both.every((c) => !c.closed)).toBe(true)
  })

  test('casillas y cantidades fuera de rango, sin nada abierto o muerto: no cambia nada', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const box = spawn(h, PieceKind.SmallBox, 0, -2, { items: fill(PieceKind.SmallBox, [ItemId.Wood, 10]) })
    const { items } = box
    const { inventory } = c.player
    move(c, Side.Own, 8, Side.Own, 20, 1)
    c.use(box, UseAction.Open)
    c.clear()
    move(c, Side.Container, 0, Side.Own, 0, 60_000)
    move(c, Side.Container, 12, Side.Own, 29, 1)
    move(c, Side.Container, 0, Side.Own, 47, 1)
    move(c, Side.Own, 47, Side.Container, 1, 1)
    move(c, Side.Own, 8, Side.Container, 12, 1)
    move(c, Side.Own, 8, Side.Container, 1, 0)
    c.say('Use', { pieceId: 0xffffffff, action: UseAction.Open, code: '' })
    c.say('Use', { pieceId: box.id, action: UseAction.Toggle, code: '' })
    h.run(TICK)
    expect(c.codes()).toEqual(Array(8).fill(ActionCode.Invalid))
    c.player.dead = true
    move(c, Side.Container, 0, Side.Own, 29, 1)
    h.run(TICK)
    expect(c.codes().at(-1)).toBe(ActionCode.Dead)
    expect(box.items).toBe(items)
    expect(c.player.inventory).toBe(inventory)
  })
})

describe('encender', () => {
  test('la puerta sin cerradura la abre cualquiera, deja pasar y se guarda abierta', () => {
    const store = new Store(null, PARAMS)
    const h = new Harness({}, store)
    const a = h.join('Ana', 1, 0, 1.5)
    const b = h.join('Beto', 2, 1, 1.5)
    const door = spawn(h, PieceKind.Door, -0.55, 0, { owner: a.player.id })
    h.game.core.dirtyPieces.change(door.id)
    h.run(TICK * 10)
    const past = (): boolean => {
      a.place(FLAT.x, FLAT.z + 1.5)
      h.run(1000, () => a.input(1, 0))
      return a.player.state.z < FLAT.z - 0.5
    }
    expect(past()).toBe(false)
    a.place(FLAT.x, FLAT.z + 1.5)
    expect(b.use(door, UseAction.Toggle)).toBe(ActionCode.Ok)
    expect(a.last('BuildUpdate')).toMatchObject({ id: door.id, state: PieceState.Open })
    expect(past()).toBe(true)
    h.game.save()
    expect(new Harness({}, store).built.map((p) => p.state)).toEqual([PieceState.Open])
    store.close()
  })

  test('el horno funde una vez cada 2 s y se apaga solo al quedarse sin madera', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const oven = spawn(h, PieceKind.Furnace, 0, -2, { items: fill(PieceKind.Furnace, [ItemId.MetalOre, 50]) })
    expect(c.use(oven, UseAction.Toggle)).toBe(ActionCode.NoResources)
    h.game.core.setItems(oven, addItem(oven.items!, ItemId.Wood, 10).inventory)
    c.use(oven, UseAction.Open)
    expect(c.use(oven, UseAction.Toggle)).toBe(ActionCode.Ok)
    expect(c.last('Container').on).toBe(true)
    h.run(1900)
    expect(countItem(oven.items!, ItemId.Metal)).toBe(0)
    h.run(200)
    expect(countItem(oven.items!, ItemId.Metal)).toBe(1)
    h.run(30_000)
    expect([ItemId.Wood, ItemId.MetalOre, ItemId.Metal, ItemId.Charcoal].map((item) => countItem(oven.items!, item))).toEqual([0, 40, 10, 7])
    expect(oven.state).toBe(0)
    expect(c.last('Container').on).toBe(false)
    expect(c.last('BuildUpdate').state).toBe(0)
    expect(h.game.core.lit.size).toBe(0)
  })

  test('prender y apagar rápido no adelanta nada', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const oven = spawn(h, PieceKind.Furnace, 0, -2, { items: fill(PieceKind.Furnace, [ItemId.MetalOre, 50], [ItemId.Wood, 50]) })
    for (let i = 0; i < 20; i++) {
      c.use(oven, UseAction.Toggle)
      h.run(1500)
    }
    expect(countItem(oven.items!, ItemId.Metal)).toBe(0)
  })

  test('un reinicio no regala ni quita un ciclo', () => {
    const smelted = (cuts: readonly number[]): number[] => {
      const store = new Store(null, PARAMS)
      let h = new Harness({}, store)
      const c = h.join('Ana', 1)
      const oven = spawn(h, PieceKind.Furnace, 0, -2, { items: fill(PieceKind.Furnace, [ItemId.MetalOre, 50], [ItemId.Wood, 50]) })
      c.use(oven, UseAction.Toggle)
      for (const ms of cuts) {
        h.run(ms)
        h.game.save()
        h = new Harness({}, store)
      }
      const { items, state } = h.built[0]
      store.close()
      return [countItem(items!, ItemId.Metal), countItem(items!, ItemId.Charcoal), state]
    }
    expect(smelted([21_000])).toEqual([10, 7, PieceState.On])
    expect(smelted(Array(30).fill(700))).toEqual(smelted([21_000]))
  })

  test('reciclador: cada 5 s una entrada, y a la salida no se le pone nada', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const machine = spawn(h, PieceKind.Recycler, 0, -2, { hp: 1000 })
    c.hold(ItemId.Smg)
    c.use(machine, UseAction.Open)
    move(c, Side.Own, 5, Side.Container, 6, 1)
    move(c, Side.Own, 5, Side.Container, 0, 1)
    h.run(TICK)
    expect(c.codes().slice(-2)).toEqual([ActionCode.Invalid, ActionCode.Ok])
    expect(c.use(machine, UseAction.Toggle)).toBe(ActionCode.Ok)
    h.run(4800)
    expect(countItem(machine.items!, ItemId.Metal)).toBe(0)
    h.run(400)
    expect(machine.items!.slice(6, 8)).toEqual([{ item: ItemId.Metal, count: 150, extra: 0 }, { item: ItemId.Scrap, count: 60, extra: 0 }])
    h.run(2000)
    expect(machine.state).toBe(0)
  })

  test('el farol prende sin nada y no cuesta pasos', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const lantern = spawn(h, PieceKind.Lantern, 0, -2)
    expect(c.use(lantern, UseAction.Toggle)).toBe(ActionCode.Ok)
    expect(lantern.state).toBe(PieceState.On)
    expect(h.game.core.lit.size).toBe(0)
    expect(c.use(lantern, UseAction.Toggle)).toBe(ActionCode.Ok)
    expect(lantern.state).toBe(0)
  })
})

test('juntar → fabricar → colocar una caja → guardar → reiniciar: sigue todo', () => {
  const store = new Store(null, PARAMS)
  const h = new Harness({}, store)
  const c = h.join('Ana', 1)
  const trees: { x: number; z: number; id: number; radius: number }[] = []
  const { terrain } = h.game.core
  terrain.forEachCollider(FLAT.x - 180, FLAT.z - 180, FLAT.x + 180, FLAT.z + 180, (o) => {
    const prop = o.kind === 'cylinder' ? terrain.prop(o.id) : null
    if (o.kind === 'cylinder' && prop && prop.kind <= 2) trees.push({ x: o.x, z: o.z, id: o.id, radius: o.radius })
  })
  c.player.inventory = takeItem(c.player.inventory, ItemId.Wood, 1000)!
  c.select(1)
  for (const tree of trees) {
    if (countItem(c.player.inventory, ItemId.Wood) >= 120) break
    c.place(tree.x, tree.z + tree.radius + 0.8)
    for (let i = 0; i < 8; i++) {
      c.say('Swing', { yaw: 0, pitch: 0, time: Math.floor(h.game.core.time) })
      h.run(1100)
    }
  }
  c.place(FLAT.x, FLAT.z)
  c.say('Craft', { item: ItemId.SmallBox, count: 1 })
  h.run(5100)
  const slot = c.player.inventory.findIndex((s) => s.item === ItemId.SmallBox)
  c.say('MoveItem', { from: slot, to: 0, count: 1 })
  h.run(TICK)
  c.select(0)
  const box = c.put(PieceKind.SmallBox)
  c.use(box, UseAction.Open)
  move(c, Side.Own, 4, Side.Container, 3, 1)
  h.run(TICK)
  const inventory = c.player.inventory
  h.game.shutdown()

  const again = new Harness({}, store)
  const back = again.hello('Ana', 1)
  expect(again.built).toEqual([box])
  expect(again.built[0].items![3]).toEqual({ item: ItemId.Pistol9mm, count: 1, extra: 12 })
  expect(back.player.inventory).toEqual(inventory)
  back.place(FLAT.x, FLAT.z)
  again.run(TICK)
  expect(back.use(box, UseAction.Open)).toBe(ActionCode.Ok)
  expect(back.last('Container').slots[3].item).toBe(ItemId.Pistol9mm)
  store.close()
})
