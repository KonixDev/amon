import { describe, expect, test } from 'bun:test'
import { RESOURCES, countItem } from '@amon/shared/game'
import { ActionCode, ItemId, PieceKind, Tier } from '@amon/shared/protocol'
import { PropKind, generateSector } from '@amon/shared/worldgen'
import type { PropRef } from '../src/game/terrain.ts'
import type { Client } from './harness.ts'
import { FLAT, Harness, SIZE, TICK, testWorld } from './harness.ts'

/** Un objeto de ese tipo, cerca del llano y sin otro a menos de 3 m. */
function findProp(kind: PropKind): { id: number; x: number; z: number } {
  const n = SIZE / 64
  const cx = Math.floor((FLAT.x + SIZE / 2) / 64)
  const cz = Math.floor((FLAT.z + SIZE / 2) / 64)
  for (let ring = 0; ring < n; ring++) {
    for (let sz = Math.max(0, cz - ring); sz <= Math.min(n - 1, cz + ring); sz++) {
      for (let sx = Math.max(0, cx - ring); sx <= Math.min(n - 1, cx + ring); sx++) {
        if (Math.max(Math.abs(sx - cx), Math.abs(sz - cz)) !== ring) continue
        const { props } = generateSector(testWorld(), sx, sz)
        for (let i = 0; i < props.count; i++) {
          if (props.kind[i] !== kind) continue
          let alone = true
          for (let j = 0; j < props.count; j++) {
            if (j !== i && Math.hypot(props.x[i] - props.x[j], props.z[i] - props.z[j]) < 3) alone = false
          }
          if (alone) return { id: (sz * n + sx) * 1024 + i, x: props.x[i], z: props.z[i] }
        }
      }
    }
  }
  throw new Error('no hay')
}

const swing = (c: Client, pitch = 0): void => {
  c.say('Swing', { yaw: 0, pitch, time: Math.floor(c.host.game.core.time) })
  c.host.run(1000)
}

describe('recursos', () => {
  test('talar: madera justa, aviso, tronco que deja de chocar, y vuelve a los 20–40 min', () => {
    const { id, x, z } = findProp(PropKind.PineA)
    const h = new Harness()
    const c = h.join('Ana', 1)
    c.place(x, z + 1.3)
    c.select(1)
    const { total } = RESOURCES[PropKind.PineA]
    const before = countItem(c.player.inventory, ItemId.Wood)
    for (let i = 0; i < 6; i++) swing(c)
    expect(countItem(c.player.inventory, ItemId.Wood) - before).toBe(total)
    expect(c.all('Gathered').map((g) => g.count)).toEqual([20, 20, 20, 20, 20, 20])
    expect(c.last('ResourceState').resources).toEqual([{ resourceId: id, hp: 0 }])
    expect(h.game.core.terrain.depleted.has(id)).toBe(true)
    c.clear()
    swing(c)
    expect(c.all('Gathered').length).toBe(0)

    // Llega alguien nuevo: se entera de que falta. Se va Ana.
    const b = h.hello('Beto', 2)
    b.place(x + 50, z)
    h.run(500)
    expect(b.all('ResourceState').flatMap((m) => m.resources)).toContainEqual({ resourceId: id, hp: 0 })
    c.place(FLAT.x, FLAT.z)
    h.game.core.worldMs += 25 * 60_000
    h.run(1100)
    expect(h.game.core.resources.has(id)).toBe(true)
    h.game.core.worldMs += 10 * 60_000
    h.run(1100)
    expect(h.game.core.resources.has(id)).toBe(false)
    expect(h.game.core.terrain.depleted.has(id)).toBe(false)
    expect(b.last('ResourceState').resources).toEqual([{ resourceId: id, hp: 255 }])
  })

  test('no vuelve a crecer al lado de una construcción', () => {
    const { id, x, z } = findProp(PropKind.PineA)
    const h = new Harness()
    const c = h.join('Ana', 1)
    c.place(x, z + 1.3)
    c.select(1)
    for (let i = 0; i < 6; i++) swing(c)
    c.place(FLAT.x, FLAT.z)
    const y = h.game.core.terrain.ground(x, z) ?? 0
    h.game.core.addPiece({ id: 999, piece: PieceKind.Foundation, tier: Tier.Wood, pos: { x: x + 5, y, z }, yaw: 0, hp: 250, owner: 0, state: 0 })
    h.game.core.worldMs += 120 * 60_000
    h.run(1100)
    expect(h.game.core.resources.get(id)?.remaining).toBe(0)
    h.game.core.removePiece(999)
    h.game.core.worldMs += 6 * 60_000
    h.run(1100)
    expect(h.game.core.resources.has(id)).toBe(false)
  })

  test('el que volvió a crecer mientras estabas lejos se corrige al volver', () => {
    const { id, x, z } = findProp(PropKind.PineA)
    const h = new Harness()
    const c = h.join('Ana', 1)
    c.place(x, z + 1.3)
    c.select(1)
    swing(c)
    c.place(x > 0 ? x - 500 : x + 500, z)
    h.run(500)
    c.clear()
    h.game.core.worldMs += 41 * 60_000
    h.run(1100)
    expect(c.all('ResourceState').length).toBe(0)
    c.place(x, z + 5)
    h.run(500)
    expect(c.last('ResourceState').resources).toEqual([{ resourceId: id, hp: 255 }])
  })

  test('arbusto: se busca por cercanía, mirando hacia él', () => {
    const { x, z } = findProp(PropKind.Bush)
    const h = new Harness()
    const c = h.join('Ana', 1)
    c.place(x, z + 1.5)
    const before = countItem(c.player.inventory, ItemId.Cloth)
    c.say('Swing', { yaw: Math.PI, pitch: 0, time: 0 })
    h.run(1000)
    expect(countItem(c.player.inventory, ItemId.Cloth)).toBe(before)
    swing(c, -0.5)
    expect(countItem(c.player.inventory, ItemId.Cloth) - before).toBe(5)
  })

  test('multiplicador del servidor, y lo que no entra queda en el árbol', () => {
    const { id, x, z } = findProp(PropKind.PineA)
    const h = new Harness({ gatherRate: 3 })
    const c = h.join('Ana', 1)
    c.place(x, z + 1.3)
    c.select(1)
    const before = countItem(c.player.inventory, ItemId.Wood)
    swing(c)
    expect(countItem(c.player.inventory, ItemId.Wood) - before).toBe(60)
    const left = h.game.core.resources.get(id)?.remaining
    expect(left).toBe(100)
    c.player.inventory = c.player.inventory.map((s) => (s.item === ItemId.None ? { item: ItemId.Rock, count: 1, extra: 0 } : s))
    c.player.inventory = c.player.inventory.map((s) => (s.item === ItemId.Wood ? { ...s, count: 1000 } : s))
    c.clear()
    swing(c)
    expect(c.codes()).toEqual([ActionCode.NoSpace])
    expect(h.game.core.resources.get(id)?.remaining).toBe(100)
  })
})

describe('administrador', () => {
  test('por chat solo con la identidad en la lista; por consola siempre', () => {
    const plain = new Harness({ kit: 'normal' })
    const p = plain.join('Ana', 1)
    p.say('Chat', { text: '/give Ana Wood 100' })
    plain.run(TICK)
    expect(countItem(p.player.inventory, ItemId.Wood)).toBe(0)

    const h = new Harness({ kit: 'normal', admins: [p.player.identity.slice(0, 16)] })
    const a = h.join('Ana', 1)
    const b = h.join('Beto Gómez', 2, 3)
    a.say('Chat', { text: '/give "beto gómez" wood 1500' })
    h.run(TICK)
    expect(countItem(b.player.inventory, ItemId.Wood)).toBe(1500)
    expect(b.all('ChatMsg').length).toBe(0)
    expect(h.game.command('time 18:30')).toContain('18:30')
    expect(a.last('DayTime').dayTime).toBeCloseTo(18.5 / 24, 4)
    h.game.command('say hola a todos')
    expect(b.last('ChatMsg')).toMatchObject({ from: '', text: 'hola a todos' })
    for (const line of ['time 99', 'give', 'give nadie wood', 'kick', 'nada', '', 'give Ana Wood -5', 'give Ana Wood NaN']) {
      expect(h.game.command(line).length).toBeGreaterThan(5)
    }
    h.game.command(`kick #${b.player.id} por molestar`)
    expect(b.last('Reject').detail).toContain('por molestar')
    expect(h.game.playerCount).toBe(1)
  })
})

describe('sectores', () => {
  test('un choque o un rayo dan lo mismo por grilla que recorriendo todo', () => {
    const h = new Harness()
    const c = h.join('Ana', 1)
    const { id, x, z } = findProp(PropKind.RockLarge)
    c.place(x, z)
    const { terrain } = h.game.core
    const prop: PropRef | null = terrain.prop(id)
    expect(prop?.kind).toBe(PropKind.RockLarge)
    const near: number[] = []
    terrain.forEachCollider(x + 1, z + 1, x + 1.1, z + 1.1, (found) => { near.push(found.id) })
    expect(near).toContain(id)
  })

  test('sin el sector el jugador espera; el paso no se pasa generando', () => {
    const h = new Harness()
    const c = h.hello('Ana', 1)
    const { terrain } = h.game.core
    const start = { ...c.player.state }
    expect(terrain.ground(start.x, start.z)).toBeNull()
    c.input(1)
    h.run(TICK)
    expect(c.player.state).toEqual(start)
    h.run(3000)
    expect(terrain.pending).toBe(0)
    expect(terrain.ground(start.x, start.z)).not.toBeNull()
  })
})
