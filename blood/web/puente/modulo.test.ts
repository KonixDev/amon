import { expect, test } from 'bun:test'
import { Module, importsFor } from './modulo.ts'

/** Un módulo de mentira: memoria de verdad y exportaciones en TypeScript. */
function fake(exports: Record<string, unknown>) {
  const memory = new WebAssembly.Memory({ initial: 1 })
  let next = 1024
  const lent = new Map<number, number>()
  const failures: string[] = []
  const instance = {
    exports: {
      memory,
      blood_alloc: (bytes: number) => {
        if (next + bytes > memory.buffer.byteLength) memory.grow(Math.ceil(bytes / 65_536) + 1)
        const at = next
        next += bytes
        lent.set(at, bytes)
        return at
      },
      blood_free: (at: number, bytes: number) => {
        expect(lent.get(at)).toBe(bytes)
        lent.delete(at)
      },
      ...exports,
    },
  } as unknown as WebAssembly.Instance
  const module = new Module(instance, (detail) => { failures.push(detail) })
  return { module, memory, lent, failures }
}

test('lo que llega mientras corre una exportación espera a que termine, en orden', () => {
  const seen: string[] = []
  const { module } = fake({
    amon_init: () => 7n,
    amon_frame: (handle: bigint, now: number) => {
      seen.push(`frame ${handle} ${now}`)
      if (now === 1) {
        module.send('amon_blur')
        module.send('amon_frame', 2)
        expect(module.query('state', [])).toBeUndefined()
      }
      seen.push(`fin ${now}`)
    },
    amon_blur: () => { seen.push('blur') },
  })
  module.start('amon_init')
  module.send('amon_frame', 1)
  expect(seen).toEqual(['frame 7 1', 'fin 1', 'blur', 'frame 7 2', 'fin 2'])
})

test('los bytes se prestan y se devuelven; vacío es (0, 0)', () => {
  const got: unknown[] = []
  const { module, lent } = fake({ amon_key: (_: bigint, at: number, size: number, down: number) => { got.push(size > 0 ? module.text(at, size) : [at, size], down) } })
  module.send('amon_key', new TextEncoder().encode('KeyÑ'), 1)
  module.send('amon_key', new Uint8Array(0), 0)
  expect(got).toEqual(['KeyÑ', 1, [0, 0], 0])
  expect(lent.size).toBe(0)
})

test('preguntar: JSON, y si no entra se repite con más lugar', () => {
  const long = JSON.stringify({ text: 'x'.repeat(200_000) })
  let calls = 0
  const { module, lent } = fake({
    amon_query: (_: bigint, name: number, nameSize: number, args: number, argsSize: number, out: number, room: number) => {
      calls++
      const answer = new TextEncoder().encode(module.text(name, nameSize) === 'state' ? long : module.text(args, argsSize))
      if (answer.length <= room) module.bytes().set(answer, out)
      return answer.length
    },
  })
  expect(module.query('look', [1.5, -2])).toEqual([1.5, -2])
  expect(module.query('state', [])).toEqual(JSON.parse(long))
  expect([calls, lent.size]).toEqual([3, 0])
})

test('un trap se cuenta una vez, dice dónde y el módulo no atiende más', () => {
  let calls = 0
  const { module, failures, memory } = fake({
    amon_frame: () => {
      calls++
      throw new WebAssembly.RuntimeError('unreachable')
    },
    __blood_last_trap_ptr: () => 64,
  })
  new Uint8Array(memory.buffer).set(new TextEncoder().encode('amon.client.step'), 200)
  new Uint32Array(memory.buffer, 64, 4).set([3, 41, 200, 16])
  const { error } = console
  console.error = () => {}
  module.send('amon_frame', 1)
  module.send('amon_frame', 2)
  console.error = error
  expect(failures).toEqual(['trap 3 en amon.client.step (expresión 41)'])
  expect([calls, module.alive, module.query('state', [])]).toEqual([1, false, undefined])
})

test('lo que el módulo importa y falta no frena la carga: avisa al usarlo', () => {
  // (module (import "env" "web_now" (func)) (import "env" "gl_x" (func)))
  const bytes = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, 26, 2, 3, 101, 110, 118, 7, 119, 101, 98, 95, 110, 111, 119, 0, 0, 3, 101, 110, 118, 4, 103, 108, 95, 120, 0, 0])
  const absent: string[] = []
  const { env } = importsFor(new WebAssembly.Module(bytes), { web_now: () => 5 }, (name) => { absent.push(name) }) as { env: Record<string, () => number> }
  expect([env['web_now']!(), env['gl_x']!()]).toEqual([5, 0])
  expect(absent).toEqual(['gl_x'])
})
