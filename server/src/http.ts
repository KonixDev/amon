import { join, normalize, sep } from 'node:path'
import {
  GAME_NAME, GAME_VERSION, PROTOCOL_VERSION, WORLDGEN_VERSION,
} from '@amon/shared/config'
import type { ServerConfig } from './config.ts'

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
}

export function serverInfo(config: ServerConfig, players: number): ServerInfo {
  return {
    game: GAME_NAME,
    version: GAME_VERSION,
    protocol: PROTOCOL_VERSION,
    worldgen: WORLDGEN_VERSION,
    name: config.name,
    players,
    maxPlayers: config.maxPlayers,
    seed: config.seed,
    size: config.size,
    password: false,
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

export function startHttp(config: ServerConfig, clientDir: string): Bun.Server<undefined> {
  return Bun.serve({
    hostname: config.host,
    port: config.port,
    async fetch(request) {
      const { pathname } = new URL(request.url)
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Método no permitido', { status: 405 })
      }
      if (pathname === '/info') {
        // La lista de servidores la consulta desde otro origen.
        return Response.json(serverInfo(config, 0), { headers: { 'access-control-allow-origin': '*' } })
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
    },
  })
}
