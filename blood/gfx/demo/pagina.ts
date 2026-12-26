/** La página de la demo: el puente mínimo para que `gfx` baje, decodifique y dibuje. El del juego es `web/puente/`. */
import { createGl } from '../../web/puente/gl.ts'
import type { GlImage } from '../../web/puente/gl.ts'

interface Exports {
  memory: WebAssembly.Memory
  __wasm_call_ctors?(): void
  demo_init(width: number, height: number, scale: number, quality: number): bigint
  demo_frame(h: bigint, now: number): void
  demo_fetched(h: bigint, id: number, ok: number, blob: number, bytes: number): void
  demo_image(h: bigint, id: number, image: number, width: number, height: number): void
  demo_stat(h: bigint, what: number): number
}

async function start(): Promise<void> {
  const canvas = document.querySelector('canvas')
  if (!canvas) throw new Error('falta el canvas')
  const images = new Map<number, GlImage>()
  const blobs = new Map<number, ArrayBuffer>()
  let next = 0
  let handle = 0n
  let exports: Exports | null = null
  const wasm = (): Exports => {
    if (!exports) throw new Error('el módulo todavía no está')
    return exports
  }
  const bytes = (pointer: number, size: number): Uint8Array<ArrayBuffer> => new Uint8Array(wasm().memory.buffer as ArrayBuffer, pointer >>> 0, size >>> 0)
  const text = (pointer: number, size: number): string => new TextDecoder().decode(bytes(pointer, size).slice())

  const host = {
    web_now: () => performance.now(),
    web_log: (level: number, pointer: number, size: number) => { console[level > 1 ? 'error' : level === 1 ? 'warn' : 'log'](text(pointer, size)) },
    web_fetch: (id: number, pointer: number, size: number) => {
      fetch(text(pointer, size)).then(async (response) => {
        if (!response.ok) throw new Error(String(response.status))
        const data = await response.arrayBuffer()
        blobs.set(++next, data)
        wasm().demo_fetched(handle, id, 1, next, data.byteLength)
      }).catch(() => { wasm().demo_fetched(handle, id, 0, 0, 0) })
    },
    web_blob_read: (blob: number, offset: number, pointer: number, size: number) => {
      const from = blobs.get(blob)
      if (from) bytes(pointer, size).set(new Uint8Array(from, offset >>> 0, size >>> 0))
    },
    web_blob_free: (blob: number) => { blobs.delete(blob) },
    web_image_decode: (id: number, blob: number, offset: number, size: number) => {
      const from = blobs.get(blob)
      if (!from) return
      createImageBitmap(new Blob([new Uint8Array(from, offset >>> 0, size >>> 0)]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then(
        (image) => {
          images.set(++next, image)
          wasm().demo_image(handle, id, next, image.width, image.height)
        },
        () => { wasm().demo_image(handle, id, 0, 0, 0) },
      )
    },
    web_image_free: (id: number) => {
      const image = images.get(id)
      if (image instanceof ImageBitmap) image.close()
      images.delete(id)
    },
  }
  const compiled = await WebAssembly.compile(await (await fetch('demo.wasm')).arrayBuffer())
  const gl = createGl(canvas, () => wasm().memory, images, blobs)
  const instance = await WebAssembly.instantiate(compiled, { env: { ...host, ...gl } })
  exports = instance.exports as unknown as Exports
  exports.__wasm_call_ctors?.()
  handle = exports.demo_init(innerWidth, innerHeight, devicePixelRatio, Number(new URLSearchParams(location.search).get('calidad') ?? 1))

  let count = 0
  let since = performance.now()
  let fps = 0
  const errors: number[] = []
  const frame = (now: number): void => {
    const e = wasm()
    e.demo_frame(handle, now)
    const error = gl.gl_error()
    if (error !== 0 && errors.length < 8) {
      errors.push(error)
      console.error(`[gl] error 0x${error.toString(16)} en el cuadro ${count}`)
    }
    count++
    if (now - since > 1000) {
      fps = Math.round((count * 1000) / (now - since))
      count = 0
      since = now
    }
    const stat = (what: number): number => e.demo_stat(handle, what)
    Object.assign(window, { gfx: { ready: stat(0) > 0 && stat(1) === 0, frames: stat(0), broken: stat(2), calls: stat(3), triangles: stat(4), allocs: stat(5), fps, errors } })
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

start().catch((error: unknown) => {
  console.error(error)
  Object.assign(window, { gfx: { failed: String(error) } })
})
