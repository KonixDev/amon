/** Lámina de revisión: `bun src/review.ts <salida.jpg> <ancho de celda> [--icons] nombre...`. Sin `--icons`, los modelos en grande; `nombre@2` es su LOD2. */
import { join } from 'node:path'
import sharp from 'sharp'
import { drawWithPage } from './icons.ts'
import { ASSETS_DIR } from './paths.ts'

const [out = '', cellText = '320', ...rest] = process.argv.slice(2)
const icons = rest.includes('--icons')
const names = rest.filter((name) => name !== '--icons')
const cell = Number(cellText)
const images = new Map<string, Buffer>()
if (icons) for (const name of names) images.set(name, Buffer.from(await Bun.file(join(ASSETS_DIR, 'icons', `${name}.webp`)).arrayBuffer()))
else await drawWithPage(names, async (name, png) => { images.set(name, await sharp(png).trim().toBuffer()) })

const columns = Math.min(names.length, Math.max(1, Math.floor(1500 / cell)))
const label = 16
const gap = 6
const pitch = { x: cell + gap, y: cell + label + gap }
const tiles = await Promise.all(names.map(async (name, i) => {
  const left = (i % columns) * pitch.x + gap, top = Math.floor(i / columns) * pitch.y + gap
  const image = await sharp(images.get(name)).resize(cell, cell, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
  const back = Buffer.from(`<svg width="${cell}" height="${cell + label}"><rect width="${cell}" height="${cell}" rx="4" fill="#0c1417" fill-opacity="0.64" stroke="#fff" stroke-opacity="0.12"/><text x="3" y="${cell + 12}" font-size="11" font-family="sans-serif" fill="#fff">${name}</text></svg>`)
  return [{ input: back, left, top }, { input: image, left, top }]
}))
// Detrás de la barra se ve el mundo: un verde grisáceo de pasto.
await sharp({ create: { width: columns * pitch.x + gap, height: Math.ceil(names.length / columns) * pitch.y + gap, channels: 3, background: '#6d7560' } })
  .composite(tiles.flat()).jpeg({ quality: 88 }).toFile(out)
