/** Vistas que solo existen en Blood: forzar una caja, el botín que aparece y el inventario que responde. */
import { VIEWS } from './estados.ts'
import type { DemoState } from './estados.ts'

const hud = VIEWS['hud-lock']!
/** `ItemId` y `PieceKind` que TypeScript no conoce o que conviene leer por su nombre. */
const Item = { Wood: 9, Bandage: 8, Rifle762: 27, Medkit: 29, Scrap: 30, Metal: 31, RedCard: 50, AssaultRifle: 52, Iodine: 53 } as const
const LARGE_BOX = 33
const MILITARY_CRATE = 66
/** Los campos nuevos no están en los tipos de TypeScript, que quedaron congelados: la demo los lee del JSON. */
const view = (ui: Record<string, unknown>, stash: Record<string, unknown> = {}): DemoState =>
  ({ ...hud, ui: { ...hud.ui, target: null, ...ui } as DemoState['ui'], stash: { ...hud.stash, ...stash } as DemoState['stash'] })
const box = (pieceId: number, piece: number, size: number, ...items: [number, number][]): unknown =>
  ({ pieceId, piece, on: false, slots: Array.from({ length: size }, (_, i) => ({ item: items[i]?.[0] ?? 0, count: items[i]?.[1] ?? 0, extra: 0 })) })

const target = { id: 7, piece: MILITARY_CRATE, tap: 'force' }
const loot = box(7, MILITARY_CRATE, 8, [Item.Scrap, 45], [Item.Iodine, 2], [Item.AssaultRifle, 1], [Item.Rifle762, 36], [Item.Medkit, 1], [Item.RedCard, 1])

export const BOX_VIEWS: Readonly<Record<string, DemoState>> = {
  'caja-mirar': view({ target }),
  'caja-forzar': view({ target, forcing: { key: 1, ms: 1200 } }),
  'caja-botin': view({ panel: 'inventory' }, { container: loot, reveal: [0, 40, 80, 120, 160, 200, -1, -1] }),
  'caja-vacia': view({ panel: 'inventory' }, { container: box(7, MILITARY_CRATE, 8) }),
  'caja-propia': view({ panel: 'inventory' }, { container: box(8, LARGE_BOX, 30, [Item.Wood, 1000], [Item.Metal, 340], [Item.Scrap, 1000], [Item.Bandage, 7]) }),
}
