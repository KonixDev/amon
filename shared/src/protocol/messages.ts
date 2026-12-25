import { WORLD_SIZES } from '../config.ts'
import {
  bits8, bool, bytes, centimetres, enum8, f32, f64, limited, list, oneOf, pitch16, str, struct,
  tuple, u16, u32, u8, unit3, vec3, yaw16,
} from './codec.ts'
import type { Codec, Fields, Struct, ValueOf } from './codec.ts'
import {
  ActionCode, ActionKind, BUTTONS_MASK, ChatKind, ClaimState, EntityKind, HitZone, ImpactKind, ItemId,
  PIECE_STATE_MASK, PLAYER_FLAGS_MASK, PieceKind, RejectCode, Side, Tier, UseAction,
} from './enums.ts'

export const INVENTORY_SLOTS = 30
export const MAX_NAME = 24
export const MAX_PASSWORD = 64
export const MAX_CHAT = 200
export const MAX_SNAPSHOT_PLAYERS = 250
export const MAX_LIST = 1024
/** Casillas del contenedor más grande que puede viajar. */
export const MAX_CONTAINER_SLOTS = 48
/** Trabajos en la cola de fabricación y unidades por trabajo. */
export const MAX_CRAFT_JOBS = 8
export const MAX_CRAFT_COUNT = 20
/** Bolsas de dormir por jugador. */
export const MAX_BEDS = 8
export const CODE_LENGTH = 4
/** `Transfer.to`: donde entre. */
export const ANY_SLOT = 255
/** `Build.socket`: apoyado sobre la superficie en `pos`, sin encastre. */
export const FREE_SOCKET = 255

const item = enum8(ItemId)
const flags = bits8(PLAYER_FLAGS_MASK)
const slot = limited(u8, (v) => v < INVENTORY_SLOTS)
const side = enum8(Side)
const pitch = limited(f32, (v) => Math.abs(v) <= 1.5708)
const dayTime = limited(f32, (v) => v >= 0 && v <= 1)
const empty = {}

function message<const F extends Fields>(id: number, fields: F): { id: number; codec: Codec<Struct<F>> } {
  return { id, codec: struct(fields) }
}

const selfState = struct({ pos: vec3, vel: vec3, flags, hp: u8, hunger: u8, thirst: u8 })
const playerState = struct({
  id: u32, x: centimetres, y: centimetres, z: centimetres, yaw: yaw16, pitch: pitch16, flags, item,
})
const buildPiece = struct({
  id: u32, piece: enum8(PieceKind), tier: enum8(Tier), pos: vec3, yaw: f32, hp: u16, owner: u32,
  state: bits8(PIECE_STATE_MASK),
})
const inventorySlot = struct({ item, count: u16, extra: u16 })
const craftJob = struct({ item, count: u8, leftMs: u32, totalMs: u32 })
const bed = struct({ pieceId: u32, pos: vec3, readyInMs: u32 })
export type SelfState = ValueOf<typeof selfState>
export type PlayerSnapshot = ValueOf<typeof playerState>
export type BuildPiece = ValueOf<typeof buildPiece>
export type InventorySlot = ValueOf<typeof inventorySlot>
export type CraftJob = ValueOf<typeof craftJob>
export type Bed = ValueOf<typeof bed>

/** Cliente → servidor. */
export const CLIENT_MESSAGES = {
  Hello: message(1, { protocol: u16, worldgen: u16, name: str(MAX_NAME), token: bytes(32), password: str(MAX_PASSWORD) }),
  Input: message(2, { seq: u32, buttons: limited(u16, (v) => (v & ~BUTTONS_MASK) === 0), yaw: f32, pitch }),
  Fire: message(3, { shotId: u32, origin: vec3, dir: unit3, time: u32 }),
  Swing: message(4, { yaw: f32, pitch, time: u32 }),
  Reload: message(5, empty),
  SelectSlot: message(6, { slot }),
  MoveItem: message(7, { from: slot, to: slot, count: u16 }),
  Build: message(8, { piece: enum8(PieceKind), targetId: u32, socket: u8, pos: vec3, yaw: f32 }),
  Interact: message(9, { entityId: u32 }),
  Chat: message(10, { text: str(MAX_CHAT) }),
  Respawn: message(11, empty),
  Ping: message(12, { clientTime: f64 }),
  UseItem: message(13, { slot }),
  Craft: message(14, { item, count: limited(u8, (v) => v >= 1 && v <= MAX_CRAFT_COUNT) }),
  CancelCraft: message(15, { index: limited(u8, (v) => v < MAX_CRAFT_JOBS) }),
  Upgrade: message(16, { pieceId: u32, tier: enum8(Tier) }),
  Repair: message(17, { pieceId: u32 }),
  Demolish: message(18, { pieceId: u32 }),
  Use: message(19, { pieceId: u32, action: enum8(UseAction), code: str(CODE_LENGTH) }),
  CloseContainer: message(20, empty),
  Transfer: message(21, {
    fromSide: side, from: limited(u8, (v) => v < MAX_CONTAINER_SLOTS),
    toSide: side, to: limited(u8, (v) => v < MAX_CONTAINER_SLOTS || v === ANY_SLOT), count: u16,
  }),
  Learn: message(22, { item }),
  DropItem: message(23, { slot, count: u16 }),
  RespawnAt: message(24, { pieceId: u32 }),
}

/** Servidor → cliente. */
export const SERVER_MESSAGES = {
  Welcome: message(64, {
    protocol: u16, worldgen: u16, playerId: u32, seed: u32, size: oneOf(u16, WORLD_SIZES), time: u32,
    dayTime, dayLengthSec: u32, serverName: str(64), pos: vec3, yaw: f32,
  }),
  Reject: message(65, { code: enum8(RejectCode), detail: str(200) }),
  Snapshot: message(66, { time: u32, ackSeq: u32, self: selfState, players: list(playerState, MAX_SNAPSHOT_PLAYERS) }),
  EntityEnter: message(67, { id: u32, kind: enum8(EntityKind), name: str(MAX_NAME), pos: vec3, vel: vec3, item }),
  EntityLeave: message(68, { id: u32 }),
  BuildAdd: message(69, { pieces: list(buildPiece, MAX_LIST) }),
  BuildUpdate: message(70, { id: u32, hp: u16, tier: enum8(Tier), state: bits8(PIECE_STATE_MASK) }),
  BuildRemove: message(71, { id: u32 }),
  ResourceState: message(72, { resources: list(struct({ resourceId: u32, hp: u8 }), MAX_LIST) }),
  Inventory: message(73, { slots: tuple(inventorySlot, INVENTORY_SLOTS), selected: slot }),
  ShotFx: message(74, { shooterId: u32, item, origin: vec3, dir: unit3 }),
  ImpactFx: message(75, { kind: enum8(ImpactKind), pos: vec3 }),
  HitConfirm: message(76, { zone: enum8(HitZone), damage: u8, killed: bool }),
  Hurt: message(77, { damage: u8, fromYaw: f32 }),
  Death: message(78, { killerId: u32, killerName: str(MAX_NAME), item, distance: f32 }),
  KillFeed: message(79, { killer: str(MAX_NAME), victim: str(MAX_NAME), item }),
  ChatMsg: message(80, { from: str(MAX_NAME), text: str(MAX_CHAT), kind: enum8(ChatKind) }),
  ActionResult: message(81, { action: enum8(ActionKind), code: enum8(ActionCode) }),
  Pong: message(82, { clientTime: f64, time: u32 }),
  Gathered: message(83, { item, count: u16 }),
  DayTime: message(84, { dayTime }),
  Container: message(85, { pieceId: u32, piece: enum8(PieceKind), on: bool, slots: list(inventorySlot, MAX_CONTAINER_SLOTS) }),
  ContainerClosed: message(86, empty),
  CraftQueue: message(87, { jobs: list(craftJob, MAX_CRAFT_JOBS) }),
  Blueprints: message(88, { items: list(item, 255) }),
  Claim: message(89, { state: enum8(ClaimState), upkeepSec: u32 }),
  Beds: message(90, { beds: list(bed, MAX_BEDS) }),
}
