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
  /** Sigue tirando mientras se mantiene apretado. */
  automatic: boolean
  /** Proyectiles que salen por tiro, cada uno con `damage`. */
  pellets: number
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
  [ItemId.StonePickaxe]: {
    kind: 'melee', item: ItemId.StonePickaxe, damage: 25, intervalMs: 900, deployMs: 400, range: MELEE_RANGE,
  },
  [ItemId.MetalHatchet]: {
    kind: 'melee', item: ItemId.MetalHatchet, damage: 32, intervalMs: 800, deployMs: 400, range: MELEE_RANGE,
  },
  [ItemId.MetalPickaxe]: {
    kind: 'melee', item: ItemId.MetalPickaxe, damage: 30, intervalMs: 900, deployMs: 400, range: MELEE_RANGE,
  },
  [ItemId.Torch]: { kind: 'melee', item: ItemId.Torch, damage: 10, intervalMs: 900, deployMs: 300, range: MELEE_RANGE },
  [ItemId.Spear]: { kind: 'melee', item: ItemId.Spear, damage: 30, intervalMs: 1000, deployMs: 500, range: 2.8 },
  [ItemId.Machete]: { kind: 'melee', item: ItemId.Machete, damage: 35, intervalMs: 700, deployMs: 400, range: MELEE_RANGE },
  [ItemId.Bow]: {
    kind: 'ranged', item: ItemId.Bow, ammo: ItemId.Arrow, damage: 50, intervalMs: 500, deployMs: 600,
    magazine: 1, reloadMs: 1000, autoReload: true, automatic: false, pellets: 1,
    speed: 55, projectile: { gravity: 9.81, drag: 0.002, life: 8 },
    spreadHip: 0.03, spreadAim: 0.004, recoilPitch: 0.01, recoilYaw: 0.004,
    falloffStart: 40, falloffEnd: 100, falloffMin: 0.8,
  },
  [ItemId.Pistol9mm]: {
    kind: 'ranged', item: ItemId.Pistol9mm, ammo: ItemId.Ammo9mm, damage: 35, intervalMs: 150, deployMs: 500,
    magazine: 12, reloadMs: 2000, autoReload: false, automatic: false, pellets: 1,
    speed: 350, projectile: { gravity: 9.81, drag: 0.0018, life: 3 },
    spreadHip: 0.025, spreadAim: 0.006, recoilPitch: 0.03, recoilYaw: 0.012,
    falloffStart: 20, falloffEnd: 100, falloffMin: 0.6,
  },
  [ItemId.Crossbow]: {
    kind: 'ranged', item: ItemId.Crossbow, ammo: ItemId.Arrow, damage: 70, intervalMs: 500, deployMs: 700,
    magazine: 1, reloadMs: 2600, autoReload: false, automatic: false, pellets: 1,
    speed: 75, projectile: { gravity: 9.81, drag: 0.002, life: 8 },
    spreadHip: 0.03, spreadAim: 0.003, recoilPitch: 0.02, recoilYaw: 0.006,
    falloffStart: 50, falloffEnd: 120, falloffMin: 0.8,
  },
  [ItemId.PipePistol]: {
    kind: 'ranged', item: ItemId.PipePistol, ammo: ItemId.Shell, damage: 7, intervalMs: 500, deployMs: 500,
    magazine: 1, reloadMs: 2000, autoReload: false, automatic: false, pellets: 12,
    speed: 300, projectile: { gravity: 9.81, drag: 0.006, life: 1 },
    spreadHip: 0.085, spreadAim: 0.065, recoilPitch: 0.07, recoilYaw: 0.025,
    falloffStart: 6, falloffEnd: 30, falloffMin: 0.3,
  },
  [ItemId.Shotgun]: {
    kind: 'ranged', item: ItemId.Shotgun, ammo: ItemId.Shell, damage: 9, intervalMs: 700, deployMs: 700,
    magazine: 2, reloadMs: 2800, autoReload: false, automatic: false, pellets: 12,
    speed: 330, projectile: { gravity: 9.81, drag: 0.006, life: 1 },
    spreadHip: 0.065, spreadAim: 0.045, recoilPitch: 0.08, recoilYaw: 0.025,
    falloffStart: 10, falloffEnd: 40, falloffMin: 0.3,
  },
  [ItemId.Smg]: {
    kind: 'ranged', item: ItemId.Smg, ammo: ItemId.Ammo9mm, damage: 22, intervalMs: 110, deployMs: 600,
    magazine: 24, reloadMs: 2400, autoReload: false, automatic: true, pellets: 1,
    speed: 350, projectile: { gravity: 9.81, drag: 0.0018, life: 3 },
    spreadHip: 0.035, spreadAim: 0.012, recoilPitch: 0.013, recoilYaw: 0.01,
    falloffStart: 20, falloffEnd: 90, falloffMin: 0.55,
  },
  [ItemId.BoltRifle]: {
    kind: 'ranged', item: ItemId.BoltRifle, ammo: ItemId.Ammo762, damage: 75, intervalMs: 1500, deployMs: 900,
    magazine: 5, reloadMs: 3200, autoReload: false, automatic: false, pellets: 1,
    speed: 750, projectile: { gravity: 9.81, drag: 0.0006, life: 3 },
    spreadHip: 0.045, spreadAim: 0.0008, recoilPitch: 0.06, recoilYaw: 0.015,
    falloffStart: 120, falloffEnd: 400, falloffMin: 0.8,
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

/** De pólvora: hace fogonazo y tira balas. El arco y la ballesta, no. */
export function isFirearm(item: ItemId): boolean {
  const def = rangedOf(item)
  return def !== null && def.ammo !== ItemId.Arrow
}

/**
 * Desvía una dirección unitaria dentro del cono `spread`. Sale de `seed` (el `shotId`) y del número de
 * perdigón, así que el cliente y el servidor desvían igual: por red viaja la dirección apuntada, sin desvío.
 */
export function applySpread(
  dir: { x: number; y: number; z: number }, spread: number, seed: number,
  out: { x: number; y: number; z: number }, pellet = 0,
): void {
  const angle = random01(seed, pellet * 2 + 1) * Math.PI * 2
  const radius = Math.sqrt(random01(seed, pellet * 2 + 2)) * Math.tan(spread)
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
