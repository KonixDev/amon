/**
 * Lo que el juego necesita saber de cada piedra de `variantes.ts` y se mide en su malla: con qué frena (cilindros apilados, como el
 * peñasco de siempre), la bola estirada con que se apoyan las marcas de golpe, y dónde entra entero el punto marcado. Sale a
 * `blood/sim/variant_rocks.blood` y, la bola, a `blood/nature/variant_balls.blood`.
 */
import { gltfIO } from './glb.ts'

/** x del centro, piso, z del centro, radio y alto, en metros y en los ejes del modelo. */
export type Round = readonly [x: number, floor: number, z: number, radius: number, height: number]
export interface Mesh { position: Float32Array; index: ArrayLike<number> }
export interface StoneFit {
  rounds: Round[]
  /** Volumen de roca sin choque y de choque sin roca, como parte de la roca. */
  bare: number
  ghost: number
  /** Medio y medio ancho de la bola, en x, y, z. */
  ball: readonly number[]
  /** Del punto marcado: altura más baja, más alta y medio ancho. `null`: no entra. */
  zone: readonly [low: number, high: number, half: number] | null
}

export async function nearMesh(file: string): Promise<Mesh> {
  const primitive = (await (await gltfIO()).read(file)).getRoot().listNodes().find((node) => node.getName() === 'LOD0')?.getMesh()?.listPrimitives()[0]
  const [position, index] = [primitive?.getAttribute('POSITION')?.getArray(), primitive?.getIndices()?.getArray()]
  if (!(position instanceof Float32Array) || !index) throw new Error(`${file}: no encuentro LOD0`)
  return { position, index }
}

/** Recorre los puntos de una grilla de paso `cell` que caen dentro de cada triángulo, con sus pesos. */
function raster(corners: ArrayLike<number>, x0: number, y0: number, cell: number, columns: number, rows: number, put: (at: number, triangle: number, u: number, v: number) => void): void {
  for (let t = 0; t < corners.length / 6; t++) {
    const [ax, ay, bx, by, cx, cy] = [corners[t * 6]!, corners[t * 6 + 1]!, corners[t * 6 + 2]!, corners[t * 6 + 3]!, corners[t * 6 + 4]!, corners[t * 6 + 5]!]
    const area = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(area) < 1e-10) continue
    const from = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - x0) / cell)), to = Math.min(columns - 1, Math.floor((Math.max(ax, bx, cx) - x0) / cell))
    const low = Math.max(0, Math.ceil((Math.min(ay, by, cy) - y0) / cell)), high = Math.min(rows - 1, Math.floor((Math.max(ay, by, cy) - y0) / cell))
    for (let i = from; i <= to; i++) for (let k = low; k <= high; k++) {
      const [x, y] = [x0 + i * cell, y0 + k * cell]
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / area, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / area
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) put(k * columns + i, t, u, v)
    }
  }
}

interface Disc { x: number; z: number; r: number }
interface Column { x: number; z: number; top: number }

/** Hasta qué alto llega la piedra en cada lugar, vista de arriba. */
function columnsOf({ position, index }: Mesh): { cell: number; list: Column[] } {
  let reach = 0
  for (let i = 0; i < position.length; i += 3) reach = Math.max(reach, Math.abs(position[i]!), Math.abs(position[i + 2]!))
  const cell = reach / 36, side = 75
  const top = new Float64Array(side * side)
  const flat = new Float64Array(index.length * 2)
  for (let i = 0; i < index.length; i++) { flat[i * 2] = position[index[i]! * 3]!; flat[i * 2 + 1] = position[index[i]! * 3 + 2]! }
  const y = (i: number): number => position[index[i]! * 3 + 1]!
  raster(flat, -37 * cell, -37 * cell, cell, side, side, (at, t, u, v) => { top[at] = Math.max(top[at]!, u * y(t * 3) + v * y(t * 3 + 1) + (1 - u - v) * y(t * 3 + 2)) })
  return { cell, list: [...top].flatMap((h, at) => (h > 0.02 ? [{ x: (at % side - 37) * cell, z: (Math.floor(at / side) - 37) * cell, top: h }] : [])) }
}

/** `count` discos que cubren esas celdas: cada uno, en el medio de las suyas y con su misma superficie. */
function discs(cells: readonly Column[], count: number, cell: number): Disc[] {
  // Arrancan repartidos a lo largo de la piedra.
  const [mx, mz] = [cells.reduce((s, c) => s + c.x, 0) / cells.length, cells.reduce((s, c) => s + c.z, 0) / cells.length]
  const [xx, xz, zz] = cells.reduce(([a, b, c], { x, z }) => [a + (x - mx) ** 2, b + (x - mx) * (z - mz), c + (z - mz) ** 2] as const, [0, 0, 0] as readonly [number, number, number])
  const turn = Math.atan2(2 * xz, xx - zz) / 2, spread = Math.sqrt((xx + zz) / cells.length)
  let out: Disc[] = Array.from({ length: count }, (_, i) => { const at = ((i + 0.5) / count - 0.5) * 2 * spread; return { x: mx + Math.cos(turn) * at, z: mz + Math.sin(turn) * at, r: 1 } })
  for (let round = 0; round < 12; round++) {
    const sums = out.map(() => [0, 0, 0])
    for (const { x, z } of cells) {
      let [best, near] = [0, Infinity]
      out.forEach((d, i) => { const far = (x - d.x) ** 2 + (z - d.z) ** 2; if (far < near) [best, near] = [i, far] })
      const sum = sums[best]!
      sum[0]! += x; sum[1]! += z; sum[2]!++
    }
    out = sums.filter(([, , n]) => n! > 0).map(([x, z, n]) => ({ x: x! / n!, z: z! / n!, r: Math.sqrt(n! * cell * cell / Math.PI) * (count > 1 ? 1.06 : 1) }))
  }
  return out
}

const covers = (list: readonly Disc[], { x, z }: Column): boolean => list.some((d) => (x - d.x) ** 2 + (z - d.z) ** 2 <= d.r * d.r)
/** Escalones en que se parte el alto para buscar los cortes, cilindros por escalón y lo que cuesta cada uno, en partes del volumen. */
const STEPS = 10
const MOST = 3
const PRICE = 0.022

/** Los cilindros apilados que mejor siguen a la piedra. Dejar roca sin choque cuesta más que frenar donde no hay. */
export function fitRounds(mesh: Mesh): { rounds: Round[]; bare: number; ghost: number } {
  const { cell, list } = columnsOf(mesh)
  const volume = list.reduce((sum, { top }) => sum + top, 0)
  const sorted = list.map(({ top }) => top).sort((a, b) => a - b)
  // Una punta fina no es donde se pisa.
  const high = sorted[Math.floor(sorted.length * 0.985)]!
  interface Layer { cost: number; discs: Disc[]; bare: number; ghost: number }
  const layer = (a: number, b: number): Layer => {
    const cells = list.filter(({ top }) => top > a + (b - a) * 0.45)
    let best: Layer = { cost: Infinity, discs: [], bare: 0, ghost: 0 }
    for (let count = 1; count <= MOST && cells.length > count; count++) {
      const made = discs(cells, count, cell)
      let [bare, area] = [0, 0]
      let inside = 0
      for (const column of list) {
        const rock = Math.min(Math.max(column.top - a, 0), b - a)
        if (covers(made, column)) { inside += rock; area++ } else bare += rock
      }
      // Lo que cubre fuera de la planta de la piedra, a mano: `list` solo trae donde hay roca.
      const reach = 48
      for (let i = -reach; i <= reach; i++) for (let k = -reach; k <= reach; k++) if (covers(made, { x: i * cell, z: k * cell, top: 0 })) area += 1
      area -= list.filter((column) => covers(made, column)).length
      const ghost = area * (b - a) - inside
      const cost = (bare * 1.5 + ghost) / volume + made.length * PRICE
      if (cost < best.cost) best = { cost, discs: made, bare: bare / volume, ghost: ghost / volume }
    }
    return best
  }
  const costs = new Array<number>(STEPS + 1).fill(Infinity), from = new Array<number>(STEPS + 1).fill(0), made: Layer[] = []
  costs[0] = 0
  for (let to = 1; to <= STEPS; to++) for (let at = 0; at < to; at++) {
    const one = layer(high * at / STEPS, high * to / STEPS)
    if (costs[at]! + one.cost < costs[to]!) { costs[to] = costs[at]! + one.cost; from[to] = at; made[to] = one }
  }
  const rounds: Round[] = []
  let [bare, ghost] = [0, 0]
  for (let to = STEPS; to > 0; to = from[to]!) {
    const [a, b, { discs: here, ...missed }] = [high * from[to]! / STEPS, high * to / STEPS, made[to]!]
    bare += missed.bare; ghost += missed.ghost
    rounds.unshift(...here.map(({ x, z, r }): Round => [x, a, z, r, b - a]))
  }
  return { rounds, bare, ghost }
}

/** La bola estirada que mejor calza con lo que se ve. */
export function fitBall({ position, index }: Mesh): number[] {
  const points: number[][] = []
  for (let t = 0; t < index.length; t += 3) {
    const p = [0, 1, 2].map((k) => (position[index[t]! * 3 + k]! + position[index[t + 1]! * 3 + k]! + position[index[t + 2]! * 3 + k]!) / 3)
    if (p[1]! > 0) points.push(p)
  }
  const edge = (k: number, pick: (...v: number[]) => number): number => points.reduce((best, p) => pick(best, p[k]!), points[0]![k]!)
  const [min, max] = [[0, 1, 2].map((k) => edge(k, Math.min)), [0, 1, 2].map((k) => edge(k, Math.max))]
  const ball = [(min[0]! + max[0]!) / 2, max[1]! * 0.3, (min[2]! + max[2]!) / 2, (max[0]! - min[0]!) / 2, max[1]! * 0.7, (max[2]! - min[2]!) / 2]
  // Que la bola sobresalga es peor que quedarse corta: la marca flotaría delante de la piedra.
  const miss = (b: readonly number[]): number => points.reduce((sum, p) => {
    const off = Math.hypot((p[0]! - b[0]!) / b[3]!, (p[1]! - b[1]!) / b[4]!, (p[2]! - b[2]!) / b[5]!) - 1
    return sum + off * off * (off < 0 ? 6 : 1)
  }, 0)
  let now = miss(ball)
  for (let step = max[1]! * 0.2; step > 0.004; step *= 0.6) for (let again = 0; again < 12; again++) {
    const before = now
    for (let k = 0; k < 6; k++) for (const way of [step, -step]) {
      const next = ball.with(k, ball[k]! + way)
      // Ni aplastada ni un huevo que sigue metros bajo tierra.
      if ((k > 2 && next[k]! < 0.1) || (k === 1 && next[1]! < -max[1]! * 0.4) || (k === 4 && next[4]! > max[1]! * 1.5)) continue
      const off = miss(next)
      if (off < now) { now = off; ball[k] = next[k]! }
    }
    if (now === before) break
  }
  return ball
}

/** El aro (`MARK_RING` de `struck.blood`, con un poco de aire), la altura de los ojos y lo que queda de una piedra por etapa (`WORN`). */
const RING = 0.115 * 1.2
const EYE = 1.65
const WORN = [[1, 1], [0.95, 0.92], [0.9, 0.83], [0.85, 0.73]] as const

/** Dónde puede ir el medio de la marca para que el aro entero caiga sobre la piedra, mirada desde cualquier lado. `scales`: la más chica y la más grande del mundo. */
export function fitZone({ position, index }: Mesh, rounds: readonly Round[], ball: readonly number[], scales: readonly number[]): StoneFit['zone'] {
  const [cell, columns, rows] = [0.05, 121, 151]
  const [x0, y0] = [-60 * cell, -2.5]
  const good = new Uint8Array(columns * rows).fill(1)
  const flat = new Float64Array(index.length * 2), deep = new Float64Array(index.length), tall = new Float64Array(index.length)
  for (const scale of scales) for (const [wide, high] of WORN) for (const gap of [0.4, 1.2]) for (let turn = 0; turn < 16; turn++) {
    const [sin, cos] = [Math.sin(turn / 16 * Math.PI * 2), Math.cos(turn / 16 * Math.PI * 2)]
    // En las medidas del modelo: desde +z, con la piedra girada.
    const far = (Math.max(...rounds.map(([x, , z, r]) => x * sin + z * cos + r)) * scale + gap) / (scale * wide), eye = EYE / (scale * high)
    for (let i = 0; i < index.length; i++) {
      const at = index[i]! * 3, [px, py, pz] = [position[at]!, position[at + 1]!, position[at + 2]!]
      const [x, z] = [px * cos - pz * sin, px * sin + pz * cos]
      const grow = far / Math.max(far - z, 0.05)
      flat[i * 2] = x * grow; flat[i * 2 + 1] = eye + (py - eye) * grow
      deep[i] = z; tall[i] = py
    }
    const near = new Float64Array(columns * rows).fill(-Infinity), over = new Uint8Array(columns * rows)
    raster(flat, x0, y0, cell, columns, rows, (at, t, u, v) => {
      const w = 1 - u - v, z = u * deep[t * 3]! + v * deep[t * 3 + 1]! + w * deep[t * 3 + 2]!
      if (z > near[at]!) { near[at] = z; over[at] = +(u * tall[t * 3]! + v * tall[t * 3 + 1]! + w * tall[t * 3 + 2]! > 0.02) }
    })
    for (let k = 0; k < rows; k++) for (let i = 0; i < columns; i++) {
      const at = k * columns + i
      if (!good[at]) continue
      if (!over[at]) { good[at] = 0; continue }
      // El aro se dibuja sobre la bola, que puede quedar más cerca del ojo que la piedra: ahí se lo ve más grande.
      const aim = [x0 + i * cell, y0 + k * cell - eye, -far], back = [aim[0]! * cos + aim[2]! * sin, aim[1]!, -aim[0]! * sin + aim[2]! * cos]
      const from = [(far * sin - ball[0]!) / ball[3]!, (eye - ball[1]!) / ball[4]!, (far * cos - ball[2]!) / ball[5]!], way = back.map((v, n) => v / ball[3 + n]!)
      const [a2, b2, c2] = [0, 1, 2].reduce(([a, b, c], n) => [a + way[n]! ** 2, b + from[n]! * way[n]!, c + from[n]! ** 2], [0, 0, -1]) as [number, number, number]
      const gap = b2 * b2 - a2 * c2, hit = (-b2 - Math.sqrt(Math.max(gap, 0))) / a2
      const grow = Math.max(far / Math.max(far - near[at]!, 0.1), hit > 0 ? 1 / Math.max(hit, 0.05) : 1), [rx, ry] = [RING / (scale * wide) * grow / cell, RING / (scale * high) * grow / cell]
      for (let a = 0; a < 12; a++) {
        const [xx, yy] = [Math.round(i + Math.cos(a / 6 * Math.PI) * rx), Math.round(k + Math.sin(a / 6 * Math.PI) * ry)]
        if (xx < 0 || yy < 0 || xx >= columns || yy >= rows || !over[yy * columns + xx]) { good[at] = 0; break }
      }
    }
  }
  // El rectángulo más grande, parejo a los dos lados del medio. La etapa siguiente lo corre hasta un 12 % hacia abajo y adentro.
  let best: StoneFit['zone'] = null
  let size = 0
  for (let half = 2; half < 60; half++) for (let low = 0; low < rows; low++) for (let high = low + 2; high < rows; high++) {
    let fits = true
    for (let i = 60 - half; i <= 60 + half && fits; i++) if (!good[high * columns + i]) fits = false
    if (low + 2 === high) for (let k = low; k < high && fits; k++) for (let i = 60 - half; i <= 60 + half && fits; i++) if (!good[k * columns + i]) fits = false
    if (!fits) break
    const area = Math.min(half, 24) * Math.min(high - low, 26)
    if (area > size) { size = area; best = [y0 + low * cell, y0 + high * cell, half * cell] }
  }
  return best
}

/** `scales`: entre qué escalas la pone el mundo. Vacío: sin la zona, que es lo que tarda. */
export function fitStone(mesh: Mesh, scales: readonly number[]): StoneFit {
  const { rounds, bare, ghost } = fitRounds(mesh)
  const ball = fitBall(mesh)
  return { rounds, bare, ghost, ball, zone: scales.length > 0 ? fitZone(mesh, rounds, ball, scales) : null }
}

const real = (v: number): string => (Math.round(v * 100) / 100 || 0).toFixed(2)
/** Las filas de `blood/sim/variant_rocks.blood`. `kind`: el `PropKind` en mayúsculas; `look`: el número de dibujo de la variante. */
export function stonesSource(all: readonly { kind: string; look: number; target: string; fit: StoneFit }[]): string {
  const start = (row: number): number => all.slice(0, row).reduce((sum, { fit }) => sum + fit.rounds.length, 0)
  const kind = (name: string): string => `amon.worldgen.PropKind.${name}.to_u64()`
  return `/// Generado por \`tools/assets/src/stones.ts\` con las mallas de las piedras: no se toca a mano.
namespace amon.sim

/// Objeto, número de dibujo, y desde dónde hasta dónde van sus cilindros.
priv const ROCK_SPANS: [[u64; 4]; ${all.length}] = [
${all.map(({ kind: name, look, fit }, i) => `    [${kind(name)}, ${look}, ${start(i)}, ${start(i) + fit.rounds.length}],`).join('\n')}
]
/// Por cilindro, con \`scale\` 1 y en los ejes del modelo: x del centro, piso, z del centro, radio y alto.
priv const ROCK_ROUNDS: [[f64; 5]; ${start(all.length)}] = [
${all.map(({ target, fit }) => `    // ${target}\n${fit.rounds.map((round) => `    [${round.map(real).join(', ')}],`).join('\n')}`).join('\n')}
]
/// En el orden de \`ROCK_SPANS\`. Dónde entra entero el punto marcado: altura más baja, más alta y medio ancho.
priv const ROCK_ZONES: [[f64; 3]; ${all.length}] = [
${all.map(({ target, fit }) => { if (!fit.zone) throw new Error(`${target}: no entra el punto marcado`); return `    [${fit.zone.map(real).join(', ')}],` }).join('\n')}
]
`
}

/** Las filas de `blood/nature/variant_balls.blood`. `place`: el lugar de la variante en `VARIANTS` (`blood/nature/trees.blood`). */
export function ballsSource(all: readonly { place: number; target: string; fit: StoneFit }[]): string {
  return `/// Generado por \`tools/assets/src/stones.ts\` con las mallas de las piedras: no se toca a mano.
namespace amon.nature

/// Lugar en \`VARIANTS\`, y la bola estirada que mejor le calza: medio (x, y, z) y medio ancho (x, y, z), con escala 1.
priv const VARIANT_BALLS: [[f64; 7]; ${all.length}] = [
${all.map(({ place, target, fit }) => `    // ${target}\n    [${[place, ...fit.ball].map(real).join(', ')}],`).join('\n')}
]
`
}
