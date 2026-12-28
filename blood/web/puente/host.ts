/** Lo que declara `web/host.blood`, función por función. Un puntero llega como i32: `Module.bytes/copy/text` lo acomodan. */
import { gpuSpeed } from './placa.ts'
import type { DomView } from './dom.ts'
import type { GlImage } from './gl.ts'
import type { Import, Module } from './modulo.ts'
import type { Pace } from './ritmo.ts'
import type { Plug, PlugEvents } from './salas.ts'
import type { Audio } from './sonido.ts'

/** ArrayBuffers que quedan de este lado, por número. 0 = ninguno. */
export class Blobs {
  private readonly items = new Map<number, ArrayBuffer>()
  private last = 0
  add(buffer: ArrayBuffer): number {
    this.items.set(++this.last, buffer)
    return this.last
  }
  get(id: number): ArrayBuffer | undefined { return this.items.get(id) }
  /** Lo saca: quien lo pide se lo queda. */
  take(id: number): ArrayBuffer | null {
    const found = this.items.get(id) ?? null
    this.items.delete(id)
    return found
  }
}

/** Lo que va y viene entre el hilo principal y un Worker. */
export type ToWorker = { type: 'start'; module: WebAssembly.Module } | { type: 'message'; data: Uint8Array<ArrayBuffer>; blob: ArrayBuffer | null }
export type FromWorker = { type: 'message'; data: Uint8Array<ArrayBuffer>; blob: ArrayBuffer | null } | { type: 'failed'; detail: string }

const LEVELS = ['info', 'info', 'warn', 'error'] as const
/** `getRandomValues` no acepta más de una vez. */
const RANDOM_MAX = 65_536

/** Lo que sirve igual en la página y en un Worker. */
export function commonHost(module: () => Module, blobs: Blobs) {
  return {
    web_now: () => performance.now(),
    web_log: (level: number, pointer: number, size: number) => { console[LEVELS[level] ?? 'error'](module().text(pointer, size)) },
    web_random_bytes: (pointer: number, size: number) => {
      const out = module().bytes().subarray(pointer >>> 0, (pointer >>> 0) + (size >>> 0))
      for (let at = 0; at < out.length; at += RANDOM_MAX) crypto.getRandomValues(out.subarray(at, at + RANDOM_MAX))
    },
    web_blob_new: (size: number) => blobs.add(new ArrayBuffer(size >>> 0)),
    web_blob_len: (id: number) => blobs.get(id)?.byteLength ?? 0,
    web_blob_free: (id: number) => { blobs.take(id) },
    web_blob_read: (id: number, offset: number, pointer: number, size: number) => {
      const blob = blobs.get(id)
      if (blob) module().bytes().set(new Uint8Array(blob, offset >>> 0, size >>> 0), pointer >>> 0)
    },
    web_blob_write: (id: number, offset: number, pointer: number, size: number) => {
      const blob = blobs.get(id)
      const from = pointer >>> 0
      if (blob) new Uint8Array(blob).set(module().bytes().subarray(from, from + (size >>> 0)), offset >>> 0)
    },
  } satisfies Record<string, Import>
}

/** Solo en un Worker. */
export function workerHost(module: () => Module, blobs: Blobs) {
  return {
    web_reply: (pointer: number, size: number, blob: number) => {
      const data = module().copy(pointer, size)
      const buffer = blobs.take(blob)
      const message: FromWorker = { type: 'message', data, blob: buffer }
      self.postMessage(message, { transfer: buffer ? [data.buffer, buffer] : [data.buffer] })
    },
  } satisfies Record<string, Import>
}

/** El programa de escritorio (`client/src/net/desktop.ts`). En el navegador no existe. */
export interface DesktopBridge {
  status(): Promise<unknown>
  host(game: unknown): Promise<unknown>
  stop(): Promise<void>
}
export const desktop = (globalThis as { amonDesktop?: DesktopBridge }).amonDesktop ?? null

const DESKTOP_HOST = 1
const DESKTOP_STOP = 2

export interface Page {
  canvas: HTMLCanvasElement
  dom: DomView
  audio: Audio
  images: Map<number, GlImage>
  pace: Pace
  /** `worker.wasm` ya compilado, o que no se pudo. */
  worker: Promise<WebAssembly.Module>
  /** Sin WebGL2 no se puede jugar. */
  hasGl: boolean
  failed: (detail: string) => void
  /** Cómo se entra a esa dirección si no es un servidor. */
  rooms: (url: string) => ((events: PlugEvents) => Plug) | null
}

/** Sin permiso, o en modo privado, no hay dónde guardar: se juega igual. */
function storage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Chrome rechaza el pedido si recién se soltó: no es un error. */
function lock(canvas: HTMLCanvasElement): void {
  try {
    const result: unknown = canvas.requestPointerLock()
    if (result instanceof Promise) result.catch(() => {})
  } catch {
    // Sin permiso para tomar el mouse: se vuelve a intentar con el próximo clic.
  }
}

/** Un archivo del juego, con su dirección relativa a la página. */
export async function download(url: string): Promise<ArrayBuffer> {
  const response = await fetch(new URL(url, document.baseURI))
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.arrayBuffer()
}

/** Solo en la página. */
export function pageHost(module: () => Module, blobs: Blobs, { canvas, dom, audio, images, pace, worker, hasGl, failed, rooms }: Page) {
  const sockets = new Map<number, WebSocket>()
  const plugs = new Map<number, Plug>()
  let workers: Worker[] = []
  let lastImage = 0

  const fetched = (id: number, load: Promise<ArrayBuffer>): void => {
    load.then(
      (buffer) => { module().send('amon_fetched', id, 1, blobs.add(buffer), buffer.byteLength) },
      () => { module().send('amon_fetched', id, 0, 0, 0) },
    )
  }
  const askDesktop = async (action: number, args: string): Promise<ArrayBuffer> => {
    if (!desktop) throw new Error('no es el programa de escritorio')
    const answer = action === DESKTOP_STOP ? await desktop.stop() : action === DESKTOP_HOST ? await desktop.host(JSON.parse(args)) : await desktop.status()
    return new TextEncoder().encode(JSON.stringify(answer ?? null)).buffer
  }
  const decode = async (blob: ArrayBuffer | undefined, offset: number, size: number, side: number, flip: boolean): Promise<ImageBitmap> => {
    if (!blob) throw new Error('no hay de dónde leer la imagen')
    const source = new Blob([new Uint8Array(blob, offset, size)])
    const options: ImageBitmapOptions = { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }
    const whole = await createImageBitmap(source, options)
    const longest = Math.max(whole.width, whole.height)
    if (side === 0 || longest <= side) return whole
    const fit = (length: number): number => Math.max(Math.round((length * side) / longest), 1)
    const small = await createImageBitmap(source, { ...options, resizeWidth: fit(whole.width), resizeHeight: fit(whole.height), resizeQuality: 'high' })
    whole.close()
    return small
  }

  return {
    web_page_flags: () => (desktop ? 1 : 0) | (location.protocol === 'https:' ? 2 : 0)
      | (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 4 : 0) | (hasGl ? 0 : 8),
    web_desktop: (id: number, action: number, pointer: number, size: number) => { fetched(id, askDesktop(action, module().text(pointer, size))) },
    web_fetch: (id: number, pointer: number, size: number) => { fetched(id, download(module().text(pointer, size))) },
    web_image_decode: (id: number, blob: number, offset: number, bytes: number, size: number, flip: number) => {
      decode(blobs.get(blob), offset >>> 0, bytes >>> 0, size, flip !== 0).then(
        (image) => {
          images.set(++lastImage, image)
          module().send('amon_image', id, lastImage, image.width, image.height)
        },
        () => { module().send('amon_image', id, 0, 0, 0) },
      )
    },
    web_image_free: (id: number) => {
      const image = images.get(id)
      if (image instanceof ImageBitmap) image.close()
      images.delete(id)
    },

    web_workers_start: (count: number) => {
      for (const old of workers) old.terminate()
      workers = []
      try {
        for (let i = 0; i < count; i++) {
          const made = new Worker(new URL('worker.js', document.baseURI), { type: 'module' })
          made.onmessage = ({ data: message }: MessageEvent<FromWorker>) => {
            if (message.type === 'failed') failed(message.detail)
            else module().send('amon_worker_message', i, message.data, message.blob ? blobs.add(message.blob) : 0)
          }
          made.onerror = (event) => { failed(`worker: ${event.message}`) }
          workers.push(made)
          const start = (compiled: WebAssembly.Module): void => {
            const message: ToWorker = { type: 'start', module: compiled }
            made.postMessage(message)
          }
          worker.then(start, () => { failed('worker.wasm') })
        }
      } catch (error) {
        console.error(error)
      }
      return workers.length
    },
    web_worker_post: (index: number, pointer: number, size: number, blob: number) => {
      const data = module().copy(pointer, size)
      const buffer = blobs.take(blob)
      const message: ToWorker = { type: 'message', data, blob: buffer }
      workers[index]?.postMessage(message, { transfer: buffer ? [data.buffer, buffer] : [data.buffer] })
    },

    web_socket_open: (id: number, pointer: number, size: number) => {
      const closed = (): void => {
        sockets.delete(id)
        module().send('amon_socket_close', id)
      }
      try {
        const url = module().text(pointer, size)
        const room = rooms(url)
        if (room) {
          let plug: Plug | null = null
          const own = (): boolean => plug !== null && plugs.get(id) === plug
          plug = room({
            open: () => { if (own()) module().send('amon_socket_open', id) },
            message: (data) => { if (own()) module().send('amon_socket_message', id, data) },
            closed: () => { if (own()) { plugs.delete(id); module().send('amon_socket_close', id) } },
          })
          plugs.set(id, plug)
          return
        }
        const socket = new WebSocket(url)
        socket.binaryType = 'arraybuffer'
        const current = (): boolean => sockets.get(id) === socket
        socket.onopen = () => { if (current()) module().send('amon_socket_open', id) }
        socket.onmessage = ({ data }: MessageEvent<unknown>) => {
          if (current() && data instanceof ArrayBuffer) module().send('amon_socket_message', id, new Uint8Array(data))
        }
        socket.onclose = () => { if (current()) closed() }
        sockets.set(id, socket)
      } catch {
        // Una dirección que no sirve: es lo mismo que no poder conectar.
        closed()
      }
    },
    web_socket_send: (id: number, pointer: number, size: number) => {
      const plug = plugs.get(id)
      if (plug) return plug.send(module().copy(pointer, size)) ? 1 : 0
      const socket = sockets.get(id)
      if (socket?.readyState !== WebSocket.OPEN) return 0
      socket.send(module().copy(pointer, size))
      return 1
    },
    web_socket_close: (id: number) => {
      plugs.get(id)?.close()
      plugs.delete(id)
      const socket = sockets.get(id)
      sockets.delete(id)
      socket?.close()
    },

    web_storage_get: (keyPointer: number, keySize: number, pointer: number, size: number) => {
      try {
        const value = storage()?.getItem(module().text(keyPointer, keySize)) ?? null
        if (value === null) return -1
        const encoded = new TextEncoder().encode(value)
        module().bytes().set(encoded.subarray(0, size >>> 0), pointer >>> 0)
        return encoded.length
      } catch {
        return -1
      }
    },
    web_storage_set: (keyPointer: number, keySize: number, pointer: number, size: number) => {
      const store = storage()
      if (!store) return 0
      try {
        store.setItem(module().text(keyPointer, keySize), module().text(pointer, size))
        return 1
      } catch {
        return 0
      }
    },

    web_pointer_lock: (on: number) => {
      if (on !== 0) lock(canvas)
      else if (document.pointerLockElement) document.exitPointerLock()
    },
    web_timer: (id: number, ms: number) => { setTimeout(() => { module().send('amon_timer', id) }, ms) },
    web_reload_page: () => { location.reload() },
    web_open_page: (pointer: number, size: number) => { location.search = module().text(pointer, size) },
    web_page_hidden: () => document.hidden,
    web_frame_pace: (free: number) => { pace.free = free !== 0 },
    web_save_file: (namePointer: number, nameSize: number, pointer: number, size: number) => {
      const link = document.createElement('a')
      const url = URL.createObjectURL(new Blob([module().copy(pointer, size)], { type: 'application/json' }))
      link.href = url
      link.download = module().text(namePointer, nameSize)
      link.click()
      setTimeout(() => { URL.revokeObjectURL(url) }, 10_000)
    },

    web_sound_new: (pointer: number, count: number, rate: number) => {
      const samples = module().copy(pointer, (count >>> 0) * 4)
      return audio.add(new Float32Array(samples.buffer), rate >>> 0)
    },
    web_sound_load: (pointer: number, size: number, count: number, step: number) =>
      audio.load(download(module().text(pointer, size)), count >>> 0, step),
    web_sound_play: (sound: number, volume: number, rate: number, x: number, y: number, z: number) => { audio.play(sound, volume, rate, x, y, z) },

    web_sound_volume: (effects: number, ambience: number) => { audio.setVolume(effects, ambience) },
    web_sound_bed: (pointer: number, size: number) => audio.beds.add(module().text(pointer, size)),
    web_sound_bed_level: (bed: number, level: number) => { audio.beds.level(bed, level) },
    web_sound_shelter: (cover: number) => { audio.beds.shelter(cover) },
    web_gpu_name: (pointer: number, size: number) => {
      const gl = hasGl ? canvas.getContext('webgl2') : null
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      const name: unknown = gl && info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null
      const encoded = new TextEncoder().encode(typeof name === 'string' ? name : '').subarray(0, size >>> 0)
      module().bytes().set(encoded, pointer >>> 0)
      return encoded.length
    },
    web_gpu_speed: () => gpuSpeed(),

    web_picture_open: (id: number, width: number, height: number) => {
      const picture = dom.picture(id)
      picture.width = width
      picture.height = height
    },
    web_picture_put: (id: number, x: number, y: number, width: number, height: number, blob: number) => {
      const pixels = blobs.take(blob)
      // Lo que falta queda transparente: abajo está la lámina más gruesa.
      if (!pixels || pixels.byteLength !== width * height * 4) return
      dom.picture(id).getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), x, y)
    },

    web_dom_apply: (pointer: number, size: number) => {
      const from = pointer >>> 0
      dom.apply(module().bytes().subarray(from, from + (size >>> 0)))
    },
  } satisfies Record<string, Import>
}
