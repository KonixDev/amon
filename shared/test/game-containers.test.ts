import { describe, expect, test } from 'bun:test'
import { ANY_SLOT, ActionCode, ItemId, PieceKind, Side } from '../src/protocol/index.ts'
import {
  BURN_MS, CONTAINER_SLOTS, ITEMS, RECIPES, RECYCLER_INPUTS, RECYCLE_MS, addAll, addItem, applyTransfer, cancel, cancelAll, countItem,
  createContainer, createInventory, enqueue, fillScrapCrate, isEmpty, learn, moveItem, recipeOf, recycle, stepCraft, stepOven, stepRecycler,
  takeFromSlot, transfer,
} from '../src/game/index.ts'
import type { CraftQueue, Inventory, MachineResult } from '../src/game/index.ts'

const items: ItemId[] = Object.values(ItemId).filter((id) => id !== ItemId.None)
/** Azar repetible. */
function dice(seed: number): (n: number) => number {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return (seed >>> 8) % n
  }
}
const box = (piece: PieceKind): Inventory => {
  const made = createContainer(piece)
  if (!made) throw new Error('no guarda nada')
  return made
}
const put = (inventory: Inventory, ...list: [ItemId, number][]): Inventory => {
  const { inventory: next, rest } = addAll(inventory, list.map(([item, count]) => ({ item, count })))
  expect(rest).toEqual([])
  return next
}
const shown = (inventory: Inventory): [ItemId, number][] => inventory.filter((s) => s.count > 0).map((s) => [s.item, s.count])
/** Segundos encendido hasta `seconds` o hasta que se apaga. */
function run(step: (slots: Inventory, on: boolean, elapsedMs: number) => MachineResult, slots: Inventory, seconds: number): MachineResult & { seconds: number } {
  let state: MachineResult = { slots, on: true }
  let second = 0
  while (state.on && second < seconds) state = step(state.slots, state.on, ++second * 1000)
  return { ...state, seconds: second }
}

describe('pasar entre contenedores', () => {
  const own = put(createInventory(), [ItemId.Wood, 1500], [ItemId.Rock, 1])
  const small = put(box(PieceKind.SmallBox), [ItemId.Wood, 900], [ItemId.Stone, 40])

  test('tamaños del contrato', () => {
    expect(Object.keys(CONTAINER_SLOTS).map((piece) => createContainer(Number(piece) as PieceKind)?.length)).toEqual([12, 30, 24, 4, 6, 12, 6])
    expect(createContainer(PieceKind.Wall)).toBeNull()
  })

  test('mover, partir, apilar e intercambiar', () => {
    const split = transfer(own, small, 0, 11, 300)
    expect([split?.from[0].count, split?.to[11]]).toEqual([700, { item: ItemId.Wood, count: 300, extra: 0 }])
    const whole = transfer(own, small, 2, 5, 1)
    expect([whole?.from[2].item, whole?.to[5].item]).toEqual([ItemId.None, ItemId.Rock])
    // Solo entra lo que falta para llenar la pila.
    const stack = transfer(own, small, 0, 0, 1000)
    expect([stack?.from[0].count, stack?.to[0].count]).toEqual([900, 1000])
    const swap = transfer(own, small, 2, 1, 1)
    expect([swap?.from[2], swap?.to[1]]).toEqual([small[1], own[2]])
  })

  test('donde entre: completa pilas, sigue en vacías y deja el resto', () => {
    const r = transfer(own, small, 0, ANY_SLOT, 1000)
    expect(r && shown(r.to)).toEqual([[ItemId.Wood, 1000], [ItemId.Stone, 40], [ItemId.Wood, 900]])
    const tight = put(box(PieceKind.Campfire), [ItemId.Wood, 3900])
    const some = transfer(own, tight, 0, ANY_SLOT, 1000)
    expect([some?.from[0].count, some && countItem(some.to, ItemId.Wood)]).toEqual([900, 4000])
    if (some) expect(transfer(some.from, some.to, 0, ANY_SLOT, 1)).toBeNull()
  })

  test('las balas cargadas viajan con el arma', () => {
    const armed = addItem(createInventory(), ItemId.Smg, 1, 17).inventory
    expect(transfer(armed, small, 0, ANY_SLOT, 1)?.to[2]).toEqual({ item: ItemId.Smg, count: 1, extra: 17 })
    expect(transfer(armed, small, 0, 1, 1)?.to[1].extra).toBe(17)
  })

  test('pedidos imposibles no hacen nada', () => {
    for (const [from, to, count] of [
      [0, 12, 1], [30, 0, 1], [-1, 0, 1], [0, -1, 1], [0.5, 0, 1], [NaN, 0, 1], [0, NaN, 1], [0, 5, 0], [0, 5, -1], [0, 5, 1.5],
      [0, 5, 1001], [9, 5, 1], [9, ANY_SLOT, 1], [0, ANY_SLOT, 1001], [0, ANY_SLOT, 0], [0, 1, 500],
    ]) expect(transfer(own, small, from, to, count)).toBeNull()
  })

  test('de la caja de chatarra solo se saca y a la salida del reciclador no se pone', () => {
    const crate = put(box(PieceKind.ScrapCrate), [ItemId.Scrap, 30])
    const send = (piece: PieceKind, container: Inventory, fromSide: Side, from: number, toSide: Side, to: number, count: number) =>
      applyTransfer(own, container, piece, { fromSide, from, toSide, to, count })
    expect(send(PieceKind.ScrapCrate, crate, Side.Own, 2, Side.Container, 3, 1)).toBeNull()
    expect(send(PieceKind.ScrapCrate, crate, Side.Own, 2, Side.Container, ANY_SLOT, 1)).toBeNull()
    // Intercambiar también sería dejar algo.
    expect(send(PieceKind.ScrapCrate, crate, Side.Container, 0, Side.Own, 2, 30)).toBeNull()
    expect(send(PieceKind.ScrapCrate, crate, Side.Container, 0, Side.Own, ANY_SLOT, 30)?.own[3]).toMatchObject({ item: ItemId.Scrap, count: 30 })
    const recycler = addItem(box(PieceKind.Recycler), ItemId.Metal, 10, 0, RECYCLER_INPUTS).inventory
    expect(send(PieceKind.Recycler, recycler, Side.Own, 2, Side.Container, 6, 1)).toBeNull()
    expect(send(PieceKind.Recycler, recycler, Side.Own, 2, Side.Container, 9, 1)).toBeNull()
    expect(send(PieceKind.Recycler, recycler, Side.Own, 2, Side.Container, ANY_SLOT, 1)?.container[0].item).toBe(ItemId.Rock)
    expect(send(PieceKind.Recycler, recycler, Side.Container, 6, Side.Container, 0, 10)?.container[0].item).toBe(ItemId.Metal)
    expect(send(PieceKind.Recycler, recycler, Side.Container, 6, Side.Own, 10, 4)?.own[10]).toMatchObject({ item: ItemId.Metal, count: 4 })
    expect(send(PieceKind.SmallBox, small, Side.Own, 0, Side.Own, 9, 100)?.own[9].count).toBe(100)
    expect(send(PieceKind.SmallBox, small, Side.Container, 0, Side.Container, ANY_SLOT, 100)).toBeNull()
  })
})

describe('hornos', () => {
  const furnace = (slots: Inventory, on: boolean, ms: number) => stepOven(PieceKind.Furnace, slots, on, ms)
  const campfire = (slots: Inventory, on: boolean, ms: number) => stepOven(PieceKind.Campfire, slots, on, ms)

  test('diez maderas: 20 s, 7 de carbón y una unidad de cada pila cada 2 s', () => {
    const start = put(box(PieceKind.Furnace), [ItemId.Wood, 10], [ItemId.MetalOre, 1000], [ItemId.Sulfur, 3])
    const r = run(furnace, start, 100)
    expect(r.on).toBe(false)
    expect(r.seconds).toBe(20)
    const count = (item: ItemId): number => countItem(r.slots, item)
    expect([ItemId.Wood, ItemId.Charcoal, ItemId.Metal, ItemId.MetalOre, ItemId.SulfurPowder, ItemId.Sulfur].map(count)).toEqual([0, 7, 10, 990, 3, 0])
    expect(r.seconds * 1000).toBe(10 * BURN_MS)
    // Dos pilas funden el doble.
    const two = run(furnace, put(box(PieceKind.Furnace), [ItemId.Wood, 10], [ItemId.MetalOre, 1004]), 100)
    expect([countItem(two.slots, ItemId.Metal), countItem(two.slots, ItemId.MetalOre)]).toEqual([14, 990])
  })

  test('la fogata quema y no funde; apagado o sin madera no pasa nada', () => {
    const start = put(box(PieceKind.Campfire), [ItemId.Wood, 5], [ItemId.MetalOre, 5])
    expect(shown(run(campfire, start, 100).slots)).toEqual([[ItemId.MetalOre, 5], [ItemId.Charcoal, 3]])
    expect(campfire(start, false, 2000)).toEqual({ slots: start, on: false })
    const cold = put(box(PieceKind.Furnace), [ItemId.MetalOre, 5])
    expect(furnace(cold, true, 1000)).toEqual({ slots: cold, on: false })
  })

  test('sin lugar para la salida se apaga sin gastar nada', () => {
    const full = put(box(PieceKind.Furnace), [ItemId.Wood, 1000], [ItemId.MetalOre, 3000], [ItemId.Charcoal, 500], [ItemId.Stone, 1000])
    expect(furnace(full, true, 2000)).toEqual({ slots: full, on: false })
  })
})

describe('reciclador', () => {
  test('mitad del costo más la chatarra de su nivel, por unidad de rinde', () => {
    const of = (item: ItemId) => Object.fromEntries((recycle(item) ?? []).map((c) => [c.item, c.count]))
    expect(of(ItemId.StoneHatchet)).toEqual({ [ItemId.Wood]: 50, [ItemId.Stone]: 25 })
    expect(of(ItemId.Machete)).toEqual({ [ItemId.Metal]: 45, [ItemId.Scrap]: 3 })
    expect(of(ItemId.Shotgun)).toEqual({ [ItemId.Metal]: 75, [ItemId.Wood]: 50, [ItemId.Scrap]: 23 })
    expect(of(ItemId.Smg)).toEqual({ [ItemId.Metal]: 150, [ItemId.Scrap]: 60 })
    expect(of(ItemId.Ammo9mm)).toEqual({ [ItemId.Metal]: 1 })
    for (const item of [ItemId.Gunpowder, ItemId.Metal, ItemId.Wood, ItemId.Rock, ItemId.None]) expect(recycle(item)).toBeNull()
  })

  test('fabricar y reciclar nunca deja más de nada, salvo chatarra de lo que no la pide', () => {
    for (const recipe of Object.values(RECIPES)) {
      for (const { item, count } of recycle(recipe.item) ?? []) {
        const paid = recipe.cost.find((c) => c.item === item)?.count
        if (paid === undefined) expect(item).toBe(ItemId.Scrap)
        else expect(count * recipe.yields).toBeLessThan(paid)
      }
    }
  })

  test('una unidad cada 5 s, saltea lo que no se recicla y se apaga al terminar', () => {
    const start = put(box(PieceKind.Recycler), [ItemId.Wood, 7], [ItemId.Lantern, 2])
    const five = run(stepRecycler, start, 5)
    expect(five.on).toBe(true)
    expect(five.slots[1].count).toBe(1)
    expect(shown(five.slots.slice(RECYCLER_INPUTS))).toEqual([[ItemId.Metal, 20], [ItemId.Scrap, 3]])
    const all = run(stepRecycler, start, 60)
    expect(all.seconds * 1000).toBe(2 * RECYCLE_MS + 1000)
    expect(shown(all.slots)).toEqual([[ItemId.Wood, 7], [ItemId.Metal, 40], [ItemId.Scrap, 6]])
  })

  test('las balas cargadas salen; sin lugar en la salida no se come el objeto', () => {
    const armed = addItem(box(PieceKind.Recycler), ItemId.Smg, 1, 17).inventory
    expect(countItem(run(stepRecycler, armed, 5).slots, ItemId.Ammo9mm)).toBe(17)
    const full = addItem(armed, ItemId.Bandage, 25, 0, RECYCLER_INPUTS).inventory
    expect(run(stepRecycler, full, 60)).toEqual({ slots: full, on: false, seconds: 5 })
  })
})

test('caja de chatarra: de 20 a 40, y a veces tela o metal', () => {
  const roll = dice(5)
  const seen = new Map<ItemId, number>()
  let [min, max] = [Infinity, 0]
  for (let i = 0; i < 4000; i++) {
    const crate = fillScrapCrate(() => roll(65_536) / 65_536)
    expect(crate).toHaveLength(6)
    min = Math.min(min, countItem(crate, ItemId.Scrap))
    max = Math.max(max, countItem(crate, ItemId.Scrap))
    for (const [item] of shown(crate)) seen.set(item, (seen.get(item) ?? 0) + 1)
  }
  expect([min, max]).toEqual([20, 40])
  expect([...seen.keys()].toSorted((a, b) => a - b)).toEqual([ItemId.Cloth, ItemId.Scrap, ItemId.Metal])
  for (const item of [ItemId.Cloth, ItemId.Metal]) expect((seen.get(item) ?? 0) / 4000).toBeCloseTo(0.2, 1)
})

test('12.000 operaciones al azar: el total de cada objeto es siempre el que corresponde', () => {
  const roll = dice(2026)
  const pieces = [PieceKind.SmallBox, PieceKind.LargeBox, PieceKind.ToolCupboard, PieceKind.Campfire, PieceKind.Furnace, PieceKind.Recycler] as const
  let own = createInventory()
  const boxes = pieces.map(box)
  let queue: CraftQueue = []
  let learned: readonly ItemId[] = []
  /** Lo que tiene que haber, contando lo pagado que está en la cola y las balas cargadas. */
  const expected = new Map<ItemId, number>(items.map((id) => [id, 0]))
  const bump = (item: ItemId, by: number): void => { expected.set(item, (expected.get(item) ?? 0) + by) }
  const spend = (list: readonly { item: ItemId; count: number }[]): void => { for (const { item, count } of list) bump(item, -count) }
  const loadedAmmo = (item: ItemId): ItemId | null => (item === ItemId.Smg ? ItemId.Ammo9mm : item === ItemId.Crossbow ? ItemId.Arrow : null)
  const done = new Map<string, number>()
  const did = (what: string): void => { done.set(what, (done.get(what) ?? 0) + 1) }
  /** Lo que no entra se tira al piso: sale de la cuenta. */
  const stow = (list: readonly { item: ItemId; count: number }[]): void => {
    const { inventory, rest } = addAll(own, list)
    own = inventory
    spend(rest)
  }

  for (let i = 0; i < 12_000; i++) {
    const b = roll(boxes.length)
    switch (roll(10)) {
      case 0: {
        const item = roll(2) === 0 ? items[roll(items.length)] : [ItemId.Wood, ItemId.Metal, ItemId.Scrap, ItemId.Cloth, ItemId.Stone, ItemId.MetalOre][roll(6)]
        const ammo = loadedAmmo(item)
        const extra = ammo === null ? 0 : roll(2)
        const { inventory, added } = addItem(own, item, 1 + roll(ITEMS[item].maxStack), extra)
        own = inventory
        bump(item, added)
        if (ammo !== null) bump(ammo, added * extra)
        break
      }
      case 1: {
        const from = roll(32)
        const moved = moveItem(own, from, roll(32), roll(2) === 0 ? own[from]?.count ?? 1 : 1 + roll(50))
        if (moved) did('mover')
        own = moved ?? own
        break
      }
      case 2:
      case 3:
      case 4: {
        const sides = [Side.Own, Side.Container] as const
        const fromSide = sides[roll(2)]
        const source = fromSide === Side.Own ? own : boxes[b]
        const from = roll(source.length + 1)
        const r = applyTransfer(own, boxes[b], pieces[b], {
          fromSide, from, toSide: sides[roll(2)], to: roll(4) === 0 ? ANY_SLOT : roll(32), count: roll(2) === 0 ? source[from]?.count ?? 1 : roll(80),
        })
        if (!r) break
        did('pasar')
        own = r.own
        boxes[b] = r.container
        break
      }
      case 5: {
        const item = items[roll(items.length)]
        const r = enqueue(queue, own, learned, item, 1 + roll(3), roll(4))
        if (r.code === ActionCode.Ok) did('encolar')
        else expect([r.queue, r.inventory]).toEqual([queue, own])
        queue = r.queue
        own = r.inventory
        break
      }
      case 6: {
        const r = stepCraft(queue, roll(20_000))
        queue = r.queue
        for (const { item, count } of r.made) {
          const recipe = recipeOf(item)
          if (!recipe) throw new Error('salió algo sin receta')
          did('fabricar')
          bump(item, count)
          for (const cost of recipe.cost) bump(cost.item, (-cost.count * count) / recipe.yields)
        }
        stow(r.made)
        break
      }
      case 7: {
        if (roll(8) === 0) {
          stow(cancelAll(queue))
          queue = []
          did('cancelar todo')
          break
        }
        const r = cancel(queue, roll(9))
        if (!r) break
        did('cancelar')
        queue = r.queue
        stow(r.refund)
        break
      }
      case 8: {
        const oven = pieces[b] === PieceKind.Recycler ? null : stepOven(pieces[b], boxes[b], true, roll(20) * 1000)
        const r = oven ?? stepRecycler(boxes[b], true, roll(4) * 5000)
        const lost = items.flatMap((item) => {
          const change = countItem(r.slots, item) - countItem(boxes[b], item)
          return change === 0 ? [] : [{ item, change }]
        })
        if (lost.length === 0) break
        const change = (item: ItemId): number => lost.find((l) => l.item === item)?.change ?? 0
        if (oven) {
          did('quemar')
          expect(change(ItemId.Wood)).toBe(-1)
          expect([0, 1]).toContain(change(ItemId.Charcoal))
          expect(change(ItemId.MetalOre) + change(ItemId.Metal)).toBe(0)
          expect(change(ItemId.Sulfur) + change(ItemId.SulfurPowder)).toBe(0)
        } else {
          did('reciclar')
          const before = boxes[b].slice(0, RECYCLER_INPUTS)
          const at = before.findIndex((slot, s) => slot.count !== r.slots[s].count)
          const { item, extra } = before[at]
          expect(before[at].count - r.slots[at].count).toBe(1)
          const gained = new Map<ItemId, number>((recycle(item) ?? []).map((c) => [c.item, c.count]))
          gained.set(item, (gained.get(item) ?? 0) - 1)
          const ammo = loadedAmmo(item)
          if (ammo !== null && extra > 0) gained.set(ammo, (gained.get(ammo) ?? 0) + extra)
          expect(lost.toSorted((x, y) => x.item - y.item)).toEqual(
            Array.from(gained, ([of, by]) => ({ item: of, change: by })).toSorted((x, y) => x.item - y.item))
          // Las cargadas ya estaban en la cuenta.
          if (ammo !== null) bump(ammo, -extra)
        }
        boxes[b] = r.slots
        for (const { item, change: by } of lost) bump(item, by)
        break
      }
      default: {
        if (roll(3) > 0) {
          const slot = roll(30)
          const { item, count, extra } = own[slot]
          const rest = count > 0 ? takeFromSlot(own, slot, count) : null
          if (!rest) break
          own = rest
          bump(item, -count)
          const ammo = loadedAmmo(item)
          if (ammo !== null) bump(ammo, -extra)
          break
        }
        const before = countItem(own, ItemId.Scrap)
        const r = learn(learned, own, items[roll(items.length)], roll(4))
        if (r.code !== ActionCode.Ok) break
        did('aprender')
        learned = r.learned
        own = r.inventory
        bump(ItemId.Scrap, countItem(own, ItemId.Scrap) - before)
      }
    }
    const total = new Map<ItemId, number>(items.map((id) => [id, 0]))
    const add = (item: ItemId, count: number): void => { total.set(item, (total.get(item) ?? 0) + count) }
    let sane = true
    for (const inventory of [own, ...boxes]) {
      for (const { item, count, extra } of inventory) {
        sane &&= count <= ITEMS[item].maxStack && (count > 0) === (item !== ItemId.None)
        if (item === ItemId.None) continue
        add(item, count)
        const ammo = loadedAmmo(item)
        if (ammo !== null) add(ammo, extra)
      }
    }
    for (const { item, count } of cancelAll(queue)) add(item, count)
    expect(sane).toBe(true)
    expect(total).toEqual(expected)
    expect([own, ...boxes].map((x) => x.length)).toEqual([30, 12, 30, 24, 4, 6, 12])
  }
  // Que el azar haya ejercido todo de verdad.
  for (const what of ['mover', 'pasar', 'encolar', 'fabricar', 'cancelar', 'cancelar todo', 'quemar', 'reciclar', 'aprender']) {
    expect([what, (done.get(what) ?? 0) >= 10]).toEqual([what, true])
  }
  expect(isEmpty(own)).toBe(false)
})
