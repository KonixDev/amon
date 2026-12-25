/** Dirección del servidor: lo que escribe la persona → host y URLs. */
import { DEFAULT_PORT } from '@amon/shared/config'

export interface ServerInfo { name: string; players: number; maxPlayers: number; password: boolean; protocol: number; worldgen: number }

/** `host[:puerto]` limpio, o `null` si no es una dirección. */
export function parseHost(text: string): string | null {
  const trimmed = text.trim().replace(/^(?:https?|wss?):\/\//i, '').replace(/\/+$/, '')
  if (trimmed === '' || /[\s/?#@\\]/.test(trimmed)) return null
  try {
    // El puerto 80 desaparece de `host`: se mira el texto.
    const explicit = /:\d+$/.test(trimmed)
    const url = new URL(`http://${explicit ? trimmed : `${trimmed}:${DEFAULT_PORT}`}`)
    return url.port === '' ? `${url.hostname}:80` : url.host
  } catch {
    return null
  }
}

const secure = (): boolean => globalThis.location?.protocol === 'https:'
export const socketUrl = (host: string): string => `${secure() ? 'wss' : 'ws'}://${host}/ws`

export async function fetchInfo(host: string, timeoutMs = 4000): Promise<ServerInfo | null> {
  try {
    const response = await fetch(`${secure() ? 'https' : 'http'}://${host}/info`, { signal: AbortSignal.timeout(timeoutMs) })
    const info: unknown = await response.json()
    if (typeof info !== 'object' || info === null) return null
    const of = (key: string): unknown => (info as Record<string, unknown>)[key]
    const integer = (key: string): number => {
      const value = of(key)
      return typeof value === 'number' && Number.isFinite(value) ? value : 0
    }
    const name = of('name')
    return {
      name: typeof name === 'string' ? name.slice(0, 64) : '', players: integer('players'), maxPlayers: integer('maxPlayers'),
      password: of('password') === true, protocol: integer('protocol'), worldgen: integer('worldgen'),
    }
  } catch {
    return null
  }
}
