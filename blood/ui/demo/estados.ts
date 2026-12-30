/**
 * Estados inventados para ver cada vista sin juego, con los tipos del cliente de TypeScript. Los usan la página de
 * Blood y la del cliente actual: por eso las dos muestran lo mismo.
 */
import { addItem, createContainer, createInventory } from '../../../shared/src/game/index.ts'
import type { Inventory } from '../../../shared/src/game/index.ts'
import { ActionCode, ChatKind, ClaimState, ItemId, PieceKind, PieceState, RejectCode, Tier } from '../../../shared/src/protocol/index.ts'
import type { BuildPiece } from '../../../shared/src/protocol/index.ts'
import type { ClaimInfo } from '../../../client/src/game/hammer.ts'
import type { StashState } from '../../../client/src/game/stash.ts'
import { initialState } from '../../../client/src/game/state.ts'
import type { UiState } from '../../../client/src/game/state.ts'
import type { ServerInfo } from '../../../client/src/net/address.ts'
import type { HostStatus } from '../../../client/src/net/desktop.ts'

/** La hora a la que están parados los dos relojes. */
export const NOW = 100_000

/** Algo que hace la persona después de ver la vista: tocar, o escribir en un campo. */
export type Step = { click: string } | { type: string; text: string }

export interface DemoState {
  ui: UiState
  stash: StashState
  claim: ClaimInfo
  piece: PieceKind
  yaw: number
  at: { x: number; y: number; z: number }
  name: string
  host: string
  /** Con esto la página se cree el programa instalado. */
  desktop: HostStatus | null
  /** Lo que contesta `/info`; `null` = nadie. */
  info: ServerInfo | null
  /** Direcciones de la partida propia, en la pausa. */
  shared: string[] | null
  steps: Step[]
  /** Solo de Blood: la página de fabricar, y el equipo. La ventana la pone `pagina.ts`. */
  crafting?: boolean
  team?: { mates: { id: number; name: string; flags: number; x: number; y: number; z: number }[] }
  page?: { width: number; height: number }
  /** Solo de Blood: ya se apretó Escape, así que la pausa muestra el menú y no la invitación. */
  menu?: boolean
  /** Solo de Blood (etapa 3): el cuerpo, la ropa puesta y objetos que TypeScript no conoce. */
  body?: {
    heat?: number; wet?: number; bleed?: number; why?: number; harm?: number; water?: boolean
    worn?: number[]; extra?: { slot: number; item: number; count: number; extra?: number }[]
  }
  /** Solo de Blood: consumo por hora del armario abierto (`amon.game.Amount`). */
  upkeep?: { item: number; count: number }[]
}
/** `ItemId` de la supervivencia. */
const Item = { Can: 60, HotCan: 61, Berries: 62, Potato: 63, RoastPotato: 64, Canteen: 65, WoolHat: 66, StrawHat: 67, Coat: 68, MetalVest: 69, Pants: 70, Boots: 71 } as const

const later = NOW + 60_000
const bag = (...items: [ItemId, number][]): Inventory => items.reduce((all, [item, count]) => addItem(all, item, count).inventory, createInventory() as Inventory)
const wall = (patch: Partial<BuildPiece> = {}): BuildPiece =>
  ({ id: 10, piece: PieceKind.Wall, tier: Tier.Wood, pos: { x: 0, y: 0, z: -3 }, yaw: 0, hp: 180, owner: 1, state: 0, ...patch })
const box = (piece: PieceKind, items: [number, ItemId, number][], on = false): NonNullable<StashState['container']> => {
  const slots = (createContainer(piece) ?? []).slice()
  for (const [index, item, count] of items) slots[index] = { item, count, extra: 0 }
  return { pieceId: 7, piece, on, slots }
}
const belt = (): Inventory => {
  const slots = bag([ItemId.StoneHatchet, 1], [ItemId.Pistol9mm, 1], [ItemId.BuildingPlan, 1], [ItemId.Hammer, 1], [ItemId.Bandage, 4], [ItemId.Torch, 1],
    [ItemId.Wood, 640], [ItemId.Stone, 220], [ItemId.Ammo9mm, 38], [ItemId.Cloth, 45], [ItemId.Scrap, 60], [ItemId.Metal, 95]).slice()
  slots[1] = { item: ItemId.Pistol9mm, count: 1, extra: 9 }
  return slots
}

interface Patch { ui?: Partial<UiState>; stash?: Partial<StashState>; rest?: Partial<Omit<DemoState, 'ui' | 'stash'>> }
function demo({ ui = {}, stash = {}, rest = {} }: Patch): DemoState {
  return {
    ui: { ...initialState(), screen: 'game', locked: true, inventory: belt(), ...ui },
    stash: { container: null, queue: [], queueAt: NOW, learned: [], workbench: 0, beds: [], bedsAt: NOW, ...stash },
    claim: { state: ClaimState.None, upkeepSec: 0, at: NOW }, piece: PieceKind.Wall, yaw: -0.7, at: { x: 0, y: 0, z: 0 },
    name: 'Ana', host: '192.168.0.10:28900', desktop: null, info: null, shared: null, steps: [], ...rest,
  }
}

const info: ServerInfo = { name: 'Archipiélago', players: 3, maxPlayers: 50, password: false, protocol: 2, worldgen: 2 }
const owner: HostStatus = { game: { name: 'Partida de Ana', port: 28900, password: '', size: 4096 }, saved: false, addresses: ['192.168.0.10', '10.0.0.4'] }
const own: ClaimInfo = { state: ClaimState.Own, upkeepSec: 93_600, at: NOW }
const cupboard = { container: box(PieceKind.ToolCupboard, [[0, ItemId.Wood, 500], [1, ItemId.Stone, 300]]) }

export const VIEWS: Readonly<Record<string, DemoState>> = {
  'entry': demo({ ui: { screen: 'entry' }, rest: { info } }),
  'entry-password': demo({ ui: { screen: 'entry', error: { type: 'reject', code: RejectCode.Password, detail: '' } }, rest: { info: { ...info, password: true }, steps: [{ type: 'input[name=password]', text: 'gaviota' }] } }),
  'entry-missing': demo({ ui: { screen: 'entry', error: { type: 'reject', code: RejectCode.Kicked, detail: 'Se reinicia el servidor' } } }),
  'entry-desktop': demo({ ui: { screen: 'entry', error: { type: 'offline' } }, rest: { info: { ...info, protocol: 1 }, desktop: owner } }),
  'host': demo({ ui: { screen: 'entry' }, rest: { desktop: owner, steps: [{ click: '.tabs button:last-child' }] } }),
  'host-saved': demo({ ui: { screen: 'entry' }, rest: { desktop: { ...owner, saved: true, addresses: [] }, steps: [{ click: '.tabs button:last-child' }] } }),
  'loading': demo({ ui: { screen: 'loading', step: 'terrain', fraction: 0.62 } }),
  'loading-retry': demo({ ui: { screen: 'loading', step: 'connect', retry: 3 } }),
  'ready': demo({ ui: { locked: false } }),
  'ready-desktop': demo({ ui: { locked: false }, rest: { desktop: owner, shared: ['192.168.0.10:28900'] } }),
  'pause': demo({ ui: { locked: false }, rest: { menu: true } }),
  'pause-desktop': demo({ ui: { locked: false }, rest: { menu: true, desktop: owner, shared: ['192.168.0.10:28900'] } }),
  'hud': demo({
    ui: {
      hp: 28, hunger: 180, thirst: 66, selected: 1, retry: 2, canTake: true, busy: { key: 4, ms: 1800, item: ItemId.None },
      gathered: [{ key: 5, until: later, item: ItemId.Wood, count: 35 }, { key: 6, until: later, item: ItemId.Cloth, count: 4 }],
      feed: [
        { key: 7, until: later, killer: 'Beto', victim: 'Caro', item: ItemId.BoltRifle }, { key: 8, until: later, killer: '', victim: 'Dani', item: ItemId.None },
        { key: 9, until: later, killer: 'Eva', victim: 'Eva', item: ItemId.HomemadeBomb },
      ],
      chat: [
        { key: 1, until: later, from: 'Beto', text: '¿Quién anda en la cantera? <b>yo no</b>', kind: ChatKind.Player }, { key: 2, until: later, from: '', text: 'Entró Caro.', kind: ChatKind.System },
        { key: 3, until: NOW - 1, from: 'Caro', text: 'Este ya se apagó', kind: ChatKind.Player },
      ],
      hurt: [{ key: 10, until: later, angle: 0.8, damage: 20 }, { key: 11, until: later, angle: -2.4, damage: 8 }],
      hit: { key: 12, until: later, killed: false, head: true },
      notice: { key: 13, until: later, code: ActionCode.NoAmmo, text: 'No te quedan municiones' },
    },
    rest: { claim: own },
  }),
  'hud-aim': demo({ ui: { selected: 1, aiming: true, hit: { key: 1, until: later, killed: true, head: false } }, rest: { claim: { ...own, state: ClaimState.Foreign }, yaw: 2.2 } }),
  'hud-build': demo({ ui: { selected: 2, build: { piece: PieceKind.Foundation, code: ActionCode.Ok } } }),
  'hud-build-bad': demo({ ui: { selected: 2, build: { piece: PieceKind.Wall, code: ActionCode.NoSnap } }, rest: { claim: { ...own, upkeepSec: 1800 } } }),
  'hud-place': demo({ ui: { build: { piece: PieceKind.Furnace, code: ActionCode.Slope } } }),
  'hud-target': demo({ ui: { target: { id: 7, piece: PieceKind.Lantern, tap: 'turnOn', pickUp: true, lockMenu: false }, lifting: true } }),
  'hud-lock': demo({ ui: { target: { id: 7, piece: PieceKind.Door, tap: 'openDoor', pickUp: false, lockMenu: true } } }),
  'hud-hammer': demo({ ui: { selected: 3, hammerTarget: wall() } }),
  'hud-hammer-full': demo({ ui: { selected: 3, hammerTarget: wall({ piece: PieceKind.SmallBox, hp: 100 }) } }),
  'chat': demo({
    ui: {
      panel: 'chat', chat: Array.from({ length: 14 }, (_, i) => ({ key: i + 1, until: i, from: i % 2 ? 'Beto' : 'Ana', text: `Renglón ${i + 1}`, kind: ChatKind.Player })),
    },
    rest: { steps: [{ type: '.chat input', text: 'hola a todos' }] },
  }),
  'workspace': demo({
    ui: { panel: 'inventory', notice: { key: 1, until: later, code: ActionCode.NoSpace, text: 'No te entra nada más' } },
    stash: { queue: [{ item: ItemId.Arrow, count: 3, leftMs: 1000, totalMs: 3000 }, { item: ItemId.Bow, count: 1, leftMs: 95_000, totalMs: 95_000 }] },
  }),
  'storage': demo({ ui: { panel: 'inventory' }, stash: { container: box(PieceKind.SmallBox, [[0, ItemId.Stone, 170], [3, ItemId.Pistol9mm, 1], [4, ItemId.Medkit, 2]]) } }),
  'storage-furnace': demo({ ui: { panel: 'inventory' }, stash: { container: box(PieceKind.Furnace, [[0, ItemId.Wood, 80], [1, ItemId.MetalOre, 40]], true) } }),
  'storage-campfire': demo({ ui: { panel: 'inventory' }, stash: { container: box(PieceKind.Campfire, []) } }),
  'storage-recycler': demo({ ui: { panel: 'inventory' }, stash: { container: box(PieceKind.Recycler, [[0, ItemId.Bow, 1], [7, ItemId.Scrap, 12]]) } }),
  'storage-crate': demo({ ui: { panel: 'inventory' }, stash: { container: box(PieceKind.ScrapCrate, [[0, ItemId.Scrap, 25]]) } }),
  'storage-cupboard': demo({
    ui: { panel: 'inventory' }, stash: cupboard,
    rest: {
      claim: { ...own, upkeepSec: 0 },
      upkeep: [
        { item: ItemId.Wood, count: 85 / 24 },
        { item: ItemId.Stone, count: 48 / 24 },
        { item: ItemId.Metal, count: 12 / 24 },
      ],
    },
  }),
  'storage-cupboard-full': demo({
    ui: { panel: 'inventory' },
    stash: { container: box(PieceKind.ToolCupboard, [[0, ItemId.Wood, 1200], [1, ItemId.Stone, 40], [2, ItemId.Cloth, 20]]) },
    rest: {
      claim: { ...own, upkeepSec: 0 },
      upkeep: [
        { item: ItemId.Wood, count: 165 / 24 },
        { item: ItemId.Stone, count: 120 / 24 },
        { item: ItemId.Cloth, count: 2 / 24 },
        { item: ItemId.Scrap, count: 14 / 24 },
        { item: ItemId.Metal, count: 35 / 24 },
      ],
      steps: [{ click: '.cupboard-actions button:last-child' }],
    },
  }),
  'storage-confirm': demo({ ui: { panel: 'inventory' }, stash: cupboard, rest: { claim: { ...own, state: ClaimState.Foreign }, steps: [{ click: '.cupboard-actions button:last-child' }] } }),
  'crafting': demo({ ui: { panel: 'inventory' }, stash: { workbench: 1, learned: [ItemId.CodeLock] }, rest: { crafting: true, steps: [{ click: '.amount button:last-child' }] } }),
  'crafting-unknown': demo({ ui: { panel: 'inventory', inventory: bag([ItemId.Scrap, 12]) }, rest: { crafting: true, steps: [{ click: '.recipes li .unknown' }] } }),
  'crafting-group': demo({ ui: { panel: 'inventory' }, rest: { crafting: true, steps: [{ click: '.crafting nav button:last-child' }, { click: '.recipes li:last-child button' }] } }),
  'crafting-search': demo({ ui: { panel: 'inventory' }, rest: { crafting: true, steps: [{ type: '.crafting input', text: 'FLÉCHA' }, { click: '.recipes li button' }] } }),
  'crafting-nothing': demo({ ui: { panel: 'inventory' }, rest: { crafting: true, steps: [{ click: '.recipes li button' }, { type: '.crafting input', text: 'zzz' }] } }),
  'hammer': demo({ ui: { panel: 'hammer', menuPiece: wall() }, rest: { claim: own } }),
  'hammer-foreign': demo({ ui: { panel: 'hammer', menuPiece: wall({ tier: Tier.Metal, hp: 400 }) }, rest: { claim: { ...own, state: ClaimState.Foreign } } }),
  'hammer-box': demo({ ui: { panel: 'hammer', menuPiece: wall({ piece: PieceKind.LargeBox, hp: 20 }) } }),
  'workspace-craft': demo({
    ui: { panel: 'inventory' }, rest: { crafting: true, steps: [{ click: '.recipes li:nth-child(3) button' }] },
    stash: { workbench: 1, learned: [ItemId.CodeLock], queue: [{ item: ItemId.Arrow, count: 3, leftMs: 1000, totalMs: 3000 }, { item: ItemId.Bow, count: 1, leftMs: 15_000, totalMs: 15_000 }] },
  }),
  'inventory-info': demo({ ui: { panel: 'inventory', selected: 1 }, rest: { body: { heat: -30, wet: 40, worn: [Item.WoolHat, 0, 0, Item.Boots] } } }),
  'team': demo({ ui: { panel: 'team' as UiState['panel'] }, rest: { team: { mates: [{ id: 1, name: 'Ana', flags: 1, x: 0, y: 0, z: 0 }, { id: 2, name: 'Beto', flags: 1, x: 120, y: 0, z: 40 }, { id: 3, name: 'Caro', flags: 0, x: 0, y: 0, z: 0 }] } } }),
  'options': demo({ ui: { locked: false }, rest: { steps: [{ click: '.menu button:nth-child(2)' }] } }),
  'options-keys': demo({ ui: { locked: false }, rest: { steps: [{ click: '.menu button:nth-child(2)' }, { click: '.options .tabs button:nth-child(2)' }] } }),
  'credits': demo({ ui: { screen: 'entry' }, rest: { info, steps: [{ click: '.row-button:last-child' }] } }),
  'plan': demo({ ui: { panel: 'plan' } }),
  'lock': demo({ ui: { panel: 'lock', menuPiece: wall({ piece: PieceKind.SmallBox, state: PieceState.HasLock | PieceState.Locked }) } }),
  'lock-door': demo({ ui: { panel: 'lock', menuPiece: wall({ piece: PieceKind.Door, state: PieceState.HasLock }) } }),
  'code': demo({ ui: { panel: 'code', code: { pieceId: 7, mode: 'set' } }, rest: { steps: [{ click: '.keys button' }, { click: '.keys button:nth-child(5)' }] } }),
  'code-enter': demo({ ui: { panel: 'code', code: { pieceId: 7, mode: 'enter' } }, rest: { steps: [{ type: '.code input', text: '4a242' }] } }),
  'body-cold': demo({ ui: { hp: 61, hunger: 140, thirst: 180 }, rest: { body: { heat: -78, wet: 60, bleed: 6, why: 1 | 4 | 8, harm: 1 } } }),
  'body-heat': demo({ ui: { hp: 88, hunger: 44, thirst: 0, selected: 5 }, rest: { body: { heat: 62, why: 8 | 16, harm: 4, water: true, extra: [{ slot: 5, item: Item.Canteen, count: 1, extra: 1 }] } } }),
  'body-outfit': demo({
    ui: { panel: 'inventory' }, stash: { container: box(PieceKind.Campfire, [[0, ItemId.Wood, 80]], true) },
    rest: { body: { worn: [Item.WoolHat, Item.Coat, 0, Item.Boots], extra: [
      { slot: 5, item: Item.Canteen, count: 1, extra: 3 }, { slot: 18, item: Item.Can, count: 3 }, { slot: 19, item: Item.HotCan, count: 1 }, { slot: 20, item: Item.Berries, count: 24 },
      { slot: 21, item: Item.Potato, count: 5 }, { slot: 22, item: Item.RoastPotato, count: 2 }, { slot: 23, item: Item.Pants, count: 1 }, { slot: 24, item: Item.MetalVest, count: 1 }, { slot: 25, item: Item.StrawHat, count: 1 },
    ] } },
  }),
  'body-craft': demo({ ui: { panel: 'inventory', inventory: bag([ItemId.Cloth, 90], [ItemId.Wood, 200]) }, rest: { crafting: true, body: {}, steps: [{ click: '.crafting nav button:last-child' }, { click: '.recipes li:nth-child(4) button' }] } }),
  'body-death': demo({ ui: { death: { killer: '', item: ItemId.None, distance: 0, self: false }, hp: 0 }, rest: { body: { harm: 1 } } }),
  'death': demo({ ui: { death: { killer: '', item: ItemId.HomemadeBomb, distance: 0, self: true }, hp: 0 } }),
  'death-beds': demo({
    ui: { death: { killer: 'Beto', item: ItemId.BoltRifle, distance: 84.6, self: false }, hp: 0, notice: { key: 1, until: later, code: ActionCode.TooFast, text: 'Esa bolsa todavía se está enfriando' } },
    stash: { beds: [{ pieceId: 70_001, pos: { x: 120, y: 2, z: -40 }, readyInMs: 0 }, { pieceId: 5, pos: { x: -30, y: 2, z: 12 }, readyInMs: 65_000 }] },
  }),
}
