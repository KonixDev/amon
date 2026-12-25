import type { WorldSize } from '../config.ts'

export interface WorldParams {
  /** uint32 */
  seed: number
  size: WorldSize
}

/** Relieve grueso: todo lo que hace falta para evaluar la altura natural en cualquier punto. */
export interface Terrain {
  /** Nodos por lado de la grilla gruesa (size / 16 + 1). */
  n: number
  /** Altura gruesa en metros, sin la cornisa de los acantilados. */
  height: Float32Array
  /** Metros a la costa: positivo en tierra, negativo en el mar. */
  coast: Float32Array
  /** 0 = playa, 1 = acantilado. */
  cliff: Float32Array
  /** 0 = llano, 1 = alta montaña. Modula el relieve fino. */
  rough: Float32Array
  /** Tabla de permutación del ruido, propia de la semilla (512). */
  perm: Uint8Array
}

/** Índice por cubos de 64 m: los elementos de b son items[start[b] .. start[b + 1]). */
export interface BucketIndex {
  start: Uint32Array
  items: Uint32Array
}

/** Solo números y arrays tipados: se clona o transfiere a un Worker sin conversión. */
export interface WorldGlobals extends Terrain {
  /** Humedad 0–1 en la grilla gruesa. */
  moisture: Float32Array
  /** Tramos de río, de a 8: x0 z0 nivel0 semiancho0 x1 z1 nivel1 semiancho1. Bajan de 0 a 1. */
  rivers: Float32Array
  riverIndex: BucketIndex
  /** Tramos de camino, de a 8: x0 z0 y0 semiancho0 x1 z1 y1 semiancho1. */
  roads: Float32Array
  roadIndex: BucketIndex
  /** Sitios, de a 5: x y z radio tipo. */
  sites: Float32Array
  siteIndex: BucketIndex
  /** Puntos de costa caminable, de a 3: x z rumbo tierra adentro (0–15). */
  spawns: Float32Array
}

export interface World {
  params: WorldParams
  globals: WorldGlobals
}

/** El orden es parte del contrato: el número viaja en SectorData. */
export const PROP_KINDS = [
  'PineA', 'PineB', 'PineC', 'DeadTree', 'RockSmall', 'RockMedium', 'RockLarge',
  'StoneNode', 'MetalNode', 'SulfurNode', 'Bush',
] as const
export type PropKindName = (typeof PROP_KINDS)[number]
export const PropKind = {
  PineA: 0, PineB: 1, PineC: 2, DeadTree: 3, RockSmall: 4, RockMedium: 5, RockLarge: 6,
  StoneNode: 7, MetalNode: 8, SulfurNode: 9, Bush: 10,
} as const satisfies Record<PropKindName, number>
export type PropKind = (typeof PropKind)[PropKindName]

export const MATERIALS = [
  'grass', 'dryGrass', 'dirt', 'forestFloor', 'gravel', 'rock', 'sand', 'snow',
] as const

export const SITE_KINDS = [
  'Lighthouse', 'FuelStop', 'RailStation', 'MeatPlant', 'Quarry', 'RadarBase',
] as const
export type SiteKind = (typeof SITE_KINDS)[number]

export interface Site {
  kind: SiteKind
  x: number
  y: number
  z: number
  radius: number
}

export interface PropArrays {
  kind: Uint8Array
  x: Float32Array
  y: Float32Array
  z: Float32Array
  yaw: Float32Array
  scale: Float32Array
  count: number
}

export interface SectorData {
  sx: number
  sz: number
  /** 65 × 65 a 1 m, fila z y columna x. */
  heights: Float32Array
  /** 65 × 65 × 8: primero el bloque RGBA de los materiales 0–3 y después el de 4–7. Suman 255. */
  materials: Uint8Array
  props: PropArrays
}

/** Relieve con menos detalle: ver `generateTile`. */
export interface TileData {
  /** 67 × 67: los 65 × 65 vértices más uno de margen por lado, para las normales. */
  heights: Float32Array
  /** 65 × 65 × 8, igual que en SectorData. */
  materials: Uint8Array
}

export interface Spawn {
  x: number
  y: number
  z: number
  yaw: number
}
