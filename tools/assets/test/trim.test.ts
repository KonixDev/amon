import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import sharp from 'sharp'
import { gltfIO } from '../src/glb.ts'
import { ASSETS_DIR } from '../src/paths.ts'
import { GRID, area, coverage, hull, pieces } from '../src/trim.ts'

type Vec = readonly number[]
const sub = (a: Vec, b: Vec): number[] => a.map((v, k) => v - b[k]!)
/** Pesos de `q` en el triángulo de la lámina `a`, `b`, `c`. */
const weights = (q: Vec, a: Vec, b: Vec, c: Vec): number[] => {
  const [e, f, g] = [sub(b, a), sub(c, a), sub(q, a)] as [number[], number[], number[]]
  const all = e[0]! * f[1]! - e[1]! * f[0]!
  const v = (g[0]! * f[1]! - g[1]! * f[0]!) / all
  const w = (e[0]! * g[1]! - e[1]! * g[0]!) / all
  return [1 - v - w, v, w]
}

describe('la silueta de las hojas para las sombras', () => {
  test('la envolvente es convexa y gira para el lado positivo', () => {
    const shape = hull([[0, 0], [4, 0], [2, 1], [4, 4], [0, 4], [2, 2]])
    expect(shape).toHaveLength(4)
    expect(area(shape)).toBe(16)
  })

  test('anota lo que se ve en cada mapa chico, y nada más', () => {
    const alpha = new Uint8Array(GRID * GRID)
    for (let y = 100; y < 110; y++) alpha.fill(255, y * GRID + 200, y * GRID + 210)
    const sharpOnly = coverage(alpha, GRID, [0, 0], 0)
    expect(sharpOnly[105 * GRID + 205]).toBe(1)
    expect(sharpOnly[105 * GRID + 214]).toBe(0)
    const count = (grid: Uint8Array): number => grid.reduce((sum, v) => sum + v, 0)
    expect(count(coverage(alpha, GRID, [0, 3], 0))).toBeGreaterThan(count(sharpOnly))
    expect(count(coverage(new Uint8Array(GRID * GRID), GRID, [0, 6], 0.14))).toBe(0)
  })

  test('partir una cara no deja afuera nada de lo pintado', () => {
    // Un ramillete: tiras cruzadas, con aire en el medio.
    const grid = new Uint8Array(GRID * GRID)
    for (let i = 0; i < 90; i++) for (const [x, y] of [[100 + i, 100 + i], [190 - i, 105 + (i >> 1)], [140 + (i >> 2), 90 + i]] as const) grid.fill(1, y * GRID + x, y * GRID + x + 3)
    let random = 1
    const next = (): number => (random = random * 16807 % 2147483647) / 2147483647
    for (let n = 0; n < 12; n++) {
      const [x, y, w, h] = [80 + next() * 60, 80 + next() * 60, 30 + next() * 90, 30 + next() * 90]
      const face = n % 2 ? [[x, y], [x + w, y], [x, y + h]] as const : [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as const
      const holds = (shape: readonly (readonly [number, number])[], u: number, v: number, room: number): boolean => shape.every((a, i) => {
        const b = shape[(i + 1) % shape.length]!
        return ((b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]) > -room
      })
      for (const each of [25, 90]) {
        const cut = pieces(grid, face, each)
        for (let v = 80; v < 200; v++) for (let u = 80; u < 200; u++) {
          if (grid[v * GRID + u] && holds(face, u + 0.5, v + 0.5, 0) && !cut.some((one) => holds(one, u + 0.5, v + 0.5, 1e-3))) throw new Error(`falta ${u}, ${v} en la figura ${n}`)
        }
      }
    }
  })

  // Cada punto pintado de `LOD1` tiene que estar también en `SHADE1`, en el mismo lugar del aire.
  for (const name of ['pine_a', 'pine_b', 'pine_c', 'birch', 'broadleaf', 'acacia', 'bush', 'dry_shrub']) {
    test(`${name}: no se pierde ninguna hoja y se va el aire`, async () => {
      const doc = await (await gltfIO()).read(join(ASSETS_DIR, 'models/trees', `${name}.glb`))
      const load = (mesh: string): { uv: Vec[]; at: Vec[]; index: ArrayLike<number>; picture: Uint8Array } => {
        const part = doc.getRoot().listMeshes().find((m) => m.getName() === mesh)!.listPrimitives().find((p) => p.getMaterial()?.getAlphaMode() === 'MASK')!
        const all = (key: string): Vec[] => Array.from({ length: part.getAttribute(key)!.getCount() }, (_, i) => part.getAttribute(key)!.getElement(i, [] as number[]))
        return { uv: all('TEXCOORD_0'), at: all('POSITION'), index: part.getIndices()!.getArray()!, picture: part.getMaterial()!.getBaseColorTexture()!.getImage()! }
      }
      const [whole, shade] = [load('LOD1'), load('SHADE1')]
      const { data, info } = await sharp(Buffer.from(whole.picture)).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true })
      const metres = ({ at, index }: typeof whole): number => {
        let sum = 0
        for (let t = 0; t < index.length; t += 3) {
          const [e, f] = [sub(at[index[t + 1]!]!, at[index[t]!]!), sub(at[index[t + 2]!]!, at[index[t]!]!)] as [number[], number[]]
          sum += Math.hypot(e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!) / 2
        }
        return sum
      }
      expect(metres(shade)).toBeLessThan(metres(whole) * 0.8)
      let [seen, lost] = [0, 0]
      const count = whole.index.length / 3
      for (let n = 0; n < 900; n++) {
        const t = (n * 7919) % count * 3
        const q = Math.sqrt((n * 0.7548777) % 1)
        const r = (n * 0.5698403) % 1
        const w = [1 - q, q * (1 - r), q * r]
        const mix = (list: readonly Vec[]): number[] => list[0]!.map((_, k) => w.reduce((sum, v, i) => sum + v * list[whole.index[t + i]!]![k]!, 0))
        const [uv, at] = [mix(whole.uv), mix(whole.at)]
        const [x, y] = [Math.floor(uv[0]! * info.width), Math.floor(uv[1]! * info.height)]
        // El corte de las sombras, con el alfa que les queda.
        if (data[Math.min(info.height - 1, y) * info.width + Math.min(info.width - 1, x)]! / 255 * 0.9 < 0.32) continue
        seen++
        let near = Infinity
        for (let s = 0; s < shade.index.length && near > 0.035; s += 3) {
          const [a, b, c] = [shade.index[s]!, shade.index[s + 1]!, shade.index[s + 2]!]
          const v = weights(uv, shade.uv[a]!, shade.uv[b]!, shade.uv[c]!)
          if (!(Math.min(...v) > -0.002)) continue
          const p = at.map((_, k) => v[0]! * shade.at[a]![k]! + v[1]! * shade.at[b]![k]! + v[2]! * shade.at[c]![k]!)
          near = Math.min(near, Math.hypot(...sub(p, at)))
        }
        if (near > 0.035) lost++
      }
      expect(seen).toBeGreaterThan(80)
      expect(lost).toBe(0)
    })
  }
})
