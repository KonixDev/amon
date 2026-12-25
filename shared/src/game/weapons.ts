/** Armas y herramientas de golpe. Tiempos en ms, distancias en metros, ángulos en radianes. */
import { ItemId } from '../protocol/enums.ts'
import type { ProjectileDef } from '../sim/projectile.ts'

interface WeaponBase {
  item: ItemId
  /** Daño al torso a quemarropa. */
  damage: number
  /** Mínimo entre dos usos. */
  intervalMs: number
  /** Desde que se saca hasta que se puede usar. */
  deployMs: number
}

export interface MeleeDef extends WeaponBase {
  kind: 'melee'
  range: number
}

export interface RangedDef extends WeaponBase {
  kind: 'ranged'
  ammo: ItemId
  /** Tiros cargados como mucho. */
  magazine: number
  reloadMs: number
  /** Recarga sola al quedar vacía (arco). */
  autoReload: boolean
  /** Velocidad de salida, m/s. */
  speed: number
  projectile: ProjectileDef
  /** Semiángulo del cono de dispersión, sin apuntar y apuntando. */
  spreadHip: number
  spreadAim: number
  /** Cuánto levanta la vista cada tiro y cuánto se puede ir a un costado. */
  recoilPitch: number
  recoilYaw: number
  /** El daño es pleno hasta `falloffStart` y baja en línea recta hasta `falloffMin` en `falloffEnd`. */
  falloffStart: number
  falloffEnd: number
  falloffMin: number
}

export type WeaponDef = MeleeDef | RangedDef

/** Alcance de un golpe. */
export const MELEE_RANGE = 2.2

export const WEAPONS: Readonly<Partial<Record<ItemId, Readonly<WeaponDef>>>> = {
  [ItemId.Rock]: { kind: 'melee', item: ItemId.Rock, damage: 15, intervalMs: 900, deployMs: 300, range: MELEE_RANGE },
  [ItemId.StoneHatchet]: {
    kind: 'melee', item: ItemId.StoneHatchet, damage: 25, intervalMs: 800, deployMs: 400, range: MELEE_RANGE,
  },
  [ItemId.Bow]: {
    kind: 'ranged', item: ItemId.Bow, ammo: ItemId.Arrow, damage: 50, intervalMs: 500, deployMs: 600,
    magazine: 1, reloadMs: 1000, autoReload: true,
    speed: 55, projectile: { gravity: 9.81, drag: 0.002, life: 8 },
    spreadHip: 0.03, spreadAim: 0.004, recoilPitch: 0.01, recoilYaw: 0.004,
    falloffStart: 40, falloffEnd: 100, falloffMin: 0.8,
  },
  [ItemId.Pistol9mm]: {
    kind: 'ranged', item: ItemId.Pistol9mm, ammo: ItemId.Ammo9mm, damage: 35, intervalMs: 150, deployMs: 500,
    magazine: 12, reloadMs: 2000, autoReload: false,
    speed: 350, projectile: { gravity: 9.81, drag: 0.0018, life: 3 },
    spreadHip: 0.025, spreadAim: 0.006, recoilPitch: 0.03, recoilYaw: 0.012,
    falloffStart: 20, falloffEnd: 100, falloffMin: 0.6,
  },
}

/** Definición del arma o herramienta, o `null` si con eso no se pega ni se dispara. */
export function weaponOf(item: ItemId): Readonly<WeaponDef> | null {
  return WEAPONS[item] ?? null
}

/** Como `weaponOf`, solo para las que disparan. */
export function rangedOf(item: ItemId): Readonly<RangedDef> | null {
  const def = weaponOf(item)
  return def?.kind === 'ranged' ? def : null
}

/**
 * Desvía una dirección unitaria dentro del cono `spread`. Sale de `seed` (el `shotId`), así que el
 * cliente y el servidor desvían igual: por red viaja la dirección apuntada, sin desvío.
 */
export function applySpread(
  dir: { x: number; y: number; z: number }, spread: number, seed: number,
  out: { x: number; y: number; z: number },
): void {
  const angle = random01(seed, 1) * Math.PI * 2
  const radius = Math.sqrt(random01(seed, 2)) * Math.tan(spread)
  // Dos ejes perpendiculares a la dirección.
  const useX = Math.abs(dir.y) > 0.9
  let ax = useX ? 0 : -dir.z
  let ay = useX ? dir.z : 0
  let az = useX ? -dir.y : dir.x
  const inv = 1 / Math.sqrt(ax * ax + ay * ay + az * az)
  ax *= inv
  ay *= inv
  az *= inv
  const bx = dir.y * az - dir.z * ay
  const by = dir.z * ax - dir.x * az
  const bz = dir.x * ay - dir.y * ax
  const u = Math.cos(angle) * radius
  const v = Math.sin(angle) * radius
  const x = dir.x + ax * u + bx * v
  const y = dir.y + ay * u + by * v
  const z = dir.z + az * u + bz * v
  const length = Math.sqrt(x * x + y * y + z * z)
  out.x = x / length
  out.y = y / length
  out.z = z / length
}

/** 0–1 a partir de dos enteros. */
function random01(seed: number, salt: number): number {
  let h = Math.imul(seed ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
