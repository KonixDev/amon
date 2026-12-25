import { describe, expect, test } from 'bun:test'
import { countItem, createInventory } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import { ActionCode, EntityKind, ItemId, PieceKind, Tier } from '@amon/shared/protocol'
import type { Bag } from '../src/game/entities.ts'
import { Store } from '../src/store.ts'
import type { Client } from './harness.ts'
import { FLAT, Harness, SEED, SIZE, TICK } from './harness.ts'

const bagsOf = (h: Harness): Bag[] => [...h.game.core.entities.values()].filter((e): e is Bag => e.kind === EntityKind.Bag)
const has = (c: Client, item: ItemId): number => countItem(c.player.inventory, item)
/** Treinta casillas de piedras de mano: no entra nada más. */
const full = (): Inventory => createInventory().map(() => ({ item: ItemId.Rock, count: 1, extra: 0 }))
const send = (h: Harness, c: Client, item: ItemId, count = 1): number | undefined => {
  c.say('Craft', { item, count })
  h.run(TICK)
  return c.codes().at(-1)
}
function bench(h: Harness, x: number, z: number, piece: PieceKind = PieceKind.Workbench1): void {
  const y = h.game.core.terrain.ground(x, z)!
  h.game.core.addPiece({ id: h.game.core.newId(), piece, tier: Tier.Wood, pos: { x, y, z }, yaw: 0, hp: 400, owner: 0, state: 0 })
}

describe('fabricar', () => {
  test('al entrar: Inventory, Blueprints, CraftQueue y Beds, en ese orden', () => {
    const h = new Harness()
    const c = h.hello('Ana', 1)
    h.run(TICK)
    const wanted = ['Welcome', 'Inventory', 'Blueprints', 'CraftQueue', 'Beds']
    expect(c.inbox.map((m) => m.type as string).filter((type) => wanted.includes(type))).toEqual(wanted)
  })

  test('se paga al encolar, sale a su hora y la cola se avisa solo cuando cambia', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    expect(send(h, c, ItemId.Arrow, 2)).toBe(ActionCode.Ok)
    expect(has(c, ItemId.Wood)).toBe(950)
    expect(c.last('CraftQueue').jobs).toMatchObject([{ item: ItemId.Arrow, count: 2, totalMs: 3000 }])
    h.run(2900)
    expect(has(c, ItemId.Arrow)).toBe(19)
    expect(c.all('CraftQueue').length).toBe(1)
    h.run(200)
    expect(has(c, ItemId.Arrow)).toBe(21)
    h.run(3000)
    expect(has(c, ItemId.Arrow)).toBe(23)
    expect(c.all('CraftQueue').map((m) => m.jobs.length)).toEqual([1, 1, 0])
    h.run(3000)
    expect(c.all('CraftQueue').length).toBe(3)
  })

  test('cancelar devuelve lo que no salió; un número que no existe, Invalid', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    send(h, c, ItemId.Bandage, 5)
    h.run(4100)
    c.say('CancelCraft', { index: 0 })
    c.say('CancelCraft', { index: 0 })
    c.say('CancelCraft', { index: 7 })
    h.run(TICK)
    expect(c.codes().slice(1)).toEqual([ActionCode.Ok, ActionCode.Invalid, ActionCode.Invalid])
    expect(has(c, ItemId.Cloth)).toBe(195)
    expect(has(c, ItemId.Bandage)).toBe(3)
  })

  test('hasta ocho trabajos; lo que no es receta o no se sabe, no', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    for (let i = 0; i < 8; i++) expect(send(h, c, ItemId.Bandage)).toBe(ActionCode.Ok)
    h.run(400)
    expect(send(h, c, ItemId.Bandage)).toBe(ActionCode.QueueFull)
    expect(send(h, c, ItemId.Wood)).toBe(ActionCode.Invalid)
    expect(send(h, c, ItemId.Smg)).toBe(ActionCode.NotLearned)
  })

  test('la mesa cuenta cerca y sin una pared en el medio', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const { x, z } = c.player.state
    expect(send(h, c, ItemId.Lantern)).toBe(ActionCode.NeedsWorkbench)
    bench(h, x, z - 6)
    expect(send(h, c, ItemId.Lantern)).toBe(ActionCode.NeedsWorkbench)
    bench(h, x, z + 3)
    expect(send(h, c, ItemId.Lantern)).toBe(ActionCode.Ok)
    h.game.core.addPiece({
      id: h.game.core.newId(), piece: PieceKind.Wall, tier: Tier.Wood, pos: { x, y: c.player.state.y, z: z + 1.5 }, yaw: 0,
      hp: 250, owner: 0, state: 0,
    })
    expect(send(h, c, ItemId.Lantern)).toBe(ActionCode.NeedsWorkbench)
  })

  test('aprender gasta chatarra junto a la mesa, una sola vez, y sobrevive a morir y a reiniciar', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    const h = new Harness({}, store)
    const c = h.join('Ana', 1)
    const learn = (item: ItemId): number | undefined => {
      c.say('Learn', { item })
      h.run(500)
      return c.codes().at(-1)
    }
    expect(learn(ItemId.Machete)).toBe(ActionCode.NeedsWorkbench)
    bench(h, c.player.state.x, c.player.state.z - 2)
    expect(learn(ItemId.Machete)).toBe(ActionCode.Ok)
    expect(c.last('Blueprints').items).toEqual([ItemId.Machete])
    expect(has(c, ItemId.Scrap)).toBe(470)
    expect(learn(ItemId.Machete)).toBe(ActionCode.Invalid)
    expect(learn(ItemId.Smg)).toBe(ActionCode.NeedsWorkbench)
    expect(send(h, c, ItemId.Machete)).toBe(ActionCode.Ok)
    h.game.shutdown()
    const again = new Harness({}, store)
    const back = again.hello('Ana', 1)
    again.run(TICK)
    expect(back.last('Blueprints').items).toEqual([ItemId.Machete])
    store.close()
  })

  test('lo que no entra va a una bolsa a los pies, siempre la misma', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    send(h, c, ItemId.Arrow, 3)
    c.player.inventory = full()
    h.run(9500)
    expect(bagsOf(h).length).toBe(1)
    expect(countItem(bagsOf(h)[0].inventory, ItemId.Arrow)).toBe(6)
  })

  test('morir con cola: los materiales quedan en la bolsa, aunque el inventario esté lleno', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    const b = h.join('Beto', 2, 0, -8)
    send(h, a, ItemId.Bow)
    a.player.inventory = full()
    a.player.hp = 1
    b.select(4)
    b.fireAt(a.player.state.x, a.player.state.y + 1.1, a.player.state.z)
    h.run(300)
    expect(a.player.dead).toBe(true)
    expect(a.last('CraftQueue').jobs).toEqual([])
    const [bag] = bagsOf(h)
    expect([ItemId.Rock, ItemId.Wood, ItemId.Cloth].map((item) => countItem(bag.inventory, item))).toEqual([30, 200, 30])
    h.run(20_000)
    expect(bagsOf(h).length).toBe(1)
  })

  test('irse con cola: vuelve al inventario y lo que no entra, a una bolsa que se guarda entera', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    const h = new Harness({}, store)
    const a = h.join('Ana', 1)
    const b = h.join('Beto', 2, 5, 0)
    send(h, a, ItemId.Bow)
    send(h, b, ItemId.Bow)
    const before = has(a, ItemId.Wood)
    b.player.inventory = full()
    h.game.disconnect(a.session)
    h.game.disconnect(b.session)
    h.game.save()
    const again = new Harness({}, store)
    expect(has(again.hello('Ana', 1), ItemId.Wood)).toBe(before + 200)
    expect(countItem(bagsOf(again)[0].inventory, ItemId.Wood)).toBe(200)
    store.close()
  })

  test('si el servidor se corta con cola, lo guardado trae de vuelta lo pagado', () => {
    const store = new Store(null, { seed: SEED, size: SIZE })
    const h = new Harness({}, store)
    const c = h.join('Ana', 1)
    send(h, c, ItemId.Bow)
    h.game.save()
    // Sin cierre: la partida se abre como quedó.
    const back = new Harness({}, store).hello('Ana', 1)
    expect([ItemId.Wood, ItemId.Cloth].map((item) => has(back, item))).toEqual([1000, 200])
    store.close()
  })
})

describe('tirar', () => {
  test('varias cosas seguidas juntan en la misma bolsa, con sus balas; lejos, otra', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    c.say('DropItem', { slot: 4, count: 1 })
    c.say('DropItem', { slot: 8, count: 300 })
    c.say('DropItem', { slot: 8, count: 300 })
    h.run(TICK)
    expect(c.codes()).toEqual([ActionCode.Ok, ActionCode.Ok, ActionCode.Ok])
    const [bag, ...others] = bagsOf(h)
    expect(others).toEqual([])
    expect(bag.inventory.slice(0, 2)).toEqual([{ item: ItemId.Pistol9mm, count: 1, extra: 12 }, { item: ItemId.Wood, count: 600, extra: 0 }])
    c.place(FLAT.x + 4, FLAT.z)
    c.say('DropItem', { slot: 8, count: 1 })
    h.run(TICK)
    expect(bagsOf(h).length).toBe(2)
  })

  test('de más, de una casilla vacía o cero: Invalid y no cambia nada', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const before = c.player.inventory
    for (const [slot, count] of [[8, 1001], [25, 1], [8, 0]]) c.say('DropItem', { slot, count })
    h.run(TICK)
    expect(c.codes()).toEqual([ActionCode.Invalid, ActionCode.Invalid, ActionCode.Invalid])
    expect(c.player.inventory).toBe(before)
    expect(bagsOf(h)).toEqual([])
  })

  test('no se junta con la bolsa de otro', () => {
    const h = new Harness()
    const a = h.join('Ana', 1)
    const b = h.join('Beto', 2, 0.8, 0)
    a.say('DropItem', { slot: 8, count: 1 })
    b.say('DropItem', { slot: 8, count: 1 })
    h.run(TICK)
    expect(bagsOf(h).map((bag) => bag.name).sort()).toEqual(['Ana', 'Beto'])
  })
})
