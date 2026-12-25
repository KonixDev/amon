/// <reference lib="webworker" />
import {
  PropKind, createWorld, findSpawn, generateSector, generateTile, groundFromHeights, heightAt, worldFromGlobals,
} from '@amon/shared/worldgen'
import type { PropArrays, SectorData, World } from '@amon/shared/worldgen'
import { SECTOR_SIZE } from '@amon/shared/config'
import { GRASS_CELLS } from './messages.ts'
import type { GrassCell, WorldReply, WorldRequest } from './messages.ts'
import { SIDE, TILE_BYTES, buildTile } from './tile-mesh.ts'

let world: World | null = null
/** El pasto pide el sector que se acaba de generar: guardar pocos alcanza. */
const recent: SectorData[] = []

function sector(w: World, sx: number, sz: number): SectorData {
  const hit = recent.find((s) => s.sx === sx && s.sz === sz)
  if (hit) return hit
  const made = generateSector(w, sx, sz)
  recent.push(made)
  if (recent.length > 12) recent.shift()
  return made
}

const reply = (message: WorldReply, transfer: Transferable[]): void => { self.postMessage(message, { transfer }) }

self.onmessage = (event: MessageEvent<WorldRequest>) => {
  const m = event.data
  if (m.type === 'create') {
    const started = performance.now()
    world = createWorld(m.params)
    const spawns = Array.from({ length: 64 }, (_, k) => findSpawn(world!, k))
    reply({ type: 'created', globals: world.globals, spawns, ms: performance.now() - started }, [])
    return
  }
  if (m.type === 'globals') {
    world = worldFromGlobals(m.params, m.globals)
    return
  }
  try {
    if (!world) throw new Error('el Worker todavía no tiene mundo')
    work(world, m)
  } catch (error) {
    reply({ type: 'failed', id: m.id, reason: error instanceof Error ? error.message : String(error) }, [])
  }
}

function work(world: World, m: Exclude<WorldRequest, { type: 'create' | 'globals' }>): void {
  switch (m.type) {
    case 'tile': {
      const buffer = m.buffer ?? new ArrayBuffer(TILE_BYTES)
      const { min, max } = buildTile(generateTile(world, m.x, m.z, m.step), m.step, buffer)
      reply({ type: 'tile', id: m.id, buffer, min, max }, [buffer])
      return
    }
    case 'sector': {
      const s = sector(world, m.sx, m.sz)
      const matrices = propMatrices(world, s)
      reply({ type: 'sector', id: m.id, heights: s.heights, props: s.props, matrices }, [matrices.buffer])
      return
    }
    case 'grass': {
      const cells = scatterGrass(world, sector(world, m.sx, m.sz), m.perMetre)
      reply({ type: 'grass', id: m.id, cells }, cells.flatMap((c) => [c.place.buffer, c.tint.buffer]))
      return
    }
    case 'depth': {
      const side = world.params.size / m.step + 1
      const data = new Uint16Array(side * side)
      const half = world.params.size / 2
      for (let z = 0; z < side; z++) {
        for (let x = 0; x < side; x++) {
          data[z * side + x] = toHalf(Math.min(Math.max(heightAt(world, x * m.step - half, z * m.step - half), -40), 8))
        }
      }
      reply({ type: 'depth', id: m.id, side, data }, [data.buffer])
    }
  }
}

/**
 * Una matriz de 4 × 4 por objeto, lista para copiar a la GPU. Las piedras se acuestan sobre la ladera;
 * los árboles crecen derechos y se hunden lo justo para que no asome el lado de abajo.
 */
function propMatrices(w: World, sector: SectorData): Float32Array<ArrayBuffer> {
  const p: PropArrays = sector.props
  const out = new Float32Array(p.count * 16)
  const x0 = sector.sx * SECTOR_SIZE - w.params.size / 2
  const z0 = sector.sz * SECTOR_SIZE - w.params.size / 2
  const h = (x: number, z: number): number => groundFromHeights(sector.heights, x - x0, z - z0)
  for (let i = 0; i < p.count; i++) {
    const x = p.x[i]!
    const z = p.z[i]!
    const gx = (h(x + 0.7, z) - h(x - 0.7, z)) / 1.4
    const gz = (h(x, z + 0.7) - h(x, z - 0.7)) / 1.4
    const slope = Math.sqrt(gx * gx + gz * gz)
    const kind = p.kind[i]!
    if (kind >= PropKind.RockSmall && kind <= PropKind.SulfurNode) {
      const k = 1 / Math.sqrt(1 + slope * slope)
      const up = [-gx * k, k, -gz * k] as const
      const c0 = Math.cos(p.yaw[i]!)
      const s0 = Math.sin(p.yaw[i]!)
      // Eje x girado y llevado al plano de la ladera; el z sale del producto.
      const d = c0 * up[0] - s0 * up[2]
      let ax = [c0 - up[0] * d, -up[1] * d, -s0 - up[2] * d] as const
      const len = Math.hypot(ax[0], ax[1], ax[2])
      ax = [ax[0] / len, ax[1] / len, ax[2] / len]
      const az = [ax[1] * up[2] - ax[2] * up[1], ax[2] * up[0] - ax[0] * up[2], ax[0] * up[1] - ax[1] * up[0]] as const
      const m = p.scale[i]!
      const sink = m * (0.05 + Math.min(slope, 1.5) * 0.12)
      out.set([
        ax[0] * m, ax[1] * m, ax[2] * m, 0, up[0] * m, up[1] * m, up[2] * m, 0, az[0] * m, az[1] * m, az[2] * m, 0,
        x - up[0] * sink, p.y[i]! - up[1] * sink, z - up[2] * sink, 1,
      ], i * 16)
      continue
    }
    const s = p.scale[i]!
    const c = Math.cos(p.yaw[i]!) * s
    const n = Math.sin(p.yaw[i]!) * s
    out.set([c, 0, -n, 0, 0, s, 0, 0, n, 0, c, 0, x, p.y[i]! - Math.min(slope * 0.25, 0.3), z, 1], i * 16)
  }
  return out
}

/** Matas de pasto donde el suelo tiene pasto. Solo adorno: el azar no tiene que ser igual en todos los clientes. */
function scatterGrass(w: World, s: SectorData, perMetre: number): GrassCell[] {
  const out: GrassCell[] = []
  const side = SECTOR_SIZE / GRASS_CELLS
  const max = Math.floor(side * side * perMetre)
  const x0 = s.sx * SECTOR_SIZE - w.params.size / 2
  const z0 = s.sz * SECTOR_SIZE - w.params.size / 2
  let rng = (Math.imul(s.sx + 1, 73856093) ^ Math.imul(s.sz + 1, 19349663)) >>> 0
  const random = (): number => {
    rng ^= rng << 13
    rng ^= rng >>> 17
    rng ^= rng << 5
    return (rng >>> 0) / 4294967296
  }
  const second = SIDE * SIDE * 4
  for (let cz = 0; cz < GRASS_CELLS; cz++) {
    for (let cx = 0; cx < GRASS_CELLS; cx++) {
      const place = new Float32Array(max * 4)
      const tint = new Uint8Array(max * 4)
      let count = 0
      for (let i = 0; i < max; i++) {
        const lx = (cx + random()) * side
        const lz = (cz + random()) * side
        const v = Math.round(lz) * SIDE + Math.round(lx)
        const grass = s.materials[v * 4]!
        const dry = s.materials[v * 4 + 1]!
        const forest = s.materials[v * 4 + 3]!
        const bare = s.materials[v * 4 + 2]! + s.materials[second + v * 4]! + s.materials[second + v * 4 + 1]!
        const r = random()
        if ((grass + dry * 0.9 + forest * 0.22 - bare * 0.8) / 255 < 0.15 + r * 0.7) continue
        const y = groundFromHeights(s.heights, lx, lz)
        if (y < 1.2) continue
        place.set([x0 + lx, y - 0.03, z0 + lz, 0.55 + random() * 0.6 + (dry / 255) * 0.25], count * 4)
        tint.set([grass, dry, forest, Math.floor(random() * 256)], count * 4)
        count++
      }
      out.push({ place, tint, count })
    }
  }
  return out
}

const floatView = new Float32Array(1)
const bitsView = new Uint32Array(floatView.buffer)
function toHalf(value: number): number {
  floatView[0] = value
  const bits = bitsView[0]!
  const sign = (bits >>> 16) & 0x8000
  const exponent = ((bits >>> 23) & 0xff) - 112
  if (exponent <= 0) return sign
  return sign | (exponent << 10) | ((bits >>> 13) & 0x3ff)
}
