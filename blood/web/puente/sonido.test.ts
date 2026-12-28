import { expect, test } from 'bun:test'
import { Beds, knit } from './ambiente.ts'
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

test('un lecho gira sin costura: el final entra donde empieza el principio', () => {
  const samples = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i * 0.37) * 0.5)
  const loop = knit(samples, 200)
  expect(loop.length).toBe(800)
  // La muestra que sigue a la última es la primera: el mismo salto que hay entre dos seguidas.
  expect(loop[0]!).toBeCloseTo(samples[800]!, 1)
  expect(loop[500]!).toBe(samples[500]!)
  expect(Math.max(...loop.map(Math.abs))).toBeLessThan(0.75)
  expect(knit(new Float32Array(3), 200).length).toBe(2)
})

test('un lecho se baja recién cuando tiene volumen, y una sola vez', async () => {
  const asked: string[] = []
  const beds = new Beds((url) => { asked.push(url); return Promise.reject(new Error('404')) })
  const far = beds.add('mar.mp3'), near = beds.add('viento.mp3')
  beds.setVolume(0.6)
  beds.level(near, 0.8)
  expect(asked).toEqual([])
  const node = (): object => ({ gain: { value: 0, setTargetAtTime: () => {} }, frequency: { value: 0, setTargetAtTime: () => {} }, connect: (to: unknown) => to })
  beds.open({ currentTime: 0, createGain: node, createBiquadFilter: node } as unknown as AudioContext, node() as AudioNode)
  beds.level(near, 0.9)
  beds.level(far, 0)
  await Bun.sleep(1)
  expect(asked).toEqual(['viento.mp3'])
})
