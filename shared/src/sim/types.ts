/** Formas y mundo que ve la simulación. Unidades: metros, segundos y radianes; `y` arriba. */

/** Tronco o roca. `y` es la BASE; `id` es el `resourceId` (0 si no es un recurso). */
export interface CylinderCollider {
  kind: 'cylinder'
  x: number
  y: number
  z: number
  radius: number
  height: number
  id: number
}

/** Caja girada alrededor de `y`. `x, y, z` es el CENTRO; `id` es el de la pieza construida. */
export interface BoxCollider {
  kind: 'box'
  x: number
  y: number
  z: number
  yaw: number
  hx: number
  hy: number
  hz: number
  id: number
  /** No frena el cuerpo (farol, bolsa de dormir); un rayo o un tiro sí lo tocan. */
  passable?: boolean
}

/**
 * Triángulo equilátero con altura, girado alrededor de `y`. `x, y, z` es el CENTRO y `inner`, la
 * distancia del centro a cada lado. Con `yaw` 0, el lado 0 mira a -z y la punta de enfrente a +z.
 */
export interface PrismCollider {
  kind: 'prism'
  x: number
  y: number
  z: number
  yaw: number
  inner: number
  hy: number
  id: number
}

export type Collider = CylinderCollider | BoxCollider | PrismCollider

/** Hacia dónde miran los tres lados de un prisma sin girar. El lado mide `2 · √3 · inner`. */
export const PRISM_NX: readonly number[] = [0, -Math.sqrt(3) / 2, Math.sqrt(3) / 2]
export const PRISM_NZ: readonly number[] = [-1, 0.5, 0.5]

/** Lo que la simulación le pregunta al mundo. Lo implementan el servidor y el cliente. */
export interface CollisionWorld {
  /** Lado del mundo en metros: nadie pasa de ±size/2. */
  readonly size: number
  /** Altura del terreno; `null` = sector sin cargar: el jugador espera, nunca cae. */
  ground(x: number, z: number): number | null
  /** Superficie del agua, `null` en seco. Es `waterLevelAt` de worldgen. */
  water(x: number, z: number): number | null
  /**
   * Todo collider que toque el rectángulo (puede sobrar alguno, no faltar). El objeto se puede
   * reutilizar entre llamadas: `cb` copia lo que necesita y nunca se lo guarda.
   */
  forEachCollider(minX: number, minZ: number, maxX: number, maxZ: number, cb: (c: Collider) => void): void
}
