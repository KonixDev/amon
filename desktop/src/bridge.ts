/** Mensajes del puente. Lo que manda la página se valida como si viniera de la red. */
import { WORLD_SIZES } from '@amon/shared/config'
import { MAX_PASSWORD } from '@amon/shared/protocol'
import type { HostGame } from '../../client/src/net/desktop.ts'

/** Como el tope de `name` en server.json. */
const MAX_SERVER_NAME = 64
const KEYS = ['name', 'password', 'port', 'size']

/** Por debajo de 1024 hacen falta permisos especiales en Mac y Linux, y suelen ser de otro servicio. */
export function isHostPort(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1024 && value <= 65535
}

const isLine = (value: unknown, min: number, max: number): value is string =>
  typeof value === 'string' && value.length >= min && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value)

/** El pedido limpio, o `null` si algo sobra, falta o está fuera de rango. */
export function parseHostGame(value: unknown): HostGame | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  if (Object.keys(value).sort().join() !== KEYS.join()) return null
  const { name, port, password, size } = value as Record<string, unknown>
  const known = WORLD_SIZES.find((s) => s === size)
  if (!isLine(name, 1, MAX_SERVER_NAME) || !isLine(password, 0, MAX_PASSWORD) || !isHostPort(port) || known === undefined) return null
  return { name, port, password, size: known }
}
