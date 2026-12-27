import { expect, test } from 'bun:test'
import { Turns, compare, curve, join, mismatch, passFrom, plan, useful } from './benchmark_cuentas.ts'
import type { Bench, Frame, LegRun, Pass, Result } from './benchmark_cuentas.ts'
import { report } from './benchmark_informe.ts'

const LEGS = ['vuelo', 'bosque', 'pradera', 'costa', 'estacion', 'arido', 'nieve', 'tormenta', 'noche', 'cueva', 'pelea', 'carrera']
const run = (leg: string, ms: number): LegRun => ({
  leg, pass: 0, waited: 1, late: false, hidden: false, frames: 100, seconds: ms / 10, fps: 1000 / ms, low1: 500 / ms, low01: 400 / ms, ms, p50: ms, p95: ms, p99: ms * 2, worst: ms * 3,
  cpu: 2, cpu95: 3, gpu: null, gpu95: null, hitches: 0, calls: 100, triangles: 1e6, seenCalls: 80, seenTriangles: 8e5, pending: 0,
})
function passOf(times: readonly (readonly [string, number])[], extra: Partial<Bench> = {}): Pass {
  const mean = Math.exp(times.reduce((sum, [, ms]) => sum + Math.log(1000 / ms), 0) / times.length)
  return {
    agent: 'x', at: 'hoy', frames: times.map(([, ms]): Frame[] => [[0.01, ms, 1, -1, 1, 1, 0], [0.02, ms * 5, 1, -1, 1, 1, 0], [0.03, ms, 1, -1, 1, 1, 0], [0.12, 7, 1, -1, 1, 1, 0]]),
    bench: { done: true, failed: false, conditions: 'x', version: 1, game: '1', quality: 'high', width: 1920, height: 1080, drawnWidth: 1920, drawnHeight: 1080, card: 'p', score: mean * 10, low1: 40, late: false, hidden: false, load: { playable: 1 }, runs: times.map(([leg, ms]) => run(leg, ms)), ...extra },
  }
}
const result = (name: string, passes: Pass[]): Result => ({ name, passes })

/** Azar que se repite, con campana. */
function dice(seed: number): () => number {
  let state = seed
  const flat = (): number => { state = Math.imul(state, 1_664_525) + 1_013_904_223 | 0; return ((state >>> 8) + 0.5) / 2 ** 24 }
  return () => Math.sqrt(-2 * Math.log(flat())) * Math.cos(2 * Math.PI * flat())
}
/** `count` vueltas con el ruido medido en la Mac: 1 % de la vuelta entera y 1 % de cada tramo. `faster` = cuánto mejora cada tramo. */
function noisy(name: string, count: number, roll: () => number, faster: Readonly<Record<string, number>> = {}): Result {
  return result(name, Array.from({ length: count }, () => {
    const whole = roll() * 0.01
    return passOf(LEGS.map((leg, i) => [leg, (15 + i * 2) * (1 - (faster[leg] ?? 0)) * Math.exp(whole + roll() * 0.01)] as const))
  }))
}

test('dos copias de la misma versión casi nunca dan distinto', () => {
  const roll = dice(5)
  let [legs, scores] = [0, 0]
  const tries = 300
  for (let i = 0; i < tries; i++) {
    const c = compare(noisy('a', 4, roll), noisy('b', 4, roll))
    legs += c.legs.filter((l) => l.ms.verdict !== 'igual').length
    if (c.score.verdict !== 'igual') scores++
  }
  // De los doce tramos, uno mal dicho cada diez comparaciones o menos; el puntaje, una de cada veinte.
  expect(legs / tries).toBeLessThan(0.12)
  expect(scores / tries).toBeLessThan(0.06)
})

test('un 6 % en un solo tramo se ve casi siempre, y con su nombre', () => {
  const roll = dice(9)
  let found = 0
  for (let i = 0; i < 100; i++) {
    const c = compare(noisy('a', 4, roll), noisy('b', 4, roll, { noche: 0.06 }))
    if (c.legs.find((l) => l.leg === 'noche')?.ms.verdict === 'mejor') found++
  }
  expect(found).toBeGreaterThan(85)
})

test('peor es peor, y con pocas vueltas no opina', () => {
  const roll = dice(3)
  const slower = compare(noisy('a', 4, roll), noisy('b', 4, roll, Object.fromEntries(LEGS.map((l) => [l, -0.15]))))
  expect(slower.score.verdict).toBe('peor')
  expect(slower.legs.every((l) => l.ms.verdict === 'peor' && l.gpu === null && l.triangles === 0)).toBe(true)
  expect(compare(noisy('a', 2, roll), noisy('b', 2, roll, { noche: 0.5 })).legs.every((l) => l.ms.verdict === '?')).toBe(true)
})

test('una vuelta arruinada se descarta con su pareja', () => {
  const [a, b] = [[10, 10, 10, 10], [9, 30, 9, 9]].map((list) => result('x', list.map((ms) => passOf([['bosque', ms]]))))
  b!.passes[1]!.bench.hidden = true
  const { ms } = compare(a!, b!).legs[0]!
  expect(ms.part).toBeCloseTo(-0.1, 6)
  expect(ms.verdict).toBe('mejor')
})

test('no compara peras con manzanas', () => {
  const [a, one] = [result('a', [passOf([['bosque', 10]])]), (extra: Partial<Bench>): Result => result('b', [passOf([['bosque', 10]]), passOf([['bosque', 10]], extra)])]
  expect(mismatch(a, one({}))).toBeNull()
  // También si la distinta no es la primera.
  expect(mismatch(a, one({ conditions: 'y' }))).toContain('condiciones distintas')
  expect(mismatch(a, one({ card: 'q' }))).toContain('placas distintas')
  const covered = result('b', [passOf([['bosque', 10]], { hidden: true })])
  expect(useful(covered)).toEqual([])
  expect(mismatch(a, covered)).toContain('b no tiene ninguna vuelta')
})

test('lo que llega por la red se revisa entero', () => {
  // Cada uno, un solo campo cambiado en lo que mandaría una página sana.
  const spoiled = (find: RegExp, put: string): unknown => {
    const text = JSON.stringify(passOf([['bosque', 10]]))
    expect(text).toMatch(find)
    return JSON.parse(text.replace(find, put))
  }
  expect(passFrom(spoiled(/"game":"1"/, '"game":"2"'))).not.toBeNull()
  for (const [find, put] of [
    [/"width":1920/, '"width":"<img onerror=x>"'], [/"low1":40,/, ''], [/"score":[\d.]+/, '"score":null'], [/"done":true/, '"done":false'], [/"card":"p"/, `"card":"${'x'.repeat(5000)}"`],
    [/"ms":10/, '"ms":"10"'], [/"runs":\[.*?\]/, '"runs":[]'], [/"frames":\[\[.*?\]\]\]/, '"frames":[]'], [/\[0\.01,10,1,-1,1,1,0\]/, '[1]'], [/\[0\.01,10,/, '[0.01,null,'],
  ] as const) expect(passFrom(spoiled(find, put))).toBeNull()
  for (const v of [null, 3, [], {}, { error: 'x' }]) expect(passFrom(v)).toBeNull()
})

test('medidas en días distintos, muestra la diferencia pero no opina', () => {
  const [a, b] = [10, 5].map((ms, i) => result('x', Array.from({ length: 4 }, () => ({ ...passOf([['bosque', ms]]), session: `corrida ${i}` }))))
  const c = compare(a!, b!)
  expect([c.together, c.score.verdict, c.legs[0]!.ms.verdict, c.legs[0]!.ms.part]).toEqual([false, 'aparte', 'aparte', -0.5])
})

test('avisa si una versión dibuja a otra resolución, y si no quedó ninguna ronda', () => {
  const [a, b] = [result('a', [passOf([['bosque', 10]]), passOf([['bosque', 10]], { hidden: true })]), result('b', [passOf([['bosque', 9]], { drawnWidth: 1824 }), passOf([['bosque', 9]])])]
  expect(compare(a, b).resized).toBe('1920×1080 → 1824×1080')
  b.passes[0]!.bench.late = true
  expect(mismatch(a, b)).toContain('ninguna ronda')
})

test('cada turno se usa una sola vez', () => {
  let n = 0
  const t = new Turns(['a', 'b'], () => `código-${++n}`)
  expect(t.take('otro')).toBeNull()
  expect(t.take('código-1')).toBe('a')
  // Mientras se lee, nadie más entra.
  expect(t.take('código-1')).toBeNull()
  t.release()
  expect(t.take('código-1')).toBe('a')
  t.finish()
  expect(t.take('código-1')).toBeNull()
  expect(t.next).toEqual({ item: 'b', code: 'código-2' })
  expect(t.take('código-2')).toBe('b')
  t.finish()
  expect([t.next, t.done, t.take('código-3')]).toEqual([null, 2, null])
})

test('comparando, las versiones se alternan en cada bloque; una sola vuela de corrido', () => {
  const list = plan(['a', 'b'], ['1', '2', '3', '4', '5'], 2)
  expect(list.map((s) => `${s.round}${s.name}${s.legs.join('')}`)).toEqual(['0a123', '0b123', '0b45', '0a45', '1b123', '1a123', '1a45', '1b45'])
  expect(plan(['a'], ['1', '2', '3', '4'], 2).map((s) => s.legs.length)).toEqual([4, 4])
})

test('los bloques de una vuelta quedan como si se hubiera volado entera', () => {
  const [one, two] = [passOf([['vuelo', 10], ['bosque', 40]], { conditions: '1-high-vuelo-bosque' }), passOf([['cueva', 20]], { conditions: '1-high-cueva', late: true })]
  const all = join([one, two])
  expect(all.bench.conditions).toBe('1-high-vuelo-bosque-cueva')
  expect(all.bench.score).toBe(500)
  expect([all.bench.runs.length, all.frames.length, all.bench.late, all.bench.hidden]).toEqual([3, 3, true, false])
  two.bench.conditions = '1-low-cueva'
  expect(join([one, two]).bench.conditions).toContain('+')
})

test('la curva junta por momento', () => {
  expect(curve(result('a', [passOf([['bosque', 10]]), passOf([['bosque', 12]])]), 'bosque', 0.1)).toEqual([[0.05, 12], [0.15000000000000002, 7]])
})

test('el informe no deja pasar HTML ajeno', () => {
  const page = report([result('a', [passOf([['bosque', 10]], { card: '<script>x</script>', quality: '"><b>' })]), result('b', [passOf([['bosque', 9]])])])
  expect(page).not.toContain('<script>x')
  expect(page).not.toContain('"><b>')
  expect(page).toContain('bosque')
})
