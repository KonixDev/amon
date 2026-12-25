/** Origen y giro (alrededor de `y`) en metros del juego. */
export type Placed = [name: string, x: number, y: number, z: number, turn?: number]
const Q = Math.PI / 2
/** Casita de dos por dos: planta baja, escalera, terraza con medias paredes y un piso alto con techo a dos aguas. */
export function house(tier: string, turn: number): Placed[] {
  const door: Placed[] = tier === 'wood' || tier === 'metal' ? [['door', -2.05, 0.3, -3, turn]] : []
  const parts: Placed[] = [
    ['foundation', -1.5, 0, -1.5], ['foundation', 1.5, 0, -1.5], ['foundation', -1.5, 0, 1.5], ['foundation', 1.5, 0, 1.5],
    ['foundation_tri', -3, 0, 1.5, -Q],
    ['door_frame', -1.5, 0.3, -3], ...door, ['window_frame', 1.5, 0.3, -3],
    ['wall', -3, 0.3, -1.5, Q], ['door_frame', -3, 0.3, 1.5, Q], ['wall', 3, 0.3, 1.5, -Q], ['window_frame', 3, 0.3, -1.5, -Q],
    ['wall', -1.5, 0.3, 3, Math.PI], ['wall', 1.5, 0.3, 3, Math.PI],
    ['stairs', 1.5, 0.3, 1.5], ['floor', -1.5, 3.3, -1.5], ['floor', 1.5, 3.3, -1.5], ['floor', -1.5, 3.3, 1.5], ['floor_tri', -3, 3.3, 1.5, -Q],
    ['half_wall', -1.5, 3.3, -3], ['half_wall', -3, 3.3, -1.5, Q], ['half_wall', -1.5, 3.3, 3, Math.PI],
    ['wall', 1.5, 3.3, -3], ['wall', 3, 3.3, -1.5, -Q], ['window_frame', 3, 3.3, 1.5, -Q], ['wall', 1.5, 3.3, 3, Math.PI],
    ['door_frame', 0, 3.3, -1.5, Q], ['wall', 0, 3.3, 1.5, Q],
    ['roof', 1.5, 6.3, -1.5, Math.PI], ['roof', 1.5, 6.3, 1.5],
  ]
  return parts.map(([name, ...rest]) => [`${name}_${tier}`, ...rest])
}
