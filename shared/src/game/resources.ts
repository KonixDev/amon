/** Árboles, rocas y minerales. La vida de un recurso SON las unidades que le quedan. */
import { ItemId } from '../protocol/enums.ts'
import { PropKind } from '../worldgen/types.ts'

type Substance = 'wood' | 'ore' | 'plant'

export interface ResourceDef {
  item: ItemId
  /** Unidades que da en total: siempre las mismas, sin importar herramienta ni cantidad de golpes. */
  total: number
  substance: Substance
}

const def = (item: ItemId, total: number, substance: Substance): ResourceDef => ({ item, total, substance })

export const RESOURCES: Readonly<Record<PropKind, Readonly<ResourceDef>>> = {
  [PropKind.PineA]: def(ItemId.Wood, 120, 'wood'),
  [PropKind.PineB]: def(ItemId.Wood, 100, 'wood'),
  [PropKind.PineC]: def(ItemId.Wood, 80, 'wood'),
  [PropKind.DeadTree]: def(ItemId.Wood, 60, 'wood'),
  [PropKind.RockSmall]: def(ItemId.Stone, 15, 'ore'),
  [PropKind.RockMedium]: def(ItemId.Stone, 60, 'ore'),
  [PropKind.RockLarge]: def(ItemId.Stone, 120, 'ore'),
  [PropKind.StoneNode]: def(ItemId.Stone, 200, 'ore'),
  [PropKind.MetalNode]: def(ItemId.MetalOre, 150, 'ore'),
  [PropKind.SulfurNode]: def(ItemId.Sulfur, 100, 'ore'),
  [PropKind.Bush]: def(ItemId.Cloth, 10, 'plant'),
}

/** Unidades por golpe. Lo que no está no junta nada. */
const YIELD: Readonly<Partial<Record<ItemId, Readonly<Record<Substance, number>>>>> = {
  [ItemId.Rock]: { wood: 8, ore: 8, plant: 5 },
  [ItemId.StoneHatchet]: { wood: 20, ore: 4, plant: 5 },
  [ItemId.StonePickaxe]: { wood: 4, ore: 18, plant: 5 },
  [ItemId.MetalHatchet]: { wood: 34, ore: 5, plant: 8 },
  [ItemId.MetalPickaxe]: { wood: 5, ore: 32, plant: 8 },
  [ItemId.Machete]: { wood: 8, ore: 0, plant: 10 },
}

/** Vuelve a aparecer entre estos dos tiempos después de agotarse. */
export const RESOURCE_RESPAWN_MIN_MS = 20 * 60_000
export const RESOURCE_RESPAWN_MAX_MS = 40 * 60_000

export interface GatherResult {
  item: ItemId
  /** Lo que entrega este golpe (0 = la herramienta no sirve o ya estaba agotado). */
  gained: number
  /** Lo que queda. 0 = agotado. */
  remaining: number
}

/** Un golpe a un recurso al que le quedan `remaining` unidades (entero = `RESOURCES[kind].total`). */
export function gatherHit(kind: PropKind, tool: ItemId, remaining: number): GatherResult {
  const { item, substance } = RESOURCES[kind]
  const gained = Math.min(remaining, YIELD[tool]?.[substance] ?? 0)
  return { item, gained, remaining: remaining - gained }
}

/** `hp` de `ResourceState`: 255 = entero, 0 solo si está agotado. */
export function resourceHpByte(kind: PropKind, remaining: number): number {
  return Math.min(255, Math.ceil((remaining * 255) / RESOURCES[kind].total))
}
