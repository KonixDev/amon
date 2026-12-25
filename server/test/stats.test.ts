import { describe, expect, test } from 'bun:test'
import { StepTimer } from '../src/game/stats.ts'
import { Harness, TICK } from './harness.ts'

describe('StepTimer', () => {
  test('sin pasos medidos devuelve ceros', () => {
    const timer = new StepTimer()
    expect(timer.read()).toEqual({ avgMs: 0, p95Ms: 0, maxMs: 0, skipped: 0 })
  })

  test('un atraso cuenta en skipped, no ensucia los tiempos y desaparece tras 30 s de pasos normales', () => {
    const timer = new StepTimer()
    for (let i = 0; i < 10; i++) timer.add(2)
    timer.skip(5)
    expect(timer.read()).toEqual({ avgMs: 2, p95Ms: 2, maxMs: 2, skipped: 5 })

    // 895 pasos más: los 5 salteados siguen dentro de la ventana de 900 pasos (30 s).
    for (let i = 0; i < 895; i++) timer.add(4)
    expect(timer.read().skipped).toBe(5)
    expect(timer.read().maxMs).toBe(4)

    // 5 pasos más completan los 900 pasos normales desde el atraso: skipped vuelve a 0.
    for (let i = 0; i < 5; i++) timer.add(4)
    expect(timer.read()).toEqual({ avgMs: 4, p95Ms: 4, maxMs: 4, skipped: 0 })
  })

  test('sin pasos medidos y con salteados deja tiempos en 0 y skipped exacto', () => {
    const timer = new StepTimer()
    timer.skip(12)
    expect(timer.read()).toEqual({ avgMs: 0, p95Ms: 0, maxMs: 0, skipped: 12 })
  })

  test('un atraso enorme queda acotado a la ventana de 30 s y no tarda', () => {
    const timer = new StepTimer()
    timer.add(1.5)
    const start = performance.now()
    timer.skip(10_000_000)
    expect(performance.now() - start).toBeLessThan(50)
    expect(timer.read()).toEqual({ avgMs: 0, p95Ms: 0, maxMs: 0, skipped: 900 })
  })
})

describe('GameServer.stats() con atrasos', () => {
  test('un atraso sube skipped y desaparece tras 30 s de pasos normales', () => {
    const h = new Harness()
    h.run(1000)
    expect(h.game.stats().skipped).toBe(0)

    // Salto de 2 s: recupera MAX_CATCH_UP (5) y saltea el resto (~55 pasos).
    h.now += 2000
    h.game.step(h.now)
    const afterLag = h.game.stats()
    expect(afterLag.skipped).toBeGreaterThan(40)
    expect(afterLag.avgMs).toBeGreaterThanOrEqual(0)

    // 30 s de pasos normales sacan los salteados de la ventana.
    h.run(30_000)
    expect(h.game.stats().skipped).toBe(0)
  })

  test('una pausa de horas acota skipped a 900 y no cuelga el paso', () => {
    const h = new Harness()
    h.run(100)
    const start = performance.now()
    h.now += 10 * 3600_000
    h.game.step(h.now)
    expect(performance.now() - start).toBeLessThan(200)
    expect(h.game.stats()).toEqual({ avgMs: 0, p95Ms: 0, maxMs: 0, skipped: 900 })
    // Al volver a andar normal 30 s, los salteados se limpian.
    h.run(30_000 + TICK)
    expect(h.game.stats().skipped).toBe(0)
  })
})
