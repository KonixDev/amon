/**
 * Servicio de presentación para Cloudflare Workers: un Durable Object por sala,
 * sobre el mismo núcleo `rooms.ts` que usa `serve.ts`.
 */
import { DEFAULT_ICE, Rooms, isValidRoom, signalInfo } from './rooms.ts'
import type { Line } from './rooms.ts'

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

/** Un Durable Object por sala: conserva el estado de esa sala mientras haya alguien conectado. */
export class RoomObject {
  private readonly rooms = new Rooms()
  private connections = 0
  private timer: ReturnType<typeof setInterval> | null = null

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

    if (pathname.startsWith('/signal/')) {
      const room = pathname.slice('/signal/'.length)
      if (!isValidRoom(room)) return new Response('', { status: 404 })
      const id = env.ROOMS.idFromName(room)
      return env.ROOMS.get(id).fetch(request)
    }

    return new Response('', { status: 404 })
  },
}
