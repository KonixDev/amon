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
  Hammer: 14, StonePickaxe: 15, MetalHatchet: 16, MetalPickaxe: 17, Torch: 18, Spear: 19, Machete: 20,
  Crossbow: 21, PipePistol: 22, Shotgun: 23, Smg: 24, BoltRifle: 25, Shell: 26, Ammo762: 27,
  Syringe: 28, Medkit: 29, Scrap: 30, Metal: 31, SulfurPowder: 32, Charcoal: 33, Gunpowder: 34,
  SmallBox: 35, LargeBox: 36, SleepingBag: 37, ToolCupboard: 38, CodeLock: 39, Campfire: 40, Furnace: 41,
  Workbench1: 42, Workbench2: 43, Workbench3: 44, Lantern: 45, HomemadeBomb: 46, ExplosiveCharge: 47,
} as const
export type ItemId = (typeof ItemId)[keyof typeof ItemId]

/** Estructura de 1 a 31, objetos que se colocan de 32 a 63 y cosas del mundo desde 64. */
export const PieceKind = {
  Foundation: 1, Wall: 2, FoundationTri: 3, HalfWall: 4, DoorFrame: 5, WindowFrame: 6, Floor: 7, FloorTri: 8,
  Roof: 9, Stairs: 10, Door: 11,
  SmallBox: 32, LargeBox: 33, SleepingBag: 34, ToolCupboard: 35, Campfire: 36, Furnace: 37, Workbench1: 38,
  Workbench2: 39, Workbench3: 40, Lantern: 41, HomemadeBomb: 42, ExplosiveCharge: 43,
  Recycler: 64, ScrapCrate: 65,
} as const
export type PieceKind = (typeof PieceKind)[keyof typeof PieceKind]

/** El número no es el orden: para comparar niveles está `TIER_ORDER`, en `game/pieces.ts`. */
export const Tier = { Wood: 1, Twig: 2, Stone: 3, Metal: 4 } as const
export type Tier = (typeof Tier)[keyof typeof Tier]

/** Bits de `BuildPiece.state`. */
export const PieceState = { Open: 1, HasLock: 2, Locked: 4, On: 8 } as const
export const PIECE_STATE_MASK = 15

export const UseAction = {
  /** Puerta; fogata, horno, farol y reciclador. */
  Toggle: 1,
  /** Contenedor. */
  Open: 2,
  Authorize: 3, ClearAuthorized: 4, SetCode: 5, EnterCode: 6, Lock: 7, Unlock: 8, PickUp: 9, AddLock: 10,
} as const
export type UseAction = (typeof UseAction)[keyof typeof UseAction]

/** De quién es la zona donde está parado: de nadie, propia (autorizado) o ajena. */
export const ClaimState = { None: 0, Own: 1, Foreign: 2 } as const
export type ClaimState = (typeof ClaimState)[keyof typeof ClaimState]

/** Lados de `Transfer`: lo mío y el contenedor abierto. */
export const Side = { Own: 0, Container: 1 } as const
export type Side = (typeof Side)[keyof typeof Side]

export const ImpactKind = { Dirt: 1, Wood: 2, Stone: 3, Metal: 4, Flesh: 5, Explosion: 6 } as const
export type ImpactKind = (typeof ImpactKind)[keyof typeof ImpactKind]

export const HitZone = { Head: 1, Torso: 2, Legs: 3 } as const
export type HitZone = (typeof HitZone)[keyof typeof HitZone]

export const ChatKind = { Player: 1, System: 2 } as const
export type ChatKind = (typeof ChatKind)[keyof typeof ChatKind]

/** Mismo número que el mensaje de cliente al que responde. */
export const ActionKind = {
  Fire: 3, Swing: 4, Reload: 5, SelectSlot: 6, MoveItem: 7, Build: 8, Interact: 9, Chat: 10,
  Respawn: 11, UseItem: 13, Craft: 14, CancelCraft: 15, Upgrade: 16, Repair: 17, Demolish: 18, Use: 19,
  CloseContainer: 20, Transfer: 21, Learn: 22, DropItem: 23, RespawnAt: 24,
} as const
export type ActionKind = (typeof ActionKind)[keyof typeof ActionKind]

export const ActionCode = {
  Ok: 0, NoResources: 1, NoSnap: 2, Occupied: 3, Slope: 4, TooFar: 5, NoAmmo: 6, TooFast: 7,
  Water: 8, NoSpace: 9, Invalid: 10, Dead: 11,
  /** Construir: choca con un árbol o una roca. */
  Obstructed: 12,
  /** Construir: hay un jugador en el medio. */
  PlayerInWay: 13,
  /** Zona reclamada por otro armario. */
  NotAuthorized: 14,
  NeedsWorkbench: 15, NotLearned: 16, WrongCode: 17, QueueFull: 18,
  /** Construir: el apoyo no alcanza. */
  Unstable: 19,
  /** Tiene cerradura trabada. */
  Locked: 20,
  /** Levantar: todavía tiene cosas adentro. */
  NotEmpty: 21,
} as const
export type ActionCode = (typeof ActionCode)[keyof typeof ActionCode]
