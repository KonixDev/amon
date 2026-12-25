import { describe, expect, spyOn, test } from 'bun:test'
import { createWorld } from '@amon/shared/worldgen'
import { TERRAIN_EVERY, Terrain, sectorLimit } from '../src/game/terrain.ts'
import { Harness, SEED, SIZE, TICK, testWorld } from './harness.ts'

describe('terrain', () => {
  test('sectorLimit escala con maxPlayers y acota al tamaño del mundo', () => {
    const fifty = sectorLimit(50, 4096)
    expect(fifty).toBeGreaterThanOrEqual(2450)
    expect(fifty).toBeLessThanOrEqual(4096)

    expect(sectorLimit(250, 2048)).toBe(1024)

    const large = sectorLimit(250, 8192)
    expect(large).toBeGreaterThanOrEqual(12250)
    expect(large).toBeLessThan(16384)
  })

  test('nunca descarta sectores en uso aunque se supere el tope', () => {
    const terrain = new Terrain(testWorld(), 1)
    const limit = sectorLimit(1, SIZE)
    const points: readonly [number, number][] = [
      [-640, -640],
      [640, -640],
      [-640, 640],
      [640, 640],
    ]
    for (const [x, z] of points) terrain.want(x, z)
    while (terrain.pending > 0) {
      for (const [x, z] of points) terrain.want(x, z)
      terrain.pump(1000)
    }
    expect(terrain.loaded).toBeGreaterThan(limit)

    for (let step = 0; step < 4 * TERRAIN_EVERY; step++) {
      for (let i = 0; i < points.length; i++) {
        if ((terrain.round + i) % TERRAIN_EVERY === 0) {
          const [x, z] = points[i]
          expect(terrain.want(x, z)).toBe(true)
        }
      }
      terrain.pump(6)
      expect(terrain.pending).toBe(0)
    }
    for (const [x, z] of points) expect(terrain.want(x, z)).toBe(true)
  })

  test('descarta los sectores que nadie pide y vuelve al tope', () => {
    const terrain = new Terrain(testWorld(), 1)
    const limit = sectorLimit(1, SIZE)
    for (let x = -768; x <= 768; x += 128) {
      terrain.want(x, 0)
      while (terrain.pending > 0) terrain.pump(1000)
    }
    expect(terrain.loaded).toBeGreaterThan(limit)

    for (let step = 0; step < 3 * TERRAIN_EVERY; step++) {
      if (step % TERRAIN_EVERY === 0) expect(terrain.want(768, 0)).toBe(true)
      terrain.pump(6)
    }
    expect(terrain.loaded).toBeLessThanOrEqual(limit)
    expect(terrain.want(768, 0)).toBe(true)
    expect(terrain.pending).toBe(0)
  })

  test('80 jugadores dispersos en 4096 superan 2600 sectores sin regenerar ninguno', () => {
    const world = createWorld({ seed: SEED, size: 4096 })
    const terrain = new Terrain(world, 80)
    const points: [number, number][] = []
    for (let col = 0; col < 8; col++) {
      for (let row = 0; row < 10; row++) {
        points.push([-1568 + col * 448, -1440 + row * 320])
      }
    }
    expect(points.length).toBe(80)

    for (const [x, z] of points) terrain.want(x, z)
    while (terrain.pending > 0) {
      for (const [x, z] of points) terrain.want(x, z)
      terrain.pump(1000)
    }
    expect(terrain.loaded).toBeGreaterThan(2600)

    for (let step = 0; step < 3 * TERRAIN_EVERY; step++) {
      for (let i = 0; i < points.length; i++) {
        if ((terrain.round + i) % TERRAIN_EVERY === 0) {
          const [x, z] = points[i]
          expect(terrain.want(x, z)).toBe(true)
        }
      }
      terrain.pump(6)
      expect(terrain.pending).toBe(0)
    }
    for (const [x, z] of points) expect(terrain.want(x, z)).toBe(true)
  }, 30_000)

  test('refresca los sectores de un jugador aunque el servidor saltee pasos', () => {
    const h = new Harness({ maxPlayers: 2 })
    // Dos jugadores en sectores disjuntos (id=1 y id=2).
    const a = h.join('Ana', 1)
    const b = h.join('Beto', 2)
    a.place(600, 600)
    b.place(-600, -600)
    const { terrain } = h.game.core

    // Alineamos `time` a fase 2 (mod 10): cada salto de 10 pasos ejecuta 3..7 y saltea 8, 9, 0, 1, 2.
    // Con el número de paso, ni id=1 (fase 9) ni id=2 (fase 8) recibían turno jamás.
    while (Math.round(h.game.core.time / TICK) % TERRAIN_EVERY !== 2) h.run(TICK)

    // Superamos el tope con sectores extra lejos de ambos jugadores.
    for (const [x, z] of [[600, -600], [-600, 600], [0, 0]] as const) {
      terrain.want(x, z)
    }
    while (terrain.pending > 0) terrain.pump(1000)
    expect(terrain.loaded).toBeGreaterThan(sectorLimit(2, SIZE))

    // Avanzamos saltando pasos (MAX_CATCH_UP = 5: cada salto de 10 pasos ejecuta 5 y saltea 5).
    const load = spyOn(terrain as unknown as { load(index: number): void }, 'load')
    try {
      for (let burst = 0; burst < 10; burst++) {
        h.now += TICK * TERRAIN_EVERY
        h.game.step(h.now)
      }
      expect(load).not.toHaveBeenCalled()
    } finally {
      load.mockRestore()
    }
    expect(h.game.stats().skipped).toBeGreaterThan(0)
    // Los sectores lejanos se descartaron y los de ambos jugadores siguen cargados.
    expect(terrain.loaded).toBeLessThanOrEqual(sectorLimit(2, SIZE))
    expect(terrain.want(600, 600)).toBe(true)
    expect(terrain.want(-600, -600)).toBe(true)
  })
})
