/** Las cajas de chatarra y los recicladores que el servidor pone en cada sitio del mundo. */
import { PIECES, buildTierOf, fillScrapCrate, pieceMaxHp } from '@amon/shared/game'
import { PieceKind } from '@amon/shared/protocol'
import { sitesOf } from '@amon/shared/worldgen'
import type { Site, SiteKind } from '@amon/shared/worldgen'
import type { Core } from './core.ts'

const CRATES = 3
/** Lugares numerados por sitio: las cajas y, al final, el reciclador. */
const SPOTS = CRATES + 1
const WITH_RECYCLER: readonly SiteKind[] = ['MeatPlant', 'Quarry', 'RadarBase']
/** En qué parte del radio del sitio: ni en el medio ni en el borde. */
const INNER = 0.25
const OUTER = 0.75
const MAX_TRIES = 200
/** Aire alrededor, para poder pasar y abrir. */
const CLEARANCE = 0.8
const MAX_DROP = 0.25

/**
 * Pone lo que falte: en un mundo nuevo, todo; en uno guardado, nada (están en la partida, con su número
 * de lugar). Va antes de cargar lo talado, para que el lugar dependa solo de la semilla y lo construido.
 */
export function placeSitePieces(core: Core): void {
  const taken = new Set<number>()
  for (const { extra } of core.pieces.values()) if (extra.spot !== undefined) taken.add(extra.spot)
  sitesOf(core.terrain.world).forEach((site, i) => {
    for (let k = 0; k < SPOTS; k++) {
      const spot = i * SPOTS + k
      const piece = k < CRATES ? PieceKind.ScrapCrate : PieceKind.Recycler
      if (taken.has(spot) || (piece === PieceKind.Recycler && !WITH_RECYCLER.includes(site.kind))) continue
      const at = findSpot(core, site, piece, spot)
      if (!at) continue
      const { yaw, ...pos } = at
      const tier = buildTierOf(piece)
      const { id } = core.addPiece({
        id: core.newId(), piece, tier, pos, yaw, hp: pieceMaxHp(piece, tier), owner: 0, state: 0, extra: { spot },
        ...(piece === PieceKind.ScrapCrate && { items: fillScrapCrate(core.random) }),
      })
      core.dirtyPieces.change(id)
    }
  })
}

/** Números de 0 a 1 que dependen solo de la semilla y del lugar. */
function numbersOf(seed: number, spot: number): () => number {
  let state = (seed ^ Math.imul(spot + 1, 0x9e3779b1)) >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function findSpot(core: Core, site: Site, piece: PieceKind, spot: number): { x: number; y: number; z: number; yaw: number } | null {
  const next = numbersOf(core.terrain.world.params.seed, spot)
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    const angle = next() * Math.PI * 2
    const away = site.radius * (INNER + (OUTER - INNER) * next())
    const x = Math.fround(site.x + Math.cos(angle) * away)
    const z = Math.fround(site.z + Math.sin(angle) * away)
    const yaw = Math.fround(next() * Math.PI * 2 - Math.PI)
    const y = levelAt(core, piece, x, z)
    if (y !== null) return { x, y: Math.fround(y), z, yaw }
  }
  return null
}

/** Altura si ahí es llano, seco y sin nada encima; si no, `null`. */
function levelAt({ terrain }: Core, piece: PieceKind, x: number, z: number): number | null {
  const { hx, hz } = PIECES[piece]
  const radius = Math.hypot(hx, hz)
  const reach = radius + CLEARANCE
  for (const dx of [-reach, reach]) for (const dz of [-reach, reach]) terrain.wantPoint(x + dx, z + dz)
  if (terrain.pending > 0) terrain.pump(Infinity)
  let lowest = Infinity
  let highest = -Infinity
  for (const [dx, dz] of [[0, 0], [-radius, 0], [radius, 0], [0, -radius], [0, radius]]) {
    const ground = terrain.ground(x + dx, z + dz)
    if (ground === null) return null
    const water = terrain.water(x + dx, z + dz)
    if (water !== null && water >= ground) return null
    lowest = Math.min(lowest, ground)
    highest = Math.max(highest, ground)
  }
  if (highest - lowest > MAX_DROP) return null
  let free = true
  terrain.forEachCollider(x - reach, z - reach, x + reach, z + reach, (c) => {
    const size = c.kind === 'box' ? Math.hypot(c.hx, c.hz) : c.kind === 'prism' ? c.inner * 2 : c.radius
    free &&= Math.hypot(c.x - x, c.z - z) > size + reach
  })
  return free ? lowest : null
}
