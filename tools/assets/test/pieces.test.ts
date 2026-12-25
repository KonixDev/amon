import { describe, expect, test } from 'bun:test'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { gltfIO } from '../src/glb.ts'
import { MANIFEST_PATH, type Manifest, listAssets } from '../src/manifest.ts'
import { ASSETS_DIR } from '../src/paths.ts'
import { house } from '../src/pieces-house.ts'
import { MAX_PIECES_BYTES, PIECES, PIECE_MATERIALS, STRUCTURE, TIERS } from '../src/pieces.ts'

type Vec = [number, number, number]
type Triangle = [Vec, Vec, Vec]

const manifest = (await Bun.file(MANIFEST_PATH).json()) as Manifest
const io = await gltfIO()
const path = (name: string): string => join(ASSETS_DIR, 'models', 'build', `${name}.glb`)

async function read(name: string): Promise<{ lods: Triangle[][]; nodes: string[]; lock: number[] | undefined }> {
  const root = (await io.read(path(name))).getRoot()
  const lods = [0, 1, 2].map((level) => {
    const mesh = root.listMeshes().find((item) => item.getName() === `LOD${level}`)
    return (mesh?.listPrimitives() ?? []).flatMap((primitive) => {
      const position = primitive.getAttribute('POSITION'), index = primitive.getIndices()
      if (!position || !index) throw new Error(`${name} sin geometría`)
      const point = (i: number): Vec => position.getElement(index.getScalar(i), [0, 0, 0]) as Vec
      return Array.from({ length: index.getCount() / 3 }, (_, i): Triangle => [point(i * 3), point(i * 3 + 1), point(i * 3 + 2)])
    })
  })
  const nodes = root.listNodes()
  return { lods, nodes: nodes.map((node) => node.getName()), lock: nodes.find((node) => node.getName() === 'lock')?.getTranslation() }
}
const models = new Map(await Promise.all(PIECES.map(async (name) => [name, await read(name)] as const)))
const lod = (name: string, level = 0): Triangle[] => models.get(name)?.lods[level] ?? []

/** Caja de cada pieza en metros: mínimo y máximo de x, y, z. */
const S = 1.5, T = 1.5 * Math.sqrt(3)
const BOXES: Readonly<Record<string, [Vec, Vec]>> = {
  foundation: [[-S, -1.5, -S], [S, 0.3, S]],
  foundation_tri: [[-S, -1.5, 0], [S, 0.3, T]],
  wall: [[-S, 0, -0.1], [S, 3, 0.1]],
  half_wall: [[-S, 0, -0.1], [S, 1.5, 0.1]],
  door_frame: [[-S, 0, -0.1], [S, 3, 0.1]],
  window_frame: [[-S, 0, -0.1], [S, 3, 0.1]],
  floor: [[-S, -0.2, -S], [S, 0, S]],
  floor_tri: [[-S, -0.2, 0], [S, 0, T]],
  door: [[0, 0, -0.04], [1.1, 2.2, 0.04]],
}
const corner = (triangles: Triangle[], pick: (...values: number[]) => number): Vec =>
  [0, 1, 2].map((axis) => triangles.reduce((best, points) => pick(best, ...points.map((p) => p[axis] ?? 0)), pick === Math.min ? Infinity : -Infinity)) as Vec

describe('medidas', () => {
  for (const name of PIECES) {
    const piece = name.replace(/_[a-z]+$/, '')
    test(name, () => {
      for (const level of [0, 1, 2]) {
        const min = corner(lod(name, level), Math.min), max = corner(lod(name, level), Math.max)
        const box = BOXES[piece]
        if (box) for (const axis of [0, 1, 2]) {
          // Una rama o la punta de un triángulo pueden quedar cortas unos centímetros; la cara de pisar, no.
          const slack = piece.endsWith('tri') ? 0.07 : name.endsWith('twig') ? 0.05 : level === 2 ? 0.04 : 0.025
          expect(Math.abs((min[axis] ?? 9) - (box[0][axis] ?? 0))).toBeLessThan(slack)
          expect(Math.abs((max[axis] ?? 9) - (box[1][axis] ?? 0))).toBeLessThan(piece.startsWith('f') && axis === 1 ? 0.008 : slack)
        }
        if (piece === 'roof') {
          const high = lod(name, level).flat().filter((p) => Math.abs(p[2]) <= 1.51)
          for (const [, y, z] of high) expect(y).toBeLessThan((1.5 - z) / 2 + 0.012)
          expect(Math.abs((max[1] ?? 9) - 1.5)).toBeLessThan(0.045)
        }
        if (piece === 'stairs') {
          // Ninguna huella pasa de la caja de choque: 8 escalones de 0,375 de +z a -z. La baranda va contra los lados.
          for (const [x, y, z] of lod(name, level).flat()) {
            if (Math.abs(x) < 1.15) expect(y).toBeLessThan((Math.floor((1.5 - z + 0.03) / 0.375) + 1) * 0.375 + 0.01)
          }
          expect(min[0]).toBeGreaterThan(-1.501)
          expect(max[0]).toBeLessThan(1.501)
        }
      }
    })
  }

  test('los huecos de puerta y ventana quedan libres', () => {
    const inside = (name: string, w: number, low: number, high: number): boolean => [0, 1, 2].some((level) =>
      lod(name, level).some((t) => {
        const span = (axis: 0 | 1): [number, number] => [Math.min(...t.map((p) => p[axis])), Math.max(...t.map((p) => p[axis]))]
        const [x0, x1] = span(0), [y0, y1] = span(1)
        return x1 > -w && x0 < w && y1 > low && y0 < high
      }))
    for (const tier of TIERS) {
      expect([tier, inside(`door_frame_${tier}`, 0.53, 0.02, 2.18)]).toEqual([tier, false])
      expect([tier, inside(`window_frame_${tier}`, 0.58, 1.12, 2.18)]).toEqual([tier, false])
    }
  })

  test('la puerta trae el punto de la cerradura del lado del tirador', () => {
    for (const name of ['door_wood', 'door_metal']) {
      const [x, y, z] = models.get(name)?.lock ?? []
      expect(x).toBeCloseTo(0.985, 3)
      expect(y).toBeCloseTo(1.02, 3)
      expect(z).toBeCloseTo(-0.036, 3)
    }
  })
})

describe('peso y texturas', () => {
  test('las 42 piezas con sus texturas entran en el tope', () => {
    expect(PIECES).toHaveLength(TIERS.length * STRUCTURE.length + 2)
    const files = listAssets().filter((file) => file.startsWith('models/build/'))
    expect(files).toHaveLength(PIECES.length + PIECE_MATERIALS.length * 3)
    expect(files.reduce((sum, file) => sum + statSync(join(ASSETS_DIR, file)).size, 0)).toBeLessThanOrEqual(MAX_PIECES_BYTES)
  })

  test('ningún .glb lleva texturas adentro y las que nombra existen', async () => {
    const files = listAssets()
    for (const name of PIECES) {
      const file = Buffer.from(await Bun.file(path(name)).arrayBuffer())
      const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as {
        images: Array<{ uri?: string }>; nodes: Array<{ name: string; scale?: number[] }>
      }
      expect(json.images.length).toBe((manifest.models[`models/build/${name}.glb`]?.materials.length ?? 0) * 3)
      for (const { uri } of json.images) expect(files).toContain(`models/build/${uri}`)
      for (const node of json.nodes) if (/^LOD[12]/.test(node.name)) expect(node.scale).toEqual([0, 0, 0])
    }
  })
})

/** Área que comparten dos triángulos del mismo plano, proyectados en `u` y `v`. */
function overlap(a: Triangle, b: Triangle, u: number, v: number): number {
  const flat = (t: Triangle): Array<[number, number]> => {
    const points = t.map((p): [number, number] => [p[u] ?? 0, p[v] ?? 0])
    const [p, q, r] = points as [[number, number], [number, number], [number, number]]
    return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) < 0 ? points.reverse() : points
  }
  let polygon = flat(a)
  const clip = flat(b)
  for (let i = 0; i < 3 && polygon.length > 0; i++) {
    const p = clip[i] ?? [0, 0], q = clip[(i + 1) % 3] ?? [0, 0]
    const side = (c: [number, number]): number => (q[0] - p[0]) * (c[1] - p[1]) - (q[1] - p[1]) * (c[0] - p[0])
    const next: Array<[number, number]> = []
    polygon.forEach((from, k) => {
      const to = polygon[(k + 1) % polygon.length] ?? from, d0 = side(from), d1 = side(to)
      if (d0 >= 0) next.push(from)
      if (d0 * d1 < 0) next.push([from[0] + (to[0] - from[0]) * d0 / (d0 - d1), from[1] + (to[1] - from[1]) * d0 / (d0 - d1)])
    })
    polygon = next
  }
  return Math.abs(polygon.reduce((sum, p, i) => { const q = polygon[(i + 1) % polygon.length] ?? p; return sum + p[0] * q[1] - q[0] * p[1] }, 0)) / 2
}

describe('empalmes', () => {
  // Dos caras que miran al mismo lado, en el mismo plano y encimadas, titilan.
  for (const tier of TIERS) test(`la casita de ${tier} no tiene caras encimadas entre piezas`, () => {
    interface Face { piece: number; points: Triangle; at: number }
    const planes = new Map<string, Face[]>()
    const parts = house(tier, 0)
    parts.forEach(([name, x, y, z, turn = 0], piece) => {
      const c = Math.cos(turn), s = Math.sin(turn)
      for (const triangle of lod(name)) {
        const points = triangle.map(([a, b, d]): Vec => [x + a * c + d * s, y + b, z - a * s + d * c]) as Triangle
        const [p, q, r] = points
        const e = [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as const, f = [r[0] - p[0], r[1] - p[1], r[2] - p[2]] as const
        const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]] as const
        const length = Math.hypot(...n)
        const axis = n.findIndex((value) => Math.abs(value) > 0.9998 * length)
        if (length < 1e-5 || axis < 0) continue
        const key = `${axis}${(n[axis] ?? 0) > 0 ? '+' : '-'}`
        const faces = planes.get(key) ?? []
        planes.set(key, faces)
        faces.push({ piece, points, at: ((p[axis] ?? 0) + (q[axis] ?? 0) + (r[axis] ?? 0)) / 3 })
      }
    })
    const found: string[] = []
    for (const [key, faces] of planes) {
      const axis = Number(key[0]), u = (axis + 1) % 3, v = (axis + 2) % 3
      faces.sort((a, b) => a.at - b.at)
      faces.forEach((a, i) => {
        for (let k = i + 1; k < faces.length; k++) {
          const b = faces[k]
          if (!b || b.at - a.at > 0.0004) break
          if (a.piece === b.piece) continue
          const shared = overlap(a.points, b.points, u, v)
          // En una T se tocan dos extremos iguales y el cruce de travesaños comparte menos de 20 cm²: no se nota.
          // La cara de abajo de una pared queda siempre tapada por lo que la sostiene.
          const walls = [a.piece, b.piece].every((i) => /^(half_)?wall|frame/.test(parts[i]?.[0] ?? ''))
          if (walls && key === '1-') continue
          if (shared > (walls && axis === 1 ? 0.002 : 0.0004)) found.push(`${parts[a.piece]?.join(' ')} | ${parts[b.piece]?.join(' ')} | ${key} ${a.at.toFixed(4)} ${shared.toFixed(4)}`)
        }
      })
    }
    expect([...new Set(found)].slice(0, 12)).toEqual([])
  })
})
