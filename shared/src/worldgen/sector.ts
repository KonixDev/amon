import { SECTOR_SIZE } from '../config.ts'
import { TAU, clamp, hash32, noise, smoothstep } from './noise.ts'
import { feature, forestDensity, sampleGrid, surfaceHeight } from './sample.ts'
import { PropKind } from './types.ts'
import type { PropArrays, SectorData, TileData, World, WorldGlobals } from './types.ts'

const SIDE = SECTOR_SIZE + 1
/** Con un metro de margen a cada lado, para que las pendientes coincidan entre vecinos. */
const PAD = SIDE + 2
const MAX_PROPS = 1024

export function generateSector(world: World, sx: number, sz: number): SectorData {
  const { size } = world.params
  const perSide = size / SECTOR_SIZE
  if (!(sx >= 0 && sz >= 0 && sx < perSide && sz < perSide) || Math.floor(sx) !== sx || Math.floor(sz) !== sz) {
    throw new RangeError('sector fuera del mundo')
  }
  const g = world.globals
  const x0 = sx * SECTOR_SIZE - size * 0.5
  const z0 = sz * SECTOR_SIZE - size * 0.5
  const pad = new Float32Array(PAD * PAD)
  const river = new Float32Array(PAD * PAD)
  const road = new Float32Array(PAD * PAD)
  const site = new Float32Array(PAD * PAD)
  for (let iz = 0; iz < PAD; iz++) {
    for (let ix = 0; ix < PAD; ix++) {
      const i = iz * PAD + ix
      pad[i] = surfaceHeight(g, x0 + ix - 1, z0 + iz - 1)
      river[i] = feature.riverCore
      road[i] = feature.roadEdge
      site[i] = feature.siteEdge
    }
  }
  const heights = new Float32Array(SIDE * SIDE)
  const materials = new Uint8Array(SIDE * SIDE * 8)
  const w = new Float64Array(8)
  for (let iz = 0; iz < SIDE; iz++) {
    for (let ix = 0; ix < SIDE; ix++) {
      const p = (iz + 1) * PAD + ix + 1
      const h = pad[p]
      heights[iz * SIDE + ix] = h
      const gx = (pad[p + 1] - pad[p - 1]) * 0.5
      const gz = (pad[p + PAD] - pad[p - PAD]) * 0.5
      paint(g, w, x0 + ix, z0 + iz, h, Math.sqrt(gx * gx + gz * gz), river[p], road[p], site[p])
      quantize(w, materials, iz * SIDE + ix)
    }
  }
  return { sx, sz, heights, materials, props: scatter(world, sx, sz, x0, z0, heights) }
}

/** Grilla de 65 × 65 a `step` metros, para el relieve con menos detalle. Con `step` 1 da lo mismo que el sector. */
export function generateTile(world: World, x0: number, z0: number, step: number): TileData {
  const g = world.globals
  const heights = new Float32Array(PAD * PAD)
  const materials = new Uint8Array(SIDE * SIDE * 8)
  const river = new Float32Array(PAD * PAD)
  const road = new Float32Array(PAD * PAD)
  const site = new Float32Array(PAD * PAD)
  for (let iz = 0; iz < PAD; iz++) {
    for (let ix = 0; ix < PAD; ix++) {
      const i = iz * PAD + ix
      heights[i] = surfaceHeight(g, x0 + (ix - 1) * step, z0 + (iz - 1) * step)
      river[i] = feature.riverCore
      road[i] = feature.roadEdge
      site[i] = feature.siteEdge
    }
  }
  const w = new Float64Array(8)
  // Con pasos largos la pendiente se aplana: se compensa para no perder la roca de lejos.
  const k = (0.5 / step) * (step > 4 ? 1.4 : 1)
  for (let iz = 0; iz < SIDE; iz++) {
    for (let ix = 0; ix < SIDE; ix++) {
      const p = (iz + 1) * PAD + ix + 1
      const gx = (heights[p + 1] - heights[p - 1]) * k
      const gz = (heights[p + PAD] - heights[p - PAD]) * k
      paint(g, w, x0 + ix * step, z0 + iz * step, heights[p], Math.sqrt(gx * gx + gz * gz), river[p], road[p], site[p])
      quantize(w, materials, iz * SIDE + ix)
    }
  }
  return { heights, materials }
}

/** Reparte el suelo entre los 8 materiales, de abajo hacia arriba. Índices según MATERIALS. */
function paint(
  g: WorldGlobals, w: Float64Array, x: number, z: number, h: number, slope: number,
  river: number, roadEdge: number, siteEdge: number,
): void {
  const n1 = noise(g.perm, x * 0.043, z * 0.043, 80)
  const n2 = noise(g.perm, x * 0.19, z * 0.19, 81)
  const mix = n1 * 0.6 + n2 * 0.4
  const cliff = sampleGrid(g.cliff, g.n, x, z)
  const moisture = sampleGrid(g.moisture, g.n, x, z)
  w.fill(0)
  w[0] = 1
  cover(w, 1, 1 - smoothstep(0.34, 0.56, moisture + mix * 0.12))
  cover(w, 1, smoothstep(85, 135, h + mix * 18) * 0.7)
  cover(w, 3, smoothstep(0.15, 0.55, forestDensity(g, x, z, h) + mix * 0.15) * 0.9)
  cover(w, 2, smoothstep(0.42, 0.62, slope + mix * 0.12) * 0.75)
  cover(w, 4, smoothstep(105, 165, h + mix * 25) * 0.55)
  cover(w, 7, smoothstep(158, 182, h + mix * 22) * (1 - smoothstep(0.8, 1.15, slope)))
  // Costa: arena en las playas, canto rodado al pie de los acantilados.
  const shore = 1 - smoothstep(2.2, 4.4, h + mix * 1.3)
  cover(w, 6, shore * (1 - cliff * 0.75))
  cover(w, 4, shore * smoothstep(0.35, 0.8, cliff))
  cover(w, 5, smoothstep(0.72, 1, slope + mix * 0.14))
  cover(w, 4, river)
  cover(w, 2, (1 - smoothstep(0.2, 2.6, roadEdge + mix * 0.8)) * 0.8)
  cover(w, 4, 1 - smoothstep(-0.8, 0.5, roadEdge + mix * 0.5))
  cover(w, 2, (1 - smoothstep(-6, 5, siteEdge + mix * 4)) * 0.6)
  cover(w, 4, (1 - smoothstep(-14, -3, siteEdge + mix * 6)) * 0.6)
}

function cover(w: Float64Array, material: number, alpha: number): void {
  if (alpha <= 0) return
  const a = alpha > 1 ? 1 : alpha
  for (let k = 0; k < 8; k++) w[k] *= 1 - a
  w[material] += a
}

/** Pasa a bytes que suman exactamente 255: lo que falta va al material dominante. */
function quantize(w: Float64Array, out: Uint8Array, vertex: number): void {
  const second = SIDE * SIDE * 4
  let left = 255
  let top = 0
  for (let k = 0; k < 8; k++) {
    if (w[k] > w[top]) top = k
    const v = Math.floor(w[k] * 255)
    left -= v
    out[(k < 4 ? k : second + k - 4) + vertex * 4] = v
  }
  out[(top < 4 ? top : second + top - 4) + vertex * 4] += left
}

/**
 * Altura del suelo dentro del sector, igual a la malla: cada cuadro de 1 m se parte
 * por la diagonal que va de (x+1, z) a (x, z+1).
 */
export function groundFromHeights(heights: Float32Array, lx: number, lz: number): number {
  const x = clamp(lx, 0, SECTOR_SIZE)
  const z = clamp(lz, 0, SECTOR_SIZE)
  const ix = Math.min(Math.floor(x), SECTOR_SIZE - 1)
  const iz = Math.min(Math.floor(z), SECTOR_SIZE - 1)
  const fx = x - ix
  const fz = z - iz
  const i = iz * SIDE + ix
  const h10 = heights[i + 1]
  const h01 = heights[i + SIDE]
  if (fx + fz <= 1) {
    const h00 = heights[i]
    return h00 + (h10 - h00) * fx + (h01 - h00) * fz
  }
  const h11 = heights[i + SIDE + 1]
  return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz)
}

function slopeAt(heights: Float32Array, lx: number, lz: number): number {
  const ix = clamp(Math.floor(lx + 0.5), 1, SECTOR_SIZE - 1)
  const iz = clamp(Math.floor(lz + 0.5), 1, SECTOR_SIZE - 1)
  const i = iz * SIDE + ix
  const gx = (heights[i + 1] - heights[i - 1]) * 0.5
  const gz = (heights[i + SIDE] - heights[i - SIDE]) * 0.5
  return Math.sqrt(gx * gx + gz * gz)
}

/** Objetos sobre grillas con corrimiento al azar: nunca se amontonan y no hay costura entre sectores. */
function scatter(
  world: World, sx: number, sz: number, x0: number, z0: number, heights: Float32Array,
): PropArrays {
  const g = world.globals
  const { seed } = world.params
  const kind = new Uint8Array(MAX_PROPS)
  const px = new Float32Array(MAX_PROPS)
  const py = new Float32Array(MAX_PROPS)
  const pz = new Float32Array(MAX_PROPS)
  const yaw = new Float32Array(MAX_PROPS)
  const scale = new Float32Array(MAX_PROPS)
  let count = 0
  /** Los primeros `solid` son nodos y rocas grandes: lo demás los esquiva. */
  let solid = 0

  const add = (k: number, lx: number, lz: number, r1: number, s: number): void => {
    if (count === MAX_PROPS) return
    kind[count] = k
    px[count] = x0 + lx
    py[count] = groundFromHeights(heights, lx, lz)
    pz[count] = z0 + lz
    yaw[count] = r1 * TAU
    scale[count] = s
    count++
  }
  const blocked = (lx: number, lz: number, gap: number): boolean => {
    for (let i = 0; i < solid; i++) {
      const dx = px[i] - x0 - lx
      const dz = pz[i] - z0 - lz
      if (dx * dx + dz * dz < gap * gap) return true
    }
    return false
  }
  /** Punto seco, fuera de caminos y sitios. Deja `feature` cargado. */
  const open = (lx: number, lz: number, margin: number): boolean => {
    surfaceHeight(g, x0 + lx, z0 + lz)
    return feature.riverCore <= 0 && feature.roadEdge > margin && feature.siteEdge > margin
  }
  const cells = (step: number, layer: number, spread: number,
    cb: (lx: number, lz: number, a: number, b: number, c: number) => void): void => {
    const per = SECTOR_SIZE / step
    const salt = hash32(seed, sz * 4096 + sx, layer)
    for (let i = 0; i < per * per; i++) {
      const h1 = hash32(salt, i, 1)
      const h2 = hash32(salt, i, 2)
      const jx = 0.5 + ((h1 & 0xffff) / 65535 - 0.5) * spread
      const jz = 0.5 + ((h1 >>> 16) / 65535 - 0.5) * spread
      cb(((i % per) + jx) * step, (Math.floor(i / per) + jz) * step,
        (h2 & 1023) / 1024, ((h2 >>> 10) & 1023) / 1024, (h2 >>> 20) / 4096)
    }
  }

  // Nodos de mineral: uno cada 32 × 32 m como mucho, a 12 m o más entre sí.
  cells(32, 101, 0.625, (lx, lz, a, b, c) => {
    const y = groundFromHeights(heights, lx, lz)
    const slope = slopeAt(heights, lx, lz)
    if (y < 3 || slope > 0.85) return
    const x = x0 + lx
    const z = z0 + lz
    const rocky = clamp(sampleGrid(g.rough, g.n, x, z) * 0.5 + slope * 0.7 + smoothstep(20, 90, y) * 0.35, 0, 1)
    if (a > 0.16 + rocky * 0.55 || !open(lx, lz, 3)) return
    const metal = 0.24 + rocky * 0.16
    const sulfur = 0.1 + smoothstep(25, 110, y) * 0.2
    add(b < sulfur ? PropKind.SulfurNode : b < sulfur + metal ? PropKind.MetalNode : PropKind.StoneNode,
      lx, lz, c, 0.85 + a * 0.4)
  })
  // Rocas: laderas fuertes, alta montaña y pie de los acantilados.
  cells(16, 102, 0.6, (lx, lz, a, b, c) => {
    const y = groundFromHeights(heights, lx, lz)
    if (y < -3) return
    const slope = slopeAt(heights, lx, lz)
    const cliff = sampleGrid(g.cliff, g.n, x0 + lx, z0 + lz)
    const coast = (1 - smoothstep(1, 5, y)) * (0.04 + cliff * 0.45)
    const p = coast + smoothstep(0.4, 0.9, slope) * 0.5 + smoothstep(90, 170, y) * 0.16 + 0.015
    if (a > p || !open(lx, lz, 5) || blocked(lx, lz, 7)) return
    add(b < 0.35 ? PropKind.RockLarge : PropKind.RockMedium, lx, lz, c, 0.7 + b * 0.75)
  })
  solid = count
  // Árboles y arbustos.
  cells(4, 103, 0.62, (lx, lz, a, b, c) => {
    const y = groundFromHeights(heights, lx, lz)
    if (y < 2.6) return
    const slope = slopeAt(heights, lx, lz)
    if (slope > 0.7) return
    const density = forestDensity(g, x0 + lx, z0 + lz, y)
    const tree = density * 0.62 * (1 - smoothstep(0.45, 0.7, slope))
    const bush = 0.012 + density * (1 - density) * 0.22
    if (a > tree + bush || !open(lx, lz, 2.2) || blocked(lx, lz, 3)) return
    if (a > tree) {
      if (y < 120) add(PropKind.Bush, lx, lz, c, 0.7 + b * 0.6)
      return
    }
    // El límite del bosque y los bordes ralos tienen más árboles secos.
    const dead = 0.03 + (1 - density) * 0.09 + smoothstep(80, 130, y) * 0.12
    const high = smoothstep(25, 95, y)
    const pick = (b - dead) / (1 - dead)
    add(b < dead ? PropKind.DeadTree
      : pick < 0.5 - high * 0.35 ? PropKind.PineA
        : pick < 0.8 - high * 0.3 ? PropKind.PineB : PropKind.PineC,
    lx, lz, c, (0.78 + b * 0.5) * (1 - high * 0.25))
  })
  // Piedra suelta de tamaño chico.
  cells(8, 104, 0.8, (lx, lz, a, b, c) => {
    const y = groundFromHeights(heights, lx, lz)
    if (y < -2) return
    const slope = slopeAt(heights, lx, lz)
    const p = 0.02 + (1 - smoothstep(0.5, 4, y)) * 0.1 + smoothstep(0.35, 0.8, slope) * 0.22 + smoothstep(90, 160, y) * 0.12
    if (a > p || !open(lx, lz, 1) || blocked(lx, lz, 3)) return
    add(PropKind.RockSmall, lx, lz, c, 0.6 + b * 0.8)
  })

  return {
    kind: kind.slice(0, count),
    x: px.slice(0, count),
    y: py.slice(0, count),
    z: pz.slice(0, count),
    yaw: yaw.slice(0, count),
    scale: scale.slice(0, count),
    count,
  }
}
