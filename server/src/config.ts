import {
  DEFAULT_PORT, DEFAULT_WORLD_SIZE, GAME_NAME, WORLD_SIZES,
} from '@amon/shared/config'
import type { WorldSize } from '@amon/shared/config'

export interface ServerConfig {
  name: string
  host: string
  port: number
  maxPlayers: number
  seed: number
  size: WorldSize
}

function integer(env: Record<string, string | undefined>, key: string, fallback: number, min: number, max: number): number {
  const text = env[key]
  if (text === undefined || text === '') return fallback
  const value = Number(text)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${key} tiene que ser un entero entre ${min} y ${max}`)
  }
  return value
}

/** Por ahora solo variables de entorno; `server.json` llega con el servidor de juego. */
export function readConfig(env: Record<string, string | undefined>): ServerConfig {
  const wanted = integer(env, 'AMON_SIZE', DEFAULT_WORLD_SIZE, 0, 65535)
  const size = WORLD_SIZES.find((s) => s === wanted)
  if (size === undefined) throw new Error(`AMON_SIZE tiene que ser ${WORLD_SIZES.join(', ')}`)
  return {
    name: env['AMON_NAME'] || `Servidor de ${GAME_NAME}`,
    host: '0.0.0.0',
    port: integer(env, 'AMON_PORT', DEFAULT_PORT, 0, 65535),
    maxPlayers: integer(env, 'AMON_MAX_PLAYERS', 50, 1, 250),
    seed: integer(env, 'AMON_SEED', 1, 0, 0xffffffff),
    size,
  }
}
