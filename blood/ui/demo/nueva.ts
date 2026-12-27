/** Las vistas de Blood: `demo.wasm` arma el árbol y el puente de verdad (`web/puente/dom.ts`) lo pone. */
import { DomView } from '../../web/puente/dom.ts'
import { NOW } from './estados.ts'
import type { DemoState } from './estados.ts'

type Call = (...args: (number | bigint)[]) => number | bigint | undefined

export class NewDemo {
  private readonly dom: DomView
  private readonly memory: WebAssembly.Memory
  private readonly exports: WebAssembly.Exports
  private handle: bigint | null = null
  private tree = 0
  private room = 0

  constructor(instance: WebAssembly.Instance, root: HTMLElement) {
    this.exports = instance.exports
    this.memory = instance.exports['memory'] as WebAssembly.Memory
    this.call('__wasm_call_ctors')
    this.dom = new DomView(root, (handler, kind, value, x, y) => {
      if (this.handle === null) return
      this.lend(value, (at, size) => this.call('amon_demo_event', this.handle!, handler, kind, at, size, x, y, NOW))
      this.draw(NOW)
    })
  }

  show(state: DemoState): void {
    this.handle = BigInt(this.json(state, (at, size) => this.call('amon_demo_new', at, size)) ?? 0)
    // La entrada espera un poco antes de preguntar: se la dibuja un rato antes y ahora.
    this.draw(NOW - 1000)
    this.draw(NOW)
    this.answers(state)
  }

  /** Lo que contestarían el servidor y el programa instalado. Se repite después de cambiar de pestaña. */
  answers({ info, desktop }: DemoState): void {
    if (this.handle === null) return
    const { handle } = this
    if (info) this.json(info, (at, size) => this.call('amon_demo_answer', handle, 0, at, size))
    else this.call('amon_demo_answer', handle, 0, 0, 0)
    if (desktop) this.json(desktop, (at, size) => this.call('amon_demo_answer', handle, 1, at, size))
    this.draw(NOW)
  }

  /** Cambia una casilla, como si llegara del servidor (`amon_demo_put`). */
  put(side: number, slot: number, item: number, count: number, now = NOW): void {
    if (this.handle === null) return
    this.call('amon_demo_put', this.handle, side, slot, item, count)
    this.draw(now)
  }

  /** Aplica el árbol si cambió. */
  draw(now: number): boolean {
    if (this.handle === null || this.call('amon_demo_draw', this.handle, now) === 0) return false
    const size = Number(this.call('amon_demo_tree', this.handle, this.tree, this.room))
    if (size > this.room) {
      if (this.room > 0) this.call('blood_free', this.tree, this.room)
      this.room = size * 2
      this.tree = Number(this.call('blood_alloc', this.room, 16)) >>> 0
      this.call('amon_demo_tree', this.handle, this.tree, this.room)
    }
    this.dom.apply(new Uint8Array(this.memory.buffer, this.tree, size))
    return true
  }

  private call(name: string, ...args: (number | bigint)[]): number | bigint | undefined { return (this.exports[name] as Call)(...args) }
  private json<T>(value: unknown, use: (at: number, size: number) => T): T { return this.lend(new TextEncoder().encode(JSON.stringify(value)), use) }
  private lend<T>(data: Uint8Array, use: (at: number, size: number) => T): T {
    if (data.length === 0) return use(0, 0)
    const at = Number(this.call('blood_alloc', data.length, 16)) >>> 0
    new Uint8Array(this.memory.buffer).set(data, at)
    const result = use(at, data.length)
    this.call('blood_free', at, data.length)
    return result
  }
}
