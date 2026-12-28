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

test('con todas las voces ocupadas, lo fuerte calla a lo más bajo y lo bajo no entra', () => {
  const started: number[] = [], stopped: number[] = []
  const param = (): { value: number; setTargetAtTime: () => void } => ({ value: 0, setTargetAtTime: () => {} })
  const node = (extra: object = {}): object => ({ gain: param(), frequency: param(), connect: (to: unknown) => to, disconnect: () => {}, start: () => {}, ...extra })
  let made = 0
  class FakeContext {
    state = 'running'
    currentTime = 0
    sampleRate = 100
    destination = node()
    createGain = (): object => node()
    createBiquadFilter = (): object => node()
    createOscillator = (): object => node()
    createBuffer = (_: number, length: number): object => ({ getChannelData: () => new Float32Array(length) })
    createBufferSource = (): object => {
      const id = made++
      return node({ playbackRate: param(), start: () => { started.push(id) }, stop: () => { stopped.push(id) } })
    }
  }
  class FakeBuffer { copyToChannel(): void {} }
  class FakeNode { gain = param(); connect(to: unknown): unknown { return to } }
  const before = { AudioContext: globalThis.AudioContext, AudioBuffer: globalThis.AudioBuffer, GainNode: globalThis.GainNode, DynamicsCompressorNode: globalThis.DynamicsCompressorNode }
  Object.assign(globalThis, { AudioContext: FakeContext, AudioBuffer: FakeBuffer, GainNode: FakeNode, DynamicsCompressorNode: FakeNode })
  try {
    const audio = new Audio()
    const clip = audio.add(new Float32Array(4), 100)
    audio.unlock()
    const first = made
    started.length = 0
    for (let k = 0; k < 40; k++) audio.play(clip, k === 7 ? 0.02 : 0.3, 1, 0, 0, 0)
    expect(started.length).toBe(40)
    audio.play(clip, 0.01, 1, 0, 0, 0)
    expect(started.length).toBe(40)
    audio.play(clip, 1, 1, 0, 0, 0)
    expect(started.length).toBe(41)
    expect(stopped).toEqual([first + 7])
  } finally { Object.assign(globalThis, before) }
})
