/** Vistas que solo existen en Blood: salas cerradas, radiación y mapa con las tarjetas. */
import { NOW, VIEWS } from './estados.ts'
import type { DemoState } from './estados.ts'

const hud = VIEWS['hud-lock']!
/** Los campos nuevos no están en los tipos de TypeScript, que quedaron congelados: la demo los lee del JSON. */
const room = (ui: Record<string, unknown>, rest: Partial<DemoState> = {}): DemoState => ({ ...hud, ...rest, ui: { ...hud.ui, target: null, ...ui } as DemoState['ui'] })
const slots = hud.ui.inventory.map((slot, i) => (i === 2 ? { item: 48, count: 1, extra: 3 } : i === 3 ? { item: 50, count: 1, extra: 1 } : i === 5 ? { item: 51, count: 2, extra: 0 } : i === 9 ? { item: 49, count: 1, extra: 0 } : slot))
const clocks = [
  { pieceId: 1, piece: 71, until: NOW + 8400, totalMs: 25_000 }, { pieceId: 2, piece: 71, until: NOW + 21_000, totalMs: 25_000 }, { pieceId: 3, piece: 70, until: NOW + 125_000, totalMs: 200_000 },
]

export const ROOM_VIEWS: Readonly<Record<string, DemoState>> = {
  'sala-lector': room({ inventory: slots, clocks, target: { id: 7, piece: 68, tap: 'swipeCard', level: 1 } }),
  'sala-falta': room({ inventory: slots, clocks: clocks.slice(2), target: { id: 7, piece: 68, tap: 'swipeCard', level: 2, missing: 'card' }, radiation: { rate: 0.8, dose: 22, shielded: false } }),
  'sala-peligro': room({ inventory: slots, radiation: { rate: 2.5, dose: 67, shielded: false }, hp: 41, gathered: [{ key: 5, until: NOW + 9999, item: 30, count: 35 }] }),
  'sala-saqueo': room({ inventory: slots, panel: 'inventory', radiation: { rate: 1.2, dose: 31, shielded: true } }, {
    stash: { ...hud.stash, container: { pieceId: 7, piece: 67, on: false, slots: Array.from({ length: 10 }, (_, i) => (i === 0 ? { item: 30, count: 120, extra: 0 } : i === 1 ? { item: 52, count: 1, extra: 0 } : i === 2 ? { item: 53, count: 2, extra: 0 } : { item: 0, count: 0, extra: 0 })) } } as DemoState['stash'],
  }),
  'sala-construir': room({ selected: 2, build: { piece: 2, code: 14, nearRoom: true } }),
  'sala-mapa': room({ panel: 'map', map: {} }),
}
