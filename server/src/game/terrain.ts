/** El mundo que ve la simulación: sectores generados a pedido, recursos agotados y piezas construidas. */
import { SECTOR_SIZE } from '@amon/shared/config'
import { PIECE_REACH, pieceColliders } from '@amon/shared/game'
import type { PieceCollider } from '@amon/shared/game'
import type { BuildPiece } from '@amon/shared/protocol'
import { propColliderAt } from '@amon/shared/sim'
import type { Collider, CollisionWorld, CylinderCollider } from '@amon/shared/sim'
import { PropKind, generateSector, groundFromHeights, waterLevelAt } from '@amon/shared/worldgen'
import type { PropArrays, World } from '@amon/shared/worldgen'
import { Grid } from './grid.ts'

/** Alrededor de cada jugador se tiene listo todo sector que toque este radio. */
const PRELOAD_RADIUS = 192
const SECTOR_RING = Math.ceil(PRELOAD_RADIUS / SECTOR_SIZE)
/** Cada cuántas vueltas se refrescan los sectores alrededor de cada jugador. */
export const TERRAIN_EVERY = 10
const SECTORS_PER_PLAYER = (2 * SECTOR_RING + 1) ** 2
const SIDE_STRIP = 2 * SECTOR_RING + 1
const MAX_SECTOR_MARGIN = 150

/**
 * Tope blando de sectores en memoria para `maxPlayers` en un mundo de `size` m.
 * Cada sector ocupa ~42 KB (~25 KB de objetos y colliders, ~17 KB de alturas);
 * en el peor caso (mundo 8192 con 250 jugadores) son ~12.400 sectores (~510 MB).
 */
export function sectorLimit(maxPlayers: number, size: number): number {
  const worldSectors = (size / SECTOR_SIZE) ** 2
  const players = Math.max(1, Math.floor(maxPlayers))
  const margin = Math.min(MAX_SECTOR_MARGIN, players * SIDE_STRIP)
  return Math.min(worldSectors, players * SECTORS_PER_PLAYER + margin)
}
/** Dentro de un sector los colliders se buscan por cuadros de 8 m. */
const BIN = 8
const BINS = SECTOR_SIZE / BIN

interface Sector {
  heights: Float32Array
  props: PropArrays
  bins: CylinderCollider[][]
  bushes: number[]
  usedAt: number
}

export interface PropRef {
  resourceId: number
  kind: PropKind
  x: number
  y: number
  z: number
  scale: number
}

export class Terrain implements CollisionWorld {
  readonly size: number
  /** Recursos agotados: no chocan ni frenan un tiro. */
  readonly depleted = new Set<number>()
  readonly world: World
  private readonly perSide: number
  /** Orden de uso: el primero es el que hace más que nadie toca. */
  private readonly sectors = new Map<number, Sector>()
  /** Las formas de cada pieza, por su `pos`. */
  private readonly built = new Grid<readonly PieceCollider[]>(16)
  private readonly wanted = new Map<number, number>()
  /** El collider más ancho cargado: cuánto hay que agrandar la búsqueda. */
  private maxReach = 0
  /** Último sector consultado: casi siempre es el mismo que el siguiente. */
  private lastIndex = -1
  private last: Sector | null = null
  private readonly maxSectors: number
  private roundCount = 0

  constructor(world: World, maxPlayers: number) {
    this.world = world
    this.size = world.params.size
    this.perSide = this.size / SECTOR_SIZE
    this.maxSectors = sectorLimit(maxPlayers, this.size)
  }

  private sectorIndex(x: number, z: number): number {
    const sx = Math.floor((x + this.size / 2) / SECTOR_SIZE)
    const sz = Math.floor((z + this.size / 2) / SECTOR_SIZE)
    // El borde exacto del mundo pertenece al último sector.
    const cx = sx === this.perSide ? sx - 1 : sx
    const cz = sz === this.perSide ? sz - 1 : sz
    return cx < 0 || cz < 0 || cx >= this.perSide || cz >= this.perSide ? -1 : cz * this.perSide + cx
  }

  private at(index: number): Sector | null {
    if (index === this.lastIndex) return this.last
    const sector = this.sectors.get(index) ?? null
    if (sector) {
      this.lastIndex = index
      this.last = sector
    }
    return sector
  }

  isLoaded(x: number, z: number): boolean {
    const index = this.sectorIndex(x, z)
    return index < 0 || this.sectors.has(index)
  }

  ground(x: number, z: number): number | null {
    const index = this.sectorIndex(x, z)
    if (index < 0) return null
    const sector = this.at(index)
    if (!sector) return null
    const lx = x + this.size / 2 - (index % this.perSide) * SECTOR_SIZE
    const lz = z + this.size / 2 - Math.floor(index / this.perSide) * SECTOR_SIZE
    return groundFromHeights(sector.heights, lx, lz)
  }

  water(x: number, z: number): number | null {
    return waterLevelAt(this.world, x, z)
  }

  forEachCollider(minX: number, minZ: number, maxX: number, maxZ: number, cb: (c: Collider) => void): void {
    this.built.forEachIn(minX - PIECE_REACH, minZ - PIECE_REACH, maxX + PIECE_REACH, maxZ + PIECE_REACH, (shapes) => {
      for (const shape of shapes) cb(shape)
    })
    const half = this.size / 2
    const reach = this.maxReach
    const bx0 = Math.max(0, Math.floor((minX - reach + half) / BIN))
    const bz0 = Math.max(0, Math.floor((minZ - reach + half) / BIN))
    const bx1 = Math.min(this.perSide * BINS - 1, Math.floor((maxX + reach + half) / BIN))
    const bz1 = Math.min(this.perSide * BINS - 1, Math.floor((maxZ + reach + half) / BIN))
    for (let bz = bz0; bz <= bz1; bz++) {
      const sz = Math.floor(bz / BINS)
      for (let bx = bx0; bx <= bx1; bx++) {
        const sx = Math.floor(bx / BINS)
        const sector = this.at(sz * this.perSide + sx)
        if (!sector) continue
        for (const c of sector.bins[(bz - sz * BINS) * BINS + bx - sx * BINS]) {
          if (this.depleted.size === 0 || !this.depleted.has(c.id)) cb(c)
        }
      }
    }
  }

  /** También cuando cambia de forma (una puerta que se abre). */
  addPiece(piece: BuildPiece): void {
    this.built.remove(piece.id)
    this.built.place(piece.id, pieceColliders(piece), piece.pos.x, piece.pos.z)
  }

  removePiece(id: number): void {
    this.built.remove(id)
  }

  /** Objeto natural por id, o `null` si no existe o su sector no está cargado. */
  prop(resourceId: number): PropRef | null {
    const sector = this.sectors.get(resourceId >>> 10)
    const index = resourceId & 1023
    if (!sector || index >= sector.props.count) return null
    return this.ref(sector, resourceId)
  }

  private ref({ props }: Sector, resourceId: number): PropRef {
    const i = resourceId & 1023
    return {
      resourceId, kind: props.kind[i] as PropKind, x: props.x[i], y: props.y[i], z: props.z[i], scale: props.scale[i],
    }
  }

  /** Arbustos a menos de `radius`: no chocan, así que ningún rayo los encuentra. */
  forEachBush(x: number, z: number, radius: number, cb: (bush: PropRef) => void): void {
    const seen: number[] = []
    for (const dx of [-radius, radius]) {
      for (const dz of [-radius, radius]) {
        const index = this.sectorIndex(x + dx, z + dz)
        const sector = index < 0 || seen.includes(index) ? undefined : this.sectors.get(index)
        seen.push(index)
        for (const i of sector?.bushes ?? []) {
          const id = index * 1024 + i
          if (this.depleted.has(id)) continue
          const bush = this.ref(sector!, id)
          if (Math.hypot(bush.x - x, bush.z - z) <= radius) cb(bush)
        }
      }
    }
  }

  /** Pide los alrededores de un jugador; lo más cercano sale primero. Devuelve si ya estaba todo. */
  want(x: number, z: number): boolean {
    const cx = Math.floor((x + this.size / 2) / SECTOR_SIZE)
    const cz = Math.floor((z + this.size / 2) / SECTOR_SIZE)
    let ready = true
    for (let sz = Math.max(0, cz - SECTOR_RING); sz <= Math.min(this.perSide - 1, cz + SECTOR_RING); sz++) {
      for (let sx = Math.max(0, cx - SECTOR_RING); sx <= Math.min(this.perSide - 1, cx + SECTOR_RING); sx++) {
        const index = sz * this.perSide + sx
        const sector = this.sectors.get(index)
        if (sector) {
          this.touch(index, sector)
          continue
        }
        const dx = (sx + 0.5) * SECTOR_SIZE - this.size / 2 - x
        const dz = (sz + 0.5) * SECTOR_SIZE - this.size / 2 - z
        this.request(index, dx * dx + dz * dz)
        ready = false
      }
    }
    return ready
  }

  /** Pide el sector de un punto antes que los alrededores de nadie (por ahí va a pasar un tiro). */
  wantPoint(x: number, z: number): void {
    const index = this.sectorIndex(x, z)
    if (index < 0) return
    const sector = this.sectors.get(index)
    if (sector) {
      this.touch(index, sector)
      return
    }
    this.request(index, 0)
  }

  private touch(index: number, sector: Sector): void {
    sector.usedAt = this.roundCount
    this.sectors.delete(index)
    this.sectors.set(index, sector)
  }

  private request(index: number, priority: number): void {
    const before = this.wanted.get(index)
    if (before === undefined || priority < before) this.wanted.set(index, priority)
  }

  get pending(): number {
    return this.wanted.size
  }

  get loaded(): number {
    return this.sectors.size
  }

  get round(): number {
    return this.roundCount
  }

  /** Genera lo pedido hasta gastar `budgetMs`: nunca arranca un sector que no entre en lo que queda. */
  pump(budgetMs: number): void {
    this.roundCount++
    this.evict()
    if (this.wanted.size === 0) return
    const start = performance.now()
    const queue = [...this.wanted].sort((a, b) => a[1] - b[1])
    let slowest = 0
    let before = start
    for (const [index] of queue) {
      this.wanted.delete(index)
      this.load(index)
      const now = performance.now()
      slowest = Math.max(slowest, now - before)
      before = now
      if (now - start + slowest > budgetMs) break
    }
  }

  private load(index: number): void {
    const { heights, props } = generateSector(this.world, index % this.perSide, Math.floor(index / this.perSide))
    const bins: CylinderCollider[][] = Array.from({ length: BINS * BINS }, () => [])
    const bushes: number[] = []
    const x0 = (index % this.perSide) * SECTOR_SIZE - this.size / 2
    const z0 = Math.floor(index / this.perSide) * SECTOR_SIZE - this.size / 2
    for (let i = 0; i < props.count; i++) {
      if (props.kind[i] === PropKind.Bush) bushes.push(i)
      const c = propColliderAt(props, i, index * 1024 + i)
      if (!c) continue
      this.maxReach = Math.max(this.maxReach, c.radius)
      const bx = Math.max(0, Math.min(BINS - 1, Math.floor((c.x - x0) / BIN)))
      const bz = Math.max(0, Math.min(BINS - 1, Math.floor((c.z - z0) / BIN)))
      bins[bz * BINS + bx].push(c)
    }
    this.sectors.set(index, { heights, props, bins, bushes, usedAt: this.roundCount })
    this.evict()
  }

  /** Descarta los más viejos que nadie pide hace más de dos ciclos, hasta volver al tope. */
  private evict(): void {
    if (this.sectors.size <= this.maxSectors) return
    const staleBefore = this.roundCount - 2 * TERRAIN_EVERY
    let dropped = false
    while (this.sectors.size > this.maxSectors) {
      const first = this.sectors.entries().next().value
      if (!first || first[1].usedAt >= staleBefore) break
      this.sectors.delete(first[0])
      dropped = true
    }
    if (dropped) {
      this.lastIndex = -1
      this.last = null
    }
  }
}
