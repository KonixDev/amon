import { describe, expect, test } from 'bun:test'
import { Button } from '@amon/shared/protocol'
import type { SelfState } from '@amon/shared/protocol'
import { createPlayerState, playerFlags, stepPlayer } from '@amon/shared/sim'
import type { CollisionWorld, PlayerState } from '@amon/shared/sim'
import { Predictor, STEP } from '../src/game/prediction.ts'
import type { NumberedInput } from '../src/game/prediction.ts'

const hills = (x: number, z: number): number => 20 + Math.sin(x * 0.11) * 1.5 + Math.cos(z * 0.09)
function makeWorld(wallAt: number | null = null, ground: CollisionWorld['ground'] = hills): CollisionWorld {
  return {
    size: 2048, ground, water: () => null,
    forEachCollider: (_x0, minZ, _x1, maxZ, cb) => {
      if (wallAt !== null && minZ < wallAt + 1 && maxZ > wallAt - 1) {
        cb({ kind: 'box', x: 0, y: 21, z: wallAt, yaw: 0, hx: 50, hy: 6, hz: 0.1, id: 1 })
      }
    },
  }
}
const selfOf = (s: PlayerState): SelfState => ({
  pos: { x: s.x, y: s.y, z: s.z }, vel: { x: s.vx, y: s.vy, z: s.vz }, flags: playerFlags(s, false, false),
  hp: 100, hunger: 250, thirst: 250,
})

/** Servidor falso: cola de ida y de vuelta con atraso; los estados llegan amontonados cuando `burst` > 1. */
function play(opts: { oneWay: number; burst: number; seconds: number; server?: CollisionWorld; client?: CollisionWorld }) {
  const serverWorld = opts.server ?? makeWorld()
  const clientWorld = opts.client ?? serverWorld
  const server = createPlayerState(0, 30, 0)
  for (let i = 0; i < 90; i++) stepPlayer(server, { buttons: 0, yaw: 0, pitch: 0 }, STEP, serverWorld)
  const me = new Predictor()
  me.reset(server.x, server.y, server.z)
  me.state.grounded = true
  const up: { at: number; input: NumberedInput }[] = []
  const down: { at: number; self: SelfState; ack: number }[] = []
  let ack = 0
  let tick = 0
  let worst = 0
  let jump = 0
  const view = { x: 0, y: 0, z: 0, eyes: 0 }
  me.view(1, 0, view)
  let last = { ...view }
  for (let ms = 0; ms < opts.seconds * 1000; ms += 1000 / 30) {
    tick++
    while (down.length > 0 && down[0].at <= ms) {
      const { self, ack: seq } = down.shift()!
      me.reconcile(self, seq, clientWorld)
      worst = Math.max(worst, me.lastError)
    }
    const t = ms / 1000
    const buttons = Button.Forward | (tick % 90 < 45 ? Button.Run : 0) | (tick % 70 === 0 ? Button.Jump : 0) | (tick % 130 > 100 ? Button.Left : 0)
    const sent = me.step({ buttons, yaw: Math.sin(t) * 0.8, pitch: 0 }, clientWorld)
    if (sent) up.push({ at: ms + opts.oneWay, input: sent })
    while (up.length > 0 && up[0].at <= ms) {
      const { input } = up.shift()!
      stepPlayer(server, input, STEP, serverWorld)
      ack = input.seq
    }
    // `burst` estados salen juntos: el último trae todo y los anteriores llegan viejos.
    const at = ms + opts.oneWay
    down.push({ at: opts.burst > 1 ? Math.ceil(at / (opts.burst * 50)) * opts.burst * 50 : at, self: selfOf(server), ack })
    me.view(1, STEP, view)
    jump = Math.max(jump, Math.hypot(view.x - last.x, view.y - last.y, view.z - last.z))
    last = { ...view }
  }
  return { me, server, worst, jump, view }
}

describe('predicción', () => {
  test('con 150 ms y llegada a ráfagas, repetir las entradas da exactamente lo mismo que el servidor', () => {
    const { me, worst } = play({ oneWay: 75, burst: 4, seconds: 12 })
    expect(worst).toBe(0)
    expect(me.corrections).toBe(0)
    expect(me.unconfirmed).toBeGreaterThan(3)
    expect(Math.hypot(me.state.x, me.state.z)).toBeGreaterThan(20)
  })

  test('una pared que el cliente no conocía: corrige sin saltos y termina de su lado', () => {
    const server = makeWorld(-8)
    const { me, jump, worst } = play({ oneWay: 75, burst: 2, seconds: 5, server, client: makeWorld() })
    expect(worst).toBeGreaterThan(0.1)
    expect(me.state.z).toBeGreaterThan(-10)
    // Corriendo se avanza 0,19 m por paso (y el salto sube 0,2): nada de tirones.
    expect(jump).toBeLessThan(0.5)
  })

  test('una diferencia chica se borra de a poco; una de más de 3 m va directo', () => {
    const world = makeWorld(null, () => 0)
    const me = new Predictor()
    me.reset(0, 0, 0)
    const view = { x: 0, y: 0, z: 0, eyes: 0 }
    const at = (x: number): SelfState => ({ pos: { x, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, flags: 1, hp: 100, hunger: 0, thirst: 0 })
    me.reconcile(at(0.5), 0, world)
    me.view(1, 0, view)
    expect(view.x).toBeCloseTo(0, 5)
    me.view(1, 0.09, view)
    expect(view.x).toBeGreaterThan(0.25)
    for (let i = 0; i < 60; i++) me.view(1, 1 / 60, view)
    expect(view.x).toBeCloseTo(0.5, 2)
    me.reconcile(at(10), 0, world)
    me.view(1, 0, view)
    expect(view.x).toBe(10)
  })

  test('sin el sector propio espera: ni se mueve ni gasta números', () => {
    const me = new Predictor()
    me.reset(5, 50, 5)
    expect(me.step({ buttons: Button.Forward, yaw: 0, pitch: 0 }, makeWorld(null, () => null))).toBeNull()
    expect(me.state).toMatchObject({ x: 5, y: 50, z: 5 })
    expect(me.step({ buttons: 0, yaw: 0, pitch: 0 }, makeWorld())?.seq).toBe(1)
  })

  test('un estado más viejo que el último no lo hace retroceder', () => {
    const world = makeWorld(null, () => 0)
    const me = new Predictor()
    me.reset(0, 0, 0)
    const at = (x: number): SelfState => ({ pos: { x, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, flags: 1, hp: 100, hunger: 0, thirst: 0 })
    for (let i = 0; i < 5; i++) me.step({ buttons: 0, yaw: 0, pitch: 0 }, world)
    me.reconcile(at(1), 5, world)
    me.reconcile(at(0), 3, world)
    expect(me.state.x).toBe(1)
  })
})
