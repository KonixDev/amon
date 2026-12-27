import { expect, test } from 'bun:test'
import { Audio, trim } from './sonido.ts'

test('de una toma se saca solo el silencio de las puntas', () => {
  expect([...trim(new Float32Array([0, 0.001, 0.5, 0, -0.5, 0.002, 0]))]).toEqual([0.5, 0, -0.5])
  expect(trim(new Float32Array(8)).length).toBe(0)
  expect(trim(new Float32Array(0)).length).toBe(0)
})

test('un archivo que no llega deja silencio y no corre los números de lo que sigue', async () => {
  const audio = new Audio()
  expect(audio.load(Promise.reject(new Error('404')), 50, 2.2)).toBe(1)
  expect(audio.load(Promise.resolve(new ArrayBuffer(4)), 3, 1)).toBe(51)
  await Bun.sleep(5)
  expect(() => { audio.play(1, 1, 1, 0, 0, 0) }).not.toThrow()
})
