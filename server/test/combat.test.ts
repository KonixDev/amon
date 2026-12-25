import { describe, expect, test } from 'bun:test'
import { addItem, countItem, createInventory, payFor, takeItem } from '@amon/shared/game'
import { ActionCode, Button, EntityKind, FREE_SOCKET, HitZone, ItemId, PieceKind, Tier } from '@amon/shared/protocol'
import { SWIM_DEPTH } from '@amon/shared/sim'
import { heightAt, waterLevelAt } from '@amon/shared/worldgen'
import type { Client } from './harness.ts'
import { FLAT, Harness, SIZE, TICK, testWorld } from './harness.ts'

const [ROCK, HATCHET, PLAN, BOW, PISTOL] = [0, 1, 2, 3, 4]

function duel(options = {}): { h: Harness; a: Client; b: Client } {
  const h = new Harness(options)
  // Beto está 8 m adelante (-z) de Ana.
  const a = h.join('Ana', 1)
  const b = h.join('Beto', 2, 0, -8)
  a.select(PISTOL)
  b.clear()
  return { h, a, b }
}

function shootAt(a: Client, b: Client, height = 1.1, time?: number): void {
  const { x, y, z } = b.player.state
  a.fireAt(x, y + height, z, a.eyes, time)
}

/** Pared de frente entre dos puntos, puesta a mano. */
function wall(h: Harness, x: number, z: number, y: number, hp = 250): number {
  const id = h.game.core.newId()
  h.game.core.addPiece({ id, piece: PieceKind.Wall, tier: Tier.Wood, pos: { x, y, z }, yaw: 0, hp, owner: 0, state: 0 })
  return id
}

describe('disparos', () => {
  test('un tiro al torso: proyectil, daño, avisos a los dos', () => {
    const { h, a, b } = duel()
    a.input(Button.Aim)
    shootAt(a, b)
    h.run(200)
    expect(a.codes()).toEqual([ActionCode.Ok])
    expect(a.last('HitConfirm')).toMatchObject({ zone: HitZone.Torso, damage: 35, killed: false })
    expect(b.last('Hurt').damage).toBe(35)
    // Ana está hacia +z: yaw π.
    expect(Math.abs(b.last('Hurt').fromYaw)).toBeCloseTo(Math.PI, 1)
    expect(b.last('Snapshot').self.hp).toBe(65)
    expect(b.last('ShotFx').shooterId).toBe(a.player.id)
    expect(a.player.inventory[PISTOL].extra).toBe(11)
  })

  test('más rápido que la cadencia no crea proyectil ni gasta balas', () => {
    const { h, a } = duel()
    const { x, y, z } = a.eyes
    for (let i = 0; i < 6; i++) a.fireAt(x, y + 5, z - 5)
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Ok, ...Array(5).fill(ActionCode.TooFast)])
    expect(a.all('ShotFx').length).toBe(1)
    expect(h.game.core.projectiles.size).toBe(1)
    expect(a.player.inventory[PISTOL].extra).toBe(11)
  })

  test('sin balas no sale nada', () => {
    const { h, a } = duel()
    const { x, y, z } = a.eyes
    for (let i = 0; i < 12; i++) {
      a.fireAt(x, y + 5, z - 5)
      h.run(200)
    }
    h.run(3000)
    a.clear()
    a.fireAt(x, y + 5, z - 5)
    h.run(100)
    expect(a.codes()).toEqual([ActionCode.NoAmmo])
    expect(a.all('ShotFx').length + a.all('EntityEnter').length).toBe(0)
    expect(h.game.core.projectiles.size).toBe(0)
    a.say('Reload', {})
    h.run(2100)
    expect(a.player.inventory[PISTOL].extra).toBe(12)
    expect(countItem(a.player.inventory, ItemId.Ammo9mm)).toBe(12)
  })

  test('desde 5 m del cuerpo, o del otro lado de una pared, no vale', () => {
    const { h, a, b } = duel()
    const { x, y, z } = a.eyes
    a.fireAt(x, y, z - 8, { x, y, z: z - 5 })
    wall(h, x, z - 0.6, a.player.state.y)
    a.fireAt(x, y, z - 8, { x, y, z: z - 0.9 })
    h.run(200)
    expect(a.codes()).toEqual([ActionCode.TooFar, ActionCode.Invalid])
    expect(b.player.hp).toBe(100)
    expect(a.player.inventory[PISTOL].extra).toBe(12)
  })

  test('una pared frena la bala y se lastima', () => {
    const { h, a, b } = duel()
    const { x, z, y } = a.player.state
    const id = wall(h, x, z - 4, y)
    shootAt(a, b)
    h.run(200)
    expect(b.player.hp).toBe(100)
    // 35 × 0,1 = 3,5: la mitad que sobra se sortea.
    const hp = h.game.core.pieces.get(id)!.hp
    expect([246, 247]).toContain(hp)
    expect(b.last('BuildUpdate')).toMatchObject({ id, hp })
  })

  test('shotId: solo vale el que sigue, y avanza aunque el tiro se rechace', () => {
    const { h, a } = duel()
    const { x, y, z } = a.eyes
    const shot = (shotId: number): void => {
      a.say('Fire', { shotId, origin: { x, y, z }, dir: { x: 0, y: 1, z: 0 }, time: 0 })
      h.run(200)
    }
    shot(7)
    shot(0)
    shot(1)
    shot(1)
    a.say('SelectSlot', { slot: ROCK })
    shot(2)
    a.say('SelectSlot', { slot: PISTOL })
    h.run(1000)
    shot(3)
    expect(a.all('ActionResult').filter((m) => m.action === 3).map((m) => m.code)).toEqual([
      ActionCode.Invalid, ActionCode.Invalid, ActionCode.Ok, ActionCode.Invalid, ActionCode.Invalid, ActionCode.Ok,
    ])
    // Conexión nueva: vuelve a empezar en 1.
    const again = h.hello('Ana', 1)
    expect(again.session.nextShot).toBe(1)
  })

  test('rebobina 200 ms y no más', () => {
    const attempt = (ago: number): number => {
      const { h, a, b } = duel()
      h.run(300)
      const seen = Math.floor(h.game.core.time)
      const target = { ...b.player.state }
      // Un paso después se corre 3 m de golpe; el tiro llega `ago` ms más tarde, apuntado a donde estaba.
      h.run(TICK)
      b.player.state.x += 3
      h.run(ago)
      a.input(Button.Aim)
      a.fireAt(target.x, target.y + 1.1, target.z, a.eyes, seen)
      h.run(300)
      return b.player.hp
    }
    expect(attempt(100)).toBe(65)
    expect(attempt(400)).toBe(100)
  })

  test('pasados los 49,7 días la hora da la vuelta y no se rebobina de más', () => {
    const { h, a, b } = duel()
    h.now += 2 ** 32
    h.run(500)
    expect(h.game.core.time).toBeGreaterThan(2 ** 32)
    // Beto se corrió recién y Ana ya lo ve en el lugar nuevo.
    b.player.state.x += 3
    h.run(TICK)
    a.input(Button.Aim)
    shootAt(a, b)
    h.run(300)
    expect(b.player.hp).toBe(65)
  })

  test('con PvP apagado la bala pega y no lastima', () => {
    const { h, a, b } = duel({ pvp: false })
    shootAt(a, b)
    h.run(200)
    expect(b.player.hp).toBe(100)
    expect(a.all('ImpactFx').length).toBe(1)
    expect(a.all('HitConfirm').length).toBe(0)
  })

  test('el arco: la flecha tarda y cae', () => {
    const { h, a, b } = duel()
    a.select(BOW)
    b.place(FLAT.x, FLAT.z - 40)
    a.input(Button.Aim)
    shootAt(a, b, 3.2)
    h.run(400)
    expect(b.player.hp).toBe(100)
    expect(b.all('EntityEnter').some((e) => e.kind === EntityKind.Projectile)).toBe(true)
    h.run(800)
    expect(b.player.hp).toBeLessThan(100)
    expect(h.game.core.projectiles.size).toBe(0)
  })
})

describe('golpes', () => {
  test('cadencia y distancia', () => {
    const { h, a, b } = duel()
    a.select(HATCHET)
    const hit = (): void => a.say('Swing', { yaw: 0, pitch: -0.3, time: Math.floor(h.game.core.time) })
    hit()
    h.run(1000)
    expect(b.player.hp).toBe(100)
    b.place(FLAT.x, FLAT.z - 1.5)
    hit()
    hit()
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Ok, ActionCode.Ok, ActionCode.TooFast])
    expect(b.player.hp).toBe(75)
  })

  test('una pared se rompe a hachazos', () => {
    const { h, a, b } = duel()
    a.select(HATCHET)
    const { x, y, z } = a.player.state
    const id = wall(h, x, z - 1.5, y, 14)
    for (let i = 0; i < 2; i++) {
      a.say('Swing', { yaw: 0, pitch: 0, time: 0 })
      h.run(1000)
    }
    expect(h.game.core.pieces.has(id)).toBe(false)
    expect(b.last('BuildRemove').id).toBe(id)
  })
})

describe('muerte', () => {
  test('la bolsa conserva el inventario exacto, se junta, y se reaparece en la costa con el equipo inicial', () => {
    const { h, a, b } = duel()
    b.player.inventory = addItem(b.player.inventory, ItemId.Wood, 1234).inventory
    b.player.inventory = b.player.inventory.with(PISTOL, { ...b.player.inventory[PISTOL], extra: 5 })
    const carried = b.player.inventory
    b.player.hp = 30
    a.input(Button.Aim)
    shootAt(a, b)
    h.run(200)
    expect(a.last('HitConfirm').killed).toBe(true)
    expect(b.last('Death')).toMatchObject({ killerId: a.player.id, killerName: 'Ana', item: ItemId.Pistol9mm })
    expect(b.last('Death').distance).toBeCloseTo(8, 0)
    expect(a.last('KillFeed')).toMatchObject({ killer: 'Ana', victim: 'Beto' })
    expect(b.last('Inventory').slots.every((s) => s.item === ItemId.None)).toBe(true)
    const bag = [...h.game.core.entities.values()].find((e) => e.kind === EntityKind.Bag)
    if (bag?.kind !== EntityKind.Bag) throw new Error('no hay bolsa')
    expect(bag.inventory).toEqual(carried)
    expect(a.all('EntityEnter').some((e) => e.id === bag.id && e.kind === EntityKind.Bag)).toBe(true)

    // Muerto no hace nada.
    b.clear()
    b.input(Button.Forward)
    b.say('Swing', { yaw: 0, pitch: 0, time: 0 })
    h.run(TICK)
    expect(b.codes()).toEqual([ActionCode.Dead])

    a.clear()
    a.say('Interact', { entityId: bag.id })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.TooFar])
    a.player.inventory = createInventory()
    a.place(bag.x + 1, bag.z)
    a.say('Interact', { entityId: bag.id })
    h.run(TICK)
    expect(a.player.inventory.filter((s) => s.item !== ItemId.None)).toEqual(carried.filter((s) => s.item !== ItemId.None))
    expect(a.last('EntityLeave').id).toBe(bag.id)

    b.say('Respawn', {})
    b.say('Respawn', {})
    h.run(100)
    expect(b.codes()).toEqual([ActionCode.Dead, ActionCode.Ok, ActionCode.Invalid])
    expect(b.last('Snapshot').self.hp).toBe(100)
    expect(b.player.inventory[PISTOL].extra).toBe(12)
    expect(Math.hypot(b.player.state.x - FLAT.x, b.player.state.z - FLAT.z)).toBeGreaterThan(20)
  })

  test('la bolsa dura 20 minutos', () => {
    const { h, a, b } = duel()
    b.player.hp = 1
    shootAt(a, b)
    h.run(200)
    const bags = (): number => [...h.game.core.entities.values()].filter((e) => e.kind === EntityKind.Bag).length
    h.game.core.worldMs += 19 * 60_000
    h.run(2000)
    expect(bags()).toBe(1)
    h.game.core.worldMs += 60_000
    h.run(2000)
    expect(bags()).toBe(0)
  })

  function deepSeaPoint(): { x: number; z: number; water: number; ground: number } {
    const world = testWorld()
    const half = SIZE / 2
    for (let z = -half + 32; z < half; z += 32) {
      for (let x = -half + 32; x < half; x += 32) {
        const water = waterLevelAt(world, x, z)
        if (water === null) continue
        const ground = heightAt(world, x, z)
        if (water - ground > 6) return { x, z, water, ground }
      }
    }
    throw new Error('no se encontró agua con más de 6 m de fondo')
  }

  function swimAt(client: Client, x: number, z: number, water: number): void {
    client.place(x, z)
    Object.assign(client.player.state, { y: water - SWIM_DEPTH, grounded: false, inWater: true })
    client.input(0)
  }

  test('muere nadando en agua honda: la bolsa flota a 0,3 m bajo la superficie y otro nadador la junta', () => {
    const spot = deepSeaPoint()
    expect(spot.water - spot.ground).toBeGreaterThan(6)
    const { h, a, b } = duel()
    b.player.inventory = addItem(b.player.inventory, ItemId.Wood, 321).inventory
    const carried = b.player.inventory
    swimAt(b, spot.x, spot.z, spot.water)
    swimAt(a, spot.x, spot.z + 3, spot.water)
    h.run(TICK)
    expect(b.player.state.inWater).toBe(true)
    expect(a.player.state.inWater).toBe(true)

    b.player.hp = 1
    a.clear()
    a.input(Button.Aim)
    shootAt(a, b)
    h.run(200)
    expect(b.player.dead).toBe(true)
    const bag = [...h.game.core.entities.values()].find((e) => e.kind === EntityKind.Bag)
    if (bag?.kind !== EntityKind.Bag) throw new Error('no hay bolsa')
    expect(bag.y).toBeCloseTo(spot.water - 0.3, 3)

    // Otro jugador nadando al lado la junta sin bucear.
    a.player.inventory = createInventory()
    swimAt(a, bag.x + 0.8, bag.z, spot.water)
    h.run(TICK)
    expect(a.player.state.inWater).toBe(true)
    a.clear()
    a.say('Interact', { entityId: bag.id })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Ok])
    expect(a.player.inventory.filter((s) => s.item !== ItemId.None))
      .toEqual(carried.filter((s) => s.item !== ItemId.None))
    expect(a.last('EntityLeave').id).toBe(bag.id)
  })

  test('muere en el aire sobre agua honda (inWater false): la bolsa también flota', () => {
    const spot = deepSeaPoint()
    expect(spot.water - spot.ground).toBeGreaterThan(6)
    const { h, a, b } = duel()
    b.place(spot.x, spot.z)
    Object.assign(b.player.state, { y: spot.water + 4, vy: 0, grounded: false, inWater: false })
    a.place(spot.x, spot.z + 4)
    Object.assign(a.player.state, { y: spot.water + 4, vy: 0, grounded: false, inWater: false })
    expect(b.player.state.inWater).toBe(false)

    b.player.hp = 1
    a.input(Button.Aim)
    shootAt(a, b)
    h.run(200)
    expect(b.player.dead).toBe(true)
    const bag = [...h.game.core.entities.values()].find((e) => e.kind === EntityKind.Bag)
    if (bag?.kind !== EntityKind.Bag) throw new Error('no hay bolsa')
    expect(bag.y).toBeCloseTo(spot.water - 0.3, 3)
  })

  test('en tierra queda en el piso y sobre una pieza encima del agua gana la pieza', () => {
    const { h, a, b } = duel()
    expect(waterLevelAt(testWorld(), FLAT.x, FLAT.z)).toBeNull()
    const floor = h.game.core.terrain.ground(b.player.state.x, b.player.state.z)!
    b.player.hp = 1
    a.input(Button.Aim)
    shootAt(a, b)
    h.run(200)
    const landBag = [...h.game.core.entities.values()].find((e) => e.kind === EntityKind.Bag)
    if (landBag?.kind !== EntityKind.Bag) throw new Error('no hay bolsa en tierra')
    expect(landBag.y).toBeCloseTo(floor, 3)

    // Sobre una pieza por encima del agua honda gana la pieza.
    const spot = deepSeaPoint()
    const h2 = new Harness()
    const a2 = h2.join('Ana', 1)
    const b2 = h2.join('Beto', 2, 0, -8)
    a2.select(PISTOL)
    const pieceY = spot.water + 1
    h2.game.core.addPiece({
      id: h2.game.core.newId(), piece: PieceKind.Foundation, tier: Tier.Wood,
      pos: { x: spot.x, y: pieceY, z: spot.z }, yaw: 0, hp: 250, owner: 0, state: 0,
    })
    b2.place(spot.x, spot.z)
    Object.assign(b2.player.state, { y: pieceY + 0.3, grounded: true, inWater: false })
    a2.place(spot.x, spot.z + 4)
    Object.assign(a2.player.state, { y: pieceY + 0.3, grounded: true, inWater: false })
    b2.player.hp = 1
    a2.input(Button.Aim)
    shootAt(a2, b2)
    h2.run(200)
    const pieceBag = [...h2.game.core.entities.values()].find((e) => e.kind === EntityKind.Bag)
    if (pieceBag?.kind !== EntityKind.Bag) throw new Error('no hay bolsa sobre pieza')
    expect(pieceBag.y).toBeCloseTo(pieceY + 0.3, 3)
  })

  test('la venda cura al terminar y un golpe la interrumpe', () => {
    const { h, a, b } = duel()
    b.player.hp = 50
    const slot = b.player.inventory.findIndex((s) => s.item === ItemId.Bandage)
    b.say('UseItem', { slot })
    h.run(1900)
    expect(b.player.hp).toBe(50)
    h.run(200)
    expect(b.player.hp).toBe(70)
    b.say('UseItem', { slot })
    h.run(500)
    shootAt(a, b)
    h.run(3000)
    expect(b.player.hp).toBeLessThan(70)
    expect(countItem(b.player.inventory, ItemId.Bandage)).toBe(1)
  })
})

describe('armas y herramientas de la etapa 2', () => {
  /** Ana con `item` cargado en la mano y munición de sobra. */
  function armed(item: ItemId, ammo: ItemId, loaded: number, distance = 8): { h: Harness; a: Client; b: Client } {
    const h = new Harness()
    const a = h.join('Ana', 1)
    const b = h.join('Beto', 2, 0, -distance)
    const kit = addItem(addItem(createInventory(), item, 1, loaded).inventory, ammo, 100).inventory
    h.game.core.setInventory(a.player, kit)
    h.run(1000)
    a.clear()
    b.clear()
    return { h, a, b }
  }

  test('escopeta: un Fire son 12 perdigones, gasta un cartucho y de cerca mata', () => {
    const { h, a, b } = armed(ItemId.Shotgun, ItemId.Shell, 2, 3)
    a.input(Button.Aim)
    shootAt(a, b)
    h.run(200)
    expect(a.codes()).toEqual([ActionCode.Ok])
    expect(a.all('ShotFx')).toHaveLength(1)
    expect(a.player.inventory[0].extra).toBe(1)
    const hits = a.all('HitConfirm')
    expect(hits.length).toBeGreaterThan(8)
    expect(b.player.dead).toBe(true)
    expect(b.last('Death')).toMatchObject({ killerId: a.player.id, item: ItemId.Shotgun })
    expect(b.all('Death')).toHaveLength(1)
  })

  test('nunca hay más de 48 proyectiles vivos de un jugador', () => {
    const { h, a } = armed(ItemId.Shotgun, ItemId.Shell, 2)
    const { x, y, z } = a.eyes
    let most = 0
    for (let shot = 0; shot < 6; shot++) {
      h.game.core.setInventory(a.player, a.player.inventory.with(0, { item: ItemId.Shotgun, count: 1, extra: 2 }))
      a.player.fire = { ...a.player.fire, readyAt: 0 }
      a.fireAt(x, y + 5, z - 1)
      h.run(TICK)
      most = Math.max(most, h.game.core.projectiles.size)
    }
    expect(a.codes()).toEqual(Array(6).fill(ActionCode.Ok))
    expect(most).toBe(48)
    expect(a.all('EntityEnter')).toHaveLength(72)
    expect(a.all('EntityLeave').length).toBeGreaterThanOrEqual(24)
  })

  test('subfusil: 24 tiros seguidos a 110 ms; más rápido se rechaza', () => {
    const { h, a } = armed(ItemId.Smg, ItemId.Ammo9mm, 24)
    const { x, y, z } = a.eyes
    const start = h.now
    let sent = 0
    h.run(3000, () => {
      // Como el cliente: en el paso más cercano a su hora.
      if (sent < 24 && h.now - start >= sent * 110 - TICK / 2) {
        a.fireAt(x, y + 5, z - 5)
        sent++
      }
    })
    expect(a.codes()).toEqual(Array(24).fill(ActionCode.Ok))
    expect(a.player.inventory[0].extra).toBe(0)
    a.clear()
    a.say('Reload', {})
    h.run(2500)
    expect(a.player.inventory[0].extra).toBe(24)
    expect(countItem(a.player.inventory, ItemId.Ammo9mm)).toBe(76)
    a.clear()
    for (let i = 0; i < 3; i++) a.fireAt(x, y + 5, z - 5)
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Ok, ActionCode.TooFast, ActionCode.TooFast])
  })

  test('la lanza llega a 2,7 m y el machete no', () => {
    for (const [item, damage] of [[ItemId.Spear, 30], [ItemId.Machete, 0]] as const) {
      const { h, a, b } = armed(item, ItemId.Bandage, 0, 2.9)
      a.say('Swing', { yaw: 0, pitch: -0.2, time: Math.floor(h.game.core.time) })
      h.run(100)
      expect(a.codes()).toEqual([ActionCode.Ok])
      expect(100 - b.player.hp).toBe(damage)
    }
  })

  test.each([['jeringa', ItemId.Syringe, 1000, 50], ['botiquín', ItemId.Medkit, 4000, 100]] as const)(
    '%s: cura al terminar y se gasta', (_name, item, ms, hp) => {
      const { h, a } = armed(item, ItemId.Bandage, 0)
      a.player.hp = 10
      a.say('UseItem', { slot: 0 })
      h.run(ms - 100)
      expect(a.player.hp).toBe(10)
      h.run(200)
      expect(a.player.hp).toBe(hp)
      expect(countItem(a.player.inventory, item)).toBe(0)
      expect(countItem(a.player.inventory, ItemId.Bandage)).toBe(100)
    })
})

describe('inventario', () => {
  test('solo se elige de la barra rápida y mover mal no cambia nada', () => {
    const { h, a } = duel()
    const before = a.player.inventory
    a.say('SelectSlot', { slot: 6 })
    a.say('MoveItem', { from: 10, to: 11, count: 1 })
    a.say('MoveItem', { from: 7, to: 20, count: 60_000 })
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid, ActionCode.Invalid, ActionCode.Invalid])
    expect(a.player.inventory).toBe(before)
    expect(a.player.fire.slot).toBe(PISTOL)
  })
})

describe('construir', () => {
  const place = (c: Client, piece: PieceKind, targetId: number, socket: number, dz: number): void => {
    const { x, y, z } = c.player.state
    c.say('Build', { piece, targetId, socket, pos: { x, y, z: z + dz }, yaw: 0 })
  }

  test('sin madera, no; con madera se cobra justo; lejos, no', () => {
    const { h, a, b } = duel()
    a.player.inventory = takeItem(a.player.inventory, ItemId.Wood, 1000)!
    b.place(FLAT.x + 20, FLAT.z)
    a.select(PLAN)
    place(a, PieceKind.Foundation, 0, 0, -4)
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.NoResources])
    expect(h.game.core.pieces.size).toBe(0)

    const wood = addItem(createInventory(), ItemId.Wood, 1000).inventory
    const cost = 1000 - countItem(payFor(payFor(wood, PieceKind.Foundation)!, PieceKind.Wall)!, ItemId.Wood)
    a.player.inventory = addItem(a.player.inventory, ItemId.Wood, cost).inventory
    a.clear()
    place(a, PieceKind.Foundation, 0, 0, -15)
    place(a, PieceKind.Foundation, 0, 0, -4)
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.TooFar, ActionCode.Ok])
    const [base] = a.last('BuildAdd').pieces
    expect(b.last('BuildAdd').pieces[0]).toEqual(base)
    place(a, PieceKind.Wall, base.id, 0, 0)
    place(a, PieceKind.Wall, base.id, 1, 0)
    h.run(TICK)
    expect(a.codes().slice(2)).toEqual([ActionCode.Ok, ActionCode.NoResources])
    expect(h.game.core.pieces.size).toBe(2)
    expect(countItem(a.player.inventory, ItemId.Wood)).toBe(0)
    expect(base.owner).toBe(a.player.id)
  })

  test('sin el plano en la mano, no', () => {
    const { h, a } = duel()
    place(a, PieceKind.Foundation, 0, 0, -4)
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid])
    expect(countItem(a.player.inventory, ItemId.Wood)).toBe(1000)
  })

  test('se pone en ramas; de un piso que se queda sin pared no queda nada, y todos se enteran', () => {
    const { h, a, b } = duel()
    a.select(PLAN)
    place(a, PieceKind.Foundation, 0, 0, -4)
    h.run(TICK)
    const [base] = a.last('BuildAdd').pieces
    expect(base).toMatchObject({ tier: Tier.Twig, hp: 10 })
    place(a, PieceKind.DoorFrame, base.id, 2, 0)
    h.run(TICK)
    const [frame] = a.last('BuildAdd').pieces
    place(a, PieceKind.Door, frame.id, 6, 0)
    place(a, PieceKind.Floor, frame.id, 4, 0)
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Ok, ActionCode.Ok, ActionCode.Ok, ActionCode.Ok])
    const [door, floor] = a.all('BuildAdd').slice(-2).map((m) => m.pieces[0])
    expect(door).toMatchObject({ tier: Tier.Wood, hp: 200 })
    // Una bala de pistola rompe una pieza de ramas: el marco, y con él la puerta y el piso.
    a.clear()
    a.select(PISTOL)
    h.run(1000)
    const { x, y, z } = a.eyes
    a.fireAt(frame.pos.x + 1, frame.pos.y + 1.5, frame.pos.z, { x, y, z })
    h.run(200)
    expect([...h.game.core.pieces.keys()]).toEqual([base.id])
    for (const c of [a, b]) expect(c.all('BuildRemove').map((m) => m.id).sort()).toEqual([frame.id, door.id, floor.id].sort())
    expect([...h.game.core.dirtyPieces.removed].sort()).toEqual([frame.id, door.id, floor.id].sort())
  })

  test('con el plano en la mano no se ponen objetos ni cosas del mundo, y no cuestan nada', () => {
    const { h, a } = duel()
    a.select(PLAN)
    const before = a.player.inventory
    place(a, PieceKind.ToolCupboard, 0, FREE_SOCKET, -3)
    place(a, PieceKind.Recycler, 0, FREE_SOCKET, -3)
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid, ActionCode.Invalid])
    expect(a.player.inventory).toBe(before)
  })
})
