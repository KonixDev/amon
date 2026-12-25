/** Íconos provisorios de objetos, dibujados a mano en 24 × 24. */
import { ItemId } from '@amon/shared/protocol'
import type { JSX } from 'preact'

const SHAPES: Record<ItemId, JSX.Element | null> = {
  [ItemId.None]: null,
  [ItemId.Rock]: <path fill="#a9a59b" d="M4 15 7 7l6-3 6 4 2 7-5 5H8z" />,
  [ItemId.StoneHatchet]: <><path stroke="#a37b4f" stroke-width="2.4" d="M7 21 15 6" /><path fill="#b4b2aa" d="M10 3l10 3-1 6-9-3z" /></>,
  [ItemId.BuildingPlan]: <><path fill="#5b8ba3" d="M3 5h18v14H3z" /><path stroke="#dcebf0" stroke-width="1.3" fill="none" d="M7 16V9l5-2 5 2v7zM7 12h10" /></>,
  [ItemId.Bow]: <><path stroke="#b58a58" stroke-width="2.2" fill="none" d="M7 2c12 5 12 15 0 20" /><path stroke="#e2ddcf" d="M7 2v20" /></>,
  [ItemId.Pistol9mm]: <path fill="#8b9196" d="M2 7h19v5h-8l-1 3H9l-1 5H3l2-8H2z" />,
  [ItemId.Arrow]: <><path stroke="#c29a66" stroke-width="1.8" d="M5 19 18 6" /><path fill="#c9c7bf" d="M21 3l-2 7-5-5z" /><path stroke="#e2ddcf" stroke-width="1.6" d="M3 17l4 4M5 15l4 4" /></>,
  [ItemId.Ammo9mm]: <><path fill="#c9a04a" d="M5 10h5v10H5zM14 10h5v10h-5z" /><path fill="#b0703c" d="M5 10c0-7 5-7 5 0zM14 10c0-7 5-7 5 0z" /></>,
  [ItemId.Bandage]: <><rect x="3" y="7" width="18" height="10" rx="5" fill="#e6e0d0" /><path stroke="#c2493d" stroke-width="2.2" d="M12 9v6M9 12h6" /></>,
  [ItemId.Wood]: <><path fill="#9a7146" d="M3 8h15v8H3z" /><circle cx="18" cy="12" r="4" fill="#d1a873" /><circle cx="18" cy="12" r="1.8" fill="none" stroke="#9a7146" /></>,
  [ItemId.Stone]: <path fill="#8f8d86" d="M2 18l4-7 5 1 3-6 6 5 2 7z" />,
  [ItemId.MetalOre]: <><path fill="#77716b" d="M3 17l3-9 7-3 7 5 1 7-7 3H8z" /><path fill="#d08f5c" d="M8 10l3-1 1 3-3 1zM14 13l3-1 1 3-4 1z" /></>,
  [ItemId.Sulfur]: <><path fill="#77746a" d="M3 17l3-9 7-3 7 5 1 7-7 3H8z" /><path fill="#dcc94e" d="M8 9l4-1 1 4-4 1zM13 14l4-2 1 4-4 1z" /></>,
  [ItemId.Cloth]: <path fill="#b7a988" d="M4 5c5 3 11-3 16 0v14c-5-3-11 3-16 0z" />,
}

export function ItemIcon({ item }: { item: ItemId }) {
  return <svg class="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">{SHAPES[item]}</svg>
}
