import { expect, test } from 'bun:test'
import { LANES, planRun, summary } from '../src/plan.ts'

const flat = (lanes: readonly (readonly string[])[]): string[] => lanes.flat().sort()
const all = flat(LANES)

test('sin servidor Blood, `sitio` se saltea y se dice', () => {
  const plan = planRun([], {})
  if ('error' in plan) throw new Error(plan.error)
  expect(flat(plan.lanes)).toEqual(all.filter((name) => name !== 'sitio'))
  expect(plan.notes).toHaveLength(1)
  expect(plan.notes[0]).toStartWith('sitio: salteada, necesita el servidor Blood')
  expect(plan.notes[0]).toContain('AMON_SERVIDOR')
})

test('con servidor Blood corre todo', () => {
  const plan = planRun([], { AMON_SERVIDOR: '/tmp/amon-server' })
  if ('error' in plan) throw new Error(plan.error)
  expect(flat(plan.lanes)).toEqual(all)
  expect(plan.notes).toEqual([])
  expect(plan.skipped).toEqual([])
})

test('pedir `sitio` a mano sin servidor Blood es un error', () => {
  for (const asked of [['sitio'], ['juego', 'sitio']]) {
    const plan = planRun(asked, { AMON_SERVIDOR: '' })
    if (!('error' in plan)) throw new Error('tenía que fallar')
    expect(plan.error).toContain('sitio: necesita el servidor Blood')
    expect(plan.error).toContain('AMON_CLIENT')
    expect(plan.code).not.toBe(0)
  }
})

test('lo pedido a mano corre solo eso; un nombre desconocido es un error', () => {
  const plan = planRun(['juego'], {})
  if ('error' in plan) throw new Error(plan.error)
  expect(flat(plan.lanes)).toEqual(['juego'])
  expect(plan.notes).toEqual([])
  const bad = planRun(['nada'], {})
  expect('error' in bad && bad.code).toBe(2)
})

test('el resumen no dice que corrió lo que se salteó', () => {
  expect(summary([], ['sitio'], 12)).toBe('TODO BIEN (12 s) · sin correr: sitio')
  expect(summary([], [], 12)).toBe('TODO BIEN (12 s)')
  expect(summary(['mundo'], ['sitio'], 12)).toBe('FALLÓ: mundo · sin correr: sitio')
})
