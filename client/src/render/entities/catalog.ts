/** Qué archivo le toca a cada cosa y con cuánto detalle se dibuja. Sin Three.js ni red: se prueba solo. */
import { PIECES, PLACES } from '@amon/shared/game'
import { ItemId, PieceKind, Tier } from '@amon/shared/protocol'
import type { Quality } from '../api.ts'

const snake = (name: string): string => name.replace(/([a-z])([A-Z0-9])/g, '$1_$2').toLowerCase()
const names = <T extends number>(source: Readonly<Record<string, T>>): ReadonlyMap<T, string> =>
  new Map(Object.entries(source).map(([name, value]) => [value, snake(name)]))
const PIECE_NAMES = names<PieceKind>(PieceKind)
const ITEM_NAMES = names<ItemId>(ItemId)
const TIER_NAMES = names<Tier>(Tier)

export const LOCK_MODEL = 'models/props/code_lock.glb'

/** La puerta existe en madera y metal; los colocables y lo del mundo no tienen niveles. */
export function piecePath(piece: PieceKind, tier: Tier): string {
  const name = PIECE_NAMES.get(piece) ?? ''
  if (PIECES[piece].group !== 'structure') return `models/props/${name}.glb`
  const real = piece === PieceKind.Door && tier !== Tier.Metal ? Tier.Wood : tier
  return `models/build/${name}_${TIER_NAMES.get(real) ?? 'wood'}.glb`
}

/** Los de la etapa 1 conservan su nombre de archivo. */
const OLD_NAMES: Readonly<Partial<Record<ItemId, string>>> = {
  [ItemId.Rock]: 'rock_tool', [ItemId.StoneHatchet]: 'hatchet', [ItemId.Bow]: 'bow', [ItemId.Pistol9mm]: 'pistol',
}
const IN_HAND: readonly ItemId[] = [
  ItemId.Hammer, ItemId.StonePickaxe, ItemId.MetalHatchet, ItemId.MetalPickaxe, ItemId.Torch, ItemId.Spear, ItemId.Machete,
  ItemId.Crossbow, ItemId.PipePistol, ItemId.Shotgun, ItemId.Smg, ItemId.BoltRifle,
]

/** Modelo para tener en la mano; `null` si el objeto tiene solo ícono. */
export function itemPath(item: ItemId): string | null {
  const old = OLD_NAMES[item]
  if (old) return `models/weapons/${old}.glb`
  if (IN_HAND.includes(item)) return `models/weapons/${ITEM_NAMES.get(item) ?? ''}.glb`
  if (item === ItemId.CodeLock) return LOCK_MODEL
  const piece = PLACES[item]
  return piece === undefined ? null : piecePath(piece, Tier.Wood)
}

/** Metros desde los que se pasa al nivel de detalle 1 y al 2. */
export const LOD_METRES: Readonly<Record<Quality, readonly [number, number]>> = { low: [6, 20], medium: [10, 32], high: [18, 55] }
/** Nivel que no se dibuja: de lejos, un farol es menos que un píxel. */
export const HIDDEN = 3
const HIDE_AT = 230
/** Margen para no ir y venir entre dos niveles parado en el límite. */
const SLACK = 1.12

/** Nivel para algo de `radius` metros a `distance`; `current` es el que tiene (−1 = recién puesto). */
export function chooseLod(distance: number, radius: number, quality: Quality, current = -1): number {
  const [near, far] = LOD_METRES[quality]
  const limits = [near, far, radius * HIDE_AT]
  let lod = 0
  for (const [i, limit] of limits.entries()) if (distance > (current >= 0 && current <= i ? limit * SLACK : limit)) lod = i + 1
  return lod
}
