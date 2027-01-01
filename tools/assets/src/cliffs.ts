/**
 * Las formas de los acantilados: salen de GeoloJS (Max Liebscher, MIT), que las calcula con capas, juntas y aleros. Acá se baja su
 * código en un commit fijo, se corre y se guarda cada malla en `<nombre>.<parte>.ply`; medida, pintura y niveles, en
 * `blender/wild.py`. De GeoloJS se usa solo `src/`, que son cuentas: sus fotos y texturas de `public/` no se tocan.
 */
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { CACHE_DIR, REPO_DIR, ensureDir } from './paths.ts'
import { download } from './polyhaven.ts'

const COMMIT = '721c06d0eb9170218f06ad63edb15b833b31c187'
const TARBALL = `https://codeload.github.com/maxliebscher/GeoloJS/tar.gz/${COMMIT}`

interface Shape { positions: Float32Array; indices: Uint16Array | Uint32Array }
type Make = (options: Record<string, unknown>) => Shape
interface Geolo { outcrop: Make; cliffLine: Make; piece: Make; formation: Make }

/** Una pared de `width` metros hecha por estaciones: la línea del pie y la del borde. */
function bank(kind: string, seed: number, width: number, height: number): Record<string, unknown> {
  const steps = [0, 1, 2, 3]
  return {
    id: 'amon', kind, seed, lod: 'near', axis: [1, 0], waterLevel: null, depth: 3.4, erosion: 0.95,
    stations: steps.map((i) => ({ id: `s${i}`, toe: [i / 3 * width, 0, [0, 0.35, 0.1, -0.15][i]], crest: [i / 3 * width, height * [0.94, 1, 0.97, 0.9][i]!, -0.5] })),
  }
}

/** Partes de cada modelo. El frente es +Z, como en GeoloJS. */
const SHAPES: Readonly<Record<string, readonly ((g: Geolo) => Shape)[]>> = {
  cliff_blocks: [(g) => g.outcrop({ rock: 'granite', seed: 42, lod: 'near', form: 'wall', profile: 'game' })],
  cliff_beds: [(g) => g.cliffLine(bank('sandstone', 42, 7.5, 5))],
  cliff_slate: [(g) => g.cliffLine(bank('slate', 7, 7.5, 5))],
  cliff_alcove: [(g) => g.outcrop({ rock: 'gohrisch', seed: 42, lod: 'near', form: 'alcove', profile: 'game' })],
  cliff_pillar: [(g) => g.outcrop({ rock: 'sandstone', seed: 42, lod: 'near', form: 'pillar', profile: 'game' })],
  fallen_block: [(g) => g.piece({ id: 'a', kind: 'slab', rock: 'limestone', seed: 11, size: [1.7, 1.05, 1.25], segments: 32, age: 0.12, weathering: 0.25 })],
  rubble: [1, 2, 3, 4].map((seed) => (g: Geolo) => g.piece({ id: `r${seed}`, kind: 'talus', rock: 'limestone', seed, size: [0.9, 0.68, 0.75], segments: 24, age: 0.1, weathering: 0.2 })),
  sea_arch: [(g) => g.formation({ kind: 'arch', form: 'seaArch', seed: 42, lod: 'near' })],
}
export const CLIFFS = Object.keys(SHAPES)

/** PLY binario, con Z hacia arriba. */
function ply({ positions, indices }: Shape): Buffer {
  const [vertices, faces] = [positions.length / 3, indices.length / 3]
  const head = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${vertices}\nproperty float x\nproperty float y\nproperty float z\nelement face ${faces}\nproperty list uchar int vertex_indices\nend_header\n`)
  const body = Buffer.alloc(vertices * 12 + faces * 13)
  for (let i = 0; i < vertices; i++) {
    body.writeFloatLE(positions[i * 3]!, i * 12)
    body.writeFloatLE(-positions[i * 3 + 2]!, i * 12 + 4)
    body.writeFloatLE(positions[i * 3 + 1]!, i * 12 + 8)
  }
  for (let i = 0; i < faces; i++) {
    const at = vertices * 12 + i * 13
    body[at] = 3
    for (let k = 0; k < 3; k++) body.writeInt32LE(indices[i * 3 + k]!, at + 1 + k * 4)
  }
  return Buffer.concat([head, body])
}

async function source(): Promise<Geolo> {
  const home = join(CACHE_DIR, 'geolojs')
  const target = join(home, COMMIT)
  const file = await download(TARBALL, join(ensureDir(home), `${COMMIT}.tar.gz`))
  if (!existsSync(target)) {
    const fresh = ensureDir(`${target}.${process.pid}`)
    const made = Bun.spawnSync(['tar', '-xzf', file, '-C', fresh, '--strip-components=1', `GeoloJS-${COMMIT}/src`, `GeoloJS-${COMMIT}/package.json`])
    if (made.exitCode !== 0) throw new Error(`No se pudo abrir ${file}: ${made.stderr.toString()}`)
    // Otra corrida pudo terminar antes: lo suyo es lo mismo.
    if (existsSync(target)) rmSync(fresh, { recursive: true })
    else renameSync(fresh, target)
  }
  return (await import(join(target, 'src/index.js'))) as Geolo
}

/** Escribe en `dir` las partes de cada modelo pedido. */
export async function shapeCliffs(names: readonly string[], dir: string): Promise<void> {
  if (names.length === 0) return
  const geolo = await source()
  for (const name of names) SHAPES[name]?.forEach((make, part) => writeFileSync(join(dir, `${name}.${part}.ply`), ply(make(geolo))))
}

const BOXES_FILE = join(REPO_DIR, 'blood/sim/cliff_boxes.blood')
/** Lado de la grilla con la que se mira cada malla de frente, en metros; tope de cajas, y hasta dónde llega una persona. */
const CELL = 0.2
const MOST_BOXES = 16
const REACH = 2
/** x del centro, piso, z del centro, medio ancho, alto y medio fondo. */
export type CliffBox = readonly [number, number, number, number, number, number]
export interface CliffFit {
  boxes: CliffBox[]
  /** En lo que alcanza una persona: metros entre el frente que se ve y el que frena, parte de la roca sin choque y parte del choque sin roca. */
  gap: number
  bare: number
  ghost: number
}

/** Frente (-Z) y dorso de la malla en el medio de cada celda; NaN donde no hay roca. */
function depthOf(position: Float32Array, index: ArrayLike<number>, x0: number, columns: number, rows: number): { front: Float64Array; back: Float64Array } {
  const [front, back] = [new Float64Array(columns * rows).fill(NaN), new Float64Array(columns * rows).fill(NaN)]
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t]! * 3, index[t + 1]! * 3, index[t + 2]! * 3]
    const [ax, ay, bx, by, cx, cy] = [position[a]!, position[a + 1]!, position[b]!, position[b + 1]!, position[c]!, position[c + 1]!]
    const area = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(area) < 1e-9) continue
    const from = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / CELL - 0.5)), to = Math.min(columns - 1, Math.ceil((Math.max(ax, bx, cx) - x0) / CELL))
    const low = Math.max(0, Math.floor(Math.min(ay, by, cy) / CELL - 0.5)), high = Math.min(rows - 1, Math.ceil(Math.max(ay, by, cy) / CELL))
    for (let i = from; i <= to; i++) for (let k = low; k <= high; k++) {
      const [x, y] = [x0 + (i + 0.5) * CELL, (k + 0.5) * CELL]
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / area, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / area
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue
      const z = u * position[a + 2]! + v * position[b + 2]! + (1 - u - v) * position[c + 2]!, at = i * rows + k
      if (!(front[at]! <= z)) front[at] = z
      if (!(back[at]! >= z)) back[at] = z
    }
  }
  for (let at = 0; at < front.length; at++) if (!(back[at]! - front[at]! > 0.15)) front[at] = back[at] = NaN
  return { front, back }
}

/**
 * Las cajas que mejor siguen una malla: se la parte en franjas a lo ancho y cada franja en tramos a lo alto, eligiendo los cortes
 * que dejan menos error. Dejar roca sin caja cuesta el triple que frenar donde no hay. Cada caja tiene un precio, que sube de a
 * `step` desde `first` hasta que entran en `MOST_BOXES`: con pasos chicos se aprovechan todas.
 * `near`: cuánto más pesa lo que alcanza una persona.
 */
export function fitBoxes(position: Float32Array, index: ArrayLike<number>, { first = 2.5, step = 1.4, near = 3 }: { first?: number; step?: number; near?: number } = {}): CliffFit {
  let [x0, x1, top, bottom] = [Infinity, -Infinity, -Infinity, Infinity]
  for (let i = 0; i < position.length; i += 3) {
    x0 = Math.min(x0, position[i]!); x1 = Math.max(x1, position[i]!)
    bottom = Math.min(bottom, position[i + 1]!); top = Math.max(top, position[i + 1]!)
  }
  const columns = Math.ceil((x1 - x0) / CELL), rows = Math.ceil(top / CELL)
  const { front, back } = depthOf(position, index, x0, columns, rows)
  // Sumas acumuladas por rectángulo: peso, roca, frente, frente², dorso y dorso². Lo que alcanza una persona pesa más.
  const sums = Array.from({ length: 6 }, () => new Float64Array((columns + 1) * (rows + 1)))
  const at = (i: number, k: number): number => i * (rows + 1) + k
  for (let i = 0; i < columns; i++) for (let k = 0; k < rows; k++) {
    const w = (k + 0.5) * CELL < REACH ? near : 1, f = front[i * rows + k]!, b = back[i * rows + k]!, solid = f === f
    const one = [w, solid ? w : 0, solid ? w * f : 0, solid ? w * f * f : 0, solid ? w * b : 0, solid ? w * b * b : 0]
    sums.forEach((sum, n) => { sum[at(i + 1, k + 1)] = one[n]! + sum[at(i, k + 1)]! + sum[at(i + 1, k)]! - sum[at(i, k)]! })
  }
  const total = (n: number, i0: number, i1: number, k0: number, k1: number): number =>
    sums[n]![at(i1, k1)]! - sums[n]![at(i0, k1)]! - sums[n]![at(i1, k0)]! + sums[n]![at(i0, k0)]!
  const costOf = (i0: number, i1: number, k0: number, k1: number): number => {
    const solid = total(1, i0, i1, k0, k1)
    if (solid <= 0) return Infinity
    const spread = (n: number): number => Math.sqrt(Math.max(total(n + 1, i0, i1, k0, k1) / solid - (total(n, i0, i1, k0, k1) / solid) ** 2, 0))
    return solid * (spread(2) + 0.25 * spread(4)) + (total(0, i0, i1, k0, k1) - solid) * 0.8
  }
  type Run = readonly [i0: number, i1: number, k0: number, k1: number]
  const solve = (price: number): Run[] => {
    const best = new Float64Array(columns + 1).fill(Infinity), cut: number[] = [], picked: Run[][] = []
    best[0] = 0
    for (let i1 = 1; i1 <= columns; i1++) for (let i0 = 0; i0 < i1; i0++) {
      // A lo alto: cada fila queda en un tramo con caja o sin nada.
      const cost = new Float64Array(rows + 1).fill(Infinity), from: number[] = [], boxed: boolean[] = []
      cost[0] = 0
      for (let k1 = 1; k1 <= rows; k1++) for (let k0 = 0; k0 < k1; k0++) {
        const empty = total(1, i0, i1, k0, k1) * 2.5, full = costOf(i0, i1, k0, k1) + price
        const sum = cost[k0]! + Math.min(empty, full)
        if (sum < cost[k1]!) { cost[k1] = sum; from[k1] = k0; boxed[k1] = full < empty }
      }
      if (best[i0]! + cost[rows]! >= best[i1]!) continue
      best[i1] = best[i0]! + cost[rows]!
      cut[i1] = i0
      const runs: Run[] = []
      for (let k = rows; k > 0; k = from[k]!) if (boxed[k]) runs.push([i0, i1, from[k]!, k])
      picked[i1] = runs
    }
    const out: Run[] = []
    for (let i = columns; i > 0; i = cut[i]!) out.push(...picked[i]!)
    return out.reverse()
  }
  let runs = solve(first)
  for (let price = first * step; runs.length > MOST_BOXES; price *= step) runs = solve(price)
  const boxes = runs.map(([i0, i1, k0, k1]): CliffBox => {
    const solid = total(1, i0, i1, k0, k1), f = total(2, i0, i1, k0, k1) / solid, b = total(4, i0, i1, k0, k1) / solid
    const low = k0 === 0 ? bottom * 0.9 : k0 * CELL
    return [x0 + (i0 + i1) / 2 * CELL, low, (f + b) / 2, (i1 - i0) / 2 * CELL, Math.min(k1 * CELL, top) - low, (b - f) / 2]
  })
  let [gap, seen, bare, ghost, hit] = [0, 0, 0, 0, 0]
  for (let i = 0; i < columns; i++) for (let k = 0; k * CELL < REACH && k < rows; k++) {
    const run = runs.findIndex(([i0, i1, k0, k1]) => i >= i0 && i < i1 && k >= k0 && k < k1), f = front[i * rows + k]!
    if (f === f) {
      seen++
      if (run < 0) bare++
      else gap += Math.abs(boxes[run]![2] - boxes[run]![5] - f)
    }
    if (run >= 0) { hit++; if (f !== f) ghost++ }
  }
  return { boxes, gap: gap / Math.max(seen - bare, 1), bare: bare / Math.max(seen, 1), ghost: ghost / Math.max(hit, 1) }
}

/** Las filas de `blood/sim/variant_cliffs.blood`: las cajas de cada pieza de `variantes.ts`. Falla si la roca se atraviesa o frena de más. */
export function cliffVariantsSource(all: readonly { kind: string; look: number; target: string; fit: CliffFit }[]): string {
  const start = (row: number): number => all.slice(0, row).reduce((sum, { fit }) => sum + fit.boxes.length, 0)
  const real = (v: number): string => (Math.round(v * 100) / 100 || 0).toFixed(2)
  for (const { target, fit } of all) if (!follows(fit)) throw new Error(`${target}: el choque no sigue a la roca (frente ${fit.gap.toFixed(2)}, sin choque ${fit.bare.toFixed(2)}, de más ${fit.ghost.toFixed(2)})`)
  return `/// Generado por \`tools/assets/src/cliffs.ts\` con las mallas de las variantes: no se toca a mano.
namespace amon.sim

/// Objeto, número de dibujo, y desde dónde hasta dónde van sus cajas.
priv const CLIFF_LOOK_SPANS: [[u64; 4]; ${all.length}] = [
${all.map(({ kind, look, fit }, i) => `    [amon.worldgen.PropKind.${kind}.to_u64(), ${look}, ${start(i)}, ${start(i) + fit.boxes.length}],`).join('\n')}
]
/// Como \`CLIFF_BOXES\`.
priv const CLIFF_LOOK_BOXES: [[f64; 6]; ${start(all.length)}] = [
${all.map(({ target, fit }) => `    // ${target}\n${fit.boxes.map((row) => `    [${row.map(real).join(', ')}],`).join('\n')}`).join('\n')}
]
`
}

/** Metros entre el frente que se ve y el que frena, parte de la roca sin choque y parte del choque sin roca que se admiten. */
export const follows = ({ gap, bare, ghost }: CliffFit): boolean => gap <= 0.25 && bare <= 0.08 && ghost <= 0.12

/** Mide las cajas de choque sobre el `LOD0` que dejó Blender y las escribe para el juego. Falla si la roca se atraviesa o frena de más. */
export async function writeCliffBoxes(dir: string): Promise<void> {
  if (!CLIFFS.every((name) => existsSync(join(dir, `${name}.glb`)))) return
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  const all: CliffBox[][] = []
  for (const name of CLIFFS) {
    const mesh = (await io.read(join(dir, `${name}.glb`))).getRoot().listNodes().find((node) => node.getName() === 'LOD0')?.getMesh()?.listPrimitives()[0]
    const [position, index] = [mesh?.getAttribute('POSITION')?.getArray(), mesh?.getIndices()?.getArray()]
    if (!(position instanceof Float32Array) || !index) throw new Error(`${name}: no encuentro LOD0`)
    const fit = fitBoxes(position, index)
    const percent = (v: number): string => `${(v * 100).toFixed(1)} %`
    console.log(`${name}: ${fit.boxes.length} cajas; frente a ${fit.gap.toFixed(2)} m, sin choque ${percent(fit.bare)}, choque de más ${percent(fit.ghost)}`)
    if (!follows(fit)) throw new Error(`${name}: el choque no sigue a la roca`)
    all.push(fit.boxes)
  }
  const real = (v: number): string => (Math.round(v * 100) / 100).toFixed(2)
  const spans = all.map((_, i) => `[${all.slice(0, i).flat().length}, ${all.slice(0, i + 1).flat().length}]`)
  writeFileSync(BOXES_FILE, `/// Generado por \`tools/assets/src/cliffs.ts\` con las mallas de los acantilados: no se toca a mano.
namespace amon.sim

/// Por caja, con \`scale\` 1 y en los ejes del modelo: x del centro, piso, z del centro, medio ancho, alto y medio fondo.
priv const CLIFF_BOXES: [[f64; 6]; ${all.flat().length}] = [
${CLIFFS.map((name, i) => `    // ${name}\n${all[i]!.map((row) => `    [${row.map(real).join(', ')}],`).join('\n')}`).join('\n')}
]
/// Dónde empiezan y terminan las de cada tipo, desde \`PropKind.CLIFF_BLOCKS\`.
priv const CLIFF_SPANS: [[u64; 2]; ${CLIFFS.length}] = [${spans.join(', ')}]
`)
}
