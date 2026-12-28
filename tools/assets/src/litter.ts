/**
 * La lámina del suelo del bosque: todo lo recortado que se dibuja al ras (helechos, hojas, agujas, musgo, corteza), en una sola
 * imagen con transparencia. Sale de escaneos; los sombreros de los hongos se pintan acá. Quien la usa: `blood/nature/ground_sheet.blood`,
 * que repite los rectángulos de `REGIONS`.
 */
import { join } from 'node:path'
import sharp, { type Sharp } from 'sharp'
import { ASSETS_DIR, CACHE_DIR, ensureDir } from './paths.ts'
import { modelGltf, textureMap } from './polyhaven.ts'
import { ambientMaps } from './trees.ts'

export const LITTER_SIZE = 2048
export const LITTER_FILE = 'terrain/litter.webp'

export interface Region { x: number; y: number; w: number; h: number }
const row = (x: number, y: number, w: number, h: number, stepX: number, stepY: number, columns: number, count: number): Region[] =>
  Array.from({ length: count }, (_, i) => ({ x: x + (i % columns) * stepX, y: y + Math.floor(i / columns) * stepY, w, h }))

/** En píxeles de la lámina, con al menos 16 de aire entre uno y otro: los mapas chicos no se mezclan. */
export const REGIONS = {
  leaves: [{ x: 0, y: 0, w: 1000, h: 1000 }],
  needles: [{ x: 1024, y: 0, w: 1000, h: 1000 }],
  frond: row(0, 1024, 192, 1008, 208, 0, 3, 3),
  leaf: row(640, 1024, 184, 184, 200, 200, 4, 8),
  moss: [{ x: 640, y: 1440, w: 440, h: 440 }],
  cap: [{ x: 1100, y: 1440, w: 200, h: 200 }],
  gills: [{ x: 1100, y: 1656, w: 200, h: 200 }],
  bark: [{ x: 1456, y: 1024, w: 568, h: 120 }],
  sprig: row(1456, 1240, 568, 220, 0, 240, 1, 3),
} as const satisfies Record<string, readonly Region[]>

const LEAF_SETS = ['LeafSet030', 'LeafSet015', 'LeafSet028', 'LeafSet019', 'PineNeedles001', 'Moss001'] as const

/** Color sRGB de 0 a 255 y alfa de 0 a 255, sin premultiplicar. */
interface Sprite { width: number; height: number; data: Buffer }

const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toSrgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

/** Azar repetible. */
function dice(seed: number): () => number {
  let state = seed
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) | 0
    return (state >>> 8) / 2 ** 24
  }
}

async function rgba(color: string, opacity: string): Promise<Sprite> {
  const { data, info } = await sharp(color).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  const mask = await sharp(opacity).resize(info.width, info.height, { fit: 'fill' }).toColourspace('b-w').extractChannel(0).raw().toBuffer()
  const out = Buffer.alloc(info.width * info.height * 4)
  for (let i = 0; i < info.width * info.height; i++) {
    for (let k = 0; k < 3; k++) out[i * 4 + k] = data[i * 3 + k]!
    out[i * 4 + 3] = mask[i]!
  }
  return { width: info.width, height: info.height, data: out }
}

/** Cada mancha suelta de la transparencia, de arriba abajo y de izquierda a derecha, sin lo que sobra alrededor. */
function pieces(s: Sprite, smallest: number): Sprite[] {
  const label = new Int32Array(s.width * s.height)
  const found: Sprite[] = []
  let next = 0
  for (let start = 0; start < label.length; start++) {
    if (label[start] !== 0 || s.data[start * 4 + 3]! < 128) continue
    next++
    const stack = [start]
    label[start] = next
    let [left, right, top, bottom, area] = [s.width, 0, s.height, 0, 0]
    while (stack.length > 0) {
      const at = stack.pop()!
      const [x, y] = [at % s.width, Math.floor(at / s.width)]
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); area++
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const [nx, ny] = [x + dx, y + dy]
        const to = ny * s.width + nx
        if (nx < 0 || ny < 0 || nx >= s.width || ny >= s.height || label[to] !== 0 || s.data[to * 4 + 3]! < 128) continue
        label[to] = next
        stack.push(to)
      }
    }
    if (area < smallest) continue
    const [w, h] = [right - left + 3, bottom - top + 3]
    const data = Buffer.alloc(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [sx, sy] = [x + left - 1, y + top - 1]
      if (sx < 0 || sy < 0 || sx >= s.width || sy >= s.height) continue
      const from = sy * s.width + sx
      s.data.copy(data, (y * w + x) * 4, from * 4, from * 4 + 3)
      // El borde es de esta mancha si la toca.
      let own = label[from] === next
      for (let k = 0; k < 9 && !own; k++) {
        const [nx, ny] = [sx + (k % 3) - 1, sy + Math.floor(k / 3) - 1]
        own = nx >= 0 && ny >= 0 && nx < s.width && ny < s.height && label[ny * s.width + nx] === next
      }
      data[(y * w + x) * 4 + 3] = own ? s.data[from * 4 + 3]! : 0
    }
    found.push({ width: w, height: h, data })
  }
  return found
}

const image = (s: Sprite): Sharp => sharp(s.data, { raw: { width: s.width, height: s.height, channels: 4 } })
async function sprite(from: Sharp): Promise<Sprite> {
  const { data, info } = await from.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data }
}

/** Le come el contorno: algunos escaneos traen un filo pálido del papel. */
function trimmed(s: Sprite, pixels: number): Sprite {
  let data = s.data
  for (let n = 0; n < pixels; n++) {
    const next = Buffer.from(data)
    for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
      let least = 255
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const [nx, ny] = [x + dx, y + dy]
        least = Math.min(least, nx < 0 || ny < 0 || nx >= s.width || ny >= s.height ? 0 : data[(ny * s.width + nx) * 4 + 3]!)
      }
      next[(y * s.width + x) * 4 + 3] = least
    }
    data = next
  }
  return { ...s, data }
}

/** Lleva el color medio de lo que se ve a `average` (lineal) y mezcla el gris según `saturation`. */
function paint(s: Sprite, average: readonly [number, number, number], saturation = 1): Sprite {
  const sum = [0, 0, 0]
  let weight = 0
  const linear = new Float32Array(s.width * s.height * 3)
  for (let i = 0; i < s.width * s.height; i++) {
    const c = [0, 1, 2].map((k) => toLinear(s.data[i * 4 + k]! / 255))
    const grey = c[0]! * 0.2126 + c[1]! * 0.7152 + c[2]! * 0.0722
    const a = s.data[i * 4 + 3]! / 255
    weight += a
    for (let k = 0; k < 3; k++) {
      linear[i * 3 + k] = grey + (c[k]! - grey) * saturation
      sum[k]! += linear[i * 3 + k]! * a
    }
  }
  const data = Buffer.from(s.data)
  for (let i = 0; i < s.width * s.height; i++) for (let k = 0; k < 3; k++) {
    data[i * 4 + k] = Math.round(Math.min(1, toSrgb(Math.max(0, linear[i * 3 + k]! * average[k]! / Math.max(sum[k]! / weight, 1e-4)))) * 255)
  }
  return { ...s, data }
}

/** Le da a lo transparente el color de lo opaco más cercano: sin eso, de lejos cada hoja lleva un borde sucio. */
function bleed(s: Sprite): Sprite {
  interface Level { w: number; h: number; c: Float32Array }
  const first: Level = { w: s.width, h: s.height, c: new Float32Array(s.width * s.height * 4) }
  for (let i = 0; i < s.width * s.height; i++) {
    const a = s.data[i * 4 + 3]! >= 128 ? 1 : 0
    for (let k = 0; k < 3; k++) first.c[i * 4 + k] = s.data[i * 4 + k]! * a
    first.c[i * 4 + 3] = a
  }
  const levels = [first]
  for (let from = first; Math.max(from.w, from.h) > 1;) {
    const to: Level = { w: Math.ceil(from.w / 2), h: Math.ceil(from.h / 2), c: new Float32Array(Math.ceil(from.w / 2) * Math.ceil(from.h / 2) * 4) }
    for (let y = 0; y < from.h; y++) for (let x = 0; x < from.w; x++) for (let k = 0; k < 4; k++) to.c[((y >> 1) * to.w + (x >> 1)) * 4 + k]! += from.c[(y * from.w + x) * 4 + k]!
    levels.push(to)
    from = to
  }
  const data = Buffer.from(s.data)
  for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
    const at = (y * s.width + x) * 4
    if (s.data[at + 3]! >= 128) continue
    for (let n = 1; n < levels.length; n++) {
      const l = levels[n]!
      const i = ((y >> n) * l.w + (x >> n)) * 4
      if (l.c[i + 3]! === 0) continue
      for (let k = 0; k < 3; k++) data[at + k] = Math.round(l.c[i + k]! / l.c[i + 3]!)
      break
    }
  }
  return { ...s, data }
}

/** Una hoja girada, a su largo y con su luz. */
const placed = async (s: Sprite, long: number, turn: number, light: number): Promise<Sprite> => {
  const k = long / Math.max(s.width, s.height)
  const small = await sprite(image(s).resize(Math.max(1, Math.round(s.width * k)), Math.max(1, Math.round(s.height * k)), { fit: 'fill', kernel: 'lanczos3' }))
  for (let i = 0; i < small.width * small.height; i++) for (let k = 0; k < 3; k++) small.data[i * 4 + k] = Math.min(255, Math.round(small.data[i * 4 + k]! * light))
  return sprite(image(small).rotate(turn, { background: { r: 0, g: 0, b: 0, alpha: 0 } }))
}

interface Drop { from: readonly Sprite[]; count: number; long: readonly [number, number]; spread: number }

/** Un manchón visto de arriba: capas de lo que cayó, las de abajo más oscuras, cada una con su sombra sobre la anterior. */
async function pile(side: number, seed: number, drops: readonly Drop[]): Promise<Sprite> {
  const random = dice(seed)
  const color = new Float32Array(side * side * 3)
  const cover = new Float32Array(side * side)
  const all = drops.flatMap((d) => Array.from({ length: d.count }, () => d)).map((d) => ({ d, order: random() })).sort((a, b) => a.order - b.order)
  const lobes = [random() * 6.28, random() * 6.28, random() * 6.28]
  for (const [i, { d }] of all.entries()) {
    const height = i / all.length
    const angle = random() * Math.PI * 2
    // Contorno con lóbulos, tupido en el medio y suelto en el borde.
    const edge = 0.8 + 0.12 * Math.sin(angle * 2 + lobes[0]!) + 0.08 * Math.sin(angle * 5 + lobes[1]!) + 0.05 * Math.sin(angle * 9 + lobes[2]!)
    const long = d.long[0] + (d.long[1] - d.long[0]) * random()
    const away = random() ** d.spread * edge * (side / 2 - long * 0.6)
    const one = await placed(d.from[Math.floor(random() * d.from.length)]!, long, random() * 360, (0.5 + 0.5 * height) * (0.82 + 0.36 * random()))
    const [x0, y0] = [Math.round(side / 2 + Math.cos(angle) * away - one.width / 2), Math.round(side / 2 + Math.sin(angle) * away - one.height / 2)]
    const soft = await image(one).extractChannel(3).blur(3.2).raw().toBuffer()
    const put = (dx: number, dy: number, use: (at: number, from: number) => void): void => {
      for (let y = 0; y < one.height; y++) for (let x = 0; x < one.width; x++) {
        const [tx, ty] = [x + x0 + dx, y + y0 + dy]
        if (tx >= 0 && ty >= 0 && tx < side && ty < side) use(ty * side + tx, y * one.width + x)
      }
    }
    put(3, 4, (at, from) => { const k = 1 - soft[from]! / 255 * 0.5; for (let c = 0; c < 3; c++) color[at * 3 + c]! *= k })
    put(0, 0, (at, from) => {
      const a = one.data[from * 4 + 3]! / 255
      if (a <= 0) return
      for (let c = 0; c < 3; c++) color[at * 3 + c] = cover[at]! < 0.02 ? one.data[from * 4 + c]! : color[at * 3 + c]! * (1 - a) + one.data[from * 4 + c]! * a
      cover[at] = Math.max(cover[at]!, a)
    })
  }
  const data = Buffer.alloc(side * side * 4)
  for (let i = 0; i < side * side; i++) {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(color[i * 3 + c]!)
    data[i * 4 + 3] = Math.round(cover[i]! * 255)
  }
  return { width: side, height: side, data }
}

/** Musgo: un recorte del escaneo con el borde mordido. */
async function mossPatch(side: number): Promise<Sprite> {
  const { data, info } = await sharp(join(CACHE_DIR, 'ambientcg/Moss001/Moss001_1K-JPG_Color.jpg')).extract({ left: 500, top: 60, width: 500, height: 500 }).resize(side, side).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const out = Buffer.alloc(side * side * 4)
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const at = y * side + x
    const [dx, dy] = [(x - side / 2) / (side / 2), (y - side / 2) / (side / 2)]
    const a = Math.atan2(dy, dx)
    const rim = 0.86 + 0.06 * Math.sin(a * 3 + 1) + 0.04 * Math.sin(a * 7 + 2) + 0.03 * Math.sin(a * 17)
    const green = data[at * info.channels + 1]! - data[at * info.channels]!
    // Contra el borde quedan solo las matitas más verdes.
    const keep = (rim - Math.hypot(dx, dy)) * 5 + (green - 12) / 40
    for (let c = 0; c < 3; c++) out[at * 4 + c] = data[at * info.channels + c]!
    out[at * 4 + 3] = Math.hypot(dx, dy) > 0.98 ? 0 : Math.round(Math.min(1, Math.max(0, keep)) * 255)
  }
  return { width: side, height: side, data: out }
}

/** Sombrero de hongo desde arriba y laminillas desde abajo. */
function mushroom(side: number, gills: boolean): Sprite {
  const random = dice(gills ? 91 : 17)
  const spots = Array.from({ length: 34 }, () => ({ a: random() * 6.28, r: Math.sqrt(random()) * 0.85, s: 0.02 + 0.035 * random() }))
  const data = Buffer.alloc(side * side * 4, 255)
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const [dx, dy] = [(x + 0.5) / side * 2 - 1, (y + 0.5) / side * 2 - 1]
    const r = Math.min(Math.hypot(dx, dy), 1)
    const a = Math.atan2(dy, dx)
    let c = gills
      ? [196, 178, 146].map((v) => v * (0.62 + 0.38 * Math.abs(Math.sin(a * 34))) * (0.7 + 0.3 * r))
      : [150 + 48 * r * r, 92 + 52 * r * r, 50 + 44 * r * r].map((v) => v * (0.9 + 0.1 * Math.sin(a * 46 + r * 5) * r) * (r > 0.93 ? 0.8 : 1))
    if (!gills) for (const s of spots) if (Math.hypot(dx - Math.cos(s.a) * s.r, dy - Math.sin(s.a) * s.r) < s.s) c = c.map((v) => v * 0.72)
    for (let k = 0; k < 3; k++) data[(y * side + x) * 4 + k] = Math.round(Math.min(255, c[k]!))
  }
  return { width: side, height: side, data }
}

export async function buildLitter(): Promise<void> {
  await Promise.all([modelGltf('fern_02', '2k'), ...LEAF_SETS.map((id) => ambientMaps(id))])
  const set = (id: string): Promise<Sprite> => rgba(join(CACHE_DIR, `ambientcg/${id}/${id}_1K-JPG_Color.jpg`), join(CACHE_DIR, `ambientcg/${id}/${id}_1K-JPG_Opacity.jpg`))
  const [oakSet, beechSet, mapleSet, sprigSet, needleSet, fernSheet] = await Promise.all([
    set('LeafSet030'), set('LeafSet015'), set('LeafSet028'), set('LeafSet019'), set('PineNeedles001'),
    rgba(join(CACHE_DIR, 'polyhaven/fern_02/2k/textures/fern_02_diff_2k.jpg'), await textureMap('fern_02', 'Alpha', '2k', 'png')),
  ])
  const oak = pieces(oakSet, 2000).map((s) => paint(s, [0.25, 0.135, 0.062], 0.8))
  const beech = pieces(beechSet, 4000).slice(0, 3).map((s) => paint(trimmed(s, 11), [0.24, 0.135, 0.062], 0.85))
  const maple = pieces(mapleSet, 1500).map((s) => paint(s, [0.29, 0.17, 0.055], 0.72))
  const sprigs = pieces(sprigSet, 4000).map((s) => paint(s, [0.085, 0.095, 0.036], 0.8)).slice(0, 3)
  const needles = pieces(needleSet, 200).map((s) => paint(s, [0.23, 0.135, 0.07], 0.9))
  const fronds = pieces(fernSheet, 60_000).sort((a, b) => b.height - a.height).slice(0, 3).map((s) => paint(s, [0.07, 0.108, 0.03], 0.95))
  if (oak.length < 15 || beech.length < 3 || maple.length < 12 || sprigs.length < 3 || needles.length < 8 || fronds.length < 3) {
    throw new Error(`Faltan recortes: ${[oak, beech, maple, sprigs, needles, fronds].map((l) => l.length).join(', ')}`)
  }
  const [leaves, mat] = await Promise.all([
    pile(1000, 5, [{ from: oak, count: 350, long: [80, 122], spread: 0.62 }, { from: beech, count: 175, long: [54, 80], spread: 0.6 }, { from: maple, count: 50, long: [84, 120], spread: 0.55 }]),
    pile(1000, 23, [{ from: needles, count: 1300, long: [86, 140], spread: 0.6 }, { from: sprigs, count: 7, long: [120, 200], spread: 0.5 }, { from: oak, count: 9, long: [70, 105], spread: 0.45 }]),
  ])
  const bark = await sprite(sharp(await textureMap('bark_brown_02', 'Diffuse', '1k')).rotate(90).extract({ left: 40, top: 200, width: 900, height: 190 }).resize(568, 120, { fit: 'fill' }))
  const fill = async (list: readonly Region[], sprites: readonly Sprite[], fit: 'fill' | 'inside'): Promise<{ at: Region; s: Sprite }[]> =>
    Promise.all(list.map(async (at, i) => ({ at, s: await sprite(image(sprites[i]!).resize(at.w, at.h, { fit, kernel: 'lanczos3' })) })))
  const upright = async (s: Sprite): Promise<Sprite> => (s.width > s.height ? sprite(image(s).rotate(90)) : s)
  const singles = await Promise.all([oak[1]!, oak[0]!, oak[7]!, oak[14]!, beech[0]!, beech[2]!, maple[1]!, maple[6]!].map(upright))
  const parts = (await Promise.all([
    fill(REGIONS.leaves, [paint(leaves, [0.225, 0.13, 0.052])], 'fill'), fill(REGIONS.needles, [paint(mat, [0.17, 0.105, 0.052])], 'fill'),
    fill(REGIONS.frond, fronds, 'fill'), fill(REGIONS.leaf, singles, 'fill'),
    fill(REGIONS.moss, [paint(await mossPatch(440), [0.072, 0.1, 0.024])], 'fill'),
    fill(REGIONS.cap, [mushroom(200, false)], 'fill'), fill(REGIONS.gills, [mushroom(200, true)], 'fill'),
    fill(REGIONS.bark, [paint(bark, [0.105, 0.08, 0.057], 0.8)], 'fill'),
    fill(REGIONS.sprig, sprigs, 'fill'),
  ])).flat()
  const sheet: Sprite = { width: LITTER_SIZE, height: LITTER_SIZE, data: Buffer.alloc(LITTER_SIZE * LITTER_SIZE * 4) }
  for (const { at, s } of parts) for (let y = 0; y < s.height; y++) s.data.copy(sheet.data, ((at.y + y) * LITTER_SIZE + at.x) * 4, y * s.width * 4, (y + 1) * s.width * 4)
  ensureDir(join(ASSETS_DIR, 'terrain'))
  await image(bleed(sheet)).webp({ quality: 84, alphaQuality: 90, exact: true, effort: 6 }).toFile(join(ASSETS_DIR, LITTER_FILE))
}
