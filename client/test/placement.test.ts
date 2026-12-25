import { describe, expect, test } from 'bun:test'
import { ActionCode, ItemId, PieceKind, PieceState, Tier } from '@amon/shared/protocol'
import type { BuildPiece } from '@amon/shared/protocol'
import { addItem, applySpread, createInventory } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import { PropKind } from '@amon/shared/worldgen'
import { previewPlacement } from '../src/game/placement.ts'
import { Projectiles } from '../src/game/projectiles.ts'
import { ClientWorld } from '../src/game/world.ts'
import type { WorldView } from '../src/game/world.ts'

const rich = addItem(createInventory(), ItemId.Wood, 500).inventory
const flat: WorldView = { ground: () => 0, propsNear: () => {}, world: null }
const foundation: BuildPiece = { id: 9, piece: PieceKind.Foundation, tier: Tier.Wood, pos: { x: 0, y: 0, z: -4 }, yaw: 0, hp: 250, owner: 1, state: 0 }

function look(world: ClientWorld, piece: PieceKind, yaw: number, pitch: number, inventory: Inventory = rich, turn = 0) {
  const builder = { x: 0, y: 0, z: 0 }
  return previewPlacement(piece, { x: 0, y: 1.65, z: 0, yaw, pitch }, turn, world.allPieces(), {
    world, builder, inventory, piece: (id) => world.piece(id), structures: world.structures,
    forEachPiece: (x, z, reach, cb) => { world.forEachPiece(x, z, reach, cb) }, forEachPlayer: (cb) => { cb({ ...builder, crouching: false }) },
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

  test('la escalera sube alejándose de quien mira, y con R gira', () => {
    const world = new ClientWorld(() => flat)
    world.addPiece(foundation)
    const steps = look(world, PieceKind.Stairs, 0, -0.4)
    expect(steps.result).toMatchObject({ ok: true, transform: { x: 0, z: -4, yaw: 0 } })
    const { transform } = look(world, PieceKind.Stairs, 0, -0.4, rich, Math.PI / 2).result
    expect(transform!.yaw).toBeCloseTo(Math.PI / 2, 5)
  })
})

test('mundo: una pieza que vuelve a llegar sigue sosteniendo a las demás, y la puerta abierta cambia de forma', () => {
  const world = new ClientWorld(() => flat)
  const wall: BuildPiece = { ...foundation, id: 10, piece: PieceKind.DoorFrame, pos: { x: 0, y: 0.3, z: -5.5 } }
  const door: BuildPiece = { ...foundation, id: 11, piece: PieceKind.Door, pos: { x: -0.55, y: 0.3, z: -5.5 } }
  // Al revés de como se construyó: por red pueden llegar en cualquier orden.
  for (const piece of [door, wall, foundation]) world.addPiece(piece)
  expect([9, 10, 11].map((id) => world.structures.of(id))).toEqual([100, 90, 81])
  world.addPiece({ ...foundation, hp: 5 })
  expect(world.structures.of(11)).toBe(81)
  world.removePiece(9)
  expect(world.structures.of(11)).toBe(0)
  world.addPiece(foundation)
  expect(world.structures.of(11)).toBe(81)

  const blocksDoorway = (): boolean => {
    let found = false
    world.forEachCollider(-0.1, -5.6, 0.1, -5.4, (c) => { found ||= c.id === 11 && Math.abs(c.x) < 0.1 })
    return found
  }
  expect(blocksDoorway()).toBe(true)
  world.addPiece({ ...door, state: PieceState.Open })
  expect(blocksDoorway()).toBe(false)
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

test('perdigones: cada uno propio se reconoce con el suyo y no se dibuja dos veces', () => {
  const removed: number[] = []
  const shots = new Projectiles({ setProjectile: () => {}, removeProjectile: (id) => { removed.push(id) } })
  const origin = { x: 0, y: 1.6, z: 0 }
  const dirs = Array.from({ length: 12 }, (_, pellet) => {
    const out = { x: 0, y: 0, z: 0 }
    applySpread({ x: 0, y: 0, z: -1 }, 0.045, 3, out, pellet)
    return out
  })
  for (const dir of dirs) shots.shoot(ItemId.Shotgun, origin, dir, origin, 0)
  // El servidor los anuncia un poco más tarde y algo caídos.
  dirs.forEach((dir, i) => { shots.enter(100 + i, ItemId.Shotgun, origin, { x: dir.x * 300, y: dir.y * 300 - 0.6, z: dir.z * 300 }, 60) })
  expect(shots.count).toBe(12)
  // El quinto del servidor es el quinto propio.
  shots.leave(104, 80)
  expect(removed).toEqual([-5])
  expect(shots.count).toBe(11)
})
