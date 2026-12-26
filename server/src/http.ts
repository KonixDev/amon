import { join, normalize, sep } from 'node:path'
import {
  GAME_NAME, GAME_VERSION, MAX_MESSAGE_BYTES, PROTOCOL_VERSION, WORLDGEN_VERSION,
} from '@amon/shared/config'
import type { ServerConfig } from './config.ts'
import type { GameServer } from './game/server.ts'
import type { Connection, Session } from './game/session.ts'

export interface ServerInfo {
  game: string
  version: string
  protocol: number
  worldgen: number
  name: string
  players: number
  maxPlayers: number
  seed: number
  size: number
  password: boolean
  pvp: boolean
  /** Duración de los pasos de los últimos 30 s, en ms, y pasos que se perdieron por no llegar. */
  step: { avgMs: number; p95Ms: number; maxMs: number; skipped: number }
}

export function serverInfo(config: ServerConfig, game: GameServer): ServerInfo {
  return {
    game: GAME_NAME,
    version: GAME_VERSION,
    protocol: PROTOCOL_VERSION,
    worldgen: WORLDGEN_VERSION,
    name: config.name,
    players: game.playerCount,
    maxPlayers: config.maxPlayers,
    seed: config.seed,
    size: config.size,
    password: config.password !== '',
    pvp: config.pvp,
    step: game.stats(),
  }
}

/** Archivo del cliente para una ruta, o `null` si sale de la carpeta. */
export function staticPath(root: string, pathname: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null
  const file = normalize(join(root, decoded === '/' ? 'index.html' : decoded))
  return file.startsWith(root + sep) ? file : null
}

/** Conexiones que todavía no saludaron: más que estas a la vez es alguien molestando. */
const MAX_WAITING = 32
/** Lo que Bun junta para un cliente que no lee antes de cortarlo. El juego corta antes. */
const BACKPRESSURE_LIMIT = 4 * 1024 * 1024

interface SocketData { session: Session | null }
export type HttpServer = Bun.Server<SocketData>

function connectionOf(ws: Bun.ServerWebSocket<SocketData>): Connection {
  return {
    send: (bytes) => { ws.sendBinary(bytes) },
    close: () => ws.close(1000),
    bufferedBytes: () => ws.getBufferedAmount(),
  }
}

async function route(
  config: ServerConfig, clientDir: string, game: GameServer, request: Request, server: HttpServer,
): Promise<Response | undefined> {
  const { pathname } = new URL(request.url)
  if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
    if (game.connectionCount - game.playerCount >= MAX_WAITING) return new Response('Probá de nuevo', { status: 503 })
    return server.upgrade(request, { data: { session: null } }) ? undefined : new Response('No se pudo', { status: 400 })
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Método no permitido', { status: 405 })
  }
  if (pathname === '/info') {
    // La lista de servidores la consulta desde otro origen.
    return Response.json(serverInfo(config, game), { headers: { 'access-control-allow-origin': '*' } })
  }
  const path = staticPath(clientDir, pathname)
  const file = path === null ? null : Bun.file(path)
  if (file === null || !(await file.exists())) return new Response('No existe', { status: 404 })
  return new Response(file, {
    headers: {
      'cache-control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    },
  })
}

/** Capa fina: archivos del cliente, `/info` y un WebSocket (en cualquier ruta) por jugador. */
export function startHttp(config: ServerConfig, clientDir: string, game: GameServer): HttpServer {
  return Bun.serve<SocketData>({
    hostname: config.host,
    port: config.port,
    async fetch(request, server) {
      // Lo que tira (un `Host` roto, una ruta larguísima) también se contesta acá: el 500 de Bun no cortaba.
      const response = await route(config, clientDir, game, request, server).catch((error: unknown) => {
        console.error(error)
        return new Response(null, { status: 500 })
      })
      // Un pedido por conexión (el 101 del upgrade no pasa por acá): Bun no deja pausar la lectura, y con
      // pedidos encadenados juntaba respuestas sin tope y dejaba de atender.
      response?.headers.set('connection', 'close')
      return response
    },
    websocket: {
      maxPayloadLength: MAX_MESSAGE_BYTES,
      backpressureLimit: BACKPRESSURE_LIMIT,
      closeOnBackpressureLimit: true,
      idleTimeout: 30,
      perMessageDeflate: false,
      open(ws) {
        ws.data.session = game.connect(connectionOf(ws), performance.now())
      },
      message(ws, data) {
        const { session } = ws.data
        if (!session) return
        // El protocolo es binario: un texto es un mensaje roto como cualquier otro.
        game.receive(session, typeof data === 'string' ? new Uint8Array(0) : data, performance.now())
      },
      close(ws) {
        if (ws.data.session) game.disconnect(ws.data.session)
      },
    },
  })
}
