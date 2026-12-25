import { describe, expect, test } from 'bun:test'
import { ActionCode, ItemId, PieceKind, Tier } from '@amon/shared/protocol'
import type { BuildPiece } from '@amon/shared/protocol'
import { addItem, createInventory } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import { PropKind } from '@amon/shared/worldgen'
import { previewPlacement } from '../src/game/placement.ts'
import { Projectiles } from '../src/game/projectiles.ts'
import { ClientWorld } from '../src/game/world.ts'
import type { WorldView } from '../src/game/world.ts'

const rich = addItem(createInventory(), ItemId.Wood, 500).inventory
const flat: WorldView = { ground: () => 0, propsNear: () => {}, world: null }
const foundation: BuildPiece = { id: 9, piece: PieceKind.Foundation, tier: Tier.Wood, pos: { x: 0, y: 0, z: -4 }, yaw: 0, hp: 250, owner: 1, state: 0 }

function look(world: ClientWorld, piece: PieceKind, yaw: number, pitch: number, inventory: Inventory = rich) {
  const builder = { x: 0, y: 0, z: 0 }
  return previewPlacement(piece, { x: 0, y: 1.65, z: 0, yaw, pitch }, 0, world.allPieces(), {
    world, builder, inventory, piece: (id) => world.piece(id), forEachPlayer: (cb) => { cb({ ...builder, crouching: false }) },
  })
}

describe('vista previa', () => {
  test('el cimiento suelto va donde se mira; sin madera se ve en rojo con el motivo', () => {
    const world = new ClientWorld(() => flat)
    expect(look(world, PieceKind.Foundation, 0, -0.4).result).toMatchObject({ ok: true })
    expect(look(world, PieceKind.Foundation, 0, -0.4, createInventory()).result).toMatchObject({ ok: false, code: ActionCode.NoResources })
    expect(look(world, PieceKind.Wall, 0, -0.4).result).toMatchObject({ ok: false, code: ActionCode.NoSnap })
  })

  test('la pared encastra en el borde que se mira y no repite el ocupado', () => {
    const world = new ClientWorld(() => flat)
    world.addPiece(foundation)
    const near = look(world, PieceKind.Wall, 0, -0.55)
    expect(near.request).toMatchObject({ targetId: 9, socket: 2 })
    expect(near.result.ok).toBe(true)
    // El primero pega en el piso cerca del borde de atrás; el segundo pasa apenas por encima, sin tocar nada.
    for (const pitch of [-0.26, -0.24]) {
      expect(look(world, PieceKind.Wall, 0, pitch).request).toMatchObject({ targetId: 9, socket: 0 })
    }
    const { transform } = near.result
    world.addPiece({ ...foundation, id: 10, piece: PieceKind.Wall, pos: { x: transform!.x, y: transform!.y, z: transform!.z }, yaw: transform!.yaw })
    const next = look(world, PieceKind.Wall, 0, -0.55)
    expect(next.result.ok).toBe(true)
    expect(next.request).not.toMatchObject({ targetId: 9, socket: 2 })
  })
})

test('mundo: un árbol con el centro afuera del rectángulo igual choca, y una pieza borrada deja de chocar', () => {
  const tree = { resourceId: 5, kind: PropKind.RockLarge, x: 3, y: 10, z: 0, yaw: 0, scale: 1 }
  const world = new ClientWorld(() => ({
    ...flat, propsNear: (x0, z0, x1, z1, cb) => { if (tree.x > x0 && tree.x < x1 && tree.z > z0 && tree.z < z1) cb(tree) },
  }))
  const ids = (reach: number): number[] => {
    const found: number[] = []
    world.forEachCollider(-reach, -reach, reach, reach, (c) => { found.push(c.id) })
    return found
  }
  expect(ids(1.5)).toEqual([5])
  expect(ids(1)).toEqual([])
  world.addPiece({ ...foundation, pos: { x: 0, y: 0, z: 0 } })
  expect(ids(1)).toEqual([9])
  world.removePiece(9)
  expect(ids(1)).toEqual([])
})

test('proyectiles: el tiro propio no se duplica cuando el servidor lo anuncia; la flecha queda clavada', () => {
  const drawn = new Set<number>()
  const shots = new Projectiles({ setProjectile: (id) => { drawn.add(id) }, removeProjectile: (id) => { drawn.delete(id) } })
  const world = new ClientWorld(() => flat)
  const origin = { x: 0, y: 1.6, z: 0 }
  shots.shoot(ItemId.Bow, origin, { x: 0, y: 0, z: -1 }, origin, 0)
  shots.enter(50, ItemId.Bow, { x: 0, y: 1.6, z: -2 }, { x: 0, y: -0.4, z: -55 }, 60)
  expect(shots.count).toBe(1)
  shots.enter(51, ItemId.Arrow, origin, { x: 55, y: 0, z: 0 }, 60)
  expect(shots.count).toBe(2)
  for (let i = 0; i < 60; i++) shots.step(1 / 30, world, 100 + i * 33)
  shots.leave(50, 2100)
  shots.draw(1)
  expect(drawn.size).toBe(2)
  shots.step(1 / 30, world, 60_000)
  expect(drawn.size).toBe(0)
})
