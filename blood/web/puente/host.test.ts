import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { roomOfSecret } from '../../signal/rooms.ts'
import type { DomView } from './dom.ts'
import type { Photo } from './foto.ts'
import type { GlImage, GlReader } from './gl.ts'
import { Blobs, pageHost } from './host.ts'
import type { Page } from './host.ts'
import type { Module } from './modulo.ts'
import type { FromParty } from './partida.ts'
import type { Pace } from './ritmo.ts'
import type { Audio } from './sonido.ts'

const PARTY_OPEN = 1
const PARTY_CLOSE = 2

type WindowListener = (event: unknown) => void

class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: FakeWebSocket[] = []

  readonly url: string
  binaryType = 'blob'
  readyState = FakeWebSocket.CONNECTING
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  readonly sent: unknown[] = []

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  send(data: unknown): void { this.sent.push(data) }
  close(): void { this.closed = true; this.readyState = FakeWebSocket.CLOSED }
}

class FakeWorker {
  static instances: FakeWorker[] = []
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  terminated = false
  readonly posted: unknown[] = []

  constructor(_url: URL, _options?: WorkerOptions) {
    FakeWorker.instances.push(this)
  }

  postMessage(message: unknown): void { this.posted.push(message) }
  terminate(): void { this.terminated = true }
  emit(data: FromParty): void { this.onmessage?.({ data }) }
}

interface FakeEnv {
  windowListeners: Map<string, Set<WindowListener>>
  documentListeners: Map<string, Set<WindowListener>>
  addedCount: Map<string, number>
  removedCount: Map<string, number>
  fireBeforeUnload(): { prevented: boolean; returnValue: string | undefined }
  restore(): void
}

function installFakeBrowser(): FakeEnv {
  const saved = new Map<string, { had: boolean; value: unknown }>()
  const setGlobal = (name: string, value: unknown): void => {
    const bag = globalThis as Record<string, unknown>
    if (!saved.has(name)) saved.set(name, { had: name in bag, value: bag[name] })
    bag[name] = value
  }

  const windowListeners = new Map<string, Set<WindowListener>>()
  const documentListeners = new Map<string, Set<WindowListener>>()
  const addedCount = new Map<string, number>()
  const removedCount = new Map<string, number>()

  const addTo = (map: Map<string, Set<WindowListener>>, type: string, fn: WindowListener, track: boolean): void => {
    let set = map.get(type)
    if (!set) { set = new Set(); map.set(type, set) }
    set.add(fn)
    if (track) addedCount.set(type, (addedCount.get(type) ?? 0) + 1)
  }
  const removeFrom = (map: Map<string, Set<WindowListener>>, type: string, fn: WindowListener, track: boolean): void => {
    map.get(type)?.delete(fn)
    if (track) removedCount.set(type, (removedCount.get(type) ?? 0) + 1)
  }

  const fakeWindow = {
    addEventListener: (type: string, fn: WindowListener) => { addTo(windowListeners, type, fn, true) },
    removeEventListener: (type: string, fn: WindowListener) => { removeFrom(windowListeners, type, fn, true) },
    localStorage: {
      store: new Map<string, string>(),
      getItem(key: string): string | null { return this.store.get(key) ?? null },
      setItem(key: string, value: string): void { this.store.set(key, value) },
    },
    matchMedia: () => ({ matches: false }),
  }
  const fakeDocument = {
    baseURI: 'http://127.0.0.1:28920/',
    hidden: false,
    pointerLockElement: null,
    querySelector: () => null,
    addEventListener: (type: string, fn: WindowListener) => { addTo(documentListeners, type, fn, false) },
    removeEventListener: (type: string, fn: WindowListener) => { removeFrom(documentListeners, type, fn, false) },
  }

  FakeWebSocket.instances = []
  FakeWorker.instances = []

  setGlobal('window', fakeWindow)
  setGlobal('document', fakeDocument)
  setGlobal('location', { href: 'http://127.0.0.1:28920/', protocol: 'http:', search: '' })
  setGlobal('WebSocket', FakeWebSocket)
  setGlobal('Worker', FakeWorker)
  setGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ signal: 1, page: null, ice: [] }), { status: 200 })))

  return {
    windowListeners,
    documentListeners,
    addedCount,
    removedCount,
    fireBeforeUnload() {
      let prevented = false
      const event: { preventDefault(): void; returnValue?: string } = {
        preventDefault() { prevented = true },
      }
      for (const fn of [...(windowListeners.get('beforeunload') ?? [])]) fn(event)
      return { prevented, returnValue: event.returnValue }
    },
    restore() {
      const bag = globalThis as Record<string, unknown>
      for (const [name, entry] of saved) {
        if (entry.had) bag[name] = entry.value
        else delete bag[name]
      }
    },
  }
}

function createHostHarness(options?: { scripted?: boolean; dom?: DomView; glReader?: GlReader }) {
  const memory = new Uint8Array(65_536)
  let nextPtr = 16
  const sent: { name: string; args: unknown[] }[] = []
  const blobs = new Blobs()

  const writeText = (text: string): [number, number] => {
    const encoded = new TextEncoder().encode(text)
    const ptr = nextPtr
    memory.set(encoded, ptr)
    nextPtr += encoded.length + 8
    return [ptr, encoded.length]
  }

  const fakeModule = {
    text: (ptr: number, size: number) => new TextDecoder().decode(memory.subarray(ptr >>> 0, (ptr >>> 0) + (size >>> 0))),
    bytes: () => memory,
    copy: (ptr: number, size: number) => new Uint8Array(memory.slice(ptr >>> 0, (ptr >>> 0) + (size >>> 0))),
    send: (name: string, ...args: unknown[]) => { sent.push({ name, args }) },
  } as unknown as Module

  const page: Page = {
    canvas: {} as HTMLCanvasElement,
    dom: options?.dom ?? ({} as DomView),
    audio: {} as Audio,
    images: new Map<number, GlImage>(),
    pace: { free: false } as Pace,
    worker: Promise.resolve({} as WebAssembly.Module),
    compileHosting: () => Promise.resolve({} as WebAssembly.Module),
    hasGl: true,
    ...(options?.glReader ? { glReader: options.glReader } : {}),
    photo: {} as Photo,
    failed: () => {},
    ...(options?.scripted !== undefined ? { scripted: options.scripted } : {}),
  }

  const host = pageHost(() => fakeModule, blobs, page)

  const openSocket = (id: number, url: string): void => {
    const [ptr, size] = writeText(url)
    host.web_socket_open(id, ptr, size)
  }

  const callParty = (reqId: number, action: number, payload: unknown = {}): void => {
    const [ptr, size] = writeText(JSON.stringify(payload))
    host.web_party(reqId, action, ptr, size)
  }

  return { host, blobs, sent, openSocket, callParty }
}

const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 20) })

describe('pageHost beforeunload guard', () => {
  let env: FakeEnv

  beforeEach(() => { env = installFakeBrowser() })
  afterEach(() => { env.restore() })

  test('invitado WebRTC (plugs): registra beforeunload al conectar y lo quita al cerrar local o remotamente', async () => {
    const { host, openSocket } = createHostHarness()
    const room = roomOfSecret('11'.repeat(32))!

    // Código de sala inválido no registra beforeunload.
    openSocket(1, 'amon-room:INVALIDA')
    expect(env.windowListeners.get('beforeunload')?.size ?? 0).toBe(0)

    // Cierre iniciado por el cliente (web_socket_close).
    openSocket(2, `amon-room:${room}`)
    expect(env.windowListeners.get('beforeunload')?.size).toBe(1)
    const fired = env.fireBeforeUnload()
    expect(fired).toEqual({ prevented: true, returnValue: '' })

    host.web_socket_close(2)
    expect(env.windowListeners.get('beforeunload')?.size).toBe(0)

    // Cierre iniciado remotamente (events.closed() desde joinRoom).
    openSocket(3, `amon-room:${room}`)
    expect(env.windowListeners.get('beforeunload')?.size).toBe(1)
    await flush()
    const signalWs = FakeWebSocket.instances.at(-1)
    expect(signalWs).toBeDefined()
    signalWs!.onclose?.()
    expect(env.windowListeners.get('beforeunload')?.size).toBe(0)
  })

  test('cliente WebSocket (sockets): registra beforeunload, soporta múltiples sockets y lo quita al cerrar', () => {
    const { host, openSocket } = createHostHarness()

    openSocket(1, 'ws://127.0.0.1:28900/ws')
    expect(env.windowListeners.get('beforeunload')?.size).toBe(1)
    expect(env.fireBeforeUnload()).toEqual({ prevented: true, returnValue: '' })

    // Segundo socket no duplica el listener.
    openSocket(2, 'ws://127.0.0.1:28900/ws')
    expect(env.windowListeners.get('beforeunload')?.size).toBe(1)
    expect(env.addedCount.get('beforeunload')).toBe(1)

    // Cerrar uno de los dos (remoto) mantiene el guard.
    FakeWebSocket.instances[0]!.onclose?.()
    expect(env.windowListeners.get('beforeunload')?.size).toBe(1)

    // Cerrar el último (local) quita el guard.
    host.web_socket_close(2)
    expect(env.windowListeners.get('beforeunload')?.size).toBe(0)
  })

  test('anfitrión (activeParty): registra sin duplicar con plug local, guarda en beforeunload y quita al cerrar o caer', async () => {
    const { host, openSocket, callParty } = createHostHarness()
    const secret = '22'.repeat(32)
    const room = roomOfSecret(secret)!

    callParty(1, PARTY_OPEN, { awake: false, room, secret, name: 'Prueba' })
    await flush()
    const worker = FakeWorker.instances.at(-1)
    expect(worker).toBeDefined()
    worker!.emit({ type: 'ready', party: { room, secret, name: 'Prueba', seed: 7, size: 2048, pvp: true } })
    await flush()

    expect(env.windowListeners.get('beforeunload')?.size).toBe(1)
    expect(env.addedCount.get('beforeunload')).toBe(1)

    // El propio anfitrión abre su plug local: no duplica beforeunload.
    openSocket(1, `amon-room:${room}`)
    expect(env.windowListeners.get('beforeunload')?.size).toBe(1)
    expect(env.addedCount.get('beforeunload')).toBe(1)

    // beforeunload dispara activeParty.save() además de preventDefault y returnValue.
    const beforeSaveCount = worker!.posted.filter((m) => (m as { type?: string }).type === 'save').length
    expect(env.fireBeforeUnload()).toEqual({ prevented: true, returnValue: '' })
    const afterSaveCount = worker!.posted.filter((m) => (m as { type?: string }).type === 'save').length
    expect(afterSaveCount).toBe(beforeSaveCount + 1)

    // Cerrar el plug local mientras la partida sigue abierta conserva beforeunload.
    host.web_socket_close(1)
    expect(env.windowListeners.get('beforeunload')?.size).toBe(1)

    // PARTY_CLOSE quita beforeunload.
    callParty(2, PARTY_CLOSE)
    worker!.emit({ type: 'stopped', saved: true })
    await flush()
    expect(env.windowListeners.get('beforeunload')?.size).toBe(0)

    // Si una partida cae por leaseLost o failed, también quita beforeunload.
    callParty(3, PARTY_OPEN, { awake: false, room, secret, name: 'Prueba' })
    await flush()
    const worker2 = FakeWorker.instances.at(-1)!
    worker2.emit({ type: 'ready', party: { room, secret, name: 'Prueba', seed: 7, size: 2048, pvp: true } })
    await flush()
    expect(env.windowListeners.get('beforeunload')?.size).toBe(1)

    worker2.emit({ type: 'leaseLost' })
    expect(env.windowListeners.get('beforeunload')?.size).toBe(0)

    callParty(4, PARTY_OPEN, { awake: false, room, secret, name: 'Prueba' })
    await flush()
    const worker3 = FakeWorker.instances.at(-1)!
    worker3.emit({ type: 'ready', party: { room, secret, name: 'Prueba', seed: 7, size: 2048, pvp: true } })
    await flush()
    expect(env.windowListeners.get('beforeunload')?.size).toBe(1)

    worker3.emit({ type: 'failed', detail: 'trap' })
    expect(env.windowListeners.get('beforeunload')?.size).toBe(0)
  })

  test('scripted: true (?prueba=1): nunca registra beforeunload para sockets, plugs ni activeParty', async () => {
    const { host, openSocket, callParty } = createHostHarness({ scripted: true })
    const secret = '33'.repeat(32)
    const room = roomOfSecret(secret)!

    openSocket(1, 'ws://127.0.0.1:28900/ws')
    openSocket(2, `amon-room:${room}`)
    callParty(1, PARTY_OPEN, { awake: false, room, secret, name: 'Prueba' })
    await flush()
    const worker = FakeWorker.instances.at(-1)!
    worker.emit({ type: 'ready', party: { room, secret, name: 'Prueba', seed: 7, size: 2048, pvp: true } })
    await flush()

    expect(env.windowListeners.get('beforeunload')?.size ?? 0).toBe(0)
    expect(env.addedCount.get('beforeunload') ?? 0).toBe(0)

    host.web_socket_close(1)
    host.web_socket_close(2)
    callParty(2, PARTY_CLOSE)
    worker.emit({ type: 'stopped', saved: true })
    await flush()
    expect(env.removedCount.get('beforeunload') ?? 0).toBe(0)
  })
})

describe('web_picture_from_gl', () => {
  test('lee el framebuffer, invierte las filas verticalmente y reutiliza el ImageData', () => {
    let created = 0
    const puts: { data: Uint8ClampedArray; x: number; y: number }[] = []
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        createImageData: (w: number, h: number) => {
          created++
          return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
        },
        putImageData: (img: { data: Uint8ClampedArray }, x: number, y: number) => {
          puts.push({ data: new Uint8ClampedArray(img.data), x, y })
        },
      }),
    }
    const dom = { picture: () => canvas } as unknown as DomView
    let frame = 0
    const glReader: GlReader = {
      readFramebuffer: (_id, width, height, out) => {
        frame++
        // Fila 0 (abajo en WebGL) = rojo; fila 1 (arriba en WebGL) = verde.
        for (let x = 0; x < width; x++) {
          const bot = x * 4
          out[bot] = 200 + frame
          out[bot + 1] = 10
          out[bot + 2] = 20
          out[bot + 3] = 255
          const top = ((height - 1) * width + x) * 4
          out[top] = 30
          out[top + 1] = 220 + frame
          out[top + 2] = 40
          out[top + 3] = 128
        }
        return true
      },
    }

    const { host } = createHostHarness({ dom, glReader })
    expect(host.web_picture_from_gl(100_000, 7, 2, 2)).toBe(1)
    expect(host.web_picture_from_gl(100_000, 7, 2, 2)).toBe(1)

    expect(canvas.width).toBe(2)
    expect(canvas.height).toBe(2)
    expect(created).toBe(1)
    expect(puts.length).toBe(2)
    // En el canvas 2D la fila 0 (arriba) recibe la fila superior de WebGL (verde).
    expect(Array.from(puts[0]!.data.slice(0, 4))).toEqual([30, 221, 40, 128])
    // Y la fila 1 (abajo) recibe la fila inferior de WebGL (rojo).
    expect(Array.from(puts[0]!.data.slice(8, 12))).toEqual([201, 10, 20, 255])
    // En el segundo cuadro reutilizó el búfer y reflejó los píxeles nuevos.
    expect(Array.from(puts[1]!.data.slice(0, 4))).toEqual([30, 222, 40, 128])
  })

  test('si readFramebuffer falla devuelve 0 y no borra ni redimensiona la lámina', () => {
    let puts = 0
    const canvas = {
      width: 10,
      height: 10,
      getContext: () => ({
        createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: () => { puts++ },
      }),
    }
    const dom = { picture: () => canvas } as unknown as DomView
    const glReader: GlReader = { readFramebuffer: () => false }
    const { host } = createHostHarness({ dom, glReader })
    expect(host.web_picture_from_gl(100_000, 7, 320, 440)).toBe(0)
    expect(canvas.width).toBe(10)
    expect(canvas.height).toBe(10)
    expect(puts).toBe(0)
  })

  test('sin glReader o con medidas en cero devuelve 0 y no falla', () => {
    const { host } = createHostHarness()
    expect(host.web_picture_from_gl(100_000, 1, 320, 440)).toBe(0)
    expect(host.web_picture_from_gl(100_000, 1, 0, 440)).toBe(0)
  })
})
