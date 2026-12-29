/**
 * Servicio de presentación para Cloudflare Workers: un Durable Object por sala,
 * sobre el mismo núcleo `rooms.ts` que usa `serve.ts`.
 */
import {
  DEFAULT_ICE,
  PublicDirectory,
  Rooms,
  isValidRoom,
  publicInfo,
  signalInfo,
  validatePublicFields,
} from './rooms.ts'
import type { Line, PublicFields, PublicResult, PublicSink } from './rooms.ts'

/** Declaraciones mínimas del entorno Cloudflare Workers para compilar con `tsc --strict` sin dependencias extra. */
interface CfWebSocket {
  accept(): void
  send(message: string): void
  close(code?: number, reason?: string): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  addEventListener(type: 'close' | 'error', listener: () => void): void
}

interface CfWebSocketPair {
  0: CfWebSocket
  1: CfWebSocket
}

declare const WebSocketPair: { new (): CfWebSocketPair }

interface CfResponseInit extends ResponseInit {
  webSocket?: CfWebSocket
}

interface CfDurableObjectStub {
  fetch(request: Request): Promise<Response>
}

interface CfDurableObjectNamespace {
  idFromName(name: string): unknown
  get(id: unknown): CfDurableObjectStub
}

export interface Env {
  ROOMS: CfDurableObjectNamespace
  /** Directorio global de salas públicas (una sola instancia lógica). */
  PUBLIC?: CfDurableObjectNamespace
  /** URL pública de la página del juego (ej. Cloudflare Pages). Vacío = la misma desde donde se abrió. */
  PAGE?: string
  /** URLs STUN/TURN separadas por coma. Vacío = `DEFAULT_ICE`. */
  ICE?: string
}

function iceList(raw: string | undefined): readonly string[] {
  if (!raw) return DEFAULT_ICE
  const list = raw.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
  return list.length > 0 ? list : DEFAULT_ICE
}

const SWEEP_INTERVAL_MS = 5_000

function jsonHeaders(): HeadersInit {
  return {
    'content-type': 'application/json;charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
  }
}

function publicOptions(): Response {
  return new Response(null, {
    status: 204,
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS' },
  })
}

function publicAnswer(directory: PublicDirectory, request: Request): Response {
  if (request.method === 'OPTIONS') return publicOptions()
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('', { status: 405 })
  const body = JSON.stringify(publicInfo(directory))
  return new Response(request.method === 'HEAD' ? null : body, { headers: jsonHeaders() })
}

/** Un Durable Object global: junta las salas que publican todos los RoomObject. */
export class DirectoryObject {
  private readonly directory = new PublicDirectory()

  constructor(_state?: unknown, _env?: Env) {}

  async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/signal/public') return publicAnswer(this.directory, request)
    if (pathname === '/internal/publish') return this.publish(request)
    if (pathname === '/internal/remove') return this.remove(request)
    return new Response('', { status: 404 })
  }

  private async publish(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response('', { status: 405 })
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return new Response('', { status: 400 })
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return new Response('', { status: 400 })
    const record = body as Record<string, unknown>
    const id = record['id']
    const at = record['at']
    const fields = validatePublicFields(record['fields'])
    if (typeof id !== 'string' || !isValidRoom(id) || fields === null || typeof at !== 'number' || !Number.isFinite(at)) {
      return new Response('', { status: 400 })
    }
    const result = this.directory.publish(id, fields, at)
    return new Response(JSON.stringify(result), { headers: jsonHeaders() })
  }

  private async remove(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response('', { status: 405 })
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return new Response('', { status: 400 })
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return new Response('', { status: 400 })
    const id = (body as Record<string, unknown>)['id']
    if (typeof id !== 'string' || !isValidRoom(id)) return new Response('', { status: 400 })
    this.directory.remove(id)
    return new Response(JSON.stringify({ ok: true }), { headers: jsonHeaders() })
  }
}

/** Un Durable Object por sala: conserva el estado de esa sala mientras haya alguien conectado. */
export class RoomObject {
  private readonly rooms: Rooms
  private connections = 0
  private timer: ReturnType<typeof setInterval> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(_state?: unknown, private readonly env?: Env) {
    this.rooms = new Rooms(() => Date.now(), this.directorySink())
  }

  private directorySink(): PublicSink | undefined {
    const namespace = this.env?.PUBLIC
    if (!namespace) return undefined
    const stub = namespace.get(namespace.idFromName('public'))
    const call = (path: string, body: object): Promise<Response> => {
      const run = (): Promise<Response> =>
        stub.fetch(new Request(`https://public.internal${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }))
      const next = this.queue.then(run, run)
      this.queue = next.then(() => {}, () => {})
      return next
    }
    return {
      publish: async (id: string, fields: PublicFields, at: number): Promise<PublicResult> => {
        try {
          const response = await call('/internal/publish', { id, fields, at })
          if (!response.ok) return { ok: false, code: 'invalid' }
          return await response.json() as PublicResult
        } catch {
          return { ok: false, code: 'invalid' }
        }
      },
      remove: async (id: string): Promise<void> => {
        try {
          await call('/internal/remove', { id })
        } catch {
          // La lista se limpia sola por vencimiento.
        }
      },
    }
  }

  fetch(request: Request): Response {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith('/signal/')) return new Response('', { status: 404 })
    const room = pathname.slice('/signal/'.length)
    if (!isValidRoom(room)) return new Response('', { status: 404 })
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('', { status: 426 })
    }

    const pair = new WebSocketPair()
    const client = pair[0]
    const server = pair[1]
    server.accept()

    let closed = false
    const dropConnection = (): void => {
      if (closed) return
      closed = true
      this.connections = Math.max(0, this.connections - 1)
      if (this.connections === 0 && this.timer !== null) {
        clearInterval(this.timer)
        this.timer = null
      }
    }
    const line: Line = {
      send: (text) => {
        if (closed) return
        server.send(text)
      },
      close: (code, reason) => {
        const wasClosed = closed
        dropConnection()
        if (!wasClosed) {
          try { server.close(code, reason) } catch { /* ya cerrado */ }
        }
      },
    }
    const finish = (): void => {
      if (closed) return
      dropConnection()
      this.rooms.left(room, line)
    }

    this.connections++
    if (this.timer === null) {
      this.timer = setInterval(() => { this.rooms.sweep() }, SWEEP_INTERVAL_MS)
    }
    this.rooms.opened(room, line)

    server.addEventListener('message', (event) => {
      if (closed) return
      if (typeof event.data !== 'string') {
        finish()
        try { server.close(1003, 'text-only') } catch { /* ya cerrado */ }
        return
      }
      this.rooms.heard(room, line, event.data)
    })
    server.addEventListener('close', finish)
    server.addEventListener('error', finish)

    const init: CfResponseInit = { status: 101, webSocket: client }
    return new Response(null, init)
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)

    if (pathname === '/signal/info') {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS' },
        })
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('', { status: 405 })
      }
      const body = JSON.stringify(signalInfo(env.PAGE ?? null, iceList(env.ICE)))
      return new Response(request.method === 'HEAD' ? null : body, {
        headers: {
          'content-type': 'application/json;charset=utf-8',
          'cache-control': 'no-store',
          'access-control-allow-origin': '*',
        },
      })
    }

    if (pathname === '/signal/public') {
      if (!env.PUBLIC) return publicAnswer(new PublicDirectory(), request)
      return env.PUBLIC.get(env.PUBLIC.idFromName('public')).fetch(request)
    }

    if (pathname.startsWith('/signal/')) {
      const room = pathname.slice('/signal/'.length)
      if (!isValidRoom(room)) return new Response('', { status: 404 })
      const id = env.ROOMS.idFromName(room)
      return env.ROOMS.get(id).fetch(request)
    }

    return new Response('', { status: 404 })
  },
}
