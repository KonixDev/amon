/**
 * Un ciclo entero de `worker.wasm` (create → sector → tile → grass → depth) con el puente de verdad y la página de
 * mentira, contra el Worker de TypeScript: compara cada respuesta y mide las dos. Desde la raíz:
 * `bun blood/world/pruebas/ciclo.ts <worker.wasm> [semilla] [tamaño]`
 */
import { readFileSync } from 'node:fs'
import { Blobs, commonHost, workerHost } from '../../web/puente/host.ts'
import { Module, importsFor } from '../../web/puente/modulo.ts'

const [path = 'blood/dist/client/worker.wasm', seedText = '7', sizeText = '4096'] = process.argv.slice(2)
const seed = Number(seedText)
const size = Number(sizeText)

type Reply = Record<string, unknown> & { type: string }
interface WasmReply { data: Uint8Array; blob: ArrayBuffer | null }
const got: unknown[] = []
const scope = globalThis as unknown as { postMessage: (m: unknown) => void; onmessage: ((e: { data: unknown }) => void) | null }
scope.postMessage = (message) => { got.push(message) }

// El de TypeScript.
await import('../../../client/src/workers/world.worker.ts')
const old = scope.onmessage!
const askOld = (message: unknown): [Reply, number] => {
  got.length = 0
  const start = performance.now()
  old({ data: message })
  return [got[0] as Reply, performance.now() - start]
}

// El de Blood.
const compiled = new WebAssembly.Module(readFileSync(path))
const blobs = new Blobs()
let app: Module | null = null
const current = (): Module => app!
let trapped = ''
const imports = importsFor(compiled, { ...commonHost(current, blobs), ...workerHost(current, blobs) }, (name) => { throw new Error(`falta ${name}`) })
app = new Module(new WebAssembly.Instance(compiled, imports), (detail) => { trapped = detail })
app.start('amon_worker_init')
const ask = (kind: number, id: number, body: (v: DataView) => number, blob: ArrayBuffer | null = null): [WasmReply, number] => {
  got.length = 0
  const data = new Uint8Array(64)
  const view = new DataView(data.buffer)
  view.setUint8(0, kind)
  view.setUint32(1, id, true)
  const end = body(new DataView(data.buffer, 5))
  const start = performance.now()
  app!.send('amon_worker_message', data.subarray(0, 5 + end), blob ? blobs.add(blob) : 0)
  const ms = performance.now() - start
  if (trapped) throw new Error(trapped)
  return [got[0] as WasmReply, ms]
}

let bad = 0
const check = (what: string, ok: boolean): void => {
  if (ok) return
  bad++
  console.error(`✗ ${what}`)
}
const bytes = (v: ArrayBufferView | ArrayBuffer): Uint8Array => (v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength))
const same = (a: ArrayBufferView | ArrayBuffer, b: ArrayBufferView | ArrayBuffer): boolean => Buffer.compare(bytes(a), bytes(b)) === 0
const times = new Map<string, [number, number, number]>()
const note = (what: string, blood: number, ts: number): void => {
  const t = times.get(what) ?? [0, 0, 0]
  times.set(what, [t[0] + blood, t[1] + ts, t[2] + 1])
}
const reader = (reply: WasmReply): DataView => new DataView(reply.data.buffer, reply.data.byteOffset + 5, reply.data.byteLength - 5)
const kindOf = (reply: WasmReply | undefined, want: number, what: string): boolean => {
  const kind = reply?.data[0]
  if (kind === want) return true
  check(`${what}: contestó ${kind} ${kind === 71 ? new TextDecoder().decode(reply!.data.subarray(5)) : ''}`, false)
  return false
}

{
  const [mine, ms] = ask(1, 0, (v) => { v.setUint32(0, seed, true); v.setUint32(4, size, true); return 8 })
  const [theirs, oldMs] = askOld({ type: 'create', params: { seed, size } })
  note('create', ms, oldMs)
  if (kindOf(mine, 65, 'create')) {
    const v = reader(mine)
    const spawns = theirs['spawns'] as { x: number; y: number; z: number; yaw: number }[]
    check('create: cantidad de lugares', v.getUint32(8, true) === spawns.length)
    spawns.forEach((s, i) => { check(`create: lugar ${i}`, [s.x, s.y, s.z, s.yaw].every((k, j) => Math.abs(v.getFloat64(12 + i * 32 + j * 8, true) - k) < 1e-9)) })
  }
}
const half = size / 2
let recycled: ArrayBuffer | null = null
let id = 1
let worst = 0
const middle = half / 64
for (let k = 0; k < 40; k++) {
  const sx = middle - 10 + (k % 8) * 3
  const sz = middle - 6 + Math.floor(k / 8) * 3
  {
    const [mine, ms] = ask(4, ++id, (v) => { v.setUint32(0, sx, true); v.setUint32(4, sz, true); return 8 })
    const [theirs, oldMs] = askOld({ type: 'sector', id, sx, sz })
    note('sector', ms, oldMs)
    if (kindOf(mine, 68, 'sector')) {
      const v = reader(mine)
      const props = theirs['props'] as Record<string, Float32Array> & { count: number }
      const n = v.getUint32(8, true)
      check(`sector ${sx},${sz}: ${n} objetos de ${props.count}`, n === props.count)
      let at = mine.data.byteOffset + 5 + 12
      const part = (length: number): Uint8Array => { const out = new Uint8Array(mine.data.buffer, at, length); at += length; return out }
      check('sector: tipos', same(part(n), props['kind']!.subarray(0, n)))
      for (const name of ['x', 'y', 'z', 'yaw', 'scale']) check(`sector: ${name}`, same(part(n * 4), props[name]!.subarray(0, n)))
      check('sector: alturas', same(part(65 * 65 * 4), theirs['heights'] as Float32Array))
      const matrices = new Float32Array(part(n * 64).slice().buffer)
      const want = theirs['matrices'] as Float32Array
      matrices.forEach((m, i) => { worst = Math.max(worst, Math.abs(m - want[i]!)) })
    }
  }
  {
    const step = [1, 2, 4, 16][k % 4]!
    const x = Math.floor((sx * 64 - half) / (64 * step)) * 64 * step
    const z = Math.floor((sz * 64 - half) / (64 * step)) * 64 * step
    const [mine, ms] = ask(3, ++id, (v) => { v.setInt32(0, x, true); v.setInt32(4, z, true); v.setUint32(8, step, true); return 12 }, recycled)
    const [theirs, oldMs] = askOld({ type: 'tile', id, x, z, step, buffer: null })
    note('tile', ms, oldMs)
    if (kindOf(mine, 67, 'tile')) {
      check(`tile ${x},${z} a ${step} m`, same(mine.blob!, theirs['buffer'] as ArrayBuffer))
      check('tile: rango', reader(mine).getFloat64(0, true) === theirs['min'] && reader(mine).getFloat64(8, true) === theirs['max'])
      recycled = mine.blob
    }
  }
  {
    const perMetre = 6
    const [mine, ms] = ask(5, ++id, (v) => { v.setUint32(0, sx, true); v.setUint32(4, sz, true); v.setFloat64(8, perMetre, true); return 16 })
    const [theirs, oldMs] = askOld({ type: 'grass', id, sx, sz, perMetre })
    note('grass', ms, oldMs)
    if (kindOf(mine, 69, 'grass')) {
      const v = new DataView(mine.blob!)
      let at = 0
      for (const cell of theirs['cells'] as { count: number; place: Float32Array; tint: Uint8Array }[]) {
        check(`grass ${sx},${sz}: cantidad`, v.getUint32(at, true) === cell.count)
        check('grass: lugar', same(new Uint8Array(mine.blob!, at + 4, cell.count * 16), cell.place.subarray(0, cell.count * 4)))
        check('grass: color', same(new Uint8Array(mine.blob!, at + 4 + cell.count * 16, cell.count * 4), cell.tint.subarray(0, cell.count * 4)))
        at += 4 + cell.count * 20
      }
      check('grass: largo', at === mine.blob!.byteLength)
    }
  }
}
{
  const [mine, ms] = ask(6, ++id, (v) => { v.setUint32(0, 8, true); return 4 })
  const [theirs, oldMs] = askOld({ type: 'depth', id, step: 8 })
  note('depth', ms, oldMs)
  if (kindOf(mine, 70, 'depth')) check('depth', reader(mine).getUint32(0, true) === theirs['side'] && same(mine.blob!, theirs['data'] as Uint16Array))
}
{
  const [mine] = ask(4, ++id, (v) => { v.setUint32(0, 9999, true); v.setUint32(4, 0, true); return 8 })
  check('un sector que no existe tiene que fallar', mine.data[0] === 71)
}
if (worst > 0) console.log(`matrices: diferencia máxima ${worst.toExponential(2)}`)
check('matrices', worst < 1e-3)
console.log('pedido   veces   Blood (ms)   TypeScript (ms)')
for (const [what, [blood, ts, count]] of times) console.log(`${what.padEnd(8)} ${String(count).padStart(5)} ${(blood / count).toFixed(2).padStart(12)} ${(ts / count).toFixed(2).padStart(17)}`)
console.log(bad === 0 ? 'todo igual' : `${bad} diferencias`)
process.exit(bad === 0 ? 0 : 1)
