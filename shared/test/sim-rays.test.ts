import { describe, expect, test } from 'bun:test'
import { ItemId, HitZone } from '../src/protocol/index.ts'
import { rangedOf } from '../src/game/index.ts'
import {
  createProjectile, createRay, createRayHit, propCollider, propColliderAt, raycastPlayer, raycastWorld, resetHit,
  setRayBetween, setRayFromView, stepProjectile, sweepProjectile,
} from '../src/sim/index.ts'
import { PropKind } from '../src/worldgen/index.ts'
import { DT, box, cylinder, makeWorld, prism } from './sim-world.ts'

function cast(world: ReturnType<typeof makeWorld>, from: [number, number, number], to: [number, number, number]) {
  const ray = createRay()
  const hit = createRayHit()
  setRayBetween(ray, ...from, ...to)
  raycastWorld(world, ray, hit)
  return hit
}

describe('raycastWorld', () => {
  test('terreno: llano, rampa y lomada angosta', () => {
    const flat = cast(makeWorld(), [0, 3, 0], [4, -3, 0])
    expect(flat.kind).toBe('terrain')
    expect(flat.x).toBeCloseTo(2, 9)
    expect(flat.ny).toBeCloseTo(1, 9)
    // Rampa 1:1 hacia -z: un rayo horizontal a 2,5 m la toca en z = -2,5.
    const ramp = cast(makeWorld((_x, z) => Math.max(0, -z)), [0.3, 2.5, 5], [0.3, 2.5, -20])
    expect(ramp.z).toBeCloseTo(-2.5, 9)
    expect(ramp.nz).toBeCloseTo(Math.SQRT1_2, 6)
    // Lomada de 1 m de alto en x = 40, con base de 2 m, mirada a 0,9 m.
    const bump = cast(makeWorld((x) => Math.max(0, 1 - Math.abs(x - 40))), [0, 0.9, 0.5], [100, 0.9, 0.5])
    expect(bump.x).toBeCloseTo(39.9, 6)
  })

  test('caja girada 45°, cilindro y tapa, con id y normal', () => {
    const rotated = cast(makeWorld(() => -10, [box(0, 1, 0, 1, 1, 1, Math.PI / 4, 77)]), [0.2, 1, 9], [0.2, 1, -9])
    expect(rotated.kind).toBe('box')
    expect(rotated.id).toBe(77)
    // La esquina está en z = √2 y la cara baja 1:1 hacia los costados.
    expect(rotated.z).toBeCloseTo(Math.SQRT2 - 0.2, 6)
    expect(rotated.nz).toBeCloseTo(Math.SQRT1_2, 6)
    expect(rotated.nx).toBeCloseTo(Math.SQRT1_2, 6)
    const world = makeWorld(() => -10, [cylinder(0, 0, 0, 0.5, 2, 42)])
    const side = cast(world, [5, 1, 0], [-5, 1, 0])
    expect([side.kind, side.id, side.x, side.nx]).toEqual(['cylinder', 42, 0.5, 1])
    const top = cast(world, [0.1, 9, 0.1], [0.1, -9, 0.1])
    expect(top.y).toBeCloseTo(2, 9)
    expect(top.ny).toBe(1)
    expect(cast(world, [5, 2.01, 0], [-5, 2.01, 0]).kind).toBe('none')
  })

  test('gana lo más cercano y no pasa del largo del rayo', () => {
    const world = makeWorld(() => 0, [box(0, 1, -30, 2, 1, 0.1, 0, 2), cylinder(0, 0, -10, 0.3, 5, 1), box(0, 1, -50, 2, 1, 0.1, 0, 3)])
    expect(cast(world, [0, 1, 0], [0, 1, -60]).id).toBe(1)
    expect(cast(world, [0, 1, 0], [0, 1, -9]).kind).toBe('none')
    expect(cast(world, [1, 1, 0], [1, 1, -60]).distance).toBeCloseTo(29.9, 9)
  })
})

describe('raycastPlayer', () => {
  const standing = { x: 0, y: 0, z: 0, crouching: false }
  const zoneAt = (y: number, crouching = false, x = 0): HitZone | null => {
    const ray = createRay()
    const hit = createRayHit()
    setRayBetween(ray, x, y, 5, x, y, -5)
    return raycastPlayer({ ...standing, crouching }, 9, ray, hit) ? hit.zone : null
  }

  test('zonas de parado y agachado', () => {
    expect(zoneAt(0.4)).toBe(HitZone.Legs)
    expect(zoneAt(1.2)).toBe(HitZone.Torso)
    expect(zoneAt(1.65)).toBe(HitZone.Head)
    expect(zoneAt(1.85)).toBeNull()
    expect(zoneAt(0.3, true)).toBe(HitZone.Legs)
    expect(zoneAt(0.8, true)).toBe(HitZone.Torso)
    expect(zoneAt(1.1, true)).toBe(HitZone.Head)
    expect(zoneAt(1.25, true)).toBeNull()
    // Al costado de la cabeza no hay nada; al costado del torso, sí.
    expect(zoneAt(1.65, false, 0.2)).toBeNull()
    expect(zoneAt(1.2, false, 0.2)).toBe(HitZone.Torso)
  })

  test('detrás de una pared gana la pared; la mirada apunta a -z', () => {
    const world = makeWorld(() => 0, [box(0, 1.5, 2, 2, 1.5, 0.1, 0, 5)])
    const ray = createRay()
    const hit = createRayHit()
    setRayFromView(ray, 0, 1.2, 6, 0, 0, 20)
    raycastWorld(world, ray, hit)
    expect(raycastPlayer(standing, 9, ray, hit)).toBe(false)
    expect(hit.id).toBe(5)
    resetHit(hit)
    expect(raycastPlayer(standing, 9, ray, hit)).toBe(true)
    expect(hit.distance).toBeCloseTo(5.72, 6)
  })
})

describe('proyectiles', () => {
  /** Caída y tiempo al llegar a 50 m, tirando horizontal. */
  function dropAt50(item: ItemId): { drop: number; seconds: number } {
    const def = rangedOf(item)
    if (!def) throw new Error('no dispara')
    const p = createProjectile(0, 0, 0, 0, 0, -def.speed)
    while (p.z > -50) stepProjectile(p, def.projectile, DT)
    const t = (p.pz + 50) / (p.pz - p.z)
    return { drop: -(p.py + (p.y - p.py) * t), seconds: p.age - DT + t * DT }
  }

  test('a 50 m la flecha cae unos 4,3 m y la bala unos 11 cm', () => {
    // Sin rozamiento serían 9,81 · (50/55)² / 2 = 4,05 m y 9,81 · (50/350)² / 2 = 0,100 m.
    // Con rozamiento k el tiempo es (e^(50k) - 1) / (k · v): 0,956 s y 0,1495 s.
    const arrow = dropAt50(ItemId.Bow)
    expect(arrow.seconds).toBeCloseTo(0.956, 2)
    expect(Math.abs(arrow.drop - 4.34)).toBeLessThan(0.05)
    const bullet = dropAt50(ItemId.Pistol9mm)
    expect(bullet.seconds).toBeCloseTo(0.1495, 3)
    expect(Math.abs(bullet.drop - 0.107)).toBeLessThan(0.004)
  })

  test('ninguna bala atraviesa una pared de 0,2 m ni a un jugador, arranque donde arranque', () => {
    const def = rangedOf(ItemId.Pistol9mm)
    if (!def) throw new Error('no dispara')
    const world = makeWorld(() => 0, [box(0, 1.5, -30, 3, 1.5, 0.1, 0, 8)])
    const ray = createRay()
    const hit = createRayHit()
    for (let i = 0; i < 200; i++) {
      const p = createProjectile(0, 1.5, i * 0.06, 0, 0, -def.speed)
      let wall = 0
      let body = false
      for (let step = 0; step < 6 && wall === 0; step++) {
        resetHit(hit)
        sweepProjectile(p, def.projectile, DT, world, ray, hit)
        if (raycastPlayer({ x: 0, y: 0, z: -15, crouching: false }, 3, ray, hit)) body = true
        else if (hit.kind === 'box') wall = hit.z
      }
      expect(body).toBe(true)
      expect(wall).toBeCloseTo(-29.9, 6)
    }
  })
})

describe('prisma triangular', () => {
  const inner = Math.sqrt(3) / 2
  const world = makeWorld(() => -10, [prism(10, 1, 0, inner, 0.5, 0, 7)])

  test('rayo: los lados, las tapas, y al costado de la punta no hay nada', () => {
    const front = cast(world, [10, 1, -5], [10, 1, 5])
    expect([front.kind, front.id, front.z, front.nz]).toEqual(['box', 7, expect.closeTo(-inner, 9), -1])
    const side = cast(world, [5, 1, 0], [15, 1, 0])
    // Cara inclinada: su normal mira a -x y a +z.
    expect([side.x, side.nx, side.nz]).toEqual([expect.closeTo(9, 9), expect.closeTo(-inner, 9), expect.closeTo(0.5, 9)])
    const top = cast(world, [10, 5, 1], [10, -5, 1])
    expect([top.y, top.ny]).toEqual([expect.closeTo(1.5, 9), 1])
    expect(cast(world, [10, -5, 1], [10, 5, 1]).ny).toBe(-1)
    // Adentro de la caja que lo contiene, afuera del triángulo.
    expect(cast(world, [11, 1, 5], [11, 1, 0.1]).kind).toBe('none')
    expect(cast(world, [11.2, 5, 1], [11.2, 0, 1]).kind).toBe('none')
  })

  test('girado, gira con él; una bala rápida no lo saltea', () => {
    const turned = makeWorld(() => -10, [prism(0, 1, 0, inner, 0.5, Math.PI / 2, 7)])
    // Con un cuarto de vuelta el lado 0 mira a -x.
    expect(cast(turned, [-5, 1, 0], [5, 1, 0]).x).toBeCloseTo(-inner, 9)
    const p = createProjectile(10, 1, -30, 0, 0, 350)
    const ray = createRay()
    const hit = createRayHit()
    resetHit(hit)
    for (let i = 0; i < 10 && hit.kind === 'none'; i++) sweepProjectile(p, { gravity: 0, drag: 0, life: 3 }, DT, world, ray, hit)
    expect([hit.kind, hit.z]).toEqual(['box', expect.closeTo(-inner, 6)])
  })
})

describe('propCollider', () => {
  test('tronco fino, roca baja, arbusto sin choque', () => {
    expect(propCollider(PropKind.PineA, 0.5)).toEqual({ radius: 0.12, height: 7 })
    const rock = propCollider(PropKind.RockLarge, 1)
    expect(rock && rock.height < rock.radius * 2).toBe(true)
    expect(propCollider(PropKind.Bush, 1)).toBeNull()
  })

  test('en su lugar: la cara de arriba queda a la altura del objeto sobre el suelo', () => {
    const one = (v: number): Float32Array => Float32Array.of(v)
    const props = {
      kind: Uint8Array.of(PropKind.RockMedium), x: one(5), y: one(10), z: one(-3), yaw: one(0), scale: one(1), count: 1,
    }
    const c = propColliderAt(props, 0, 4321)
    expect(c?.id).toBe(4321)
    expect((c?.y ?? 0) + (c?.height ?? 0)).toBeCloseTo(11, 5)
    expect(c?.y).toBeCloseTo(8.95, 5)
  })
})
