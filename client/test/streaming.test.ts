import { describe, expect, test } from 'bun:test'
import { JobQueue, MAX_ATTEMPTS, loadFailed } from '../src/render/world/jobs.ts'
import type { Job } from '../src/render/world/jobs.ts'
import { TileTree, ringLevels, squareDistance } from '../src/render/world/rings.ts'
import type { TileNode } from '../src/render/world/rings.ts'
import { Uploads } from '../src/render/world/uploads.ts'
import { finishesWithin } from '../src/render/world/wait.ts'

describe('anillos', () => {
  const area = (nodes: readonly TileNode<string>[]): number => nodes.reduce((sum, n) => sum + ringLevels(1)[n.level]!.size ** 2, 0)

  test('corriendo, siempre se tapa el mapa entero sin encimarse y con el detalle pedido', () => {
    const released: string[] = []
    const tree = new TileTree<string>(4096, ringLevels(1), (m) => released.push(m))
    let made = 0
    const first = tree.update(0, 0)
    expect(first.visible).toEqual([])
    for (const root of tree.roots) tree.attach(root, `raíz ${made++}`)
    for (let step = 0; step < 400; step++) {
      const x = -1500 + step * 7
      const { missing } = tree.update(x, x * 0.4)
      // Llega de a poco, como en el juego.
      for (const node of missing.slice(0, 9)) tree.attach(node, `m${made++}`)
      const { visible } = tree.update(x, x * 0.4)
      expect(area(visible)).toBe(4096 * 4096)
      expect(visible.every((n) => n.mesh !== null)).toBe(true)
    }
    for (let k = 0; k < 40; k++) for (const node of tree.update(1300, 520).missing) tree.attach(node, `f${made++}`)
    const { visible, missing } = tree.update(1300, 520)
    expect(missing).toEqual([])
    for (const n of visible) {
      const { size, step } = ringLevels(1)[n.level]!
      const d = squareDistance(n.x, n.z, size, 1300, 520)
      if (d < 128) expect(step).toBe(1)
      else if (d < 384) expect(step).toBeLessThanOrEqual(2)
      else if (d < 1000) expect(step).toBeLessThanOrEqual(4)
    }
    // Nada se pierde ni se suelta dos veces.
    expect(new Set(released).size).toBe(released.length)
    expect(released.length).toBeGreaterThan(50)
  })

  test('ida y vuelta de unos metros en el límite no cambia de nivel', () => {
    const tree = new TileTree<string>(2048, ringLevels(1), () => {})
    const fill = (x: number): number => {
      let asked = 0
      for (let k = 0; k < 6; k++) for (const n of tree.update(x, 10).missing) { tree.attach(n, 'm'); asked++ }
      return asked
    }
    fill(100)
    fill(106)
    for (let k = 0; k < 10; k++) expect(fill(k % 2 ? 100 : 106)).toBe(0)
  })
})

describe('cola de trabajos', () => {
  const job = (key: string, priority: number): Job<string> => ({ key, priority, make: (id) => ({ message: `${id}:${key}`, transfer: [] }) })

  test('sale primero lo cercano, no repite lo que ya viaja y cancela lo que sobra', () => {
    const sent: string[] = []
    const queue = new JobQueue<string>([{ post: (m) => sent.push(m) }])
    queue.replace([job('lejos', 900), job('acá', 1), job('medio', 50), job('fondo', 5000)])
    expect(sent).toEqual(['1:acá', '2:medio'])
    queue.replace([job('acá', 1), job('lejos', 900), job('nuevo', 3)])
    expect(queue.cancelled).toBe(1)
    expect(queue.finish(1)).toBe('acá')
    expect(sent).toEqual(['1:acá', '2:medio', '3:nuevo'])
    expect(queue.finish(1)).toBeNull()
    queue.finish(2)
    queue.finish(3)
    queue.finish(4)
    expect(queue.size).toBe(0)
    expect(sent.length).toBe(4)
  })

  test('un trabajo que falla se libera y se reintenta, pero no para siempre', () => {
    const sent: string[] = []
    const queue = new JobQueue<string>([{ post: (m) => sent.push(m) }])
    for (let id = 1; id <= MAX_ATTEMPTS; id++) {
      queue.replace([job('roto', 1)])
      expect(sent.length).toBe(id)
      expect(queue.fail(id)).toBe('roto')
      expect(queue.size).toBe(0)
    }
    queue.replace([job('roto', 1), job('sano', 2)])
    expect(sent.at(-1)).toBe(`${MAX_ATTEMPTS + 1}:sano`)
    expect(queue.stuck).toBe(false)
    queue.finish(MAX_ATTEMPTS + 1)
    expect(queue.stuck).toBe(true)
  })

  test('un trabajo agotado corta la carga solo si no alcanza para jugar y no queda nada en camino', () => {
    const queue = new JobQueue<string>([{ post: () => {} }])
    for (let id = 1; id <= MAX_ATTEMPTS; id++) {
      queue.replace([job('pasto', 1)])
      queue.fail(id)
    }
    expect(queue.stuck).toBe(true)
    expect(loadFailed(true, true, queue.stuck)).toBe(false)
    expect(loadFailed(false, false, queue.stuck)).toBe(false)
    expect(loadFailed(false, true, queue.stuck)).toBe(true)
  })

  test('un Worker caído devuelve lo que tenía y no recibe nada más', () => {
    const sent: string[] = []
    const queue = new JobQueue<string>([{ post: (m) => sent.push(`A${m}`) }, { post: (m) => sent.push(`B${m}`) }])
    const all = ['a', 'b', 'c', 'd'].map((k, i) => job(k, i))
    queue.replace(all)
    expect(sent).toEqual(['A1:a', 'B2:b', 'A3:c', 'B4:d'])
    queue.retire(0)
    queue.retire(0)
    expect(queue.size).toBe(2)
    // Una respuesta atrasada del caído no descuenta dos veces.
    expect(queue.finish(1)).toBeNull()
    queue.replace(all)
    queue.finish(2)
    queue.finish(4)
    expect(sent.slice(4)).toEqual(['B5:a', 'B6:c'])
    queue.retire(1)
    queue.replace(all)
    expect(sent.length).toBe(6)
    expect(queue.stuck).toBe(true)
  })
})

describe('subidas', () => {
  test('corta al llegar al presupuesto, sigue en el cuadro que viene y respeta la prioridad', () => {
    let clock = 0
    const done: string[] = []
    const step = (name: string) => (): void => { clock += 1; done.push(name) }
    const uploads = new Uploads()
    uploads.add(10, [step('b1'), step('b2'), step('b3')])
    uploads.add(1, [step('a1')])
    uploads.run(3, () => clock)
    expect(done).toEqual(['a1', 'b1', 'b2'])
    expect(uploads.lastMs).toBeLessThanOrEqual(3)
    // Lo empezado se termina antes que lo recién llegado.
    uploads.add(0, [step('c1')])
    uploads.run(3, () => clock)
    expect(done).toEqual(['a1', 'b1', 'b2', 'b3', 'c1'])
  })

  test('un paso más caro que el presupuesto igual avanza', () => {
    let clock = 0
    const uploads = new Uploads()
    uploads.add(0, [() => { clock += 20 }, () => { clock += 20 }])
    uploads.run(3, () => clock)
    expect(uploads.size).toBe(1)
    expect(uploads.peakMs).toBe(20)
  })
})

describe('espera con límite', () => {
  test('lo que no termina nunca no frena; lo que falla avisa', async () => {
    expect(await finishesWithin(Promise.resolve('listo'), 1000)).toBe(true)
    expect(await finishesWithin(new Promise(() => {}), 10)).toBe(false)
    expect(finishesWithin(Promise.reject(new Error('roto')), 1000)).rejects.toThrow('roto')
  })
})
