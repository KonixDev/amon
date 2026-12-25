/** Enumerados que viajan por red. El número es parte del contrato: se agrega al final, no se reordena. */

export const Button = {
  Forward: 1, Back: 2, Left: 4, Right: 8, Jump: 16, Run: 32, Crouch: 64, Aim: 128,
} as const
export const BUTTONS_MASK = 255

export const PlayerFlag = {
  Grounded: 1, Crouching: 2, Running: 4, Aiming: 8, Dead: 16, InWater: 32,
} as const
export const PLAYER_FLAGS_MASK = 63

export const RejectCode = {
  Version: 1, Password: 2, Full: 3, Name: 4, Kicked: 5, Other: 6,
} as const
export type RejectCode = (typeof RejectCode)[keyof typeof RejectCode]

export const EntityKind = { Player: 1, Bag: 2, Projectile: 3 } as const
export type EntityKind = (typeof EntityKind)[keyof typeof EntityKind]

export const ItemId = {
  None: 0, Rock: 1, StoneHatchet: 2, BuildingPlan: 3, Bow: 4, Pistol9mm: 5, Arrow: 6, Ammo9mm: 7,
  Bandage: 8, Wood: 9, Stone: 10, MetalOre: 11, Sulfur: 12, Cloth: 13,
} as const
export type ItemId = (typeof ItemId)[keyof typeof ItemId]

export const PieceKind = { Foundation: 1, Wall: 2 } as const
export type PieceKind = (typeof PieceKind)[keyof typeof PieceKind]

export const Tier = { Wood: 1 } as const
export type Tier = (typeof Tier)[keyof typeof Tier]

export const ImpactKind = { Dirt: 1, Wood: 2, Stone: 3, Metal: 4, Flesh: 5 } as const
export type ImpactKind = (typeof ImpactKind)[keyof typeof ImpactKind]

export const HitZone = { Head: 1, Torso: 2, Legs: 3 } as const
export type HitZone = (typeof HitZone)[keyof typeof HitZone]

export const ChatKind = { Player: 1, System: 2 } as const
export type ChatKind = (typeof ChatKind)[keyof typeof ChatKind]

/** Mismo número que el mensaje de cliente al que responde. */
export const ActionKind = {
  Fire: 3, Swing: 4, Reload: 5, SelectSlot: 6, MoveItem: 7, Build: 8, Interact: 9, Chat: 10,
  Respawn: 11, UseItem: 13,
} as const
export type ActionKind = (typeof ActionKind)[keyof typeof ActionKind]

export const ActionCode = {
  Ok: 0, NoResources: 1, NoSnap: 2, Occupied: 3, Slope: 4, TooFar: 5, NoAmmo: 6, TooFast: 7,
  Water: 8, NoSpace: 9, Invalid: 10, Dead: 11,
  /** Construir: choca con un árbol o una roca. */
  Obstructed: 12,
  /** Construir: hay un jugador en el medio. */
  PlayerInWay: 13,
} as const
export type ActionCode = (typeof ActionCode)[keyof typeof ActionCode]
