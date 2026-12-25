/** El puente con el programa de escritorio. En el navegador no existe. `desktop/` implementa esta interfaz. */
import type { WorldSize } from '@amon/shared/config'

export interface HostGame {
  /** Nombre del servidor, el que ven los demás. */
  name: string
  port: number
  /** Vacía = entra cualquiera. */
  password: string
  /** Solo cuenta al crear el mundo. */
  size: WorldSize
}
export interface HostStatus {
  game: HostGame
  /** Ya hay un mundo guardado en esta PC. */
  saved: boolean
  /** IP de esta PC en la red local, la más probable primero. */
  addresses: string[]
}
export type HostError = 'port' | 'timeout' | 'failed' | 'invalid'
/** `detail` es lo último que dijo el servidor, para mostrar como texto. */
export type HostResult = { ok: true } | { ok: false; error: HostError; detail: string }

export interface DesktopBridge {
  status(): Promise<HostStatus>
  /** Levanta el servidor incluido; resuelve cuando ya se puede entrar. */
  host(game: HostGame): Promise<HostResult>
  /** Guarda y cierra el servidor incluido, si estaba prendido. */
  stop(): Promise<void>
}

export const desktop: DesktopBridge | null = (globalThis as { amonDesktop?: DesktopBridge }).amonDesktop ?? null
