import { expect, test } from 'bun:test'
import { createWorld, generateSector, generateTile, groundFromHeights } from '@amon/shared/worldgen'
import { SIDE, TILE_BYTES, TILE_INDICES, TILE_VERTICES, buildTile, tileIndices, tileViews } from '../src/workers/tile-mesh.ts'

const world = createWorld({ seed: 7, size: 2048 })
const indices = tileIndices()

test('a 1 m la baldosa es igual al sector', () => {
  const tile = generateTile(world, 0, 64, 1)
  const sector = generateSector(world, 16, 17)
  for (let z = 0; z < SIDE; z++) {
    for (let x = 0; x < SIDE; x++) expect(tile.heights[(z + 1) * (SIDE + 2) + x + 1]).toBe(sector.heights[z * SIDE + x]!)
  }
  expect(tile.materials).toEqual(sector.materials)
})

test('la malla de 1 m da la misma altura que groundFromHeights en cualquier punto', () => {
  const sector = generateSector(world, 16, 17)
  const buffer = new ArrayBuffer(TILE_BYTES)
  buildTile(generateTile(world, 0, 64, 1), 1, buffer)
  const { position } = tileViews(buffer)
  let worst = 0
  for (let t = 0; t < 64 * 64 * 2; t += 7) {
    const [a, b, c] = [indices[t * 3]!, indices[t * 3 + 1]!, indices[t * 3 + 2]!]
    const at = (k: number): number => position[a * 3 + k]! * 0.5 + position[b * 3 + k]! * 0.3 + position[c * 3 + k]! * 0.2
    worst = Math.max(worst, Math.abs(at(1) - groundFromHeights(sector.heights, at(0), at(2))))
  }
  expect(worst).toBeLessThan(1e-4)
})

test('las caras del suelo miran arriba y las polleras hacia afuera', () => {
  const buffer = new ArrayBuffer(TILE_BYTES)
  const flat = { heights: new Float32Array(67 * 67), materials: new Uint8Array(65 * 65 * 8) }
  buildTile(flat, 1, buffer)
  const { position: p } = tileViews(buffer)
  expect(indices.length).toBe(TILE_INDICES)
  for (let t = 0; t < TILE_INDICES / 3; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t * 3 + k]! * 3) as [number, number, number]
    expect(Math.max(a, b, c) / 3).toBeLessThan(TILE_VERTICES)
    const u = [0, 1, 2].map((k) => p[b + k]! - p[a + k]!) as [number, number, number]
    const v = [0, 1, 2].map((k) => p[c + k]! - p[a + k]!) as [number, number, number]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const
    if (t < 64 * 64 * 2) expect(n[1]).toBeGreaterThan(0)
    else {
      const out = [(p[a]! + p[b]! + p[c]!) / 3 - 32, (p[a + 2]! + p[b + 2]! + p[c + 2]!) / 3 - 32] as const
      expect(n[0] * out[0] + n[2] * out[1]).toBeGreaterThan(0)
    }
  }
})

test('baldosas vecinas de distinto nivel: la pollera tapa el escalón', () => {
  // Borde común entre una de 4 m y dos de 2 m: la diferencia nunca supera lo que baja la pollera fina.
  const coarse = generateTile(world, -256, 0, 4)
  let worst = 0
  for (const half of [0, 128]) {
    const fine = generateTile(world, 0, half, 2)
    for (let i = 0; i <= 64; i++) {
      const z = (half + i * 2) / 4
      const k = Math.min(Math.floor(z), 63)
      const edge = (row: number): number => coarse.heights[(row + 1) * 67 + 65]!
      const h = edge(k) + (edge(k + 1) - edge(k)) * (z - k)
      worst = Math.max(worst, Math.abs(h - fine.heights[(i + 1) * 67 + 1]!))
    }
  }
  expect(worst).toBeLessThan(0.6 + 2 * 1.6)
})
