import { describe, expect, test } from 'bun:test'
import { PIECES, addItem, countItem, createInventory } from '@amon/shared/game'
import { ActionCode, Button, EntityKind, HitZone, ItemId, PieceKind, Tier } from '@amon/shared/protocol'
import type { Client } from './harness.ts'
import { FLAT, Harness, TICK } from './harness.ts'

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
  h.game.core.addPiece({ id, piece: PieceKind.Wall, tier: Tier.Wood, pos: { x, y, z }, yaw: 0, hp, owner: 0 })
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
    expect(h.game.core.pieces.get(id)?.hp).toBe(246)
    expect(b.last('BuildUpdate')).toMatchObject({ id, hp: 246 })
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
    const id = wall(h, x, z - 1.5, y, 20)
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
    b.place(FLAT.x + 20, FLAT.z)
    a.select(PLAN)
    place(a, PieceKind.Foundation, 0, 0, -4)
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.NoResources])
    expect(h.game.core.pieces.size).toBe(0)

    const cost = PIECES[PieceKind.Foundation].cost[Tier.Wood][0].count + PIECES[PieceKind.Wall].cost[Tier.Wood][0].count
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
    a.player.inventory = addItem(a.player.inventory, ItemId.Wood, 100).inventory
    place(a, PieceKind.Foundation, 0, 0, -4)
    h.run(TICK)
    expect(a.codes()).toEqual([ActionCode.Invalid])
    expect(countItem(a.player.inventory, ItemId.Wood)).toBe(100)
  })
})
