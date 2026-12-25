/** Malla de una baldosa de terreno: 65 × 65 vértices, más una pollera que tapa las uniones entre niveles. */
import type { TileData } from '@amon/shared/worldgen'

export const SIDE = 65
const PAD = SIDE + 2
const CORE = SIDE * SIDE
export const TILE_VERTICES = CORE + SIDE * 4
export const TILE_INDICES = 64 * 64 * 6 + 4 * 64 * 6
/** Posición (3 × f32), normal (4 × i8) y dos bloques de materiales (4 × u8), uno atrás del otro. */
export const TILE_BYTES = TILE_VERTICES * (12 + 4 + 4 + 4)

export interface TileViews {
  position: Float32Array<ArrayBuffer>
  normal: Int8Array<ArrayBuffer>
  matA: Uint8Array<ArrayBuffer>
  matB: Uint8Array<ArrayBuffer>
}

export function tileViews(buffer: ArrayBuffer): TileViews {
  const n = TILE_VERTICES
  return {
    position: new Float32Array(buffer, 0, n * 3),
    normal: new Int8Array(buffer, n * 12, n * 4),
    matA: new Uint8Array(buffer, n * 16, n * 4),
    matB: new Uint8Array(buffer, n * 20, n * 4),
  }
}

/** Vértice del borde `edge` (0 norte, 1 sur, 2 oeste, 3 este) número `i`. */
const edgeVertex = (edge: number, i: number): number =>
  edge === 0 ? i : edge === 1 ? CORE - SIDE + i : edge === 2 ? i * SIDE : i * SIDE + SIDE - 1

/** Escribe la malla en `buffer` (coordenadas relativas a la esquina) y devuelve la altura mínima y máxima. */
export function buildTile(tile: TileData, step: number, buffer: ArrayBuffer): { min: number; max: number } {
  const { heights, materials } = tile
  const v = tileViews(buffer)
  let min = Infinity
  let max = -Infinity
  for (let iz = 0; iz < SIDE; iz++) {
    for (let ix = 0; ix < SIDE; ix++) {
      const i = iz * SIDE + ix
      const p = (iz + 1) * PAD + ix + 1
      const h = heights[p]!
      if (h < min) min = h
      if (h > max) max = h
      v.position[i * 3] = ix * step
      v.position[i * 3 + 1] = h
      v.position[i * 3 + 2] = iz * step
      const nx = (heights[p - 1]! - heights[p + 1]!) / (2 * step)
      const nz = (heights[p - PAD]! - heights[p + PAD]!) / (2 * step)
      const k = 127 / Math.sqrt(nx * nx + nz * nz + 1)
      v.normal[i * 4] = Math.round(nx * k)
      v.normal[i * 4 + 1] = Math.round(k)
      v.normal[i * 4 + 2] = Math.round(nz * k)
      v.normal[i * 4 + 3] = 0
    }
  }
  v.matA.set(materials.subarray(0, CORE * 4))
  v.matB.set(materials.subarray(CORE * 4))
  const drop = 0.6 + step * 1.6
  for (let edge = 0; edge < 4; edge++) {
    for (let i = 0; i < SIDE; i++) {
      const from = edgeVertex(edge, i)
      const to = CORE + edge * SIDE + i
      v.position.copyWithin(to * 3, from * 3, from * 3 + 3)
      v.position[to * 3 + 1] = v.position[to * 3 + 1]! - drop
      v.normal.copyWithin(to * 4, from * 4, from * 4 + 4)
      v.matA.copyWithin(to * 4, from * 4, from * 4 + 4)
      v.matB.copyWithin(to * 4, from * 4, from * 4 + 4)
    }
  }
  return { min: min - drop, max }
}

/** Índices comunes a todas las baldosas. La diagonal va de (x+1, z) a (x, z+1), como `groundFromHeights`. */
export function tileIndices(): Uint16Array<ArrayBuffer> {
  const out = new Uint16Array(TILE_INDICES)
  let o = 0
  for (let z = 0; z < 64; z++) {
    for (let x = 0; x < 64; x++) {
      const a = z * SIDE + x
      const c = a + SIDE
      out.set([a, c, a + 1, a + 1, c, c + 1], o)
      o += 6
    }
  }
  for (let edge = 0; edge < 4; edge++) {
    // Cada pollera mira hacia afuera.
    const flip = edge === 1 || edge === 2
    for (let i = 0; i < 64; i++) {
      const a = edgeVertex(edge, i)
      const b = edgeVertex(edge, i + 1)
      const c = CORE + edge * SIDE + i
      out.set(flip ? [a, c, b, b, c, c + 1] : [a, b, c, b, c + 1, c], o)
      o += 6
    }
  }
  return out
}
