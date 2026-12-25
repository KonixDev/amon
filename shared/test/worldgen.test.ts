import { describe, expect, test } from 'bun:test'
import { SECTOR_SIZE, WORLDGEN_VERSION } from '../src/config.ts'
import {
  PROP_KINDS, PropKind, SITE_KINDS, createWorld, findSpawn, generateSector, groundFromHeights,
  hashSector, heightAt, sitesOf, waterLevelAt, worldFromGlobals,
} from '../src/worldgen/index.ts'
import type { SectorData, World } from '../src/worldgen/index.ts'
import { HASH_WORLDS, sectorHashes } from './sector-hashes.ts'
import saved from './sector-hashes.json'

const SIDE = SECTOR_SIZE + 1
const SEEDS = [0, 1, 2, 7, 42, 1337, 99999, 20261225, 3735928559, 4294967295]
const worlds: World[] = SEEDS.map((seed) => createWorld({ seed, size: 4096 }))
const bits = (v: Float32Array): number[] => [...new Uint32Array(v.buffer, v.byteOffset, v.length)]

function* sample(world: World, count: number): Generator<SectorData> {
  const per = world.params.size / SECTOR_SIZE
  for (let i = 0; i < count; i++) yield generateSector(world, (i * 29 + 11) % per, (i * 47 + 23) % per)
}

describe('determinismo', () => {
  test.each(HASH_WORLDS.map((params, i) => ({ params, i })))('64 sectores iguales a lo guardado: %o', ({ params, i }) => {
    expect(saved.worldgenVersion).toBe(WORLDGEN_VERSION)
    expect(sectorHashes(params)).toEqual(saved.worlds[i]!.hashes)
  })

  test('worldFromGlobals sobre globals clonados da los mismos sectores', () => {
    const world = worlds[3]!
    const clone = worldFromGlobals(world.params, structuredClone(world.globals))
    for (const d of sample(world, 24)) expect(hashSector(generateSector(clone, d.sx, d.sz))).toBe(hashSector(d))
    expect(findSpawn(clone, 5)).toEqual(findSpawn(world, 5))
  })

  test('el orden en que se piden los sectores no importa', () => {
    const world = worlds[1]!
    const before = hashSector(generateSector(world, 30, 30))
    generateSector(world, 5, 9)
    expect(hashSector(generateSector(world, 30, 30))).toBe(before)
  })

  test('semillas distintas dan mundos distintos', () => {
    expect(new Set(worlds.map((w) => hashSector(generateSector(w, 32, 32)))).size).toBe(SEEDS.length)
  })

  test('rechaza parámetros inválidos', () => {
    expect(() => createWorld({ seed: -1, size: 4096 })).toThrow(RangeError)
    expect(() => createWorld({ seed: 1.5, size: 4096 })).toThrow(RangeError)
    expect(() => generateSector(worlds[0]!, 64, 0)).toThrow(RangeError)
    expect(() => generateSector(worlds[0]!, 0.5, 0)).toThrow(RangeError)
  })
})

describe('sectores', () => {
  test('los bordes vecinos coinciden bit a bit, alturas y materiales', () => {
    for (const world of worlds.slice(0, 4)) {
      for (let i = 0; i < 12; i++) {
        const sx = 8 + ((i * 7) % 46)
        const sz = 8 + ((i * 13) % 46)
        const a = generateSector(world, sx, sz)
        const right = generateSector(world, sx + 1, sz)
        const down = generateSector(world, sx, sz + 1)
        const edge = (d: SectorData, index: (k: number) => number): number[] => {
          const heights = new Float32Array(SIDE)
          const paint: number[] = []
          for (let k = 0; k < SIDE; k++) {
            const v = index(k)
            heights[k] = d.heights[v]!
            for (let c = 0; c < 4; c++) paint.push(d.materials[v * 4 + c]!, d.materials[(SIDE * SIDE + v) * 4 + c]!)
          }
          return [...bits(heights), ...paint]
        }
        expect(edge(a, (k) => k * SIDE + 64)).toEqual(edge(right, (k) => k * SIDE))
        expect(edge(a, (k) => 64 * SIDE + k)).toEqual(edge(down, (k) => k))
      }
    }
  })

  test('alturas finitas e iguales a heightAt; los pesos de material suman 255', () => {
    const world = worlds[2]!
    for (const d of sample(world, 30)) {
      for (let v = 0; v < SIDE * SIDE; v += 37) {
        const x = d.sx * 64 - 2048 + (v % SIDE)
        const z = d.sz * 64 - 2048 + Math.floor(v / SIDE)
        expect(d.heights[v]).toBe(Math.fround(heightAt(world, x, z)))
        let sum = 0
        for (let c = 0; c < 4; c++) sum += d.materials[v * 4 + c]! + d.materials[(SIDE * SIDE + v) * 4 + c]!
        expect(sum).toBe(255)
      }
    }
  })

  test('groundFromHeights pasa por los vértices y es plano en cada triángulo', () => {
    const { heights } = generateSector(worlds[3]!, 32, 32)
    expect(groundFromHeights(heights, 10, 20)).toBe(heights[20 * SIDE + 10]!)
    expect(groundFromHeights(heights, 64, 64)).toBe(heights[64 * SIDE + 64]!)
    // El centro cae sobre la diagonal (x+1, z)–(x, z+1).
    const mid = (heights[20 * SIDE + 11]! + heights[21 * SIDE + 10]!) / 2
    expect(groundFromHeights(heights, 10.5, 20.5)).toBeCloseTo(mid, 6)
    const third = (heights[20 * SIDE + 10]! + heights[20 * SIDE + 11]! + heights[21 * SIDE + 10]!) / 3
    expect(groundFromHeights(heights, 10 + 1 / 3, 20 + 1 / 3)).toBeCloseTo(third, 5)
  })

  test('objetos: apoyados, dentro del sector y sin árboles en agua, caminos, sitios ni pendientes', () => {
    const seen = new Set<number>()
    let trees = 0
    for (const world of worlds) {
      const sites = sitesOf(world)
      const { roads } = world.globals
      for (const d of sample(world, 60)) {
        const p = d.props
        expect(p.count).toBeLessThanOrEqual(1024)
        const nodes: number[] = []
        for (let i = 0; i < p.count; i++) {
          const kind = p.kind[i]!
          seen.add(kind)
          const x = p.x[i]!
          const y = p.y[i]!
          const z = p.z[i]!
          const lx = x - (d.sx * 64 - 2048)
          const lz = z - (d.sz * 64 - 2048)
          expect(lx >= 0 && lx <= 64 && lz >= 0 && lz <= 64).toBe(true)
          expect(Math.abs(groundFromHeights(d.heights, lx, lz) - y)).toBeLessThan(0.01)
          if (kind >= PropKind.StoneNode && kind <= PropKind.SulfurNode) nodes.push(i)
          if (kind > PropKind.DeadTree) continue
          trees++
          expect(waterLevelAt(world, x, z)).toBeNull()
          for (const s of sites) expect(Math.hypot(s.x - x, s.z - z)).toBeGreaterThan(s.radius)
          for (let o = 0; o < roads.length; o += 8) {
            const ax = roads[o]!
            const az = roads[o + 1]!
            if (Math.abs(ax - x) > 40 || Math.abs(az - z) > 40) continue
            const dx = roads[o + 4]! - ax
            const dz = roads[o + 5]! - az
            const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0), 1)
            expect(Math.hypot(x - ax - dx * t, z - az - dz * t)).toBeGreaterThan(roads[o + 3]!)
          }
          const slope = Math.hypot(heightAt(world, x + 1, z) - heightAt(world, x - 1, z), heightAt(world, x, z + 1) - heightAt(world, x, z - 1)) / 2
          expect(slope).toBeLessThan(1.2)
        }
        for (const a of nodes) for (const b of nodes) {
          if (a < b) expect(Math.hypot(p.x[a]! - p.x[b]!, p.z[a]! - p.z[b]!)).toBeGreaterThan(11.9)
        }
      }
    }
    expect(trees).toBeGreaterThan(5000)
    expect(seen.size).toBe(PROP_KINDS.length)
  })
})

describe('mapa', () => {
  test.each(worlds.map((world) => ({ seed: world.params.seed, world })))('semilla $seed: archipiélago válido', ({ world }) => {
    const n = 256
    const step = 4096 / n
    const height = new Float32Array(n * n)
    for (let i = 0; i < n * n; i++) {
      height[i] = heightAt(world, ((i % n) + 0.5) * step - 2048, (Math.floor(i / n) + 0.5) * step - 2048)
    }
    const land = height.filter((h) => h > 0).length / (n * n)
    expect(land).toBeGreaterThan(0.4)
    expect(land).toBeLessThan(0.6)
    // El borde del mapa siempre es mar.
    for (let k = -2048; k <= 2048; k += 16) {
      for (const h of [heightAt(world, k, -2048), heightAt(world, k, 2048), heightAt(world, -2048, k), heightAt(world, 2048, k)]) {
        expect(h).toBeLessThan(-1)
      }
    }
    // Una isla principal grande y alguna menor.
    const areas = islands(height, n).map((cells) => cells / (n * n))
    expect(areas[0]).toBeGreaterThan(0.2)
    expect(areas.filter((a) => a > 0.002).length).toBeGreaterThanOrEqual(2)
    let top = 0
    for (const h of height) if (h > top) top = h
    expect(top).toBeGreaterThan(80)
  })

  test('sitios: uno de cada tipo cada 4 km², planos y separados', () => {
    for (const world of [...worlds, createWorld({ seed: 5, size: 2048 }), createWorld({ seed: 5, size: 8192 })]) {
      const sites = sitesOf(world)
      const each = (world.params.size / 2048) ** 2
      for (const kind of SITE_KINDS) expect(sites.filter((s) => s.kind === kind).length).toBe(each)
      for (const s of sites) {
        expect(s.y).toBeGreaterThan(1)
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2
          const h = heightAt(world, s.x + Math.cos(a) * s.radius * 0.9, s.z + Math.sin(a) * s.radius * 0.9)
          expect(Math.abs(h - s.y)).toBeLessThan(0.6)
        }
        for (const o of sites) if (o !== s) expect(Math.hypot(o.x - s.x, o.z - s.z)).toBeGreaterThan(o.radius + s.radius)
      }
    }
  })

  test('ríos que siempre bajan y llegan al mar; caminos con pendiente moderada y el terreno a su altura', () => {
    for (const world of worlds) {
      const { rivers, roads } = world.globals
      expect(rivers.length).toBeGreaterThan(0)
      const starts = new Set<string>()
      for (let o = 0; o < rivers.length; o += 8) starts.add(`${rivers[o]},${rivers[o + 1]}`)
      for (let o = 0; o < rivers.length; o += 8) {
        expect(rivers[o + 6]!).toBeLessThanOrEqual(rivers[o + 2]!)
        // El final de cada tramo es el comienzo de otro o está en el mar.
        if (!starts.has(`${rivers[o + 4]},${rivers[o + 5]}`)) expect(rivers[o + 6]!).toBe(0)
      }
      expect(roads.length / 8).toBeGreaterThan(100)
      let steep = 0
      for (let o = 0; o < roads.length; o += 8) {
        const run = Math.hypot(roads[o + 4]! - roads[o]!, roads[o + 5]! - roads[o + 1]!)
        if (Math.abs(roads[o + 6]! - roads[o + 2]!) / run > 0.3) steep++
        const y = (roads[o + 2]! + roads[o + 6]!) / 2
        const h = heightAt(world, (roads[o]! + roads[o + 4]!) / 2, (roads[o + 1]! + roads[o + 5]!) / 2)
        expect(Math.abs(h - y)).toBeLessThan(3)
      }
      expect(steep / (roads.length / 8)).toBeLessThan(0.01)
    }
  })

  test('findSpawn: costa seca de la que se sale caminando', () => {
    for (const world of worlds) {
      const places = new Set<string>()
      for (let n = 0; n < 40; n++) {
        const s = findSpawn(world, n)
        expect(findSpawn(world, n)).toEqual(s)
        places.add(`${s.x},${s.z}`)
        expect(s.y).toBeGreaterThan(0.5)
        expect(s.y).toBeLessThan(6)
        expect(waterLevelAt(world, s.x, s.z)).toBeNull()
        // Adelante (-sin yaw, -cos yaw) hay 40 m de tierra caminable.
        let prev = s.y
        for (let d = 4; d <= 40; d += 4) {
          const h = heightAt(world, s.x - Math.sin(s.yaw) * d, s.z - Math.cos(s.yaw) * d)
          expect(h).toBeGreaterThan(0)
          expect(Math.abs(h - prev) / 4).toBeLessThan(1)
          prev = h
        }
      }
      expect(places.size).toBeGreaterThan(15)
    }
  })
})

/** Celdas de cada isla, de mayor a menor. */
function islands(height: Float32Array, n: number): number[] {
  const seen = new Uint8Array(n * n)
  const areas: number[] = []
  for (let s = 0; s < n * n; s++) {
    if (seen[s] || height[s]! <= 0) continue
    const stack = [s]
    seen[s] = 1
    let area = 0
    for (let i = stack.pop(); i !== undefined; i = stack.pop()) {
      area++
      const x = i % n
      for (const j of [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, i - n, i + n]) {
        if (j < 0 || j >= n * n || seen[j] || height[j]! <= 0) continue
        seen[j] = 1
        stack.push(j)
      }
    }
    areas.push(area)
  }
  return areas.sort((a, b) => b - a)
}
