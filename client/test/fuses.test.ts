import { describe, expect, test } from 'bun:test'
import { PerspectiveCamera, PointLight, Texture } from 'three'
import type { Object3D } from 'three'
import { RADIUS_BUILDINGS } from '@amon/shared/config'
import { addItem, createInventory } from '@amon/shared/game'
import { ActionCode, FREE_SOCKET, ImpactKind, ItemId, PieceKind, Tier, decodeServer, encodeServer } from '@amon/shared/protocol'
import type { BuildPiece, ServerMessage } from '@amon/shared/protocol'
import type { EntityHost } from '../src/render/api.ts'
import { Effects } from '../src/render/entities/effects.ts'
import { FuseTracker, fuseIntervalMs, fuseState } from '../src/game/fuses.ts'
import { previewObject } from '../src/game/placement.ts'
import { GameSession } from '../src/game/session.ts'
import { Store, initialState } from '../src/game/state.ts'
import { ClientWorld } from '../src/game/world.ts'
import type { WorldView } from '../src/game/world.ts'

describe('mechas de explosivos', () => {
  test('el pitido se acelera a medida que avanza la mecha conocida', () => {
    expect(fuseIntervalMs(0)).toBeGreaterThan(fuseIntervalMs(0.5))
    expect(fuseIntervalMs(0.5)).toBeGreaterThan(fuseIntervalMs(1))
    const early = fuseState(1000, 10_000, 1500)
    const late = fuseState(1000, 10_000, 9500)
    expect(early.remainingMs).toBe(9500)
    expect(late.remainingMs).toBe(1500)
    expect(late.intervalMs).toBeLessThan(early.intervalMs)
  })

  test('un explosivo que ya estaba al entrar titila parejo y sin número', () => {
    const a = fuseState(null, 10_000, 100)
    const b = fuseState(null, 10_000, 350)
    const c = fuseState(null, 10_000, 9500)
    expect(a.remainingMs).toBeNull()
    expect(c.remainingMs).toBeNull()
    expect(a.intervalMs).toBe(c.intervalMs)
    expect(a.lit).not.toBe(b.lit)
  })

  test('FuseTracker acelera los pitidos con el tiempo y limpia al borrarse', () => {
    const tracker = new FuseTracker()
    tracker.add(1, PieceKind.HomemadeBomb, { x: 0, y: 1, z: -2 }, Math.PI, 0, true)
    const beeps: number[] = []
    for (let t = 0; t <= 6000; t += 50) {
      tracker.step(t, () => { beeps.push(t) })
    }
    expect(beeps.length).toBeGreaterThan(10)
    const firstGap = (beeps[1] ?? 0) - (beeps[0] ?? 0)
    const lastGap = (beeps.at(-1) ?? 0) - (beeps.at(-2) ?? 0)
    expect(lastGap).toBeLessThan(firstGap / 2)
    tracker.remove(1)
    expect(tracker.size).toBe(0)
  })
})

describe('vista previa de explosivos en pared', () => {
  const flat: WorldView = { ground: () => 0, propsNear: () => {}, world: null }

  test('pegado a una pared usa socket 255 y -z apunta hacia afuera', () => {
    const world = new ClientWorld(() => flat)
    const wall: BuildPiece = { id: 10, piece: PieceKind.Wall, tier: Tier.Stone, pos: { x: 0, y: 0, z: -3 }, yaw: 0, hp: 500, owner: 1, state: 0 }
    world.addPiece(wall)
    const inv = addItem(createInventory(), ItemId.ExplosiveCharge, 2).inventory
    const builder = { x: 0, y: 0, z: 0 }
    const preview = previewObject(PieceKind.ExplosiveCharge, { x: 0, y: 1.65, z: 0, yaw: 0, pitch: 0 }, 0, {
      world, builder, inventory: inv, piece: (id) => world.piece(id), structures: world.structures,
      forEachPiece: (x, z, reach, cb) => { world.forEachPiece(x, z, reach, cb) },
      forEachPlayer: (cb) => { cb({ ...builder, crouching: false }) },
    })
    expect(preview.result.ok).toBe(true)
    expect(preview.request.socket).toBe(FREE_SOCKET)
    expect(preview.request.targetId).toBe(10)
    // El jugador está en z = 0 mirando hacia -z a la pared en z = -3: la normal apunta a +z.
    // `-z` local girado por `yaw` es (-sin(yaw), 0, -cos(yaw)): tiene que dar (0, 0, +1).
    const yaw = preview.result.transform!.yaw
    expect(-Math.sin(yaw)).toBeCloseTo(0, 4)
    expect(-Math.cos(yaw)).toBeCloseTo(1, 4)
  })

  test('colocable sin línea de vista hasta el punto de apoyo marca Obstructed', () => {
    const world = new ClientWorld(() => flat)
    // Media pared frente al jugador (z = -1.5, altura 1.5 m) y una pared más atrás (z = -3):
    // al apuntar arriba de la media pared hacia la pared de atrás, el apoyo cae al pie de la pared de atrás,
    // pero la media pared tapa la línea de vista desde los ojos hasta el suelo de atrás.
    const half: BuildPiece = { id: 10, piece: PieceKind.HalfWall, tier: Tier.Wood, pos: { x: 0, y: 0, z: -1.5 }, yaw: 0, hp: 250, owner: 1, state: 0 }
    const back: BuildPiece = { id: 11, piece: PieceKind.Wall, tier: Tier.Wood, pos: { x: 0, y: 0, z: -3.2 }, yaw: 0, hp: 250, owner: 1, state: 0 }
    world.addPiece(half)
    world.addPiece(back)
    const inv = addItem(createInventory(), ItemId.SmallBox, 1).inventory
    const builder = { x: 0, y: 0, z: 0 }
    const preview = previewObject(PieceKind.SmallBox, { x: 0, y: 1.65, z: 0, yaw: 0, pitch: 0.05 }, 0, {
      world, builder, inventory: inv, piece: (id) => world.piece(id), structures: world.structures,
      forEachPiece: (x, z, reach, cb) => { world.forEachPiece(x, z, reach, cb) },
      forEachPlayer: (cb) => { cb({ ...builder, crouching: false }) },
    })
    expect(preview.result).toMatchObject({ ok: false, code: ActionCode.Obstructed })
  })
})

test('un explosivo que entra por cercanía en el borde del radio titila parejo; uno puesto cerca acelera', () => {
  Object.assign(globalThis, { document: { pointerLockElement: null } })
  const ui = new Store(initialState())
  const session = new GameSession({
    url: 'ws://localhost:1/ws', credentials: { name: 'Ana', password: '', token: new Uint8Array(32) }, quality: 'low', scripted: true,
    container: {} as HTMLElement,
  }, ui, () => {})
  session['running'] = true
  session['scenerySyncUntil'] = 0
  const send = (message: ServerMessage): void => {
    const arrived = decodeServer(encodeServer(message))
    if (!arrived || arrived.type === 'Welcome' || arrived.type === 'Reject' || arrived.type === 'Pong') throw new Error('inesperado')
    session['receive'](arrived)
  }
  const farBomb: BuildPiece = {
    id: 30, piece: PieceKind.ExplosiveCharge, tier: Tier.Wood,
    pos: { x: RADIUS_BUILDINGS - 6, y: 1, z: 0 }, yaw: 0, hp: 50, owner: 2, state: 0,
  }
  const nearBomb: BuildPiece = {
    id: 31, piece: PieceKind.ExplosiveCharge, tier: Tier.Wood,
    pos: { x: 0, y: 1, z: -3 }, yaw: 0, hp: 50, owner: 2, state: 0,
  }
  send({ type: 'BuildAdd', pieces: [farBomb] })
  send({ type: 'BuildAdd', pieces: [nearBomb] })
  expect(session['fuses'].get(30)?.startedAt).toBeNull()
  expect(session['fuses'].get(31)?.startedAt).not.toBeNull()
})

test('diez explosiones juntas reusan el cupo fijo sin crear luces ni trabar el cuadro', () => {
  const objects = new Set<Object3D>()
  const host: EntityHost = {
    scene: null as never, camera: new PerspectiveCamera(), quality: 'medium', ground: () => 0,
    add: (o) => { objects.add(o) }, remove: (o) => { objects.delete(o) },
  }
  const effects = new Effects(host, new Texture())
  const before = objects.size
  const start = performance.now()
  for (let i = 0; i < 10; i++) effects.impact(ImpactKind.Explosion, i * 2, 1, -5)
  for (let f = 0; f < 60; f++) effects.update(1 / 60)
  const elapsed = performance.now() - start
  expect(objects.size).toBe(before)
  expect([...objects].filter((o) => o instanceof PointLight)).toHaveLength(0)
  expect(elapsed).toBeLessThan(100)
  effects.dispose()
  expect(objects.size).toBe(0)
})
