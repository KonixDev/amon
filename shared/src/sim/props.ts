/** Choque de los objetos naturales, a la medida de los modelos de `assets/models`. */
import { PropKind } from '../worldgen/types.ts'
import type { PropArrays } from '../worldgen/types.ts'
import type { CylinderCollider } from './types.ts'

export interface PropShape {
  radius: number
  /** Desde el suelo. */
  height: number
}

/** Medidas con `scale` 1; `null` = no frena a nadie. */
export const PROP_SHAPES: Readonly<Record<PropKind, Readonly<PropShape> | null>> = {
  [PropKind.PineA]: { radius: 0.24, height: 14 },
  [PropKind.PineB]: { radius: 0.22, height: 10 },
  [PropKind.PineC]: { radius: 0.28, height: 15 },
  [PropKind.DeadTree]: { radius: 0.24, height: 9 },
  [PropKind.RockSmall]: { radius: 0.5, height: 0.32 },
  [PropKind.RockMedium]: { radius: 1.05, height: 1 },
  [PropKind.RockLarge]: { radius: 1.75, height: 2.5 },
  [PropKind.StoneNode]: { radius: 0.9, height: 1.1 },
  [PropKind.MetalNode]: { radius: 1.15, height: 1.15 },
  [PropKind.SulfurNode]: { radius: 1.1, height: 1 },
  [PropKind.Bush]: null,
}

/** Radio y alto del choque ya escalados, o `null` si no choca (arbusto). */
export function propCollider(kind: PropKind, scale: number): PropShape | null {
  const shape = PROP_SHAPES[kind]
  return shape && { radius: shape.radius * scale, height: shape.height * scale }
}

/**
 * Collider del objeto `index` de un sector. La base se hunde un radio: en una ladera el lado de
 * abajo no queda en el aire. Asigna memoria: calcularlo una vez por sector y guardarlo.
 */
export function propColliderAt(props: PropArrays, index: number, resourceId: number): CylinderCollider | null {
  const shape = propCollider(props.kind[index] as PropKind, props.scale[index])
  if (!shape) return null
  return {
    kind: 'cylinder', x: props.x[index], y: props.y[index] - shape.radius, z: props.z[index],
    radius: shape.radius, height: shape.height + shape.radius, id: resourceId,
  }
}
