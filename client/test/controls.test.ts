import { afterEach, expect, test } from 'bun:test'
import { Button } from '@amon/shared/protocol'
import { Controls } from '../src/game/controls.ts'
import type { Action } from '../src/game/controls.ts'

const key = (code: string, repeat = false) => ({ code, repeat, target: null, preventDefault: () => {} })

test('las teclas se combinan y perder el foco suelta todo', () => {
  const controls = new Controls({ action: () => {}, locked: () => {} })
  for (const code of ['KeyW', 'KeyD', 'ShiftLeft']) controls.keyDown(key(code))
  controls.click()
  expect(controls.buttons(0)).toBe(Button.Forward | Button.Right | Button.Run)
  controls.release()
  expect(controls.buttons(0)).toBe(0)
  expect(controls.using).toBe(false)
  expect(controls.takeClick()).toBe(false)
})

test('con un panel abierto no camina ni usa atajos, pero Tab y Escape siguen', () => {
  const actions: Action[] = []
  const controls = new Controls({ action: (a) => { actions.push(a) }, locked: () => {} })
  controls.keyDown(key('Digit3'))
  controls.pause(true)
  for (const code of ['KeyW', 'KeyR', 'Tab', 'Escape']) controls.keyDown(key(code))
  expect(controls.buttons(0)).toBe(0)
  expect(actions).toEqual([{ type: 'slot', slot: 2 }, { type: 'inventory' }, { type: 'escape' }])
})

test('la mirada no pasa de vertical y el yaw queda acotado', () => {
  const controls = new Controls({ action: () => {}, locked: () => {} })
  controls.turn(-500, -500)
  for (let i = 0; i < 20; i++) controls.turn(-500, -500)
  expect(controls.pitch).toBeLessThanOrEqual(1.5708)
  expect(Math.abs(controls.yaw)).toBeLessThanOrEqual(Math.PI + 1e-9)
  controls.force(Button.Forward, 100)
  expect(controls.buttons(50)).toBe(Button.Forward)
  expect(controls.buttons(150)).toBe(0)
})

test('la rueda de un trackpad cambia una vez cada 80 ms, no una por evento', () => {
  const actions: Action[] = []
  const controls = new Controls({ action: (a) => { actions.push(a) }, locked: () => {} })
  for (let ms = 0; ms < 240; ms += 8) controls.wheel(4, 1000 + ms)
  expect(actions).toHaveLength(3)
  controls.wheel(0, 2000)
  controls.wheel(-120, 2001)
  expect(actions.at(-1)).toEqual({ type: 'wheel', by: -1 })
  expect(actions).toHaveLength(4)
})

const saved = { window: Reflect.get(globalThis, 'window'), document: Reflect.get(globalThis, 'document') }
afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) Reflect.deleteProperty(globalThis, name)
    else Reflect.set(globalThis, name, value)
  }
})

test('al volver a cargar el mundo no quedan dos juegos de listeners', () => {
  const page = new EventTarget()
  Object.assign(globalThis, {
    window: page, document: Object.assign(new EventTarget(), { pointerLockElement: null, hidden: false }),
  })
  const actions: Action[] = []
  const controls = new Controls({ action: (a) => { actions.push(a) }, locked: () => {} })
  const canvas = (): HTMLElement => new EventTarget() as HTMLElement
  const tab = (): void => { page.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Tab', repeat: false })) }
  controls.attach(canvas())
  controls.attach(canvas())
  tab()
  expect(actions).toEqual([{ type: 'inventory' }])
  controls.detach()
  tab()
  expect(actions).toHaveLength(1)
})

test('la E avisa al soltarla, salvo que se haya perdido el foco en el medio', () => {
  const actions: Action[] = []
  const controls = new Controls({ action: (a) => { actions.push(a) }, locked: () => {} })
  controls.keyDown(key('KeyE'))
  expect(controls.interacting).toBe(true)
  controls.keyUp('KeyE')
  controls.keyDown(key('KeyE'))
  controls.release()
  controls.keyUp('KeyE')
  expect(actions.map((a) => a.type)).toEqual(['interact', 'interactEnd', 'interact'])
  expect(controls.interacting).toBe(false)
})
