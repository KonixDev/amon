/**
 * Arma lo de `assets/ui` que usa la interfaz, a partir de originales que van fuera del repo:
 *   plancha-1.jpg … 3.jpg   los íconos de `assets/icons` por orden alfabético, en 6 × 4, redibujados como grabado sobre negro
 *   silueta.jpg             el cuerpo del inventario, sobre negro
 *   menu.jpg, carga.jpg     las escenas de la entrada y la carga
 *   chapa.jpg               el color de https://polyhaven.com/a/rusty_metal_04: de sus manchas sale el desgaste de la marca
 *   simbolos.jpg            27 símbolos blancos sobre negro, en 7 × 4, en el orden de `SYMBOLS`
 *
 *   bun tools/assets/src/interface.ts <carpeta>
 *   bun tools/assets/src/interface.ts --rayar signal parcel     # sin lámina: el grabado sale del ícono, rayado por código
 */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import type { Sharp } from 'sharp'
import { ARM_ICONS } from './icons.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'

const ENGRAVING_SIZE = 320
const SYMBOL_SIZE = 128
/** El orden es el de `Glyph` en `blood/ui/icons.blood`. Un número es su lugar en la lámina; un trazo, uno dibujado acá. */
const SYMBOLS: readonly (number | string)[] = [
  'M40 40h200v200H40zM272 40h200v200H272zM40 272h200v200H40zM272 272h200v200H272z',
  ...Array.from({ length: 26 }, (_, i) => i),
  'M60 262l62-62 84 84L390 100l62 62-246 246z',
  26,
]

/** Sobre negro, la luz es la opacidad: el color queda parejo y lo negro, transparente. */
async function lightToAlpha(image: Sharp, gain: number): Promise<Sharp> {
  const { data, info } = await image.greyscale().raw().toBuffer({ resolveWithObject: true })
  const out = Buffer.alloc(info.width * info.height * 4)
  for (let i = 0; i < info.width * info.height; i++) {
    const light = data[i * info.channels]!
    // Lo casi negro es ruido del JPEG.
    const alpha = Math.min(255, Math.max(0, light - 14) * gain)
    const shade = alpha === 0 ? 0 : Math.min(255, Math.round(light * 255 / Math.max(alpha, 1)))
    out[i * 4] = shade
    out[i * 4 + 1] = Math.round(shade * 0.985)
    out[i * 4 + 2] = Math.round(shade * 0.94)
    out[i * 4 + 3] = alpha
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } })
}

async function engravings(from: string): Promise<void> {
  const names = readdirSync(join(ASSETS_DIR, 'icons')).filter((file) => file.endsWith('.webp')).map((file) => file.slice(0, -5)).sort()
  const out = ensureDir(join(ASSETS_DIR, 'ui/engravings'))
  await Promise.all(names.map(async (name, i) => {
    // Los de las armas salen de su modelo (`build.ts armicons`).
    if ((ARM_ICONS as readonly string[]).includes(name)) return
    const sheet = join(from, `plancha-${Math.floor(i / 24) + 1}.jpg`)
    const { width = 0, height = 0 } = await sharp(sheet).metadata()
    const [cell, row] = [width / 6, height / 4]
    const side = Math.floor(Math.min(cell, row) * 0.94)
    const left = Math.round((i % 6) * cell + (cell - side) / 2)
    const top = Math.round((Math.floor(i / 6) % 4) * row + (row - side) / 2)
    const image = sharp(sheet).extract({ left, top, width: side, height: side }).resize(ENGRAVING_SIZE, ENGRAVING_SIZE)
    await (await lightToAlpha(image, 2.2)).webp({ quality: 74, alphaQuality: 80 }).toFile(join(out, `${name}.webp`))
  }))
  console.log(`${names.length} grabados`)
}

/** Para un objeto que todavía no está en las láminas: el ícono en tinta clara, con rayas que se ensanchan donde hay sombra. */
async function hatch(name: string): Promise<void> {
  const { data, info } = await sharp(join(ASSETS_DIR, 'icons', `${name}.webp`)).resize(ENGRAVING_SIZE, ENGRAVING_SIZE, { kernel: 'lanczos3' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const size = ENGRAVING_SIZE
  const light = new Float32Array(size * size)
  let [low, high] = [1, 0]
  for (let i = 0; i < size * size; i++) {
    const at = i * info.channels
    light[i] = (data[at]! * 0.3 + data[at + 1]! * 0.59 + data[at + 2]! * 0.11) / 255
    if (data[at + 3]! > 200) { low = Math.min(low, light[i]!); high = Math.max(high, light[i]!) }
  }
  const out = Buffer.alloc(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const [x, y] = [i % size, Math.floor(i / size)]
    const tone = Math.min(1, Math.max(0, (light[i]! - low) / Math.max(high - low, 0.01))) ** 0.75
    // Dos tramas: una siempre, la cruzada solo en lo más oscuro.
    const one = Math.abs(((x + y * 0.55) / 4.2) % 1 - 0.5) * 2
    const two = Math.abs(((x * 0.55 - y + size) / 4.2) % 1 - 0.5) * 2
    const ink = Math.max(one > 0.35 + tone * 0.95 ? 0.62 : 0, tone < 0.35 && two > 0.45 + tone ? 0.55 : 0)
    const shade = Math.round(255 * (0.42 + 0.5 * tone) * (1 - ink))
    out[i * 4] = shade
    out[i * 4 + 1] = Math.round(shade * 0.985)
    out[i * 4 + 2] = Math.round(shade * 0.94)
    out[i * 4 + 3] = data[i * info.channels + 3]!
  }
  await sharp(out, { raw: { width: size, height: size, channels: 4 } }).webp({ quality: 80, alphaQuality: 85 }).toFile(join(ensureDir(join(ASSETS_DIR, 'ui/engravings')), `${name}.webp`))
}

/** Una máscara casi llena, con saltaduras donde la chapa tiene las manchas más oscuras. */
async function worn(from: string): Promise<void> {
  const size = 512
  const flat = sharp(join(from, 'chapa.jpg')).resize(size, size).greyscale()
  const [fine, wide] = await Promise.all([flat.clone().raw().toBuffer(), flat.clone().blur(14).raw().toBuffer()])
  const out = Buffer.alloc(size * size * 4, 255)
  for (let i = 0; i < size * size; i++) out[i * 4 + 3] = Math.max(60, Math.min(255, 255 + (fine[i]! - wide[i]! + 30) * 14))
  await sharp(out, { raw: { width: size, height: size, channels: 4 } }).webp({ quality: 60, alphaQuality: 60 }).toFile(join(ASSETS_DIR, 'ui/worn.webp'))
}

/** Una tira de símbolos cuadrados del mismo tamaño: la hoja de estilos la usa de máscara. */
async function symbols(from: string): Promise<void> {
  const sheet = join(from, 'simbolos.jpg')
  const { width = 0, height = 0 } = await sharp(sheet).metadata()
  const [cell, row] = [Math.floor(width / 7), Math.floor(height / 4)]
  const inner = SYMBOL_SIZE - 6
  const cells = await Promise.all(SYMBOLS.map(async (symbol, i) => {
    // De la lámina se toma solo el dibujo: así todos ocupan lo mismo aunque no estén bien centrados.
    const drawing = typeof symbol === 'string'
      ? sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${inner}" height="${inner}" fill="#fff"><path d="${symbol}"/></svg>`))
      // En dos pasos: en uno solo, sharp ajusta antes de recortar.
      : sharp(await sharp(await sharp(sheet).extract({ left: (symbol % 7) * cell, top: Math.floor(symbol / 7) * row, width: cell, height: row }).toBuffer()).trim({ background: '#000', threshold: 60 }).toBuffer())
        .resize(inner, inner, { fit: 'contain', background: '#000' })
    const light = await drawing.flatten({ background: '#000' }).greyscale().toColourspace('b-w').raw().toBuffer({ resolveWithObject: true })
    const input = Buffer.alloc(inner * inner * 4, 255)
    for (let p = 0; p < inner * inner; p++) input[p * 4 + 3] = Math.min(255, Math.max(0, (light.data[p * light.info.channels]! - 40) * 1.4))
    return { input, raw: { width: inner, height: inner, channels: 4 as const }, left: i * SYMBOL_SIZE + 3, top: 3 }
  }))
  await sharp({ create: { width: SYMBOLS.length * SYMBOL_SIZE, height: SYMBOL_SIZE, channels: 4, background: '#0000' } }).composite(cells).webp({ lossless: true }).toFile(join(ASSETS_DIR, 'ui/symbols.webp'))
  console.log(`${SYMBOLS.length} símbolos`)
}

if (import.meta.main && process.argv[2] === '--rayar') await Promise.all(process.argv.slice(3).map(hatch))
else if (import.meta.main) {
  const from = process.argv[2]
  if (from === undefined) throw new Error('Uso: bun tools/assets/src/interface.ts <carpeta con los originales>')
  const ui = join(ASSETS_DIR, 'ui')
  await Promise.all([
    symbols(from),
    engravings(from),
    worn(from),
    sharp(join(from, 'menu.jpg')).resize(2560).webp({ quality: 80 }).toFile(join(ui, 'menu.webp')),
    sharp(join(from, 'carga.jpg')).resize(2560).webp({ quality: 80 }).toFile(join(ui, 'carga.webp')),
    lightToAlpha(sharp(join(from, 'silueta.jpg')).extract({ left: 960, top: 40, width: 800, height: 1470 }).resize({ height: 980 }), 2.6)
      .then((image) => image.webp({ quality: 78 }).toFile(join(ui, 'body.webp'))),
  ])
}
