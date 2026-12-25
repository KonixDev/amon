import { WORLD_SIZES } from '../config.ts'
import {
  bits8, bool, bytes, centimetres, enum8, f32, f64, limited, list, oneOf, pitch16, str, struct,
  tuple, u16, u32, u8, unit3, vec3, yaw16,
} from './codec.ts'
import type { Codec, Fields, Struct, ValueOf } from './codec.ts'
import {
  ActionCode, ActionKind, BUTTONS_MASK, ChatKind, EntityKind, HitZone, ImpactKind, ItemId,
  PLAYER_FLAGS_MASK, PieceKind, RejectCode, Tier,
} from './enums.ts'

export const INVENTORY_SLOTS = 30
export const MAX_NAME = 24
export const MAX_PASSWORD = 64
export const MAX_CHAT = 200
export const MAX_SNAPSHOT_PLAYERS = 250
export const MAX_LIST = 1024

const item = enum8(ItemId)
const flags = bits8(PLAYER_FLAGS_MASK)
const slot = limited(u8, (v) => v < INVENTORY_SLOTS)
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
})
const inventorySlot = struct({ item, count: u16, extra: u16 })
export type SelfState = ValueOf<typeof selfState>
export type PlayerSnapshot = ValueOf<typeof playerState>
export type BuildPiece = ValueOf<typeof buildPiece>
export type InventorySlot = ValueOf<typeof inventorySlot>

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
  BuildUpdate: message(70, { id: u32, hp: u16, tier: enum8(Tier) }),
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
}
