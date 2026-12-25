/** Mensajes entre el hilo principal y los Workers del mundo. */
import type { PropArrays, Spawn, WorldGlobals, WorldParams } from '@amon/shared/worldgen'

/** Celdas de pasto por lado de sector (32 m cada una). */
export const GRASS_CELLS = 2

export type WorldRequest =
  | { type: 'create'; params: WorldParams }
  | { type: 'globals'; params: WorldParams; globals: WorldGlobals }
  | { type: 'tile'; id: number; x: number; z: number; step: number; buffer: ArrayBuffer | null }
  | { type: 'sector'; id: number; sx: number; sz: number }
  | { type: 'grass'; id: number; sx: number; sz: number; perMetre: number }
  | { type: 'depth'; id: number; step: number }

export interface GrassCell {
  /** x y z tamaño, en metros del mundo. */
  place: Float32Array<ArrayBuffer>
  /** Pasto, pasto seco, bosque (0–255) y azar. */
  tint: Uint8Array<ArrayBuffer>
  count: number
}

export type WorldReply =
  | { type: 'created'; globals: WorldGlobals; spawns: Spawn[]; ms: number }
  | { type: 'tile'; id: number; buffer: ArrayBuffer; min: number; max: number }
  | { type: 'sector'; id: number; heights: Float32Array; props: PropArrays; matrices: Float32Array }
  | { type: 'grass'; id: number; cells: GrassCell[] }
  | { type: 'failed'; id: number; reason: string }
  /** Altura del suelo recortada a [-40, 8] m en coma flotante de 16 bits, cada `step` metros. */
  | { type: 'depth'; id: number; side: number; data: Uint16Array<ArrayBuffer> }
