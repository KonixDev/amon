import { describe, expect, test } from 'bun:test'
import { ActionCode, HitZone, INVENTORY_SLOTS, ItemId } from '../src/protocol/index.ts'
import {
  ITEMS, RESOURCES, addItem, applySpread, computeDamage, countItem, createFireState,
  createInventory, createStarterInventory, gatherHit, isEmpty, isFirearm, moveItem, rangedOf, resourceHpByte, selectSlot, startReload,
  takeFromSlot, takeItem, tickFire, transferAll, tryFire, trySwing, weaponOf,
} from '../src/game/index.ts'
import type { Inventory } from '../src/game/index.ts'
import { PropKind } from '../src/worldgen/index.ts'

describe('daño', () => {
  test.each([
    ['pistola al torso de cerca', ItemId.Pistol9mm, HitZone.Torso, 5, 35],
    ['pistola a la cabeza', ItemId.Pistol9mm, HitZone.Head, 20, 70],
    ['pistola a las piernas', ItemId.Pistol9mm, HitZone.Legs, 0, 21],
    ['pistola a 60 m: 80 %', ItemId.Pistol9mm, HitZone.Torso, 60, 28],
    ['pistola a 100 m: 60 %', ItemId.Pistol9mm, HitZone.Torso, 100, 21],
    ['pistola a 400 m: no baja más', ItemId.Pistol9mm, HitZone.Head, 400, 42],
    ['flecha a la cabeza mata', ItemId.Bow, HitZone.Head, 30, 100],
    ['flecha a 70 m: 90 %', ItemId.Bow, HitZone.Torso, 70, 45],
    ['piedra', ItemId.Rock, HitZone.Torso, 2, 15],
    ['hacha a las piernas', ItemId.StoneHatchet, HitZone.Legs, 1, 15],
    ['un perdigón de escopeta', ItemId.Shotgun, HitZone.Torso, 5, 9],
    ['un perdigón lejos casi no lastima', ItemId.Shotgun, HitZone.Torso, 60, 3],
    ['el fusil a la cabeza mata a 400 m', ItemId.BoltRifle, HitZone.Head, 400, 120],
    ['la ballesta', ItemId.Crossbow, HitZone.Torso, 30, 70],
    ['la lanza', ItemId.Spear, HitZone.Torso, 2.8, 30],
    ['el martillo no lastima', ItemId.Hammer, HitZone.Head, 1, 0],
    ['una venda no lastima', ItemId.Bandage, HitZone.Head, 0, 0],
  ])('%s', (_name, item, zone, distance, damage) => {
    expect(computeDamage(item, zone, distance)).toBe(damage)
  })
})

describe('recursos', () => {
  function harvest(kind: PropKind, tools: ItemId[]): { total: number; hits: number } {
    let { total: remaining } = RESOURCES[kind]
    let total = 0
    let hits = 0
    while (remaining > 0) {
      const r = gatherHit(kind, tools[hits % tools.length], remaining)
      total += r.gained
      remaining = r.remaining
      hits++
    }
    return { total, hits }
  }

  test('un pino grande da 120 de madera: 6 hachazos, 15 piedrazos o mezclado', () => {
    expect(harvest(PropKind.PineA, [ItemId.StoneHatchet])).toEqual({ total: 120, hits: 6 })
    expect(harvest(PropKind.PineA, [ItemId.Rock])).toEqual({ total: 120, hits: 15 })
    expect(harvest(PropKind.PineA, [ItemId.Rock, ItemId.StoneHatchet]).total).toBe(120)
  })

  test('todos dan su total con cualquier herramienta; la piedra rinde más que el hacha en la roca', () => {
    for (const kind of Object.values(PropKind)) {
      for (const tool of [ItemId.Rock, ItemId.StoneHatchet]) {
        expect(harvest(kind, [tool]).total).toBe(RESOURCES[kind].total)
      }
    }
    expect(harvest(PropKind.StoneNode, [ItemId.Rock]).hits).toBe(25)
    expect(harvest(PropKind.StoneNode, [ItemId.StoneHatchet]).hits).toBe(50)
  })

  test('cada herramienta rinde lo suyo: madera, mineral y planta', () => {
    const perHit = (tool: ItemId): number[] =>
      [PropKind.PineA, PropKind.MetalNode, PropKind.Bush].map((kind) => gatherHit(kind, tool, 1000).gained)
    expect(perHit(ItemId.Rock)).toEqual([8, 8, 5])
    expect(perHit(ItemId.StoneHatchet)).toEqual([20, 4, 5])
    expect(perHit(ItemId.StonePickaxe)).toEqual([4, 18, 5])
    expect(perHit(ItemId.MetalHatchet)).toEqual([34, 5, 8])
    expect(perHit(ItemId.MetalPickaxe)).toEqual([5, 32, 8])
    expect(perHit(ItemId.Machete)).toEqual([8, 0, 10])
    for (const tool of [ItemId.Hammer, ItemId.Torch, ItemId.Spear, ItemId.Smg]) expect(perHit(tool)).toEqual([0, 0, 0])
  })

  test('con un arco no se junta, y agotado no da nada', () => {
    expect(gatherHit(PropKind.PineA, ItemId.Bow, 50)).toEqual({ item: ItemId.Wood, gained: 0, remaining: 50 })
    expect(gatherHit(PropKind.PineA, ItemId.Rock, 0)).toEqual({ item: ItemId.Wood, gained: 0, remaining: 0 })
  })

  test('hp de red: 255 entero, 0 solo agotado', () => {
    expect(resourceHpByte(PropKind.StoneNode, 200)).toBe(255)
    expect(resourceHpByte(PropKind.StoneNode, 100)).toBe(128)
    expect(resourceHpByte(PropKind.StoneNode, 0)).toBe(0)
    for (let left = 1; left <= 200; left++) expect(resourceHpByte(PropKind.StoneNode, left)).toBeGreaterThan(0)
  })
})

describe('inventario', () => {
  test('equipo inicial: piedra, antorcha y una venda', () => {
    const kit = createStarterInventory('normal').filter((s) => s.item !== ItemId.None)
    expect(kit.map((s) => [s.item, s.count])).toEqual([[ItemId.Rock, 1], [ItemId.Torch, 1], [ItemId.Bandage, 1]])
  })

  test('equipo de prueba: 20 flechas, 36 balas, 2 vendas y materiales', () => {
    const kit = createStarterInventory('prueba')
    const total = (weapon: ItemId, ammo: ItemId): number =>
      countItem(kit, ammo) + (kit.find((s) => s.item === weapon)?.extra ?? 0)
    expect(kit).toHaveLength(30)
    expect(total(ItemId.Bow, ItemId.Arrow)).toBe(20)
    expect(total(ItemId.Pistol9mm, ItemId.Ammo9mm)).toBe(36)
    expect(countItem(kit, ItemId.Bandage)).toBe(2)
    for (const item of [ItemId.Wood, ItemId.Stone, ItemId.Metal]) expect(countItem(kit, item)).toBe(1000)
    expect([ItemId.Scrap, ItemId.Cloth, ItemId.Hammer, ItemId.Workbench1, ItemId.ToolCupboard].map((i) => countItem(kit, i))).toEqual([500, 200, 1, 1, 1])
    expect(kit.slice(0, 5).map((s) => s.item)).toEqual(
      [ItemId.Rock, ItemId.StoneHatchet, ItemId.BuildingPlan, ItemId.Bow, ItemId.Pistol9mm])
  })

  test('agregar completa pilas, abre otras y dice cuánto entró', () => {
    const a = addItem(createInventory(), ItemId.Arrow, 60).inventory
    const b = addItem(a, ItemId.Arrow, 10)
    expect(b.added).toBe(10)
    expect(b.inventory.slice(0, 2).map((s) => s.count)).toEqual([64, 6])
    const full = addItem(createInventory(), ItemId.Bandage, 1000)
    expect(full.added).toBe(150)
    expect(addItem(full.inventory, ItemId.Rock, 1).added).toBe(0)
  })

  test('partir, apilar, intercambiar', () => {
    const start = addItem(addItem(createInventory(), ItemId.Wood, 900).inventory, ItemId.Rock, 1).inventory
    const split = moveItem(start, 0, 5, 300)
    expect([split?.[0].count, split?.[5].count]).toEqual([600, 300])
    const more = split && moveItem(addItem(split, ItemId.Wood, 350).inventory, 0, 5, 950)
    expect([more?.[0].count, more?.[5].count]).toEqual([250, 1000])
    const swapped = moveItem(start, 0, 1, 900)
    expect([swapped?.[0].item, swapped?.[1].item]).toEqual([ItemId.Rock, ItemId.Wood])
  })

  test('pedidos imposibles no hacen nada', () => {
    const inv = addItem(addItem(createInventory(), ItemId.Wood, 100).inventory, ItemId.Rock, 1).inventory
    for (const [from, to, count] of [
      [0, 0, 1], [0, 30, 1], [-1, 0, 1], [0.5, 1, 1], [NaN, 1, 1], [0, 2, 0], [0, 2, -5], [0, 2, 101],
      [0, 2, 1.5], [7, 2, 1], [0, 1, 50],
    ]) expect(moveItem(inv, from, to, count)).toBeNull()
    expect(takeItem(inv, ItemId.Wood, 101)).toBeNull()
    expect(takeFromSlot(inv, 0, 101)).toBeNull()
  })

  test('5.000 operaciones al azar no crean ni pierden nada', () => {
    let seed = 99
    const random = (n: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return (seed >>> 8) % n
    }
    const kinds = Object.values(ItemId).filter((id) => id !== ItemId.None)
    const expected = new Map<ItemId, number>(kinds.map((id) => [id, 0]))
    const bump = (item: ItemId, by: number): void => { expected.set(item, (expected.get(item) ?? 0) + by) }
    let bags: [Inventory, Inventory] = [createInventory(), createInventory()]
    let loaded = 0
    let changed = 0
    for (let i = 0; i < 5000; i++) {
      const side = random(2)
      const inv = bags[side]
      let next: Inventory | null = inv
      const item = kinds[random(kinds.length)]
      switch (random(5)) {
        case 0: {
          const extra = ITEMS[item].maxStack === 1 ? random(12) : 0
          const r = addItem(inv, item, 1 + random(80), extra)
          bump(item, r.added)
          loaded += r.added * extra
          next = r.inventory
          break
        }
        case 1: {
          const count = 1 + random(60)
          if (ITEMS[item].maxStack === 1) break
          next = takeItem(inv, item, count)
          if (next) bump(item, -count)
          break
        }
        case 2:
        case 3: {
          const from = random(32)
          next = moveItem(inv, from, random(32), random(3) === 0 ? (inv[from]?.count ?? 0) : random(70))
          break
        }
        default:
          if (random(6) === 0) {
            const moved = transferAll(bags[0], bags[1])
            bags = random(2) === 0 ? [moved.from, moved.to] : [moved.to, moved.from]
          } else {
            const slot = random(30)
            const held = inv[slot]
            next = takeFromSlot(inv, slot, held.count)
            if (next) {
              bump(held.item, -held.count)
              loaded -= held.extra
            }
          }
          if (next === inv) continue
      }
      if (next && next !== inv) {
        bags[side] = next
        changed++
      }
      for (const [id, count] of expected) expect(countItem(bags[0], id) + countItem(bags[1], id)).toBe(count)
      let extras = 0
      for (const bag of bags) {
        expect(bag.length).toBe(INVENTORY_SLOTS)
        for (const s of bag) {
          extras += s.extra
          expect(s.count <= ITEMS[s.item].maxStack && (s.count > 0) === (s.item !== ItemId.None)).toBe(true)
        }
      }
      expect(extras).toBe(loaded)
    }
    expect(changed).toBeGreaterThan(1500)
  })

  test('la bolsa pasa todo lo que entra y se queda con el resto', () => {
    const bag = createStarterInventory('prueba')
    const moved = transferAll(bag, createInventory())
    expect(isEmpty(moved.from)).toBe(true)
    expect(moved.to.find((s) => s.item === ItemId.Pistol9mm)?.extra).toBe(12)
    const full = addItem(createInventory(), ItemId.Bandage, 150).inventory
    expect(transferAll(bag, full).from).toEqual(bag)
  })
})

describe('fireControl', () => {
  const PISTOL = 4
  const BOW = 3
  const ready = (slot: number) => {
    const inventory = createStarterInventory('prueba')
    return { inventory, state: createFireState(inventory, slot, 0) }
  }

  test('pistola: medio segundo para sacarla y un tiro cada 150 ms', () => {
    const { state, inventory } = ready(PISTOL)
    expect(tryFire(state, inventory, 499).code).toBe(ActionCode.TooFast)
    const one = tryFire(state, inventory, 500)
    expect(one.code).toBe(ActionCode.Ok)
    expect(one.inventory[PISTOL].extra).toBe(11)
    expect(tryFire(one.state, one.inventory, 649).code).toBe(ActionCode.TooFast)
    expect(tryFire(one.state, one.inventory, 650).code).toBe(ActionCode.Ok)
  })

  test('12 tiros, sin munición, recarga de 2 s y total conservado', () => {
    let { state, inventory } = ready(PISTOL)
    let now = 500
    for (let i = 0; i < 12; i++, now += 150) ({ state, inventory } = tryFire(state, inventory, now))
    expect(tryFire(state, inventory, now).code).toBe(ActionCode.NoAmmo)
    ;({ state, inventory } = startReload(state, inventory, now))
    expect(tryFire(state, inventory, now + 1999).code).toBe(ActionCode.TooFast)
    expect(countItem(inventory, ItemId.Ammo9mm)).toBe(24)
    ;({ state, inventory } = tickFire(state, inventory, now + 2000))
    expect(inventory[PISTOL].extra).toBe(12)
    expect(countItem(inventory, ItemId.Ammo9mm)).toBe(12)
    expect(startReload(state, inventory, now + 2001).code).toBe(ActionCode.Invalid)
  })

  test('sin reserva no recarga, y con 5 balas carga 5', () => {
    let { state, inventory } = ready(PISTOL)
    for (let i = 0; i < 12; i++) ({ state, inventory } = tryFire(state, inventory, 500 + i * 150))
    const none = takeItem(inventory, ItemId.Ammo9mm, 24)
    const five = takeItem(inventory, ItemId.Ammo9mm, 19)
    if (!none || !five) throw new Error('faltan balas')
    expect(startReload(state, none, 5000).code).toBe(ActionCode.NoAmmo)
    const r = startReload(state, five, 5000)
    expect(tickFire(r.state, r.inventory, 7000).inventory[PISTOL].extra).toBe(5)
  })

  test('cambiar de arma corta la recarga y no saltea la espera', () => {
    let { state, inventory } = ready(PISTOL)
    ;({ state, inventory } = tryFire(state, inventory, 500))
    ;({ state } = startReload(state, inventory, 700))
    state = selectSlot(state, inventory, BOW, 800)
    state = selectSlot(state, inventory, PISTOL, 900)
    expect(state.reloadAt).toBeNull()
    expect(tryFire(state, inventory, 1300).code).toBe(ActionCode.TooFast)
    expect(tryFire(state, inventory, 1400).code).toBe(ActionCode.Ok)
    expect(selectSlot(state, inventory, 99, 1500)).toBe(state)
  })

  test('el arco se vuelve a cargar solo: una flecha por segundo hasta gastar las 20', () => {
    let { state, inventory } = ready(BOW)
    let shots = 0
    for (let now = 0; now < 60_000; now += 33) {
      const r = tryFire(state, inventory, now)
      if (r.code === ActionCode.Ok) shots++
      ;({ state, inventory } = r)
    }
    expect(shots).toBe(20)
    expect(countItem(inventory, ItemId.Arrow)).toBe(0)
  })

  test('el arco vacío se carga solo al volver a sacarlo, también si se cambió antes de terminar', () => {
    let { state, inventory } = ready(BOW)
    ;({ state, inventory } = tryFire(state, inventory, 600))
    state = selectSlot(state, inventory, PISTOL, 700)
    ;({ state, inventory } = tickFire(state, inventory, 5000))
    expect(inventory[BOW].extra).toBe(0)
    state = selectSlot(state, inventory, BOW, 5000)
    expect(tryFire(state, inventory, 6599).code).toBe(ActionCode.TooFast)
    ;({ state, inventory } = tickFire(state, inventory, 6600))
    expect(inventory[BOW].extra).toBe(1)
    expect(countItem(inventory, ItemId.Arrow)).toBe(18)
    expect(tryFire(state, inventory, 6600).code).toBe(ActionCode.Ok)
    const none = takeItem(inventory, ItemId.Arrow, 18)
    if (!none) throw new Error('faltan flechas')
    expect(selectSlot(state, none.with(BOW, { ...none[BOW], extra: 0 }), PISTOL, 7000).reloadAt).toBeNull()
    expect(createFireState(none.with(BOW, { ...none[BOW], extra: 0 }), BOW, 7000).reloadAt).toBeNull()
  })

  test('la tolerancia de red no sube la cadencia: en 1,5 s salen 10 tiros más el primero', () => {
    let { state, inventory } = ready(PISTOL)
    let shots = 0
    for (let now = 500; now <= 2000; now++) {
      const r = tryFire(state, inventory, now, 50)
      if (r.code === ActionCode.Ok) shots++
      ;({ state, inventory } = r)
    }
    expect(shots).toBe(11)
  })

  test('cada botón con su arma: la piedra no dispara y la pistola no golpea', () => {
    const rock = ready(0)
    expect(tryFire(rock.state, rock.inventory, 1000).code).toBe(ActionCode.Invalid)
    const swing = trySwing(rock.state, rock.inventory, 1000)
    expect(swing.code).toBe(ActionCode.Ok)
    expect(trySwing(swing.state, swing.inventory, 1899).code).toBe(ActionCode.TooFast)
    expect(trySwing(swing.state, swing.inventory, 1900).code).toBe(ActionCode.Ok)
    const pistol = ready(PISTOL)
    expect(trySwing(pistol.state, pistol.inventory, 1000).code).toBe(ActionCode.Invalid)
  })

  test.each([
    ['ballesta', ItemId.Crossbow, 1, 2600], ['pistola de caño', ItemId.PipePistol, 1, 2000], ['escopeta', ItemId.Shotgun, 2, 2800],
    ['subfusil', ItemId.Smg, 24, 2400], ['fusil', ItemId.BoltRifle, 5, 3200],
  ])('%s: vacía el cargador a su cadencia, recarga entero y no pierde munición', (_name, item, magazine, reloadMs) => {
    const def = rangedOf(item)
    if (!def) throw new Error('no dispara')
    const start = addItem(createInventory(), item, 1).inventory
    let inventory = addItem(start, def.ammo, 60).inventory
    let state = createFireState(inventory, 0, 0)
    expect(tryFire(state, inventory, 1000).code).toBe(ActionCode.NoAmmo)
    ;({ state, inventory } = startReload(state, inventory, 1000))
    ;({ state, inventory } = tickFire(state, inventory, 1000 + reloadMs))
    expect([inventory[0].extra, countItem(inventory, def.ammo)]).toEqual([magazine, 60 - magazine])
    let now = 1000 + reloadMs
    for (let shot = 0; shot < magazine; shot++, now += def.intervalMs) {
      ;({ state, inventory } = tryFire(state, inventory, now))
      expect(tryFire(state, inventory, now + def.intervalMs - 1).code).toBe(ActionCode.TooFast)
      expect(inventory[0].extra).toBe(magazine - 1 - shot)
    }
    expect(tryFire(state, inventory, now).code).toBe(ActionCode.NoAmmo)
  })

  test('si el arma se va de la casilla no se puede seguir disparando', () => {
    const { state, inventory } = ready(PISTOL)
    const moved = moveItem(inventory, PISTOL, 20, 1)
    if (!moved) throw new Error('no se movió')
    expect(tryFire(state, moved, 1000).code).toBe(ActionCode.Invalid)
  })
})

test('armas: todo lo que se empuña como arma pega o tira, y los perdigones matan de cerca y no de lejos', () => {
  for (const item of Object.values(ItemId)) if (ITEMS[item].category === 'weapon') expect(weaponOf(item)?.item).toBe(item)
  const volley = (item: ItemId, distance: number): number => computeDamage(item, HitZone.Torso, distance) * (rangedOf(item)?.pellets ?? 0)
  expect([volley(ItemId.PipePistol, 3), volley(ItemId.Shotgun, 3)]).toEqual([84, 108])
  expect(volley(ItemId.Shotgun, 40)).toBeLessThan(50)
  expect(Object.values(ItemId).filter((item) => rangedOf(item)?.automatic)).toEqual([ItemId.Smg])
  expect(Object.values(ItemId).filter(isFirearm)).toEqual([ItemId.Pistol9mm, ItemId.PipePistol, ItemId.Shotgun, ItemId.Smg, ItemId.BoltRifle])
})

test('perdigones: cada uno se desvía distinto, siempre igual para el mismo tiro, y el primero es el tiro de siempre', () => {
  const dir = { x: 0, y: 0, z: -1 }
  const volley = (shot: number) => Array.from({ length: 12 }, (_, pellet) => {
    const out = { x: 0, y: 0, z: 0 }
    applySpread(dir, 0.065, shot, out, pellet)
    expect(Math.acos(-out.z)).toBeLessThan(0.065001)
    return out
  })
  const one = volley(7)
  expect(volley(7)).toEqual(one)
  expect(new Set([...one, ...volley(8)].map((p) => `${p.x} ${p.y}`)).size).toBe(24)
  const single = { x: 0, y: 0, z: 0 }
  applySpread(dir, 0.065, 7, single)
  expect(single).toEqual(one[0])
})

test('la dispersión queda en el cono, llena el cono y es igual para el mismo tiro', () => {
  const out = { x: 0, y: 0, z: 0 }
  for (const dir of [{ x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }, { x: 0.6, y: -0.8, z: 0 }]) {
    let widest = 0
    let sum = 0
    for (let shot = 0; shot < 2000; shot++) {
      applySpread(dir, 0.03, shot, out)
      expect(Math.hypot(out.x, out.y, out.z)).toBeCloseTo(1, 9)
      const angle = Math.acos(Math.min(1, out.x * dir.x + out.y * dir.y + out.z * dir.z))
      expect(angle).toBeLessThan(0.030001)
      widest = Math.max(widest, angle)
      sum += angle
    }
    expect(widest).toBeGreaterThan(0.029)
    // Reparto parejo en el círculo: promedio 2/3 del radio.
    expect(Math.abs(sum / 2000 - 0.02)).toBeLessThan(0.001)
  }
  const again = { x: 0, y: 0, z: 0 }
  applySpread({ x: 0, y: 0, z: -1 }, 0.03, 5, out)
  applySpread({ x: 0, y: 0, z: -1 }, 0.03, 5, again)
  expect(again).toEqual(out)
})
