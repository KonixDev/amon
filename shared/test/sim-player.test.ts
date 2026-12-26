import { describe, expect, test } from 'bun:test'
import { Button, decodeServer, encodeServer } from '../src/protocol/index.ts'
import {
  createPlayerState, playerFlags, propColliderAt, restorePlayer, stepPlayer,
} from '../src/sim/index.ts'
import type { Collider, PlayerState } from '../src/sim/index.ts'
import { createWorld, findSpawn, generateSector, groundFromHeights, waterLevelAt } from '../src/worldgen/index.ts'
import type { SectorData } from '../src/worldgen/index.ts'
import { flatDistanceTo } from '../src/game/index.ts'
import { DT, box, cylinder, makeWorld, prism, standing, walk } from './sim-world.ts'

const { Forward, Back, Left, Right, Jump, Run, Crouch, Aim } = Button
const LEFT_90 = Math.PI / 2

/** Segundos en hacer 100 m, ya lanzado. */
function secondsFor100m(buttons: number): number {
  const world = makeWorld()
  const s = standing(world, 0, 300)
  walk(world, s, buttons, 0.3, 30)
  const x0 = s.x
  const z0 = s.z
  let steps = 0
  while (Math.hypot(s.x - x0, s.z - z0) < 100) {
    walk(world, s, buttons, 0.3, 1)
    steps++
  }
  return steps * DT
}

describe('velocidad en 100 m', () => {
  test.each([
    ['caminar', Forward, 31.25],
    ['correr', Forward | Run, 17.24],
    ['agachado', Forward | Crouch, 62.5],
    ['diagonal caminando', Forward | Left, 31.25],
    ['diagonal corriendo', Forward | Right | Run, 17.24],
    ['para atrás no se corre', Back | Run, 31.25],
    ['apuntando no se corre', Forward | Run | Aim, 31.25],
    ['agachado no se corre', Forward | Run | Crouch, 62.5],
  ])('%s', (_name, buttons, seconds) => {
    expect(Math.abs(secondsFor100m(buttons) - seconds)).toBeLessThan(0.06)
  })

  // Antes empataba con correr (17,24 s): ahora cada caída se come parte del envión.
  test('saltar sin parar es más lento que correr', () => {
    const seconds = secondsFor100m(Forward | Run | Jump)
    expect(seconds).toBeGreaterThan(17.3)
    expect(seconds).toBeLessThan(21)
  })

  // Antes llegaba a 5,8 m/s y frenaba en 7 pasos: el cuerpo no pesaba.
  test('camina en 0,2 s, corre en 0,7 s y frena de correr en 1,2 m', () => {
    const world = makeWorld()
    const s = standing(world, 0, 0)
    walk(world, s, Forward | Run, 0, 6)
    expect(s.vz).toBeCloseTo(-3.2, 1)
    walk(world, s, Forward | Run, 0, 7)
    expect(s.vz).toBeGreaterThan(-5.79)
    walk(world, s, Forward | Run, 0, 8)
    expect(s.vz).toBeCloseTo(-5.8, 3)
    const { z } = s
    walk(world, s, 0, 0, 13)
    expect(s.vz).toBe(0)
    expect(z - s.z).toBeGreaterThan(0.95)
    expect(z - s.z).toBeLessThan(1.25)
  })

  test('caer de 3 m corriendo se come más de un tercio del envión', () => {
    const world = makeWorld()
    const s = createPlayerState(0, 3, 0)
    s.vz = -5.8
    walk(world, s, 0, 0, 30, () => { if (s.grounded && s.vz < -3.6) throw new Error(`cayó a ${s.vz}`) })
    expect(s.grounded).toBe(true)
  })

  test('yaw 0 va a -z y girar a la izquierda, a -x', () => {
    const world = makeWorld()
    const a = standing(world, 0, 0)
    walk(world, a, Forward, 0, 30)
    expect(a.z).toBeLessThan(-2.5)
    expect(Math.abs(a.x)).toBeLessThan(1e-6)
    const b = standing(world, 0, 0)
    walk(world, b, Forward, LEFT_90, 30)
    expect(b.x).toBeLessThan(-2.5)
    const c = standing(world, 0, 0)
    walk(world, c, Right, 0, 30)
    expect(c.x).toBeGreaterThan(2.5)
  })
})

describe('salto y altura', () => {
  test('sube 1,1 m y dura 0,7 s', () => {
    const world = makeWorld()
    const s = standing(world, 0, 0)
    let top = 0
    let steps = 0
    walk(world, s, Jump, 0, 1)
    do {
      walk(world, s, 0, 0, 1)
      top = Math.max(top, s.y)
      steps++
    } while (!s.grounded)
    expect(top).toBeGreaterThan(1.05)
    expect(top).toBeLessThan(1.11)
    expect(Math.abs(steps * DT - 0.7)).toBeLessThan(0.07)
  })

  test('con un techo a 2 m no lo atraviesa', () => {
    const world = makeWorld(() => 0, [box(0, 2.1, 0, 2, 0.1, 2)])
    const s = standing(world, 0, 0)
    let top = 0
    walk(world, s, Jump, 0, 30, () => { top = Math.max(top, s.y) })
    expect(top).toBeCloseTo(0.2, 5)
  })

  test('agachado entra en un hueco de 1,3 m y no se levanta hasta salir', () => {
    const world = makeWorld(() => 0, [box(0, 2.3, 0, 1, 1, 1)])
    const s = standing(world, 0, 3)
    walk(world, s, Forward, 0, 60)
    expect(s.z).toBeCloseTo(1.35, 2)
    walk(world, s, Forward | Crouch, 0, 25)
    expect(Math.abs(s.z)).toBeLessThan(1)
    walk(world, s, 0, 0, 10)
    expect(s.crouching).toBe(true)
    walk(world, s, Forward, 0, 60)
    expect(s.z).toBeLessThan(-1.3)
    expect(s.crouching).toBe(false)
  })

  test('cayendo a máxima velocidad no atraviesa un techo de 0,1 m', () => {
    const world = makeWorld(() => 0, [box(0, 5, 0, 2, 0.05, 2)])
    const s = createPlayerState(0, 200, 0)
    walk(world, s, 0, 0, 300)
    expect(s.y).toBeCloseTo(5.05, 5)
    expect(s.grounded).toBe(true)
  })
})

describe('paredes', () => {
  test('una pared de 0,2 m no se atraviesa desde ningún ángulo, corriendo ni saltando', () => {
    for (let degrees = 0; degrees < 360; degrees += 15) {
      const yaw = (degrees * Math.PI) / 180
      const world = makeWorld(() => 0, [box(0, 1.5, 0, 50, 1.5, 0.1, yaw)])
      // Lado de la pared en que está: signo de la coordenada local z.
      const side = (s: PlayerState): number => s.x * Math.sin(yaw) + s.z * Math.cos(yaw)
      for (const turn of [-1.2, -0.5, 0, 0.5, 1.2]) {
        const s = standing(world, Math.sin(yaw) * 1.5, Math.cos(yaw) * 1.5)
        walk(world, s, Forward | Run | Jump, yaw + turn, 90, () => expect(side(s)).toBeGreaterThan(0.449))
      }
    }
  })

  test('de costado contra la pared resbala sin perder la velocidad que le queda', () => {
    // Cinco paredes seguidas de 3 m: las uniones no frenan.
    const world = makeWorld(() => 0, [-6, -3, 0, 3, 6].map((x) => box(x, 1.5, 0, 1.5, 1.5, 0.1)))
    const s = standing(world, 6, 1)
    walk(world, s, Forward, Math.PI / 4, 30)
    const from = s.x
    walk(world, s, Forward, Math.PI / 4, 60)
    // 2 s a 3,2 · sen 45° = 2,263 m/s.
    expect(from - s.x).toBeCloseTo(4.525, 1)
    expect(s.z).toBeCloseTo(0.45, 3)
  })

  test('rodea un tronco y la esquina de una caja', () => {
    const trunk = makeWorld(() => 0, [cylinder(0.1, 0, 0, 0.3, 8)])
    const a = standing(trunk, 0, 3)
    walk(trunk, a, Forward, 0, 90)
    expect(a.z).toBeLessThan(-2)
    const corner = makeWorld(() => 0, [box(1.2, 1, 0, 1, 1, 1)])
    const b = standing(corner, 0, 3)
    walk(corner, b, Forward, 0, 90)
    expect(b.z).toBeLessThan(-2)
  })

  test('en un rincón se queda quieto y sale', () => {
    const world = makeWorld(() => 0, [box(0, 1.5, 0, 1.5, 1.5, 0.1), box(1.5, 1.5, 1.5, 0.1, 1.5, 1.5)])
    const s = standing(world, 0.5, 1)
    walk(world, s, Forward | Run, -Math.PI / 4, 60)
    expect(s.x).toBeCloseTo(1.05, 3)
    expect(s.z).toBeCloseTo(0.45, 3)
    walk(world, s, Back, -Math.PI / 4, 30)
    expect(s.x).toBeLessThan(0)
  })

  test('encerrado entre cuatro paredes, un minuto de entradas al azar no lo saca', () => {
    const world = makeWorld(() => 0, [
      box(0, 1.5, -1.5, 1.5, 1.5, 0.1), box(0, 1.5, 1.5, 1.5, 1.5, 0.1),
      box(-1.5, 1.5, 0, 1.5, 1.5, 0.1, LEFT_90), box(1.5, 1.5, 0, 1.5, 1.5, 0.1, LEFT_90),
    ])
    const s = standing(world, 0, 0)
    const random = lcg(3)
    for (let i = 0; i < 1800; i++) {
      walk(world, s, random() & 127, (random() % 628) / 100, 1)
      expect(Math.max(Math.abs(s.x), Math.abs(s.z))).toBeLessThan(1.06)
    }
  })
})

describe('subirse a las cosas', () => {
  test('escalón: 0,45 m sube solo, 0,5 m no', () => {
    const low = makeWorld(() => 0, [box(0, 0.22, -3, 2, 0.22, 2)])
    const a = standing(low, 0, 0)
    walk(low, a, Forward, 0, 30)
    expect(a.y).toBeCloseTo(0.44, 5)
    const high = makeWorld(() => 0, [box(0, 0.25, -3, 2, 0.25, 2)])
    const b = standing(high, 0, 0)
    walk(high, b, Forward, 0, 60)
    expect(b.y).toBe(0)
    expect(b.z).toBeCloseTo(-0.65, 3)
  })

  test('se sube a un cimiento por el lado alto de la pendiente y no por el bajo', () => {
    // Terreno que sube 0,3 m por metro hacia -z; piso del cimiento a 0,65 m.
    const world = makeWorld((_x, z) => -z * 0.3, [box(0, -0.15, 0, 1.5, 0.8, 1.5)])
    const fromAbove = standing(world, 0, -4)
    walk(world, fromAbove, Forward, Math.PI, 36)
    expect(fromAbove.y).toBeCloseTo(0.65, 5)
    const fromBelow = standing(world, 0, 4)
    walk(world, fromBelow, Forward, 0, 60)
    expect(fromBelow.z).toBeCloseTo(1.85, 2)
  })

  test('salta a una roca de 0,8 m y queda parado arriba', () => {
    const world = makeWorld(() => 0, [cylinder(0, -0.9, -2.5, 0.9, 1.7)])
    const s = standing(world, 0, 0)
    walk(world, s, Forward, 0, 15)
    walk(world, s, Forward | Jump, 0, 1)
    walk(world, s, Forward, 0, 12)
    walk(world, s, 0, 0, 20)
    expect(s.y).toBeCloseTo(0.8, 5)
    expect(s.grounded).toBe(true)
  })
})

describe('terreno', () => {
  const ramp = (degrees: number) => {
    const k = Math.tan((degrees * Math.PI) / 180)
    return makeWorld((_x, z) => Math.max(0, -z) * k)
  }

  // Antes subía a 5,8 m/s como si fuera llano; la cuesta de 45° ahora saca el 40 %.
  test('sube 45° más lento que en el llano y pegado al piso', () => {
    const world = ramp(45)
    const s = standing(world, 0, -1)
    walk(world, s, Forward | Run, 0, 60, () => expect(s.grounded).toBe(true))
    expect(s.z).toBeLessThan(-7)
    expect(s.z).toBeGreaterThan(-8.5)
    expect(s.y).toBeCloseTo(-s.z, 3)
  })

  test('55° no se sube, ni corriendo ni a los saltos', () => {
    const world = ramp(55)
    for (const buttons of [Forward | Run, Forward | Run | Jump]) {
      const s = standing(world, 0, 5)
      let top = 0
      walk(world, s, buttons, 0, 300, () => { top = Math.max(top, s.y) })
      expect(top).toBeLessThan(1.8)
    }
  })

  test('parado en 60° resbala hasta abajo; en 45° se queda', () => {
    const steep = ramp(60)
    const a = createPlayerState(0, steep.ground(0, -10) ?? 0, -10)
    walk(steep, a, 0, 0, 120)
    expect(a.z).toBeGreaterThan(-0.4)
    const mild = ramp(45)
    const b = standing(mild, 0, -10)
    const { z } = b
    walk(mild, b, 0, 0, 120)
    expect(b.z).toBe(z)
  })

  test('bajar corriendo una ladera de 40° no lo despega del piso', () => {
    const world = ramp(40)
    const s = standing(world, 0, -30)
    walk(world, s, Forward | Run, Math.PI, 90, () => expect(s.grounded).toBe(true))
  })

  test('un acantilado vertical no se trepa', () => {
    const world = makeWorld((_x, z) => (z < 0 ? 20 : 0))
    const s = standing(world, 0, 2)
    let top = 0
    walk(world, s, Forward | Run | Jump, 0, 200, () => { top = Math.max(top, s.y) })
    expect(top).toBeLessThan(1.2)
  })

  test('sector sin cargar: el paso no cambia nada, y tampoco se entra caminando', () => {
    const nowhere = makeWorld(() => null)
    const s: PlayerState = { ...createPlayerState(1, 50, 2), vx: 3, vy: -4 }
    const before = { ...s }
    walk(nowhere, s, Forward | Run | Jump, 1, 30)
    expect(s).toEqual(before)
    const edge = makeWorld((_x, z) => (z < -64 ? null : 7))
    const b = standing(edge, 0, -60)
    walk(edge, b, Forward | Run, 0, 120)
    expect(b.z).toBeGreaterThanOrEqual(-64)
    expect(b.z).toBeLessThan(-63.7)
    expect(b.y).toBe(7)
  })

  test('el mundo termina a ±size/2', () => {
    const world = makeWorld()
    const s = standing(world, 1020, 0)
    walk(world, s, Forward | Run, -LEFT_90, 60)
    expect(s.x).toBeCloseTo(1023.65, 2)
  })
})

describe('agua', () => {
  // Playa que baja 0,1 m por metro hacia -z; nivel del mar en 0.
  const beach = makeWorld((_x, z) => z * 0.1, [], (_x, z) => (z < 0 ? 0 : null))

  test('camina en lo playo y nada a 2 m/s en lo hondo, con la cabeza afuera', () => {
    const s = standing(beach, 0, -5)
    walk(beach, s, Forward, 0, 30)
    expect(s.inWater).toBe(false)
    expect(s.grounded).toBe(true)
    walk(beach, s, Forward | Run, 0, 450)
    expect(s.inWater).toBe(true)
    expect(s.z).toBeLessThan(-30)
    expect(s.y).toBeCloseTo(-1.25, 1)
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(2, 3)
  })

  test('sale nadando a la playa y vuelve a caminar', () => {
    const s = standing(beach, 0, -30, -1.25)
    walk(beach, s, Forward, Math.PI, 540)
    expect(s.z).toBeGreaterThan(0)
    expect(s.inWater).toBe(false)
    expect(s.grounded).toBe(true)
  })

  test('cayendo desde alto frena en el agua y vuelve a flote', () => {
    const lake = makeWorld(() => -20, [], () => 0)
    const s = createPlayerState(0, 25, 0)
    let deepest = 0
    walk(lake, s, 0, 0, 300, () => { deepest = Math.min(deepest, s.y) })
    expect(deepest).toBeGreaterThan(-15)
    expect(s.y).toBeCloseTo(-1.25, 2)
  })
})

describe('mismo resultado en los dos lados', () => {
  const world = makeWorld((x, z) => 2 + Math.abs((x + z) % 9) * 0.3, [
    box(3, 3, -4, 1.5, 1.5, 0.1, 0.4), cylinder(-3, 1, -3, 0.9, 2.5), box(0, 2.2, -9, 1.5, 0.8, 1.5, 0.2),
  ])

  function inputs(count: number): { buttons: number; yaw: number; pitch: number }[] {
    const random = lcg(11)
    let yaw = 0
    return Array.from({ length: count }, () => {
      yaw += ((random() % 100) - 50) / 200
      return { buttons: random() & 255, yaw, pitch: 0 }
    })
  }

  test('misma secuencia, mismo estado final', () => {
    const a = standing(world, 0, 0)
    const b = standing(world, 0, 0)
    const list = inputs(2000)
    for (const input of list) stepPlayer(a, input, DT, world)
    for (const input of list) stepPlayer(b, input, DT, world)
    expect(a).toEqual(b)
    expect(Math.hypot(a.x, a.z)).toBeGreaterThan(1)
  })

  test('retomar desde un Snapshot da exactamente lo mismo que no haber cortado', () => {
    const server = standing(world, 0, 0)
    const client = createPlayerState(0, 0, 0)
    for (const input of inputs(600)) {
      const bytes = encodeServer({
        type: 'Snapshot', time: 0, ackSeq: 0, players: [],
        self: {
          pos: { x: server.x, y: server.y, z: server.z }, vel: { x: server.vx, y: server.vy, z: server.vz },
          flags: playerFlags(server, false, false), hp: 100, hunger: 0, thirst: 0,
        },
      })
      const message = decodeServer(bytes)
      if (message?.type !== 'Snapshot') throw new Error('snapshot inválido')
      restorePlayer(client, message.self)
      stepPlayer(client, input, DT, world)
      stepPlayer(server, input, DT, world)
      expect(client).toEqual(server)
    }
  })
})

test('ruinas al azar: 150.000 pasos sin quedar adentro de nada, bajo tierra ni saltar de lugar', () => {
  const random = lcg(5)
  const r = (from: number, to: number): number => from + ((random() / 16777216) * (to - from))
  for (let n = 0; n < 100; n++) {
    const colliders: Collider[] = Array.from({ length: 25 }, () => r(0, 1) < 0.2
      ? prism(r(-6, 6), r(0, 3), r(-6, 6), r(0.2, 1), r(0.05, 1.55), r(0, 6.3))
      : r(0, 1) < 0.6
      ? box(r(-6, 6), r(0, 3), r(-6, 6), r(0.1, 1.6), r(0.05, 1.55), r(0, 1) < 0.5 ? 0.1 : r(0.1, 1.6), r(0, 6.3))
      : cylinder(r(-6, 6), r(-1, 1), r(-6, 6), r(0.2, 1.2), r(0.3, 3.3)))
    const steep = r(0, 0.8)
    const world = makeWorld((x, z) => Math.abs((x * 0.7 + z) % 8) * steep, colliders)
    /** Cuánto se mete el cuerpo, del escalón para arriba, en el peor collider. */
    const inside = (s: PlayerState): number => {
      let worst = 0
      for (const c of colliders) {
        const bottom = c.kind === 'cylinder' ? c.y : c.y - c.hy
        const top = c.kind === 'cylinder' ? c.y + c.height : c.y + c.hy
        if (bottom >= s.y + (s.crouching ? 1.2 : 1.8) - 0.02 || top <= s.y + 0.451) continue
        const dx = s.x - c.x
        const dz = s.z - c.z
        if (c.kind === 'cylinder') worst = Math.max(worst, c.radius + 0.35 - Math.hypot(dx, dz))
        else if (c.kind === 'prism') worst = Math.max(worst, 0.35 - flatDistanceTo(c, s.x, s.z))
        else {
          const lx = Math.abs(dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw)) - c.hx
          const lz = Math.abs(dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw)) - c.hz
          worst = Math.max(worst, 0.35 - Math.hypot(Math.max(0, lx), Math.max(0, lz)))
        }
      }
      return worst
    }
    const s = createPlayerState(8, 6, 8)
    let buttons = 0
    let yaw = 0
    for (let i = 0; i < 1500; i++) {
      if (i % 20 === 0) {
        yaw = Math.atan2(s.x, s.z) + r(-1.5, 1.5)
        buttons = Forward | (r(0, 1) < 0.7 ? Run : 0) | (r(0, 1) < 0.4 ? Jump : 0) | (r(0, 1) < 0.2 ? Crouch : 0)
      }
      const { x, z } = s
      walk(world, s, buttons, yaw, 1)
      // 10 m/s, el tope resbalando, son 0,33 m por paso.
      if (Math.hypot(s.x - x, s.z - z) > 0.5 || inside(s) > 0.04 || s.y < (world.ground(s.x, s.z) ?? 0) - 0.01) {
        throw new Error(`mundo ${n}, paso ${i}: ${JSON.stringify(s)}`)
      }
    }
  }
})

describe('en el mundo de verdad', () => {
  test('un minuto corriendo por la costa: nunca bajo tierra ni adentro de una roca', () => {
    const params = { seed: 7, size: 2048 } as const
    const real = createWorld(params)
    const sectors = new Map<number, { data: SectorData; colliders: Collider[] }>()
    const sectorAt = (x: number, z: number) => {
      const sx = Math.min(31, Math.max(0, Math.floor((x + 1024) / 64)))
      const sz = Math.min(31, Math.max(0, Math.floor((z + 1024) / 64)))
      const key = sz * 32 + sx
      let entry = sectors.get(key)
      if (!entry) {
        const data = generateSector(real, sx, sz)
        const colliders: Collider[] = []
        for (let i = 0; i < data.props.count; i++) {
          const c = propColliderAt(data.props, i, (key << 10) | i)
          if (c) colliders.push(c)
        }
        entry = { data, colliders }
        sectors.set(key, entry)
      }
      return entry
    }
    const world = makeWorld((x, z) => {
      const { data } = sectorAt(x, z)
      return groundFromHeights(data.heights, x + 1024 - data.sx * 64, z + 1024 - data.sz * 64)
    }, [], (x, z) => waterLevelAt(real, x, z))
    world.forEachCollider = (minX, minZ, maxX, maxZ, cb) => {
      for (let z = minZ - 8; z < maxZ + 72; z += 64) {
        for (let x = minX - 8; x < maxX + 72; x += 64) for (const c of sectorAt(x, z).colliders) cb(c)
      }
    }
    let travelled = 0
    for (let n = 0; n < 6; n++) {
      const spawn = findSpawn(real, n)
      const s = standing(world, spawn.x, spawn.z)
      const random = lcg(n + 1)
      let { yaw } = spawn
      for (let i = 0; i < 300; i++) {
        if (i % 30 === 0) yaw += ((random() % 100) - 50) / 60
        const { x, z } = s
        walk(world, s, Forward | Run | (random() % 20 === 0 ? Jump : 0), yaw, 1)
        travelled += Math.hypot(s.x - x, s.z - z)
        expect(s.y).toBeGreaterThan((world.ground(s.x, s.z) ?? 0) - 0.001)
        for (const c of sectorAt(s.x, s.z).colliders) {
          if (c.kind !== 'cylinder' || s.y + 0.45 >= c.y + c.height) continue
          expect(Math.hypot(s.x - c.x, s.z - c.z)).toBeGreaterThan(c.radius + 0.35 - 0.02)
        }
      }
    }
    // 60 s a 5,8 m/s son 348 m: que los choques no lo dejen clavado.
    expect(travelled).toBeGreaterThan(200)
  })
})

test('stepPlayer cuesta menos de 20 µs con 20 colliders cerca', () => {
  const colliders: Collider[] = []
  for (let i = 0; i < 20; i++) {
    const angle = (i / 20) * Math.PI * 2
    const x = Math.cos(angle) * 1.2
    const z = Math.sin(angle) * 1.2
    colliders.push(i % 2 === 0 ? box(x, 1, z, 0.3, 1, 0.1, angle) : cylinder(x, 0, z, 0.2, 3))
  }
  const world = makeWorld((x, z) => Math.abs(x + z) * 0.05, colliders)
  const s = standing(world, 0, 0)
  const input = { buttons: Forward | Run, yaw: 0, pitch: 0 }
  const run = (steps: number): number => {
    const start = performance.now()
    for (let i = 0; i < steps; i++) {
      input.yaw = i * 0.05
      stepPlayer(s, input, DT, world)
    }
    return ((performance.now() - start) * 1000) / steps
  }
  run(5000)
  const cost = Math.min(run(20_000), run(20_000), run(20_000))
  console.log(`stepPlayer: ${cost.toFixed(2)} µs`)
  expect(cost).toBeLessThan(20)
})

/** Generador chico para los tests al azar repetibles. */
function lcg(seed: number): () => number {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state >>> 8
  }
}

describe('prisma triangular', () => {
  // Lado de 3 m: el lado 0 queda en z = -0,866 y la punta en z = 1,732.
  const INNER = Math.sqrt(3) / 2

  test('los tres lados frenan a 0,35 m y la punta deja pasar por al lado', () => {
    const world = makeWorld(() => 0, [prism(0, 1, 0, INNER, 1)])
    for (let i = 0; i < 3; i++) {
      // Desde afuera, derecho al medio de cada lado.
      const angle = (i * Math.PI * 2) / 3
      const s = standing(world, -Math.sin(angle) * 4, -Math.cos(angle) * 4)
      walk(world, s, Forward | Run, angle + Math.PI, 60)
      expect(Math.hypot(s.x, s.z)).toBeCloseTo(INNER + 0.35, 2)
    }
    const s = standing(world, 1, 5)
    walk(world, s, Forward | Run, 0, 60)
    expect(s.z).toBeLessThan(5)
    expect(s.x).toBeGreaterThan(1)
    const past = standing(world, 1.9, 5)
    walk(world, past, Forward | Run, 0, 60)
    expect(past.x).toBeCloseTo(1.9, 5)
  })

  test('bajo se sube caminando y arriba se está parado', () => {
    const world = makeWorld(() => 0, [prism(0, 0.15, 0, INNER, 0.15, 0.7)])
    const s = standing(world, 0, 4)
    walk(world, s, Forward, 0, 38)
    expect([Math.abs(s.z) < 0.5, s.y, s.grounded]).toEqual([true, Math.fround(0.3), true])
  })
})
