import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp, { type Sharp } from 'sharp'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { textureMap } from './polyhaven.ts'

/**
 * Texturas que comparten los edificios de los sitios: `assets/models/sites/textures/<material>_{color,normal,orm}.webp`
 * (2048; la oclusión, a 1024) y la versión chica en `textures/1k/`. Una repetición cubre 2 m y la veta corre en V.
 *
 *   bun tools/assets/src/site-textures.ts [copia]     `copia` = otra carpeta donde dejarlas también
 */
interface SiteMaterial {
  source: string
  /** Escaneos con la veta acostada: se giran para que corra en V. */
  turn?: boolean
  brightness: number
  saturation: number
  tint: readonly [number, number, number]
  /** Cuánto metal es (0 a 1) y corrección de la rugosidad: ganancia y suma. */
  metal?: number
  rough?: readonly [number, number]
  /** Óxido por encima: de dónde sale el color, de dónde la mancha y cuánto cubre. */
  rust?: { color: string; mask: string; cover: number; brightness: number }
}

export const SITE_TEXTURES: Readonly<Record<string, SiteMaterial>> = {
  corrugated_rust: { source: 'worn_corrugated_iron', brightness: 0.82, saturation: 0.3, tint: [1, 1, 0.99], metal: 0.3, rough: [0.8, 0.12], rust: { color: 'rusty_metal_05', mask: 'rusty_metal_04', cover: 0.62, brightness: 0.78 } },
  corrugated_grey: { source: 'worn_corrugated_iron', brightness: 0.95, saturation: 0.3, tint: [0.99, 1, 1.01], metal: 0.35, rough: [0.85, 0.08], rust: { color: 'rusty_metal_05', mask: 'rusty_metal_04', cover: 0.2, brightness: 0.8 } },
  planks_weathered: { source: 'old_planks_02', brightness: 1.2, saturation: 0.5, tint: [0.98, 1, 1.03], rough: [0.9, 0.12] },
  timber_dark: { source: 'dark_wooden_planks', turn: true, brightness: 1.12, saturation: 0.6, tint: [1, 1, 1], rough: [0.9, 0.12] },
  concrete_worn: { source: 'dirty_concrete', brightness: 0.8, saturation: 0.7, tint: [0.98, 1, 1], rough: [0.95, 0.06] },
  concrete_mossy: { source: 'worn_mossy_plasterwall', brightness: 0.75, saturation: 0.95, tint: [0.96, 1, 0.92], rough: [0.95, 0.06] },
  brick_red: { source: 'red_bricks_04', brightness: 0.86, saturation: 0.68, tint: [1, 0.97, 0.96], rough: [0.95, 0.06] },
  metal_rust: { source: 'rust_coarse_01', brightness: 0.9, saturation: 0.72, tint: [1, 0.96, 0.92], metal: 0.2, rough: [0.85, 0.18] },
  metal_painted: { source: 'rusty_metal_04', brightness: 1, saturation: 0.72, tint: [1, 1, 0.98], metal: 0.1, rough: [0.85, 0.12] },
  plaster_damp: { source: 'worn_plaster_wall', brightness: 0.95, saturation: 0.65, tint: [0.97, 1, 0.98], rough: [0.95, 0.06] },
  gravel_ballast: { source: 'gravel_stones', brightness: 1.35, saturation: 0.8, tint: [1.02, 1, 0.97], rough: [0.9, 0.12] },
  wood_sleeper: { source: 'wood_planks_grey', brightness: 0.78, saturation: 0.8, tint: [1.08, 1, 0.9], rough: [0.9, 0.14] },
  whitewash: { source: 'whitewashed_brick', brightness: 0.92, saturation: 0.6, tint: [0.99, 1, 0.99], rough: [0.95, 0.06] },
  rock_quarry: { source: 'rock_face_03', brightness: 0.95, saturation: 0.55, tint: [0.98, 1, 1.01], rough: [0.95, 0.05] },
  canvas_worn: { source: 'hessian_230', brightness: 0.95, saturation: 0.45, tint: [0.98, 1, 0.96], rough: [0.95, 0.06] },
  fabric_pack: { source: 'fabric_leather_02', brightness: 1.25, saturation: 0.45, tint: [1.0, 0.98, 0.94], rough: [0.85, 0.08] },
  stone_rubble: { source: 'stacked_stone_wall', brightness: 0.9, saturation: 0.6, tint: [0.99, 1, 1], rough: [0.95, 0.06] },
  bark_log: { source: 'bark_brown_02', brightness: 0.95, saturation: 0.7, tint: [1, 0.99, 0.96], rough: [0.95, 0.06] },
  asphalt_cracked: { source: 'asphalt_02', brightness: 0.85, saturation: 0.6, tint: [0.98, 1, 1.02], rough: [0.9, 0.1] },
}

const SIDE = 2048
/** Calidad del relieve. Los ásperos, puro grano, pesan el doble que los demás y se aprietan un poco más: la diferencia no se ve ni de cerca. */
const RELIEF = 70
const ROUGH_RELIEF = 60
const ROUGH: readonly string[] = ['gravel_ballast', 'asphalt_cracked', 'concrete_worn', 'concrete_mossy', 'bark_log', 'rock_quarry', 'stone_rubble', 'corrugated_rust', 'corrugated_grey']

async function plane(path: string, side: number, turn: boolean): Promise<Buffer> {
  const image = sharp(path).resize(side, side, { fit: 'fill' }).rotate(turn ? 90 : 0)
  return image.toColourspace('b-w').extractChannel(0).raw({ depth: 'uchar' }).toBuffer()
}
async function rgb(path: string, turn: boolean): Promise<Buffer> {
  return sharp(path).resize(SIDE, SIDE, { fit: 'fill' }).rotate(turn ? 90 : 0).removeAlpha().toColourspace('srgb').raw({ depth: 'uchar' }).toBuffer()
}
const step = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

/** Cuánto óxido hay en cada píxel: lo rojizo del escaneo, corrido hasta cubrir la parte pedida. */
async function rustMask(source: string, cover: number): Promise<Float32Array> {
  const pixels = await rgb(await textureMap(source, 'Diffuse', '2k'), false)
  const red = new Float32Array(SIDE * SIDE)
  for (let i = 0; i < red.length; i++) {
    const [r, g, b] = [pixels[i * 3] ?? 0, pixels[i * 3 + 1] ?? 0, pixels[i * 3 + 2] ?? 0]
    red[i] = (r - b) / 90 + (128 - (r + g + b) / 3) / 260
  }
  const sorted = Float32Array.from(red.filter((_, i) => i % 97 === 0)).sort()
  const edge = sorted[Math.floor(sorted.length * (1 - cover))] ?? 0
  return red.map((v) => step(edge - 0.16, edge + 0.1, v))
}

async function buildOne(name: string, m: SiteMaterial, out: string): Promise<void> {
  const turn = m.turn ?? false
  const [diffuse, normal, ao, rough] = await Promise.all([
    textureMap(m.source, 'Diffuse', '2k'), textureMap(m.source, 'nor_gl', '2k'),
    textureMap(m.source, 'AO', '2k'), textureMap(m.source, 'Rough', '2k'),
  ])
  const base = await sharp(await rgb(diffuse, turn), { raw: { width: SIDE, height: SIDE, channels: 3 } })
    .modulate({ brightness: m.brightness, saturation: m.saturation }).linear([...m.tint], [0, 0, 0]).raw().toBuffer()
  let mask: Float32Array | undefined
  if (m.rust) {
    mask = await rustMask(m.rust.mask, m.rust.cover)
    // El chorreado del escaneo corre acostado: girado, baja por la chapa.
    const rust = await sharp(await rgb(await textureMap(m.rust.color, 'Diffuse', '2k'), true), { raw: { width: SIDE, height: SIDE, channels: 3 } })
      .modulate({ brightness: m.rust.brightness, saturation: 0.72 }).raw().toBuffer()
    const shade = await plane(ao, SIDE, turn)
    for (let i = 0; i < mask.length; i++) {
      const [k, s] = [mask[i] ?? 0, 0.45 + 0.55 * ((shade[i] ?? 255) / 255)]
      for (let c = 0; c < 3; c++) base[i * 3 + c] = Math.round((base[i * 3 + c] ?? 0) * (1 - k) + (rust[i * 3 + c] ?? 0) * s * k)
    }
  }
  const side = SIDE / 2
  const [a, r] = await Promise.all([plane(ao, side, turn), plane(rough, side, turn)])
  const orm = Buffer.alloc(side * side * 3)
  const [gain, add] = m.rough ?? [1, 0]
  for (let i = 0; i < side * side; i++) {
    const at = (Math.floor(i / side) * 2 * SIDE + (i % side) * 2)
    const rusted = mask ? (mask[at] ?? 0) : 0
    orm[i * 3] = a[i] ?? 255
    orm[i * 3 + 1] = Math.min(255, Math.round((r[i] ?? 200) * gain + add * 255 + rusted * 45))
    orm[i * 3 + 2] = Math.round(255 * (m.metal ?? 0) * (1 - rusted * 0.85))
  }
  // Girar el dibujo también gira hacia dónde apuntan las normales: (x, y) → (y, −x).
  const bumps = await rgb(normal, turn)
  if (turn) for (let i = 0; i < SIDE * SIDE; i++) { const [x, y] = [bumps[i * 3] ?? 128, bumps[i * 3 + 1] ?? 128]; bumps[i * 3] = y; bumps[i * 3 + 1] = 255 - x }
  const raw = { raw: { width: SIDE, height: SIDE, channels: 3 as const } }
  const rawHalf = { raw: { width: side, height: side, channels: 3 as const } }
  const save = (image: Sharp, quality: number, path: string): Promise<unknown> => image.webp({ quality, effort: 4, smartSubsample: true }).toFile(path)
  await Promise.all([
    save(sharp(base, raw), 80, join(out, `${name}_color.webp`)),
    save(sharp(bumps, raw), ROUGH.includes(name) ? ROUGH_RELIEF : RELIEF, join(out, `${name}_normal.webp`)),
    save(sharp(orm, rawHalf), 80, join(out, `${name}_orm.webp`)),
    save(sharp(base, raw).resize(side, side), 80, join(out, '1k', `${name}_color.webp`)),
    save(sharp(bumps, raw).resize(side, side), 82, join(out, '1k', `${name}_normal.webp`)),
    save(sharp(orm, rawHalf).resize(side / 2, side / 2), 80, join(out, '1k', `${name}_orm.webp`)),
  ])
  console.log(`sitios: ${name}`)
}

/** El vidrio sucio y el foco encendido no salen de un escaneo: mugre sobre un tono parejo. */
async function buildSpecial(out: string): Promise<void> {
  const side = 1024
  const dirt = await sharp(await textureMap('worn_mossy_plasterwall', 'Diffuse', '2k')).resize(side, side).greyscale().normalise().raw().toBuffer()
  const streak = await sharp(await textureMap('rusty_metal_05', 'Diffuse', '2k')).resize(side, side).rotate(90).greyscale().normalise().raw().toBuffer()
  const glass = Buffer.alloc(side * side * 4)
  const orm = Buffer.alloc(side * side * 3)
  const flat = Buffer.alloc(side * side * 3)
  for (let i = 0; i < side * side; i++) {
    const d = Math.min(1, Math.max(0, 1 - (dirt[i] ?? 0) / 255) * 0.7 + (1 - (streak[i] ?? 0) / 255) * 0.5)
    glass.set([Math.round(46 + 62 * d), Math.round(54 + 58 * d), Math.round(54 + 46 * d), Math.round(255 * (0.3 + 0.6 * step(0.3, 0.95, d)))], i * 4)
    orm.set([255, Math.round(255 * (0.08 + 0.75 * d)), 0], i * 3)
    flat.set([128, 128, 255], i * 3)
  }
  const three = { raw: { width: side, height: side, channels: 3 as const } }
  for (const [folder, size] of [['', side], ['1k', side / 2]] as const) {
    await sharp(glass, { raw: { width: side, height: side, channels: 4 } }).resize(size, size).webp({ quality: 82, alphaQuality: 90 }).toFile(join(out, folder, 'glass_dirty_color.webp'))
    await sharp(orm, three).resize(size, size).webp({ quality: 80 }).toFile(join(out, folder, 'glass_dirty_orm.webp'))
    await sharp(flat, three).resize(64, 64).webp({ quality: 90 }).toFile(join(out, folder, 'glass_dirty_normal.webp'))
    for (const [kind, color] of [['color', { r: 255, g: 206, b: 138 }], ['normal', { r: 128, g: 128, b: 255 }], ['orm', { r: 255, g: 150, b: 0 }]] as const) {
      await sharp({ create: { width: 64, height: 64, channels: 3, background: color } }).webp({ quality: 90 }).toFile(join(out, folder, `lamp_glow_${kind}.webp`))
    }
  }
  console.log('sitios: glass_dirty, lamp_glow')
}

export async function buildSiteTextures(only?: readonly string[]): Promise<string> {
  const out = ensureDir(join(ASSETS_DIR, 'models', 'sites', 'textures'))
  ensureDir(join(out, '1k'))
  // De a tres: cada una abre varias imágenes de 2048.
  const queue = Object.entries(SITE_TEXTURES).filter(([name]) => !only || only.includes(name))
  await Promise.all([0, 1, 2].map(async () => { for (let next = queue.shift(); next; next = queue.shift()) await buildOne(next[0], next[1], out) }))
  if (!only) await buildSpecial(out)
  return out
}

if (import.meta.main) {
  const [copy, ...only] = process.argv.slice(2)
  const out = await buildSiteTextures(only.length > 0 ? only : undefined)
  if (copy && copy !== '-') {
    ensureDir(join(copy, '1k'))
    for (const file of new Bun.Glob('**/*.webp').scanSync(out)) copyFileSync(join(out, file), join(copy, file))
  }
}
