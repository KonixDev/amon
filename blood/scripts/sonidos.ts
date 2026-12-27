/**
 * Arma `assets/sounds/golpes.bin`: varias tomas de cada golpe, paso y silbido, para que ninguna suene dos veces seguidas.
 * Cada toma junta dos grabaciones de «Impact Sounds» de Kenney (CC0: el cuerpo grave) con lo que les falta, hecho acá: el
 * chasquido del filo, las fibras que se rompen, el tintineo de la piedra. Necesita ffmpeg y la carpeta `Audio/` del paquete.
 *
 *   bun blood/scripts/sonidos.ts <carpeta Audio> [--escuchar <carpeta>]      además deja un .wav por sonido, con todas sus tomas
 *
 * Formato, todo u32 salvo las muestras: «AMS1», muestras por segundo, cantidad; por toma, número de sonido
 * (`amon.client.Sound`) y muestras; al final, las muestras seguidas, i16.
 */
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const RATE = 32_000
const source = process.argv[2]
if (!source) throw new Error('falta la carpeta Audio del paquete')
const listenAt = process.argv.indexOf('--escuchar')

let seed = 20_261_227
const random = (): number => {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
  return (seed >>> 0) / 2 ** 32
}
const between = (a: number, b: number): number => a + (b - a) * random()

type Track = Float32Array<ArrayBuffer>
const blank = (seconds: number): Track => new Float32Array(Math.ceil(seconds * RATE))
const names = readdirSync(source)
/** Las cinco tomas de un nombre; el paquete original escribe `impactWood`, sus copias `impact_wood`. */
const recorded = (name: string): Track[] => names
  .filter((file) => file.toLowerCase().replaceAll('_', '').startsWith(name.toLowerCase().replaceAll('_', '')) && file.endsWith('.ogg')).toSorted()
  .map((file) => {
    const { stdout } = Bun.spawnSync(['ffmpeg', '-v', 'error', '-i', join(source, file), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'])
    const all = new Float32Array(new Uint8Array(stdout).buffer)
    const peak = all.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    // Arranca en el golpe: el silencio de adelante es atraso.
    return all.slice(Math.max(0, all.findIndex((v) => Math.abs(v) > peak * 0.12) - 24))
  })

/** Suma `from` a otra velocidad, con su nivel y una cola que se apaga en `fade` segundos. */
function lay(out: Track, from: Track, gain: number, speed = 1, at = 0, fade = 0): void {
  const start = Math.round(at * RATE)
  for (let i = start; i < out.length; i++) {
    const p = (i - start) * speed
    const k = Math.floor(p)
    if (k + 1 >= from.length) break
    const v = from[k]! + (from[k + 1]! - from[k]!) * (p - k)
    // Donde se corta la grabación, sin clic.
    const end = Math.min(1, (from.length - 1 - p) / 400)
    out[i]! += v * gain * end * (fade > 0 ? Math.exp(-(i - start) / RATE / fade) : 1)
  }
}
/** Ruido por un filtro pasabanda, que se apaga en `fade` segundos. */
function hiss(out: Track, at: number, hertz: number, q: number, fade: number, gain: number, attack = 0): void {
  const w = 2 * Math.PI * Math.min(hertz, RATE * 0.45) / RATE
  const alpha = Math.sin(w) / (2 * q)
  const [b0, a1, a2] = [alpha / (1 + alpha), -2 * Math.cos(w) / (1 + alpha), (1 - alpha) / (1 + alpha)]
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  const start = Math.round(at * RATE)
  for (let i = Math.max(0, start); i < out.length; i++) {
    const t = (i - start) / RATE
    if (t > fade * 8 + attack) break
    const x = random() * 2 - 1
    const y = b0 * (x - x2) - a1 * y1 - a2 * y2
    x2 = x1; x1 = x; y2 = y1; y1 = y
    out[i]! += y * gain * Math.sqrt(q) * 1.6 * (t < attack ? t / attack : Math.exp(-(t - attack) / fade))
  }
}
/** Un modo que suena y se apaga: la madera, la piedra y el metal son varios de estos a la vez. */
function ring(out: Track, at: number, hertz: number, fade: number, gain: number): void {
  const start = Math.round(at * RATE)
  const phase = random() * 6.28
  for (let i = start; i < out.length; i++) {
    const t = (i - start) / RATE
    if (t > fade * 7) break
    out[i]! += Math.sin(2 * Math.PI * hertz * t + phase) * gain * Math.exp(-t / fade) * Math.min(1, t * 2500)
  }
}
/** Pedacitos: chasquidos sueltos cada vez más espaciados. */
function crumbs(out: Track, from: number, to: number, count: number, low: number, high: number, gain: number): void {
  for (let k = 0; k < count; k++) {
    const p = random() ** 1.7
    hiss(out, from + (to - from) * p, between(low, high), 2.5, between(0.0012, 0.005), gain * between(0.35, 1) * (1 - p * 0.7))
  }
}
/** Mismo volumen percibido para todas las tomas de un sonido, sin recortar, y la punta final a cero. */
function finish(out: Track, loud: number): Track {
  let energy = 0
  const window = Math.min(out.length, Math.round(0.12 * RATE))
  for (let i = 0; i < window; i++) energy += out[i]! ** 2
  const gain = loud / Math.sqrt(energy / window + 1e-9)
  const tail = Math.round(0.02 * RATE)
  for (let i = 0; i < out.length; i++) {
    // Las puntas se doblan en vez de cortarse.
    const v = Math.tanh(out[i]! * gain * 1.05) / 1.02
    out[i] = v * Math.min(1, (out.length - 1 - i) / tail)
  }
  return out
}
const makeTakes = (count: number, seconds: number, loud: number, make: (out: Track, k: number) => void): Track[] =>
  Array.from({ length: count }, (_, k) => {
    const out = blank(seconds)
    make(out, k)
    return finish(out, loud)
  })

const pick = (from: Track[], k: number): Track => from[k % from.length]!
const woodHeavy = recorded('impactWood_heavy'), wood = recorded('impactWood_medium'), plank = recorded('impactPlank_medium')
const mining = recorded('impactMining'), metal = recorded('impactMetal_medium'), metalHeavy = recorded('impactMetal_heavy')
const soft = recorded('impactSoft_medium'), punch = recorded('impactPunch_heavy'), light = recorded('impactGeneric_light')
const grass = recorded('footstep_grass'), snow = recorded('footstep_snow'), boards = recorded('footstep_wood'), concrete = recorded('footstep_concrete')

/** Por número de `amon.client.Sound`. */
const bank: [string, number, Track[]][] = [
  ['madera', 7, makeTakes(6, 0.36, 0.23, (out, k) => {
    const pitch = between(0.92, 1.1)
    lay(out, pick(woodHeavy, k), 0.55, pitch)
    lay(out, pick(plank, k + 2), 0.5, pitch * between(0.92, 1.05), 0.001, 0.09)
    // El filo que entra, el tronco que contesta y las fibras que se cortan.
    hiss(out, 0, between(2300, 3100), 0.8, 0.007, 0.95)
    hiss(out, 0.001, between(900, 1250), 1.1, 0.020, 0.62)
    for (const [hertz, fade, gain] of [[215, 0.055, 0.34], [398, 0.040, 0.30], [655, 0.028, 0.24], [1010, 0.017, 0.16]] as const) ring(out, 0.001, hertz * pitch * between(0.97, 1.03), fade, gain)
    crumbs(out, 0.012, 0.16, 9, 1800, 5200, 0.42)
  })],
  ['piedra', 8, makeTakes(6, 0.46, 0.21, (out, k) => {
    const pitch = between(0.93, 1.09)
    lay(out, pick(mining, k), 0.42, between(1.05, 1.25), 0, 0.07)
    lay(out, pick(concrete, k + 1), 0.55, pitch * 0.9)
    hiss(out, 0, between(4200, 5600), 0.8, 0.006, 1.0)
    hiss(out, 0, between(1700, 2300), 1.2, 0.013, 0.6)
    for (const [hertz, fade, gain] of [[1870, 0.021, 0.30], [2960, 0.030, 0.26], [4380, 0.024, 0.18], [6150, 0.016, 0.10]] as const) ring(out, 0, hertz * pitch * between(0.96, 1.04), fade, gain)
    crumbs(out, 0.03, 0.34, 15, 1500, 6000, 0.34)
  })],
  ['mineral', 9, makeTakes(5, 0.55, 0.20, (out, k) => {
    const pitch = between(0.94, 1.08)
    lay(out, pick(metalHeavy, k), 0.42, pitch)
    lay(out, pick(metal, k + 1), 0.45, pitch * between(0.9, 1.0))
    lay(out, pick(mining, k + 3), 0.24, 1.3, 0, 0.06)
    hiss(out, 0, between(5200, 6800), 0.9, 0.006, 0.8)
    // Suena a campana rota: los modos no son múltiplos.
    for (const [hertz, fade, gain] of [[1240, 0.10, 0.17], [2085, 0.13, 0.20], [3420, 0.09, 0.15], [5230, 0.05, 0.09]] as const) ring(out, 0, hertz * pitch * between(0.985, 1.015), fade, gain)
    crumbs(out, 0.03, 0.26, 8, 2400, 6500, 0.24)
  })],
  ['tierra', 6, makeTakes(5, 0.30, 0.19, (out, k) => {
    lay(out, pick(soft, k), 0.7, between(0.9, 1.15))
    lay(out, pick(grass, k + 1), 0.75, between(0.8, 0.95))
    hiss(out, 0, between(420, 620), 0.8, 0.028, 0.55)
    crumbs(out, 0.02, 0.22, 14, 700, 2600, 0.34)
  })],
  ['carne', 10, makeTakes(5, 0.30, 0.21, (out, k) => {
    lay(out, pick(punch, k), 0.75, between(1.0, 1.2), 0, 0.10)
    lay(out, pick(soft, k + 2), 0.35, 1.1)
    hiss(out, 0, between(900, 1300), 0.9, 0.012, 0.45)
    hiss(out, 0.012, between(1900, 2600), 1.6, 0.022, 0.20)
  })],
  ['paso', 0, makeTakes(6, 0.26, 0.15, (out, k) => {
    lay(out, pick(grass, k), 0.75, between(0.9, 1.08), 0, 0.12)
    lay(out, pick(snow, k + 1), 0.30, between(1.1, 1.3), 0, 0.07)
    hiss(out, 0, between(260, 380), 0.8, 0.022, 0.30)
    crumbs(out, 0.02, 0.15, 7, 1400, 3800, 0.15)
  })],
  ['paso en madera', 45, makeTakes(5, 0.22, 0.15, (out, k) => {
    lay(out, pick(boards, k), 0.75, between(0.92, 1.06))
    lay(out, pick(wood, k + 1), 0.16, between(0.8, 0.95))
    hiss(out, 0, between(700, 1000), 0.9, 0.012, 0.22)
  })],
  ['paso en piedra', 46, makeTakes(5, 0.18, 0.15, (out, k) => {
    lay(out, pick(concrete, k), 0.8, between(0.9, 1.06))
    hiss(out, 0, between(1500, 2300), 0.8, 0.010, 0.28)
    crumbs(out, 0.012, 0.10, 6, 1800, 4600, 0.15)
  })],
  ['aire', 1, makeTakes(5, 0.27, 0.12, (out) => {
    // Sube y baja con el arco del brazo, en tres bandas que no van del todo juntas.
    hiss(out, 0, between(520, 680), 1.1, 0.045, 0.7, 0.085)
    hiss(out, between(0.008, 0.02), between(1050, 1350), 1.4, 0.035, 0.6, 0.085)
    hiss(out, between(0.02, 0.035), between(2300, 2900), 1.4, 0.024, 0.28, 0.075)
  })],
  ['marca', 44, makeTakes(3, 0.42, 0.15, (out, k) => {
    // Un toque de madera dura con brillo: en la racha sube medio tono por acierto.
    lay(out, pick(light, k), 0.30, 1.5)
    for (const [hertz, fade, gain] of [[784, 0.10, 0.42], [1568, 0.075, 0.22], [2352, 0.045, 0.14], [3140, 0.030, 0.07]] as const) ring(out, 0, hertz * between(0.998, 1.002), fade, gain)
    hiss(out, 0, 5200, 1.0, 0.004, 0.35)
  })],
  ['juntar', 18, makeTakes(4, 0.14, 0.12, (out, k) => {
    lay(out, pick(light, k + 1), 0.5, between(0.75, 0.95))
    lay(out, pick(snow, k), 0.35, 1.5, 0.008, 0.035)
  })],
]

const rows = bank.flatMap(([, sound, list]) => list.map((samples) => ({ sound, samples })))
const header = new Uint32Array(3 + rows.length * 2)
header.set([0x31534d41, RATE, rows.length])
rows.forEach(({ sound, samples }, i) => { header.set([sound, samples.length], 3 + i * 2) })
const pcm = Int16Array.from(rows.flatMap(({ samples }) => Array.from(samples, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32_767))))
const out = join(import.meta.dir, '../../assets/sounds')
mkdirSync(out, { recursive: true })
await Bun.write(join(out, 'golpes.bin'), new Blob([header, pcm]))
console.log(`golpes.bin: ${rows.length} tomas, ${Math.round((header.byteLength + pcm.byteLength) / 1024)} KB`)

if (listenAt > 0) {
  const folder = process.argv[listenAt + 1]!
  mkdirSync(folder, { recursive: true })
  for (const [name, , list] of bank) {
    const gap = blank(0.25)
    const all = Float32Array.from(list.flatMap((t) => [...t, ...gap]))
    const raw = join(folder, 'crudo.f32')
    await Bun.write(raw, all)
    Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', raw, join(folder, `${name.replaceAll(' ', '-')}.wav`)])
    await Bun.file(raw).delete()
  }
}
