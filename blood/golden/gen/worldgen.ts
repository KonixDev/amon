/**
 * Casos de `amon.worldgen`: los contesta `blood/mundo`, o sea el código de Blood compilado a WASM, y las pruebas los
 * comparan con el nativo. Un mundo se nombra con dos enteros: semilla y tamaño.
 */
import {
  PROP_KINDS, SITE_KINDS, biomeAt, createWorld, findSpawn, forestAt, generateSector, generateTile, groundFromHeights,
  hashSector, heightAt, reservedSitesOf, sitesOf, waterLevelAt,
} from '../../mundo/index.ts'
import type { ReservedSite, SectorData, World, WorldParams } from '../../mundo/index.ts'
import { Cases, Rand, bytes, f, list, n, option } from './formato.ts'

const WORLDS: readonly WorldParams[] = [
  { seed: 1, size: 4096 }, { seed: 0, size: 2048 }, { seed: 4294967295, size: 2048 },
  { seed: 20260805, size: 4096 }, { seed: 3735928559, size: 8192 },
]

type Data = Uint8Array | Float32Array | Uint32Array
/** Largo y FNV-1a de 32 bits de los bytes: alcanza para saber cuál es distinto. */
function digest(data: Data): string {
  let h = 0x811c9dc5
  for (const byte of new Uint8Array(data.buffer, data.byteOffset, data.byteLength)) h = Math.imul(h ^ byte, 0x01000193)
  return `${n(data.length)} ${n(h >>> 0)}`
}

/** Las alturas de `ground_from_heights`: van por número, las arma igual quien lee. */
function formula(k: number): Float32Array {
  const out = new Float32Array(65 * 65)
  for (let i = 0; i < out.length; i++) out[i] = ((i * (7919 + k * 2)) % 1009) / 37 - 9
  return out
}

/** Dónde empieza cada sitio: todos los monumentos y las cuevas, y los primeros parajes (hay de los nueve). */
const someSites = (sites: Float32Array): number[] => {
  const all = Array.from({ length: sites.length / 5 }, (_, i) => i * 5)
  return [...all.filter((o) => sites[o + 4]! < 9), ...all.filter((o) => sites[o + 4]! >= 9).slice(0, 12)].slice(0, 70)
}

/** Puntos donde cambia algo: bordes, ríos, caminos, sitios y costa. */
function pointsOf(world: World, rand: Rand): [number, number][] {
  const { params: { size }, globals: g } = world
  const half = size / 2
  const out: [number, number][] = [
    [0, 0], [-0, 0.5], [-half, -half], [half, half], [half, -half], [-half, half], [half + 10, 3], [-half - 500, -half - 500],
    [half - 16, 0.25], [half - 15.999, -half + 16], [half - 64, 64], [-half + 63.999, -64], [0.001, half - 0.001],
  ]
  for (let i = 0; i < 60; i++) out.push([rand.between(-half, half), rand.between(-half, half)])
  for (let i = 0; i < 25; i++) out.push([rand.int(-half, half), rand.int(-half, half)])
  // Cruzando el cauce, el talud y su borde.
  const across = (seg: Float32Array, times: number, offsets: (half: number) => number[]): void => {
    for (let i = 0; i < times && seg.length > 0; i++) {
      const o = rand.int(0, seg.length / 8 - 1) * 8
      const [ax, az, , width, bx, bz] = seg.subarray(o, o + 8) as unknown as [number, number, number, number, number, number]
      const t = rand.pick([0, 1, rand.next()])
      const length = Math.sqrt((bx - ax) ** 2 + (bz - az) ** 2)
      const off = rand.pick(offsets(width)) * rand.pick([1, -1])
      out.push([ax + (bx - ax) * t - ((bz - az) / length) * off, az + (bz - az) * t + ((bx - ax) / length) * off])
    }
  }
  across(g.rivers, 60, (w) => [0, w * 0.2, w * 0.5, w * 0.8, w - 0.01, w + 0.01, w + 2.9, w + 3.1, w + 10, w + 17.9, w + 18.1])
  across(g.roads, 45, (w) => [0, w - 0.1, w + 0.9, w + 1.1, w + 6, w + 12.9, w + 13.1])
  for (const o of someSites(g.sites)) {
    const [x, , z, r] = g.sites.subarray(o, o + 4) as unknown as [number, number, number, number]
    for (const d of [0, r - 1, r + 1.9, r + 2.1, ...(r < 20 ? [r * 1.25 + 8.9, r * 1.25 + 9.1] : [r * 1.5 + 23.9, r * 1.5 + 24.1])]) out.push(rand.chance(0.5) ? [x + d, z] : [x - d * 0.6, z + d * 0.8])
  }
  for (let o = 0; o < Math.min(g.spawns.length, 45); o += 3) out.push([g.spawns[o]! - rand.between(0, 40), g.spawns[o + 1]! + rand.between(-20, 20)])
  return out
}

/** Al azar, y además los que tienen río, camino, sitio, montaña y borde del mapa. */
function sectorsOf(world: World, rand: Rand): [number, number][] {
  const { params: { size }, globals: g } = world
  const per = size / 64
  const at = (v: number): number => Math.min(per - 1, Math.max(0, Math.floor((v + size / 2) / 64)))
  const out: [number, number][] = [[0, 0], [per - 1, per - 1], [per - 1, 0], [per / 2, per / 2]]
  for (const [seg, every, count] of [[g.rivers, 8, 5], [g.roads, 8, 5], [g.spawns, 3, 3]] as const) {
    for (let i = 0; i < count && seg.length > 0; i++) {
      const o = rand.int(0, seg.length / every - 1) * every
      out.push([at(seg[o]!), at(seg[o + 1]!)])
    }
  }
  for (const o of someSites(g.sites)) out.push([at(g.sites[o]!), at(g.sites[o + 2]!)])
  let top = 0
  for (let i = 0; i < g.height.length; i++) if (g.height[i]! > g.height[top]!) top = i
  out.push([at((top % g.n) * 16 - size / 2), at(Math.floor(top / g.n) * 16 - size / 2)])
  for (let i = 0; i < 10; i++) out.push([rand.int(0, per - 1), rand.int(0, per - 1)])
  return out
}

const writeSites = (sites: readonly ReservedSite[]): string =>
  list(sites, (site) => [n(SITE_KINDS.indexOf(site.kind)), f(site.x), f(site.y), f(site.z), f(site.radius)].join(' '))

const props = (p: SectorData['props']): Data[] => [p.kind, p.x, p.y, p.z, p.yaw, p.scale]

export function build(): Cases {
  const cases = new Cases('worldgen', [
    'Un mundo es: semilla tamaño. Donde la salida es un array largo va: cantidad y FNV-1a de sus bytes.',
    'ground_from_heights: el primer argumento k arma heights[i] = f32((i * (7919 + 2k) % 1009) / 37 - 9), 65 x 65.',
  ], 'blood/mundo (el código de Blood en WASM)')
  const rand = new Rand(20260805)

  for (const params of WORLDS) {
    const world = createWorld(params)
    const g = world.globals
    const w = `${n(params.seed)} ${n(params.size)}`
    cases.add('create_world', [w], [n(g.n), ...[
      g.height, g.coast, g.cliff, g.rough, g.perm, g.moisture, g.biome, g.lay, g.rivers, g.riverIndex.start,
      g.riverIndex.items, g.roads, g.roadIndex.start, g.roadIndex.items, g.sites, g.siteIndex.start, g.siteIndex.items, g.spawns,
    ].map(digest)])
    cases.add('sites_of', [w], [writeSites(sitesOf(world))])
    cases.add('reserved_sites_of', [w], [writeSites(reservedSitesOf(world))])

    let rivers = 0
    let sea = 0
    for (const [x, z] of pointsOf(world, rand)) {
      const h = heightAt(world, x, z)
      const level = waterLevelAt(world, x, z)
      if (level !== null) { if (level > 0) rivers++; else sea++ }
      cases.add('height_at', [w, f(x), f(z)], [f(h)])
      cases.add('biome_at', [w, f(x), f(z)], biomeAt(world, x, z).map(f))
      cases.add('water_level_at', [w, f(x), f(z)], [option(level, f)])
      cases.add('forest_at', [w, f(x), f(z), f(h)], [f(forestAt(world, x, z, h))])
    }
    if (rivers < 15 || sea < 15) throw new Error(`pocos puntos con agua: ${rivers} de río y ${sea} de mar`)
    for (let i = 0; i < 40; i++) {
      const [x, z] = [rand.between(-params.size / 2, params.size / 2), rand.between(-params.size / 2, params.size / 2)]
      for (const h of [rand.pick([-1, 2.5, 2.4999, 2.6, 9, 9.1]), rand.pick([20, 95, 95.1, 120, 150, 149.9, 400])]) {
        cases.add('forest_at', [w, f(x), f(z), f(h)], [f(forestAt(world, x, z, h))])
      }
    }

    const wrapped = [0, 1, 2, 3, 4, 5, 6, 7, 100, 2147483647, 2147483648, 4294967295]
    for (const i of [...wrapped, ...Array.from({ length: 25 }, () => rand.int(0, 4294967295))]) {
      const spawn = findSpawn(world, i)
      cases.add('find_spawn', [w, n(i)], [f(spawn.x), f(spawn.y), f(spawn.z), f(spawn.yaw)])
    }

    for (const [sx, sz] of sectorsOf(world, rand)) {
      const sector = generateSector(world, sx, sz)
      cases.add('generate_sector', [w, n(sx), n(sz)], [
        digest(sector.heights), digest(sector.materials), ...props(sector.props).map(digest), n(hashSector(sector)),
      ])
    }
    const half = params.size / 2
    const tiles: [number, number, number][] = [
      [-half, -half, params.size / 64], [-half, -half, 1], [half - 64, half - 64, 1], [0, 0, 2], [-256, 128, 4], [-256, 128, 4.5],
      [half - 256, -half, 8], [-512, -512, 16], [half - 32, -half - 32, 1], [17.5, -33.25, 0.5],
    ]
    for (const [x0, z0, step] of tiles) {
      const tile = generateTile(world, x0, z0, step)
      cases.add('generate_tile', [w, f(x0), f(z0), f(step)], [digest(tile.heights), digest(tile.materials)])
    }
  }

  for (let k = 0; k < 3; k++) {
    const heights = formula(k)
    const at = (lx: number, lz: number): void => cases.add('ground_from_heights', [n(k), f(lx), f(lz)], [f(groundFromHeights(heights, lx, lz))])
    const edges = [0, -0, -1, -1e9, 64, 63.999999, 65, 1e9, 1, 0.5, 63, 63.5]
    for (const lx of edges) for (const lz of edges) at(lx, lz)
    for (let i = 0; i < 90; i++) at(rand.between(0, 64), rand.between(0, 64))
    // Sobre la diagonal del cuadro y a un pelo de cada lado.
    for (let i = 0; i < 40; i++) {
      const fx = rand.int(0, 8) / 8
      at(rand.int(0, 63) + fx, rand.int(0, 63) + (1 - fx) + rand.pick([0, 1e-9, -1e-9]))
    }
  }

  for (let i = 0; i < 24; i++) {
    const count = i < 2 ? 0 : rand.int(1, 6)
    const floats = (length: number): Float32Array => Float32Array.from({ length }, () => rand.pick([0, -0, 1, rand.between(-500, 500), 3.4028234663852886e38, 1e-45]))
    const octets = (length: number): Uint8Array => Uint8Array.from({ length }, () => rand.int(0, 255))
    const sector: SectorData = {
      sx: rand.int(0, 127), sz: rand.int(0, 127), heights: floats(i === 0 ? 0 : rand.int(1, 9)), materials: octets(i === 0 ? 0 : rand.int(1, 20)),
      props: {
        kind: octets(count).map((v) => v % PROP_KINDS.length), x: floats(count), y: floats(count), z: floats(count),
        yaw: floats(count), scale: floats(count), count,
      },
    }
    const p = sector.props
    const floatList = (v: Float32Array): string => list(Array.from(v), f)
    cases.add('hash_sector', [
      n(sector.sx), n(sector.sz), floatList(sector.heights), bytes(sector.materials), bytes(p.kind),
      floatList(p.x), floatList(p.y), floatList(p.z), floatList(p.yaw), floatList(p.scale),
    ], [n(hashSector(sector))])
  }
  // Mirar un punto no puede depender del anterior: los mismos, salteados entre sectores.
  const world = createWorld(WORLDS[1]!)
  for (let i = 0; i < 20; i++) {
    const [x, z] = [rand.between(-900, 900), rand.between(-900, 900)]
    generateSector(world, rand.int(0, 31), rand.int(0, 31))
    cases.add('height_at', ['0 2048', f(x), f(z)], [f(heightAt(world, x, z))])
  }
  return cases
}
