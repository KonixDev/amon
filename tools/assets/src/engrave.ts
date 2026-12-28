/** Pasa el dibujo de un objeto a grabado: tinta clara sobre nada, con la sombra hecha de rayas, como los demás de `ui/engravings`. */
import { join } from 'node:path'
import sharp from 'sharp'

const SIZE = 320
/** Se dibuja al doble y se achica: las rayas quedan parejas. */
const WORK = SIZE * 2
/** Entre raya y raya, en píxeles de trabajo. */
const PITCH = 7.2
/** Color de la tinta. */
const INK = [235, 231, 220] as const

const clamp = (value: number): number => Math.min(1, Math.max(0, value))
const smooth = (from: number, to: number, value: number): number => { const k = clamp((value - from) / (to - from)); return k * k * (3 - 2 * k) }

export async function engrave(png: Buffer, target: string): Promise<void> {
  // El mismo encuadre que el ícono: cuadrado y con un poco de aire.
  const cut = await sharp(png).ensureAlpha().trim({ background: '#0000', threshold: 8 }).png().toBuffer()
  const inner = Math.round(WORK * 0.94)
  const image = sharp(await sharp(cut).resize(inner, inner, { fit: 'contain', background: '#0000' })
    .extend({ top: (WORK - inner) >> 1, left: (WORK - inner) >> 1, bottom: WORK - inner - ((WORK - inner) >> 1), right: WORK - inner - ((WORK - inner) >> 1), background: '#0000' }).png().toBuffer())
  const { data } = await image.clone().raw().toBuffer({ resolveWithObject: true })
  const count = WORK * WORK, light = new Float32Array(count), solid = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    solid[i] = (data[i * 4 + 3] ?? 0) / 255
    light[i] = (0.3 * (data[i * 4] ?? 0) + 0.59 * (data[i * 4 + 1] ?? 0) + 0.11 * (data[i * 4 + 2] ?? 0)) / 255
  }
  // De lo más oscuro a lo más claro de este dibujo: un arma negra también tiene sus luces.
  const seen = [...light].filter((_, i) => (solid[i] ?? 0) > 0.9).sort((a, b) => a - b)
  const low = seen[Math.floor(seen.length * 0.03)] ?? 0, high = seen[Math.floor(seen.length * 0.97)] ?? 1
  const tone = Float32Array.from(light, (value) => 0.12 + 0.88 * clamp((value - low) / Math.max(high - low, 0.05)) ** 0.62)
  const at = (list: Float32Array, x: number, y: number): number => list[Math.min(WORK - 1, Math.max(0, y)) * WORK + Math.min(WORK - 1, Math.max(0, x))] ?? 0
  const out = Buffer.alloc(count * 4)
  for (let y = 0; y < WORK; y++) for (let x = 0; x < WORK; x++) {
    const i = y * WORK + x, body = solid[i] ?? 0
    if (body < 0.02) continue
    // El tono sin el grano de la textura; las rayas ya son el grano.
    let sum = 0, weight = 0
    for (const [dx, dy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]] as const) {
      const k = at(solid, x + dx, y + dy)
      sum += at(tone, x + dx, y + dy) * k
      weight += k
    }
    const shade = weight > 0 ? sum / weight : 0
    const across = at(tone, x + 2, y) - at(tone, x - 2, y), down = at(tone, x, y + 2) - at(tone, x, y - 2)
    const edge = smooth(0.18, 0.5, Math.hypot(across, down))
    // Una sola dirección: en lo oscuro la raya de tinta se afina, pero no se corta.
    const wave = Math.abs(((x * 0.5 + y * 0.866) / PITCH % 1 + 1) % 1 - 0.5) * 2
    const line = smooth(-0.22, 0.22, wave - (0.74 - shade * 1.05))
    // El contorno queda entintado: separa el arma del fondo.
    let rim = 1
    for (const [dx, dy] of [[4, 0], [-4, 0], [0, 4], [0, -4]] as const) rim = Math.min(rim, at(solid, x + dx, y + dy))
    const inked = Math.max(line * (1 - edge * 0.9), (1 - rim) * 0.8)
    const value = 0.13 + 0.87 * inked * (0.55 + 0.45 * shade)
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round((INK[c] ?? 0) * Math.max(value, 0.2))
    out[i * 4 + 3] = Math.round(255 * body * (0.35 + 0.65 * value))
  }
  await sharp(out, { raw: { width: WORK, height: WORK, channels: 4 } }).resize(SIZE, SIZE, { kernel: 'lanczos3' }).webp({ quality: 74, alphaQuality: 80 }).toFile(target)
}

/** Prueba suelta: `bun src/engrave.ts <dibujo.png> <salida.webp>`. */
if (import.meta.main) await engrave(Buffer.from(await Bun.file(join(process.argv[2] ?? '')).arrayBuffer()), process.argv[3] ?? '')
