/** Constantes comunes. El nombre del juego vive solo acá. */
export const GAME_NAME = 'AMON'
export const GAME_VERSION = '0.1.0'
export const DEFAULT_PORT = 28900
export const PROTOCOL_VERSION = 2
/** Sube cada vez que cambia el mundo que sale de una semilla. */
export const WORLDGEN_VERSION = 1

export const SECTOR_SIZE = 64
export const WORLD_SIZES = [2048, 4096, 8192] as const
export type WorldSize = (typeof WORLD_SIZES)[number]
export const DEFAULT_WORLD_SIZE: WorldSize = 4096

export const TICK_HZ = 30
export const SNAPSHOT_HZ = 20
export const INPUT_HZ = 30
export const INTERP_DELAY_MS = 100
export const REWIND_MAX_MS = 200

export const RADIUS_SIM = 160
export const RADIUS_ENTITIES = 256
export const RADIUS_BUILDINGS = 384

/** Tope de un mensaje de cliente a servidor. */
export const MAX_MESSAGE_BYTES = 4096
