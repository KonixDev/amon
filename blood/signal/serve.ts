/**
 * Página del cliente + servicio de presentación en un solo puerto (Bun).
 *
 *   bun blood/signal/serve.ts --client blood/dist/client --port 28920 [--page https://...]
 */
import { realpathSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { Server } from 'bun'
import {
  DEFAULT_ICE,
  MAX_HOST_MESSAGE_BYTES,
  PublicDirectory,
  Rooms,
  isValidRoom,
  publicInfo,
  signalInfo,
} from './rooms.ts'
import type { Line } from './rooms.ts'

export interface ServeOptions {
  client?: string
  port?: number
  host?: string
  page?: string | null
  ice?: readonly string[]
}

interface WsData {
  room: string
  line: Line
  closed: boolean
}

export interface SignalServer {
  readonly server: Server<WsData>
  readonly port: number
  readonly rooms: Rooms
  readonly directory: PublicDirectory
  stop(closeActive?: boolean): Promise<void>
}

const SWEEP_INTERVAL_MS = 5_000

/** Resuelve un archivo únicamente dentro de `rootReal` (sin escapes por `..` ni enlaces simbólicos). */
export function resolveClientFile(rootReal: string, rawPath: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(rawPath)
  } catch {
    return null
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null
  const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
  if (rel.length === 0) return null
  const candidate = resolve(rootReal, rel)
  if (candidate !== rootReal && !candidate.startsWith(rootReal + sep)) return null
  let real: string
  try {
    real = realpathSync(candidate)
  } catch {
    return null
  }
  if (real !== rootReal && !real.startsWith(rootReal + sep)) return null
  try {
    return statSync(real).isFile() ? real : null
  } catch {
    return null
  }
}

export function startServer(options: ServeOptions = {}): SignalServer {
  const clientDir = options.client ? realpathSync(options.client) : null
  const infoBody = JSON.stringify(signalInfo(options.page ?? null, options.ice ?? DEFAULT_ICE))
  const directory = new PublicDirectory()
  const rooms = new Rooms(() => Date.now(), directory)
  const sweepTimer = setInterval(() => { rooms.sweep(); directory.sweep() }, SWEEP_INTERVAL_MS)
  sweepTimer.unref()

  const server = Bun.serve<WsData>({
    port: options.port ?? 28920,
    ...(options.host !== undefined ? { hostname: options.host } : {}),
    idleTimeout: 60,
    async fetch(request, srv) {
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
        return new Response(request.method === 'HEAD' ? null : infoBody, {
          headers: {
            'content-type': 'application/json;charset=utf-8',
            'cache-control': 'no-store',
            'access-control-allow-origin': '*',
          },
        })
      }

      if (pathname === '/signal/public') {
        if (request.method === 'OPTIONS') {
          return new Response(null, {
            status: 204,
            headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS' },
          })
        }
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return new Response('', { status: 405 })
        }
        const body = JSON.stringify(publicInfo(directory))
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
        const line: Line = {
          send: () => {},
          close: () => {},
        }
        const data: WsData = { room, line, closed: false }
        const ok = srv.upgrade(request, { data })
        if (!ok) return new Response('', { status: 400 })
        return undefined
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('', { status: 405 })
      }
      if (!clientDir) return new Response('', { status: 404 })
      const filePath = resolveClientFile(clientDir, pathname)
      if (!filePath) return new Response('', { status: 404 })
      const file = Bun.file(filePath)
      const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
      const headers = new Headers({
        'cache-control': cache,
        'x-content-type-options': 'nosniff',
      })
      if (file.type) headers.set('content-type', file.type)
      return new Response(request.method === 'HEAD' ? null : file, { headers })
    },
    websocket: {
      maxPayloadLength: MAX_HOST_MESSAGE_BYTES,
      open(ws) {
        const current = ws
        ws.data.line.send = (text) => { if (!ws.data.closed) current.send(text) }
        ws.data.line.close = (code, reason) => {
          if (ws.data.closed) return
          ws.data.closed = true
          current.close(code, reason)
        }
        rooms.opened(ws.data.room, ws.data.line)
      },
      message(ws, message) {
        if (ws.data.closed) return
        if (typeof message !== 'string') {
          ws.data.closed = true
          rooms.left(ws.data.room, ws.data.line)
          ws.close(1003, 'text-only')
          return
        }
        rooms.heard(ws.data.room, ws.data.line, message)
      },
      close(ws) {
        ws.data.closed = true
        rooms.left(ws.data.room, ws.data.line)
      },
    },
  })

  return {
    server,
    port: server.port ?? options.port ?? 28920,
    rooms,
    directory,
    async stop(closeActive = true) {
      clearInterval(sweepTimer)
      await server.stop(closeActive)
    },
  }
}

function parseArgs(argv: readonly string[]): ServeOptions {
  let client: string | undefined
  let port = 28920
  let page: string | null = null
  let host: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = argv[i + 1]
    if (arg === '--client' && next !== undefined) { client = next; i++ }
    else if (arg === '--port' && next !== undefined) {
      const parsed = Number.parseInt(next, 10)
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65_535) throw new Error(`puerto inválido: ${next}`)
      port = parsed
      i++
    } else if (arg === '--page' && next !== undefined) { page = next; i++ }
    else if (arg === '--host' && next !== undefined) { host = next; i++ }
  }
  return {
    ...(client !== undefined ? { client } : {}),
    port,
    page,
    ...(host !== undefined ? { host } : {}),
  }
}

if (import.meta.main) {
  const options = parseArgs(process.argv.slice(2))
  if (!options.client) options.client = join(import.meta.dir, '../dist/client')
  const started = startServer(options)
  console.log(`amon signal en http://localhost:${started.port} (cliente: ${options.client})`)
}
