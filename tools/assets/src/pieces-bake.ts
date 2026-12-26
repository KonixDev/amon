/** Texturas de las piezas de construcción: escaneos CC0 recoloreados y compuestos, y la paja, dibujada hebra por hebra. */
import { join } from 'node:path'
import sharp, { type Sharp } from 'sharp'
import { type TextureMap, textureMap } from './polyhaven.ts'

const quality = { color: 80, normal: 80, orm: 72 } as const
type MapName = keyof typeof quality
export const MAPS: readonly MapName[] = ['color', 'normal', 'orm']
type Rgb = readonly [number, number, number]

const clamp = (x: number): number => Math.min(1, Math.max(0, x))
const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const wrapped = (x: number, size: number): number => ((x % size) + size) % size

/** Números al azar, siempre los mismos. */
function dice(seed: number): (low?: number, high?: number) => number {
  let state = seed >>> 0
  return (low = 0, high = 1) => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return low + (high - low) * (((t ^ (t >>> 14)) >>> 0) / 4294967296)
  }
}

/** Ruido de valores con 4 octavas. Con `period`, se repite sin costura cada `period` celdas. */
function fbm(x: number, y: number, period = 0): number {
  const cell = (i: number, j: number, p: number): number => {
    if (p > 0) { i = wrapped(i, p); j = wrapped(j, p) }
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  let sum = 0, weight = 0.5, p = period
  for (let octave = 0; octave < 4; octave++) {
    const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j)
    sum += weight * ((cell(i, j, p) * (1 - u) + cell(i + 1, j, p) * u) * (1 - v) + (cell(i, j + 1, p) * (1 - u) + cell(i + 1, j + 1, p) * u) * v)
    x *= 2; y *= 2; p *= 2; weight /= 2
  }
  return sum / 0.9375
}

/**
 * Último toque por material, mirando la pieza en el juego y no en la lámina: ahí la sombra es azulada, y sin esto la piedra
 * se ve azul y la chapa, negra.
 */
const FINISH: Readonly<Record<string, Rgb>> = {
  masonry: [1.1, 1.08, 1.04], stone: [1.1, 1.07, 1.02], iron: [1.1, 1.03, 0.98], plate: [1.08, 1.04, 1.0], brush: [1.05, 1.02, 0.96],
}

/** Una textura en construcción: color 0–255, altura en metros, oclusión, rugosidad y metal de 0 a 1. */
class Canvas {
  readonly color: Float32Array
  readonly height: Float32Array
  readonly ao: Float32Array
  readonly rough: Float32Array
  readonly metal: Float32Array
  /** Relieve que ya venía en un escaneo: x e y de la normal. */
  readonly bump: Float32Array
  constructor(readonly w: number, readonly h: number, readonly perMetre: number) {
    const n = w * h
    this.color = new Float32Array(n * 3)
    this.height = new Float32Array(n)
    this.ao = new Float32Array(n).fill(1)
    this.rough = new Float32Array(n).fill(0.9)
    this.metal = new Float32Array(n)
    this.bump = new Float32Array(n * 2)
  }

  each(paint: (at: number, column: number, row: number) => void): void {
    for (let row = 0, at = 0; row < this.h; row++) for (let column = 0; column < this.w; column++, at++) paint(at, column, row)
  }

  tint(at: number, [r, g, b]: Rgb, k = 1): void {
    this.color[at * 3] = r * k
    this.color[at * 3 + 1] = g * k
    this.color[at * 3 + 2] = b * k
  }

  async save(folder: string, name: string): Promise<void> {
    const { w, h } = this, finish = FINISH[name] ?? [1, 1, 1]
    const color = Buffer.alloc(w * h * 3), normal = Buffer.alloc(w * h * 3), orm = Buffer.alloc(w * h * 3)
    const tall = (column: number, row: number): number => this.height[wrapped(row, h) * w + wrapped(column, w)] ?? 0
    const byte = (x: number): number => Math.round(Math.min(255, Math.max(0, x)))
    this.each((at, column, row) => {
      // Comprime lo que pasa de 200 en vez de cortarlo: las piedras claras no se queman.
      for (let c = 0; c < 3; c++) {
        const lit = (this.color[at * 3 + c] ?? 0) * (finish[c] ?? 1)
        color[at * 3 + c] = byte(lit > 200 ? 200 + 55 * (1 - Math.exp((200 - lit) / 55)) : lit)
      }
      const x = (this.bump[at * 2] ?? 0) - (tall(column + 1, row) - tall(column - 1, row)) * this.perMetre / 2
      const y = (this.bump[at * 2 + 1] ?? 0) + (tall(column, row + 1) - tall(column, row - 1)) * this.perMetre / 2
      const length = Math.hypot(x, y, 1)
      normal[at * 3] = byte((x / length + 1) * 127.5)
      normal[at * 3 + 1] = byte((y / length + 1) * 127.5)
      normal[at * 3 + 2] = byte((1 / length + 1) * 127.5)
      orm[at * 3] = byte((this.ao[at] ?? 1) * 255)
      orm[at * 3 + 1] = byte((this.rough[at] ?? 1) * 255)
      orm[at * 3 + 2] = byte((this.metal[at] ?? 0) * 255)
    })
    const image = (data: Buffer): Sharp => sharp(data, { raw: { width: w, height: h, channels: 3 } })
    const write = (data: Buffer, map: MapName): Promise<unknown> =>
      image(data).webp({ quality: quality[map], effort: 6, smartSubsample: true }).toFile(join(folder, `${name}_${map}.webp`))
    await Promise.all([write(color, 'color'), write(normal, 'normal'), write(orm, 'orm')])
  }
}

/** Un escaneo a la medida pedida, para leerlo por píxel (se repite). */
class Scan {
  readonly mean: Rgb
  constructor(readonly diffuse: Buffer, readonly normal: Buffer, readonly ao: Buffer, readonly rough: Buffer, readonly w: number, readonly h: number) {
    const sum = [0, 0, 0]
    for (let i = 0; i < diffuse.length; i++) sum[i % 3] = (sum[i % 3] ?? 0) + (diffuse[i] ?? 0)
    const n = diffuse.length / 3
    this.mean = [(sum[0] ?? 0) / n, (sum[1] ?? 0) / n, (sum[2] ?? 0) / n]
  }

  static async load(id: string, w: number, h = w): Promise<Scan> {
    const large = Math.max(w, h) > 1024 ? '2k' : '1k'
    const read = async (map: TextureMap, channels: 1 | 3): Promise<Buffer> => {
      const image = sharp(await textureMap(id, map, large)).resize(w, h, { fit: 'fill' }).removeAlpha()
      return channels === 3 ? image.toColourspace('srgb').raw({ depth: 'uchar' }).toBuffer() : image.toColourspace('b-w').extractChannel(0).raw({ depth: 'uchar' }).toBuffer()
    }
    const [diffuse, normal, ao, rough] = await Promise.all([read('Diffuse', 3), read('nor_gl', 3), read('AO', 1), read('Rough', 1)])
    return new Scan(diffuse, normal, ao, rough, w, h)
  }

  at(column: number, row: number): number { return wrapped(Math.floor(row), this.h) * this.w + wrapped(Math.floor(column), this.w) }

  /** Brillo respecto del promedio (1 = igual). */
  light(at: number): number {
    const [r, g, b] = this.mean
    return ((this.diffuse[at * 3] ?? 0) + (this.diffuse[at * 3 + 1] ?? 0) + (this.diffuse[at * 3 + 2] ?? 0)) / (r + g + b)
  }

  /** El color llevado al promedio `to`: `keep` es cuánto matiz propio conserva y `contrast`, cuánto detalle. */
  toned(at: number, to: Rgb, keep = 0.5, contrast = 1): [number, number, number] {
    const light = this.light(at) ** contrast
    const own = (c: 0 | 1 | 2): number => ((this.diffuse[at * 3 + c] ?? 0) / this.mean[c]) / Math.max(this.light(at), 0.05)
    return [to[0] * light * (1 + (own(0) - 1) * keep), to[1] * light * (1 + (own(1) - 1) * keep), to[2] * light * (1 + (own(2) - 1) * keep)]
  }

  bump(at: number): [number, number] {
    const z = Math.max((this.normal[at * 3 + 2] ?? 255) / 127.5 - 1, 0.25)
    return [((this.normal[at * 3] ?? 128) / 127.5 - 1) / z, ((this.normal[at * 3 + 1] ?? 128) / 127.5 - 1) / z]
  }
}

function relief(canvas: Canvas, at: number, scan: Scan, from: number, force = 1): void {
  const [x, y] = scan.bump(from)
  canvas.bump[at * 2] = x * force
  canvas.bump[at * 2 + 1] = y * force
}

/** Varillas paradas, tupidas: paredes y palos del nivel de ramitas. Una repetición = 1 m. */
async function brush(folder: string): Promise<void> {
  const SIZE = 768, c = new Canvas(SIZE, SIZE, SIZE), reed = await Scan.load('thatch_roof_angled', SIZE)
  c.each((at, column, row) => {
    const patch = fbm(column / SIZE * 9, row / SIZE * 3, 0)
    const tone = 0.86 + 0.28 * patch
    const [r, g, b] = reed.toned(at, [150, 134, 110], 0.2, 1.05)
    c.tint(at, [r + 6, g + 4, b + 2], tone)
    relief(c, at, reed, at, 1.25)
    c.ao[at] = 0.25 + 0.75 * (reed.ao[at] ?? 255) / 255
    c.rough[at] = 0.92
  })
  await c.save(folder, 'brush')
}

/** Cama de paja: miles de hebras tiradas al azar, cada una con su tono. Una repetición = 1,5 m. */
async function straw(folder: string): Promise<void> {
  const SIZE = 1024, METRES = 1.5, c = new Canvas(SIZE, SIZE, SIZE / METRES), roll = dice(77)
  const ground = await Scan.load('withered_grass', SIZE)
  c.each((at) => {
    c.tint(at, ground.toned(at, [116, 99, 72], 0.4, 1.1))
    c.ao[at] = 0.55
    c.height[at] = -0.004
  })
  const TONES: readonly Rgb[] = [[222, 206, 170], [208, 190, 152], [196, 177, 140], [231, 218, 188], [176, 154, 116], [156, 141, 116]]
  const COUNT = 7600
  for (let k = 0; k < COUNT; k++) {
    const x = roll(0, SIZE), y = roll(0, SIZE), length = roll(50, 230), half = roll(1.5, 3.6)
    const angle = roll(0, Math.PI * 2), curl = roll(-0.0032, 0.0032)
    const tone = TONES[Math.floor(roll(0, TONES.length))] ?? TONES[0]
    if (!tone) continue
    // Las de abajo quedan más oscuras: se ven entre las de arriba.
    const level = k / COUNT, shade = 0.5 + 0.5 * level ** 0.7, bright = roll(0.9, 1.06)
    let px = x, py = y
    for (let step = 0; step < length; step++) {
      const a = angle + curl * step
      const [dx, dy] = [Math.cos(a), Math.sin(a)]
      px += dx; py += dy
      const t = step / length, thick = half * Math.min(1, 6 * Math.min(t, 1 - t) + 0.35)
      for (let s = -Math.ceil(thick); s <= Math.ceil(thick); s += 0.7) {
        const d = s / thick
        if (Math.abs(d) > 1) continue
        const at = wrapped(Math.round(py + dx * s), SIZE) * SIZE + wrapped(Math.round(px - dy * s), SIZE)
        const round = Math.sqrt(1 - d * d)
        c.height[at] = level * 0.007 + round * half * 0.0011
        c.tint(at, tone, shade * bright * (0.66 + 0.36 * round))
        c.ao[at] = 0.45 + 0.55 * level
      }
    }
  }
  c.rough.fill(0.93)
  await c.save(folder, 'straw')
}

/** Dónde caen las juntas entre tabla y tabla en el escaneo de los tablones, de 0 a 1. Las usa `pieces.py` (`STRIPS`). */
async function planks(folder: string): Promise<void> {
  const SIZE = 1024, c = new Canvas(SIZE, SIZE, SIZE / 2)
  const [boards, grain] = await Promise.all([Scan.load('weathered_planks', SIZE), Scan.load('rough_wood', SIZE)])
  c.each((at) => {
    // Del escaneo quedan los clavos, los nudos y las juntas; el tono sube a madera curada.
    const light = boards.light(at), soft = light > 1 ? 1 + (1 - Math.exp(-(light - 1) * 1.1)) * 0.42 : light ** 1.1
    const vein = Math.min(1.25, grain.light(at)) ** 0.35
    const [r, g, b] = boards.toned(at, [170, 139, 105], 0.35, 0)
    c.tint(at, [r, g, b], soft * vein)
    relief(c, at, boards, at, 1.5)
    const [x, y] = grain.bump(at)
    c.bump[at * 2] = (c.bump[at * 2] ?? 0) + x * 0.4
    c.bump[at * 2 + 1] = (c.bump[at * 2 + 1] ?? 0) + y * 0.4
    c.ao[at] = (boards.ao[at] ?? 255) / 255
    c.rough[at] = 0.62 + 0.36 * (boards.rough[at] ?? 255) / 255
  })
  await c.save(folder, 'planks')
}

/** Piedra gris pareja: lajas de piso, techo y escalera. Una repetición = 1,25 m. */
async function stone(folder: string): Promise<void> {
  const SIZE = 1024, c = new Canvas(SIZE, SIZE, SIZE / 1.25), rock = await Scan.load('rock_boulder_dry', SIZE)
  c.each((at) => {
    c.tint(at, rock.toned(at, [143, 146, 150], 0.18, 0.95))
    relief(c, at, rock, at, 1.3)
    c.ao[at] = (rock.ao[at] ?? 255) / 255
    c.rough[at] = 0.86
  })
  await c.save(folder, 'stone')
}

/** Lo que `pieces.py` repite en relieve: filas de sillares por pared y cuánto entran, en metros. */
export const QUOINS = { rows: 8, long: 0.46, short: 0.29 } as const

/** Una pared entera de 3 × 3 m: piedra irregular con junta clara y sillares alternados en las dos puntas. */
async function masonry(folder: string): Promise<void> {
  const SIZE = 1536, METRES = 3, c = new Canvas(SIZE, SIZE, SIZE / METRES)
  const [wall, rock] = await Promise.all([Scan.load('castle_wall_slates', SIZE), Scan.load('rock_face_03', SIZE)])
  const tall = METRES / QUOINS.rows, JOINT = 0.011
  c.each((at, column, row) => {
    const x = (column + 0.5) / SIZE * METRES, y = METRES - (row + 0.5) / SIZE * METRES
    const index = Math.floor(y / tall), left = x < METRES / 2, fromEdge = left ? x : METRES - x
    const reach = (index + (left ? 0 : 1)) % 2 === 0 ? QUOINS.long : QUOINS.short
    const wave = (fbm(x * 9, y * 9 + 40) - 0.5) * 0.045
    const inY = Math.min(y - index * tall, (index + 1) * tall - y), inX = reach - fromEdge
    const inside = Math.min(inX, inY) + wave
    if (inX + wave > -JOINT) {
      const block = fbm(index * 7.3 + (left ? 0.5 : 31.5), 3.7)
      const from = rock.at(column * 1.15 + index * 211, row * 1.15 + (left ? 90 : 700))
      const k = smooth(JOINT * 0.6, JOINT * 1.5, inside)
      const face = rock.toned(from, [102, 104, 107], 0.12, 1.15)
      const edge = 0.74 + 0.26 * smooth(0.008, 0.045, inside)
      const mortar = 0.85 + 0.3 * fbm(x * 40, y * 40)
      const tone = (0.82 + 0.4 * block) * edge
      c.tint(at, [face[0] * tone * k + 148 * mortar * (1 - k), face[1] * tone * k + 145 * mortar * (1 - k), face[2] * tone * k + 138 * mortar * (1 - k)])
      c.height[at] = k * 0.012 + smooth(0, 0.05, inside) * 0.008
      relief(c, at, rock, from, 1.1 * k)
      c.ao[at] = 0.5 + 0.5 * smooth(0, 0.03, inside)
      return
    }
    // La única piedra blanca del escaneo se apaga: repetida en cada pared, canta.
    const light = wall.light(at), calm = light > 1.08 ? 1.08 + (light - 1.08) * 0.3 : light
    const [r, g, b] = wall.toned(at, [131, 131, 131], 0.22, 0)
    c.tint(at, [r, g, b], calm ** 0.8 * (0.9 + 0.2 * fbm(x * 2.3, y * 2.3)))
    relief(c, at, wall, at, 1.05)
    c.ao[at] = 0.45 + 0.55 * (wall.ao[at] ?? 255) / 255
  })
  await c.save(folder, 'masonry')
}

/** Ondas por metro de la chapa acanalada. `pieces.py` les da bulto (`WAVES`). */
export const WAVES = 12

/** Chapa acanalada en cuatro franjas de 1 × 2 m: óxido oscuro, óxido naranja, zinc gastado y pintura amarillenta. */
async function iron(folder: string): Promise<void> {
  const STRIP = 512, H = 1024, W = STRIP * 4, c = new Canvas(W, H, STRIP)
  const [coarse, orange, peeled, spotted, yellow] = await Promise.all([
    Scan.load('rust_coarse_01', H), Scan.load('rusty_metal_05', H), Scan.load('rusty_metal_04', H), Scan.load('rusty_metal_02', H / 2), Scan.load('rusty_metal_03', H),
  ])
  c.each((at, column, row) => {
    const strip = Math.floor(column / STRIP), inside = column - strip * STRIP, x = inside / STRIP, y = row / STRIP
    const wave = Math.cos(x * WAVES * Math.PI * 2 + Math.PI), crest = wave * 0.5 + 0.5
    const streak = fbm(x * WAVES * 2 + strip * 40, y * 2, 0), dirt = fbm(x * 5 + strip * 17, y * 4, 0)
    let paint: [number, number, number]
    const from = coarse.at(inside, row)
    if (strip === 0) paint = coarse.toned(from, [142, 110, 93], 0.3, 0.9)
    else if (strip === 1) {
      const a = orange.toned(orange.at(inside + 130, row), [178, 130, 102], 0.3, 0.75), b = coarse.toned(from, [172, 124, 94], 0.3, 0.9)
      paint = [a[0] * 0.65 + b[0] * 0.35, a[1] * 0.65 + b[1] * 0.35, a[2] * 0.65 + b[2] * 0.35]
    } else if (strip === 2) {
      const a = spotted.toned(spotted.at(inside, row), [140, 134, 127], 0.3, 0.9), b = peeled.toned(peeled.at(inside, row), [124, 95, 80], 0.4, 0.8)
      const k = smooth(0.35, 0.62, dirt * 0.7 + streak * 0.3)
      paint = [a[0] * (1 - k) + b[0] * k, a[1] * (1 - k) + b[1] * k, a[2] * (1 - k) + b[2] * k]
    } else paint = yellow.toned(yellow.at(inside + 300, row), [160, 130, 92], 0.08, 0.8)
    // Tornillos en una cresta de por medio, con su chorreado.
    const step = 2 / WAVES, screwX = (Math.floor(x / step) + 0.25) * step, screwY = 0.12 + 0.5 * Math.round((y - 0.12) / 0.5)
    const away = Math.hypot(x - screwX, y - screwY), below = y - (0.12 + 0.5 * Math.floor((y - 0.12) / 0.5))
    const drip = Math.exp(-(((x - screwX) / 0.007) ** 2)) * Math.max(0, 1 - below / 0.3) * 0.3
    const head = smooth(0.0105, 0.0085, away)
    const shade = (0.76 + 0.28 * crest) * (0.84 + 0.32 * dirt) * (0.9 + 0.2 * streak) * (1 - drip) * (1 - 0.45 * smooth(0.02, 0.01, away) * (1 - head))
    c.tint(at, paint, shade * (1 + head * 0.12))
    relief(c, at, strip === 1 ? orange : coarse, strip === 1 ? orange.at(inside + 130, row) : from, 0.6)
    c.height[at] = crest * 0.0105 + head * 0.003
    c.ao[at] = 0.55 + 0.45 * crest
    c.rough[at] = 0.72 + 0.2 * dirt
    // El juego refleja poco el entorno: un metal pleno se vería negro.
    c.metal[at] = strip === 2 ? 0.16 : 0.06
  })
  await c.save(folder, 'iron')
}

/** Una plancha lisa de 1 m, oxidada, con el canto comido y sus remaches. */
async function plate(folder: string): Promise<void> {
  const SIZE = 1024, c = new Canvas(SIZE, SIZE, SIZE)
  const [skin, rust] = await Promise.all([Scan.load('rusty_metal_04', SIZE), Scan.load('rust_coarse_01', SIZE)])
  const INSET = 0.045, SPACING = 0.125, RADIUS = 0.0125
  c.each((at, column, row) => {
    const x = (column + 0.5) / SIZE, y = (row + 0.5) / SIZE
    const edge = Math.min(x, y, 1 - x, 1 - y)
    const near = (t: number): number => (Math.floor(t / SPACING) + 0.5) * SPACING
    const side = (t: number): number => (t < 0.5 ? INSET : 1 - INSET)
    const rivet = Math.min(Math.hypot(x - side(x), y - near(y)), Math.hypot(x - near(x), y - side(y)))
    const grain = fbm(x * 7 + 3, y * 7 + 11), fine = fbm(x * 38, y * 38 + 5)
    const drop = fbm(near(x) * 57, 4) * 0.55, below = y - INSET
    const streak = below > 0 && below < drop ? Math.exp(-(((x - near(x)) / 0.011) ** 2)) * (1 - below / drop) : 0
    const k = smooth(0.2, 0.75, Math.exp(-edge / 0.035) * 0.9 + Math.exp(-Math.max(0, rivet - RADIUS) / 0.011) * 0.4 + streak * 0.35 + grain * 1.05 + (fine - 0.5) * 0.4)
    const a = skin.toned(at, [138, 119, 106], 0.4, 0.65), b = rust.toned(at, [132, 100, 82], 0.3, 1)
    const dome = clamp(1 - (rivet / RADIUS) ** 2)
    const dark = 1 - 0.45 * Math.exp(-(((rivet - RADIUS * 1.15) / 0.0035) ** 2)) - 0.45 * smooth(0.009, 0, edge)
    c.tint(at, [a[0] * (1 - k) + b[0] * k, a[1] * (1 - k) + b[1] * k, a[2] * (1 - k) + b[2] * k], (0.45 + 0.55 * dark) * (0.86 + 0.28 * grain))
    c.height[at] = Math.sqrt(dome) * 0.0065 - smooth(0.006, 0, edge) * 0.004 + k * fine * 0.0012
    relief(c, at, skin, at, 0.8)
    c.ao[at] = dark
    c.rough[at] = 0.62 + 0.3 * k
    c.metal[at] = 0.14 * (1 - k)
  })
  await c.save(folder, 'plate')
}

/** Material (el nombre va también en el .glb) y quién lo dibuja. */
export const BAKES: Readonly<Record<string, (folder: string) => Promise<void>>> = { brush, straw, planks, stone, masonry, iron, plate }
