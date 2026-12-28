import { join } from 'node:path'
import type { Document, Primitive } from '@gltf-transform/core'
import { weldPrimitive } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'
import { gltfIO } from './glb.ts'
import { ASSETS_DIR } from './paths.ts'

/**
 * La silueta de las hojas para los mapas de sombra. Una tarjeta de hojas está vacía entre un 64 y un 87 %, y ese aire se paga entero: la placa lo
 * recorre y lo descarta. Acá cada cara plana se cambia por polígonos convexos que contienen todo lo que puede llegar a verse: la
 * sombra es la misma, porque lo que se va es transparente.
 *
 *   bun tools/assets/src/trim.ts    rehace `SHADE1` en los árboles que ya están en `assets/`, sin pasar por Blender
 */
export interface TrimLevel {
  /** Mapas chicos de la textura con los que se llega a ver este nivel: lo que tapan de más también queda adentro. */
  mips: readonly [number, number]
  /** Metros cuadrados que tiene que ahorrar cada triángulo de más para que valga. */
  price: number
  /** Metros que puede moverse una superficie al juntar en una sola cara triángulos casi planos. */
  bend: number
}

type Point = readonly [number, number]
type Polygon = readonly Point[]

/** Lado de la grilla donde se anota qué está pintado. Una celda son cuatro píxeles de una lámina de 2048. */
export const GRID = 512
/** Alfa desde el que algo llega a verse en un mapa chico: el corte de las sombras (`LEAF_SHADOW_CUT`) sobre lo que `LEAF_ALPHA` agranda el alfa. */
const seen = (mip: number, fill: number): number => 0.32 / (0.9 * (1 + fill * Math.min(4, Math.max(0, mip + 0.9 - 3))))
/** Vértices de cada polígono, como mucho. */
const CORNERS = 7

const cross = (o: Point, a: Point, b: Point): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
export function area(p: Polygon): number {
  let sum = 0
  for (let i = 1; i + 1 < p.length; i++) sum += cross(p[0]!, p[i]!, p[i + 1]!)
  return sum / 2
}

/** Envolvente convexa, en sentido positivo. */
export function hull(points: Point[]): Point[] {
  const sorted = points.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: readonly Point[]): Point[] => {
    const out: Point[] = []
    for (const p of list) {
      while (out.length > 1 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop()
      out.push(p)
    }
    out.pop()
    return out
  }
  return sorted.length < 3 ? [...sorted] : [...half(sorted), ...half([...sorted].reverse())]
}

/** Lo de `p` que queda a la izquierda de la recta que va de `a` a `b`, corrida `room` hacia afuera. */
function cut(p: Polygon, a: Point, b: Point, room = 0): Point[] {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1])
  // Un lado sin largo, que puede quedar de un corte anterior, no separa nada.
  if (long < 1e-6) return [...p]
  const side = (q: Point): number => cross(a, b, q) / long + room
  const out: Point[] = []
  p.forEach((q, i) => {
    const next = p[(i + 1) % p.length]!
    const [s, t] = [side(q), side(next)]
    if (s >= 0) out.push(q)
    if ((s > 0 && t < 0) || (s < 0 && t > 0)) out.push([q[0] + (next[0] - q[0]) * s / (s - t), q[1] + (next[1] - q[1]) * s / (s - t)])
  })
  return out.filter((q, i) => { const next = out[(i + 1) % out.length]!; return Math.hypot(q[0] - next[0], q[1] - next[1]) > 1e-6 })
}
const inside = (p: Polygon, by: Polygon, room = 0): Point[] => by.reduce<Point[]>((left, a, i) => (left.length < 3 ? [] : cut(left, a, by[(i + 1) % by.length]!, room)), [...p])

/** Menos vértices: se saca el lado que menos agranda el polígono, estirando los dos de al lado. Nunca deja afuera nada. */
function simpler(p: Point[], most: number): Point[] {
  let out = p
  while (out.length > 3) {
    let best: { more: number; at: number; tip: Point } | undefined
    for (let i = 0; i < out.length; i++) {
      const at = (k: number): Point => out[(i + k + out.length) % out.length]!
      const [a, b, c, d] = [at(-1), at(0), at(1), at(2)]
      const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], c[0] - d[0], c[1] - d[1]]
      const det = ux * vy - uy * vx
      if (Math.abs(det) < 1e-9) continue
      const t = ((d[0] - a[0]) * vy - (d[1] - a[1]) * vx) / det
      const tip: Point = [a[0] + ux * t, a[1] + uy * t]
      if (t < 1 || (tip[0] - d[0]) * vx + (tip[1] - d[1]) * vy < vx * vx + vy * vy) continue
      const more = Math.abs(area([b, tip, c]))
      if (!best || more < best.more) best = { more, at: i, tip }
    }
    if (!best || (out.length <= most && best.more > 0.004 * area(out))) break
    const { at, tip } = best
    const next = (at + 1) % out.length
    out = out.map((q, i) => (i === at ? tip : q)).filter((_, i) => i !== next)
  }
  return out
}

/** Qué celdas pueden verse con alguno de los mapas chicos `mips`. `alpha` va de 0 a 255 y mide `side` por lado; `fill` = `leaf_fill` de `trees.blood`. */
export function coverage(alpha: Uint8Array, side: number, mips: readonly [number, number], fill: number): Uint8Array {
  const grid = new Uint8Array(GRID * GRID)
  let [map, wide] = [Float32Array.from(alpha, (v) => v / 255), side]
  for (let mip = 0; mip <= mips[1] && wide >= 1; mip++) {
    if (mip >= mips[0]) {
      const least = seen(mip, fill)
      const texel = (x: number, y: number): number => map[Math.min(wide - 1, Math.max(0, y)) * wide + Math.min(wide - 1, Math.max(0, x))]!
      const cell = wide / GRID
      if (cell >= 1) {
        // Píxeles más chicos que la celda: alcanza con uno que se vea, contando que la mezcla lo estira medio para cada lado.
        for (let y = 0; y < wide; y++) for (let x = 0; x < wide; x++) {
          if (map[y * wide + x]! < least) continue
          const [x0, x1] = [Math.max(0, Math.floor((x - 0.5) / cell)), Math.min(GRID, Math.ceil((x + 1.5) / cell))]
          for (let j = Math.max(0, Math.floor((y - 0.5) / cell)); j < Math.min(GRID, Math.ceil((y + 1.5) / cell)); j++) grid.fill(1, j * GRID + x0, j * GRID + x1)
        }
      } else {
        // Más grandes: como lo lee la placa, mezclando los cuatro de al lado, en las esquinas de la celda.
        for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
          if (grid[y * GRID + x]) continue
          for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
            const [u, v] = [(x + i) * cell - 0.5, (y + j) * cell - 0.5]
            const [a, b] = [Math.floor(u), Math.floor(v)]
            const [s, t] = [u - a, v - b]
            if ((texel(a, b) * (1 - s) + texel(a + 1, b) * s) * (1 - t) + (texel(a, b + 1) * (1 - s) + texel(a + 1, b + 1) * s) * t >= least) grid[y * GRID + x] = 1
          }
        }
      }
    }
    const half = wide >> 1
    const small = new Float32Array(half * half)
    for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
      const at = y * 2 * wide + x * 2
      small[y * half + x] = (map[at]! + map[at + 1]! + map[at + wide]! + map[at + wide + 1]!) / 4
    }
    ;[map, wide] = [small, half]
  }
  return grid
}

/** El menor polígono convexo con todo lo pintado de `p`; vacío = no hay nada. En celdas. */
function tight(grid: Uint8Array, p: Polygon): Point[] {
  const points: Point[] = []
  const ys = p.map((q) => q[1])
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(GRID, Math.max(...ys)); y++) {
    // Entre qué columnas pasa el polígono por esta fila.
    let [from, to] = [Infinity, -Infinity]
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length]!
      if (Math.max(a[1], b[1]) < y || Math.min(a[1], b[1]) > y + 1) return
      const at = (h: number): number => (Math.abs(b[1] - a[1]) < 1e-9 ? a[0] : a[0] + (b[0] - a[0]) * Math.min(1, Math.max(0, (h - a[1]) / (b[1] - a[1]))))
      const xs = Math.abs(b[1] - a[1]) < 1e-9 ? [a[0], b[0]] : [at(y), at(y + 1)]
      from = Math.min(from, ...xs)
      to = Math.max(to, ...xs)
    })
    let [a, b] = [Math.max(0, Math.floor(from)), Math.min(GRID, Math.ceil(to))]
    while (a < b && !grid[y * GRID + a]) a++
    while (b > a && !grid[y * GRID + b - 1]) b--
    if (a < b) points.push([a, y], [b, y], [a, y + 1], [b, y + 1])
  }
  return points.length === 0 ? [] : inside(hull(points), p)
}

const TURNS = Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 12), Math.sin(i * Math.PI / 12)] as const)

const priceOf = (list: readonly Polygon[], each: number): number => list.reduce((sum, q) => sum + (q.length < 3 ? 0 : area(q) + each * (q.length - 2)), 0)

/** Un solo polígono con todo lo pintado de `p`, con los vértices que convengan. `own` = la cara original: si no se gana nada, queda. */
function single(grid: Uint8Array, p: Polygon, each: number, own: Polygon): Point[] {
  let shape = tight(grid, p)
  if (shape.length < 3) return []
  let best: Point[] = [...own]
  for (let most = CORNERS; most >= 3; most--) {
    shape = simpler(shape, most)
    // Al estirar los lados puede salirse de su cara.
    const fit = inside(shape, p)
    if (fit.length > 2 && priceOf([fit], each) < priceOf([best], each)) best = fit
  }
  return best
}

/** Parte `p` en polígonos ajustados mientras cada triángulo de más ahorre `each`, en celdas cuadradas. */
export function pieces(grid: Uint8Array, p: Polygon, each: number, own: Polygon = p, depth = 0): Point[][] {
  const fit = single(grid, p, each, own)
  if (fit.length < 3 || area(fit) < 1e-6) return []
  // Partir suma dos triángulos por lo menos: si ni quedándose sin nada se paga, no hay qué buscar.
  if (depth > 5 || area(fit) < each * 2) return [fit]
  let best: { price: number; sides: [Point[], Point[]] } | undefined
  for (const [ux, uy] of TURNS) {
    const along = fit.map((q) => q[0] * ux + q[1] * uy)
    const [low, high] = [Math.min(...along), Math.max(...along)]
    for (let k = 1; k < 10; k++) {
      const at = low + (high - low) * k / 10
      const a: Point = [ux * at, uy * at]
      const b: Point = [a[0] - uy, a[1] + ux]
      // Una celda montada sobre la otra: con el viento, dos bordes que solo se tocan dejarían ver una raya.
      const sides: [Point[], Point[]] = [cut(fit, a, b, 0.5), cut(fit, b, a, 0.5)]
      const now = priceOf(sides.map((s) => (s.length < 3 ? [] : simpler(tight(grid, s), 5))), each)
      if (!best || now < best.price) best = { price: now, sides }
    }
  }
  // Una sola división puede no alcanzar y dos sí: si anduvo cerca se sigue, y se compara el resultado entero.
  if (!best || best.price > priceOf([fit], each) * 1.1) return [fit]
  const split = best.sides.flatMap((s) => (s.length < 3 ? [] : pieces(grid, s, each, s, depth + 1)))
  return priceOf(split, each) < priceOf([fit], each) ? split : [fit]
}

interface Face { corners: Point[]; triangles: number[] }

/** Recorta una parte. Devuelve cuánto queda de su superficie. */
export function trimPrimitive(doc: Document, part: Primitive, grid: Uint8Array, level: TrimLevel): { area: number; before: number; after: number } {
  const index = part.getIndices()!.getArray()!
  const names = part.listSemantics()
  const data = names.map((name) => {
    const accessor = part.getAttribute(name)!
    return Array.from({ length: accessor.getCount() }, (_, i) => accessor.getElement(i, [] as number[]))
  })
  const place = data[names.indexOf('POSITION')]!
  const uv = data[names.indexOf('TEXCOORD_0')]!
  const count = index.length / 3
  const corner = (t: number, k: number): number => index[t * 3 + k]!
  const spot = (v: number): Point => [uv[v]![0]! * GRID, uv[v]![1]! * GRID]
  /** Pesos de un punto de la lámina en el triángulo `t`; sirven también un poco afuera. */
  const weights = (t: number, q: Point): [number, number, number] => {
    const [a, b, c] = [spot(corner(t, 0)), spot(corner(t, 1)), spot(corner(t, 2))]
    const all = cross(a, b, c)
    const [u, v] = [cross(q, b, c) / all, cross(a, q, c) / all]
    return [u, v, 1 - u - v]
  }
  const mix = (list: readonly number[][], t: number, w: readonly number[]): number[] => list[corner(t, 0)]!.map((_, k) => w[0]! * list[corner(t, 0)]![k]! + w[1]! * list[corner(t, 1)]![k]! + w[2]! * list[corner(t, 2)]![k]!)

  // Las tarjetas: triángulos que comparten vértices.
  const parent = Array.from({ length: place.length }, (_, i) => i)
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!
    return i
  }
  for (let t = 0; t < count; t++) for (const k of [1, 2]) parent[root(corner(t, k))] = root(corner(t, 0))
  const cards = new Map<number, number[]>()
  for (let t = 0; t < count; t++) {
    const own = cards.get(root(corner(t, 0)))
    if (own) own.push(t)
    else cards.set(root(corner(t, 0)), [t])
  }

  const known = new Map<string, Point[][]>()
  const out: number[][][] = names.map(() => [])
  const faces: number[] = []
  let [had, left] = [0, 0]
  for (const card of cards.values()) {
    const all = card.flatMap((t) => [0, 1, 2].map((k) => spot(corner(t, k))))
    const [x0, x1, y0, y1] = [Math.min(...all.map((q) => q[0])), Math.max(...all.map((q) => q[0])), Math.min(...all.map((q) => q[1])), Math.max(...all.map((q) => q[1]))]
    const box: Polygon = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
    // Triángulos casi en el mismo plano, a una sola cara: mientras la unión siga siendo convexa.
    let list: Face[] = card.map((t) => {
      const corners = [0, 1, 2].map((k) => spot(corner(t, k)))
      return { corners: area(corners) < 0 ? corners.reverse() : corners, triangles: [t] }
    })
    const joined = (a: Face, b: Face): Face | undefined => {
      const both = hull([...a.corners, ...b.corners])
      if (area(both) > (area(a.corners) + area(b.corners)) * 1.0005) return undefined
      const triangles = [...a.triangles, ...b.triangles]
      const flat = triangles.every((t) => triangles.every((other) => [0, 1, 2].every((k) => {
        const v = corner(other, k)
        const p = mix(place, t, weights(t, spot(v)))
        return Math.hypot(p[0]! - place[v]![0]!, p[1]! - place[v]![1]!, p[2]! - place[v]![2]!) <= level.bend
      })))
      return flat ? { corners: simpler(both, 99), triangles } : undefined
    }
    for (let again = true; again;) {
      again = false
      search: for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const next = joined(list[i]!, list[j]!)
        if (!next) continue
        list = [...list.filter((_, k) => k !== i && k !== j), next]
        again = true
        break search
      }
    }
    for (const face of list) {
      const whole = area(face.corners)
      if (whole < 1e-6) continue
      const metres = face.triangles.reduce((sum, t) => {
        const [a, b, c] = [0, 1, 2].map((k) => place[corner(t, k)]!) as [number[], number[], number[]]
        const [e, f] = [b.map((v, k) => v - a[k]!), c.map((v, k) => v - a[k]!)] as [number[], number[]]
        return sum + Math.hypot(e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!) / 2
      }, 0)
      // Una misma figura de la lámina sale en tarjetas de tamaños parecidos: van juntas de a escalones.
      const each = 1.2 ** Math.round(Math.log(level.price * whole / metres) / Math.log(1.2))
      const key = [each, ...face.corners.flat()].map((v) => v.toFixed(1)).join()
      let cutouts = known.get(key)
      if (!cutouts) {
        // Media celda más allá de sus lados, sin salir de la tarjeta: los dobleces no se abren con el viento.
        const wide = inside(box, face.corners, 0.5)
        cutouts = pieces(grid, wide, each, face.corners)
        known.set(key, cutouts)
      }
      // Del lado que miraba el original.
      const first = face.triangles[0]!
      const flip = area([0, 1, 2].map((k) => spot(corner(first, k)))) < 0
      had += metres
      for (const piece of cutouts) {
        left += metres * area(piece) / whole
        const base = out[0]!.length
        for (const q of piece) {
          // El triángulo que lo tiene adentro, o el que menos lejos queda.
          let [best, w] = [-Infinity, [1, 0, 0] as [number, number, number]]
          let at = first
          for (const t of face.triangles) {
            const now = weights(t, q)
            if (Math.min(...now) > best) [best, w, at] = [Math.min(...now), now, t]
          }
          names.forEach((name, n) => {
            const value = mix(data[n]!, at, w)
            const long = name === 'NORMAL' ? Math.hypot(...value) || 1 : 1
            out[n]!.push(value.map((v) => (name === 'COLOR_0' ? Math.min(1, Math.max(0, v)) : v / long)))
          })
        }
        for (let k = 1; k + 1 < piece.length; k++) faces.push(base, base + (flip ? k + 1 : k), base + (flip ? k : k + 1))
      }
    }
  }
  names.forEach((name, n) => {
    const old = part.getAttribute(name)!
    const Kind = old.getArray()!.constructor as new (size: number) => Float32Array<ArrayBuffer>
    const next = doc.createAccessor().setType(old.getType()).setNormalized(old.getNormalized()).setBuffer(old.getBuffer()).setArray(new Kind(out[n]!.length * old.getElementSize()))
    out[n]!.forEach((value, i) => next.setElement(i, value))
    part.setAttribute(name, next)
  })
  const old = part.getIndices()!
  part.setIndices(doc.createAccessor().setType('SCALAR').setBuffer(old.getBuffer()).setArray(out[0]!.length > 65535 ? Uint32Array.from(faces) : Uint16Array.from(faces)))
  return { area: left / had, before: count, after: faces.length / 3 }
}

/** Lo que rinde en la GTX 1080 Ti: con menos triángulos queda aire por recortar, y con más ya no baja. */
const SHADE: TrimLevel = { mips: [0, 6], price: 0.012, bend: 0.03 }

/** Cuánto agranda de lejos el alfa cada hoja: lo mismo que `leaf_fill` en `blood/nature/trees.blood`, en la calidad más alta. */
export const LEAF_FILL: Readonly<Record<string, number>> = { needles_spruce: 0.14, needles_pine: 0.14, leaves_birch: 0.06 }

/**
 * Suma `SHADE1`: las hojas de `LOD1` recortadas, solo para los mapas de sombra. Ahí un triángulo no cuesta casi nada y lo transparente,
 * casi todo. En la cámara es al revés: ahí se sigue viendo `LOD1`. Los demás niveles no se tocan.
 */
export async function addShade(doc: Document): Promise<string> {
  await MeshoptEncoder.ready
  for (const old of doc.getRoot().listMeshes().filter((m) => m.getName() === 'SHADE1')) {
    for (const node of doc.getRoot().listNodes().filter((n) => n.getMesh() === old)) node.dispose()
    for (const part of old.listPrimitives()) {
      for (const used of [part.getIndices(), ...part.listAttributes()]) used?.dispose()
      part.dispose()
    }
    old.dispose()
  }
  const node = doc.getRoot().listNodes().find((n) => n.getName() === 'LOD1')
  const leaves = node?.getMesh()?.listPrimitives().find((p) => p.getMaterial()?.getAlphaMode() === 'MASK')
  const picture = leaves?.getMaterial()?.getBaseColorTexture()?.getImage()
  if (!node || !leaves || !picture) return 'sin hojas'
  const { data, info } = await sharp(Buffer.from(picture)).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true })
  if (info.width !== info.height) throw new Error('la lámina de hojas tiene que ser cuadrada')
  const part = leaves.clone()
  // La sombra no mira para dónde da la hoja.
  part.setAttribute('NORMAL', null)
  const fill = LEAF_FILL[leaves.getMaterial()?.getName() ?? ''] ?? 0
  const done = trimPrimitive(doc, part, coverage(new Uint8Array(data), info.width, SHADE.mips, fill), SHADE)
  weldPrimitive(part)
  // En el orden que mejor aprovecha los vértices ya hechos.
  const index = part.getIndices()!
  const [order, unique] = MeshoptEncoder.reorderMesh(Uint32Array.from(index.getArray()!), true, false)
  index.setArray(Uint16Array.from(index.getArray()!, (v) => order[v]!))
  for (const attribute of part.listAttributes()) {
    const from = attribute.clone()
    attribute.setArray(attribute.getArray()!.slice(0, unique * attribute.getElementSize()))
    order.forEach((to, i) => { if (to < unique) attribute.setElement(to, from.getElement(i, [])) })
    from.dispose()
  }
  const shade = doc.createNode('SHADE1').setMesh(doc.createMesh('SHADE1').addPrimitive(part))
  const above = node.getParentNode()
  if (above) above.addChild(shade)
  else for (const scene of doc.getRoot().listScenes()) scene.addChild(shade)
  return `queda ${Math.round(done.area * 100)} % de la superficie, ${done.before} → ${done.after} triángulos, ${unique} vértices`
}

/** Lo mismo sobre un archivo ya terminado. */
export async function shadeFile(path: string): Promise<string> {
  const io = await gltfIO()
  const doc = await io.read(path)
  const said = await addShade(doc)
  await io.write(path, doc)
  return said
}

if (import.meta.main) {
  const [only] = process.argv.slice(2)
  const names = ['pine_a', 'pine_b', 'pine_c', 'broadleaf', 'birch', 'acacia', 'bush', 'dry_shrub'] as const
  if (only) console.log(only, await shadeFile(join(ASSETS_DIR, 'models/trees', `${only}.glb`)))
  else await Promise.all(names.map((name) => Bun.spawn(['bun', import.meta.path, name], { stdout: 'inherit', stderr: 'inherit' }).exited))
}
