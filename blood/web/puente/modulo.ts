/**
 * Un módulo WASM hecho con Blood. JavaScript nunca entra a una exportación mientras corre otra: lo que llega en el medio
 * (un evento que dispara el propio puente, por ejemplo) espera en una cola.
 */

export type Arg = number | bigint | Uint8Array
export type Import = (...args: never[]) => number | boolean | bigint | void
type Export = (...args: (number | bigint)[]) => number | bigint | undefined

interface Runtime {
  memory: WebAssembly.Memory
  blood_alloc: (bytes: number, align: number) => number
  blood_free: (pointer: number, bytes: number) => void
}

function runtimeOf(exports: WebAssembly.Exports): Runtime {
  const { memory, blood_alloc: alloc, blood_free: free } = exports
  if (!(memory instanceof WebAssembly.Memory) || typeof alloc !== 'function' || typeof free !== 'function') throw new Error('no es un módulo de Blood')
  return { memory, blood_alloc: alloc as Runtime['blood_alloc'], blood_free: free as Runtime['blood_free'] }
}

const decoder = new TextDecoder()

export class Module {
  readonly memory: WebAssembly.Memory
  /** El número de la caja de estado, el primer argumento de todo salvo el arranque. */
  handle: bigint = 0n
  private readonly exports: WebAssembly.Exports
  private readonly runtime: Runtime
  private readonly queue: (() => void)[] = []
  private readonly missing = new Set<string>()
  private busy = false
  private stopped = false
  private held = new Uint8Array(0)

  /** `failed` se llama una sola vez, con un texto para mostrar; después el módulo no atiende más. */
  constructor(instance: WebAssembly.Instance, private readonly failed: (detail: string) => void) {
    this.exports = instance.exports
    this.runtime = runtimeOf(instance.exports)
    this.memory = this.runtime.memory
    const { __wasm_call_ctors: ctors } = instance.exports
    if (typeof ctors === 'function') ctors()
  }

  get alive(): boolean { return !this.stopped }

  /** La memoria, vista de nuevo si creció. */
  bytes(): Uint8Array<ArrayBuffer> {
    const buffer = this.memory.buffer as ArrayBuffer
    if (this.held.buffer !== buffer) this.held = new Uint8Array(buffer)
    return this.held as Uint8Array<ArrayBuffer>
  }
  /** Copia de un tramo: lo que se guarda no puede apuntar a la memoria del módulo. */
  copy(pointer: number, size: number): Uint8Array<ArrayBuffer> { return this.bytes().slice(pointer >>> 0, (pointer >>> 0) + (size >>> 0)) }
  text(pointer: number, size: number): string { return decoder.decode(this.copy(pointer, size)) }

  /** Llama a `name(handle, ...args)` ahora o, si está corriendo otra, apenas termine. */
  send(name: string, ...args: Arg[]): void { this.enter(() => { this.call(name, this.handle, ...args) }) }

  private enter(job: () => void): void {
    if (this.stopped) return
    if (this.busy) {
      this.queue.push(job)
      return
    }
    this.busy = true
    try {
      for (let next: (() => void) | undefined = job; next; next = this.queue.shift()) next()
    } catch (error) {
      this.stop(error)
    } finally {
      this.busy = false
    }
  }

  /** El arranque: devuelve el número de la caja. */
  start(name: string, ...args: Arg[]): void {
    this.enter(() => {
      const handle = this.call(name, ...args)
      if (typeof handle !== 'bigint') throw new Error(`${name} no devolvió su estado`)
      this.handle = handle
    })
  }

  /** `amon_query`: lo que contesta en JSON; `undefined` = nada, o el módulo no puede atender. */
  query(name: string, args: readonly unknown[]): unknown {
    if (this.stopped || this.busy) return undefined
    const encoder = new TextEncoder()
    const input = [encoder.encode(name), encoder.encode(JSON.stringify(args))]
    let found: unknown
    this.enter(() => {
      let room = 1 << 16
      for (let attempt = 0; attempt < 4; attempt++) {
        const out = this.alloc(room)
        const size = Number(this.call('amon_query', this.handle, ...input, out, room) ?? 0) >>> 0
        const text = size > 0 && size <= room ? this.text(out, size) : ''
        this.runtime.blood_free(out, room)
        if (size <= room) {
          if (text !== '') found = JSON.parse(text)
          return
        }
        room = size + (size >> 2)
      }
    })
    return found
  }

  private alloc(size: number): number {
    const pointer = this.runtime.blood_alloc(size, 16) >>> 0
    if (pointer === 0) throw new Error('sin memoria')
    return pointer
  }

  /** Directo, para quien está solo con el módulo (la partida): devuelve lo que contesta la función. */
  call(name: string, ...args: Arg[]): number | bigint | undefined {
    const target = this.exports[name]
    if (typeof target !== 'function') {
      if (!this.missing.has(name)) console.error(`[puente] el módulo no exporta ${name}`)
      this.missing.add(name)
      return undefined
    }
    const flat: (number | bigint)[] = []
    const lent: [number, number][] = []
    for (const arg of args) {
      if (!(arg instanceof Uint8Array)) flat.push(arg)
      else if (arg.length === 0) flat.push(0, 0)
      else {
        const pointer = this.alloc(arg.length)
        this.bytes().set(arg, pointer)
        lent.push([pointer, arg.length])
        flat.push(pointer, arg.length)
      }
    }
    const result = (target as Export)(...flat)
    for (const [pointer, size] of lent) this.runtime.blood_free(pointer, size)
    return result
  }

  private stop(error: unknown): void {
    this.stopped = true
    this.queue.length = 0
    console.error(error)
    this.failed(this.trap() ?? (error instanceof Error ? error.message : String(error)))
  }

  /** Dónde se frenó: `{ tipo i32, expresión i32, función ptr, largo i32 }`. */
  private trap(): string | null {
    const { __blood_last_trap_ptr: last } = this.exports
    if (typeof last !== 'function') return null
    const at = Number(last()) >>> 0
    const memory = this.bytes()
    if (at === 0 || at + 16 > memory.length) return null
    const view = new DataView(memory.buffer, at, 16)
    const [kind, expression, name, size] = [0, 4, 8, 12].map((offset) => view.getUint32(offset, true)) as [number, number, number, number]
    if (kind === 0 && expression === 0) return null
    const where = size > 0 && name + size <= memory.length ? this.text(name, size) : `#${name}`
    return `trap ${kind} en ${where} (expresión ${expression})`
  }
}

/** Lo que el módulo importa y nadie escribió se avisa al usarlo, no al cargar: así un `gl_*` que falta no frena todo. */
export function importsFor(module: WebAssembly.Module, have: Record<string, Import>, absent: (name: string) => void): WebAssembly.Imports {
  const env: Record<string, WebAssembly.ImportValue> = {}
  for (const { name, kind } of WebAssembly.Module.imports(module)) {
    if (kind !== 'function') continue
    env[name] = have[name] ?? (() => {
      absent(name)
      return 0
    })
  }
  return { env }
}
