import { expect, test } from 'bun:test'
import { isHostPort, parseHostGame } from '../src/bridge.ts'

const good = { name: 'Partida de Ana', port: 28900, password: '', size: 4096 }

test('pasa un pedido bueno y no arrastra el objeto que llegó', () => {
  const parsed = parseHostGame(good)
  expect(parsed).toEqual({ name: 'Partida de Ana', port: 28900, password: '', size: 4096 })
  expect(parsed).not.toBe(good as never)
})

test('rechaza todo lo que no sea exactamente eso', () => {
  for (const bad of [
    null, undefined, 'hola', 7, [], [good], {}, { ...good, path: '../..' }, { name: 'a', port: 28900, password: '' },
    { ...good, name: '' }, { ...good, name: 'x'.repeat(65) }, { ...good, name: 'a\nb' }, { ...good, name: 7 },
    { ...good, password: 'x'.repeat(65) }, { ...good, password: null }, { ...good, password: 'a\u0000' },
    { ...good, port: '28900' }, { ...good, port: 80 }, { ...good, port: 65536 }, { ...good, port: 28900.5 }, { ...good, port: Number.NaN },
    { ...good, size: 3000 }, { ...good, size: '4096' },
  ]) expect(parseHostGame(bad)).toBeNull()
})

test('puerto', () => {
  expect([1024, 28900, 65535].every(isHostPort)).toBe(true)
  expect([0, -1, 1023, 65536, Infinity, '28900', null].some(isHostPort)).toBe(false)
})
