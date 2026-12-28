/**
 * Arma `assets/sounds/armas.bin`: disparos, recargas, impactos de bala y vainas, a partir de grabaciones CC0.
 *
 *   bun blood/scripts/disparos.ts <carpeta con las fuentes> [--escuchar <carpeta>] [--medir]
 *
 * En la carpeta: `s1/` con «Prepared SFX Library» (The Free Firearm Sound Library, descomprimida), `s4/` con «ShotgunSounds» y
 * los `S2-*.wav`, `S3-*.wav` y `S5-*.wav`; los enlaces están en `assets/CREDITOS.md`. No van al repo. Necesita ffmpeg.
 * `--escuchar` deja un .wav por sonido con todas sus tomas; `--medir`, volumen y pico de cada una.
 *
 * Cada disparo sale en capas, que el cliente suma según dónde está quien escucha (`client/game/shots.blood`): de cerca (golpe seco
 * y cuerpo), la cola al aire libre o la de un cuarto, a media distancia (otro micrófono, no la misma toma más bajita) y de lejos.
 *
 * Formato, todo u32: «AMS2» y cantidad; por toma, número de sonido (`amon.client.Sound`), muestras, muestras por segundo y paso
 * inicial del compresor; después, las tomas seguidas en IMA ADPCM de 4 bits, el nibble bajo primero, cada una en bytes enteros.
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const RATE = 32_000
/** Las colas y lo lejano no tienen agudos: a la mitad pesan la mitad. */
const LOW_RATE = 16_000
const from = process.argv[2]
if (!from || from.startsWith('--')) throw new Error('falta la carpeta con las fuentes')
const option = (name: string): string | undefined => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }

let seed = 13_111_227
const random = (): number => {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
  return (seed >>> 0) / 2 ** 32
}
const between = (a: number, b: number): number => a + (b - a) * random()

type Track = Float32Array<ArrayBuffer>
const blank = (seconds: number): Track => new Float32Array(Math.ceil(seconds * RATE))
const peakOf = (x: Track): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
const scaled = (x: Track, k: number): Track => x.map((v) => v * k)

// ——— Fuentes ———

const files = new Map<string, Track>()
/** Un canal de un archivo; los de «near» y «mid» tienen dos micrófonos en lugares distintos, así que son dos tomas. */
function decode(path: string, channel: 0 | 1 | 'mix' = 'mix'): Track {
  const key = `${path}|${channel}`
  const known = files.get(key)
  if (known) return known
  const pan = channel === 'mix' ? ['-ac', '1'] : ['-af', `pan=mono|c0=c${channel}`]
  const { stdout } = Bun.spawnSync(['ffmpeg', '-v', 'error', '-i', join(from!, path), ...pan, '-ar', String(RATE), '-f', 'f32le', '-'])
  if (stdout.length === 0) throw new Error(`no se pudo leer ${path}`)
  const track = new Float32Array(new Uint8Array(stdout).buffer)
  files.set(key, track)
  return track
}
/** Un tiro: desde su primer golpe cerca de `at`, sin el silencio de antes, que es atraso. */
function shot(gun: string, file: string, channel: 0 | 1, at: number, seconds: number): Track {
  const all = decode(`s1/Prepared SFX Library/${gun}/${file}P.wav`, channel)
  const first = Math.max(0, Math.round((at - 0.04) * RATE))
  const zone = all.slice(first, first + Math.round(0.12 * RATE))
  const top = peakOf(zone)
  const start = first + Math.max(0, zone.findIndex((v) => Math.abs(v) > top * 0.10) - 20)
  const out = all.slice(start, start + Math.round(seconds * RATE))
  const level = peakOf(out)
  return out.map((v, i) => v / level * Math.min(1, i / 16))
}
/** Un pedazo de otra grabación, con el pico en 1 y las puntas fundidas. */
function cut(path: string, a: number, b: number): Track {
  const part = decode(path).slice(Math.round(a * RATE), Math.round(b * RATE))
  const top = peakOf(part)
  return part.map((v, i) => v / top * Math.min(1, i / 40, (part.length - 1 - i) / 300))
}
/** Las tomas de golpes que ya están en el juego: la base de los impactos. */
const struck = new Map<number, Track[]>()
{
  const data = await Bun.file(join(import.meta.dir, '../../assets/sounds/golpes.bin')).arrayBuffer()
  const head = new Uint32Array(data, 0, 3)
  let at = 12 + head[2]! * 8
  for (const [sound, samples] of Array.from({ length: head[2]! }, (_, i) => new Uint32Array(data, 12 + i * 8, 2) as unknown as [number, number])) {
    const pcm = Float32Array.from(new Int16Array(data.slice(at, at + samples * 2)), (v) => v / 32_768)
    struck.set(sound, [...struck.get(sound) ?? [], scaled(pcm, 1 / peakOf(pcm))])
    at += samples * 2
  }
}
const hit = (sound: number, k: number): Track => { const all = struck.get(sound)!; return all[k % all.length]! }

// ——— Herramientas ———

type Kind = 'low' | 'high' | 'band' | 'bell'
/** Filtro de dos polos (RBJ). `gain`, en decibeles, solo para `bell`. */
function filter(x: Track, kind: Kind, hertz: number, q = 0.707, gain = 0): Track {
  const w = 2 * Math.PI * Math.min(hertz, RATE * 0.47) / RATE
  const cos = Math.cos(w), alpha = Math.sin(w) / (2 * q), a = 10 ** (gain / 40)
  const [b0, b1, b2, a0, a1, a2] = kind === 'low' ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha]
    : kind === 'high' ? [(1 + cos) / 2, -1 - cos, (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha]
      : kind === 'band' ? [alpha, 0, -alpha, 1 + alpha, -2 * cos, 1 - alpha]
        : [1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a]
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  return x.map((v) => {
    const y = (b0! * v + b1! * x1 + b2! * x2 - a1! * y1 - a2! * y2) / a0!
    x2 = x1; x1 = v; y2 = y1; y1 = y
    return y
  })
}
/** Suma `src` a otra velocidad desde `at` segundos; `fade` = segundos en los que se apaga. */
function lay(out: Track, src: Track, gain: number, speed = 1, at = 0, fade = 0): void {
  const start = Math.round(at * RATE)
  for (let i = start; i < out.length; i++) {
    const p = (i - start) * speed, k = Math.floor(p)
    if (k + 1 >= src.length) break
    const v = src[k]! + (src[k + 1]! - src[k]!) * (p - k)
    out[i]! += v * gain * Math.min(1, (src.length - 1 - p) / 200) * (fade > 0 ? Math.exp(-(i - start) / RATE / fade) : 1)
  }
}
function hiss(out: Track, at: number, hertz: number, q: number, fade: number, gain: number, attack = 0): void {
  const count = Math.min(out.length - Math.round(at * RATE), Math.round((attack + fade * 8) * RATE))
  if (count <= 0) return
  const noise = filter(Float32Array.from({ length: count }, () => random() * 2 - 1), 'band', hertz, q)
  const start = Math.round(at * RATE)
  noise.forEach((v, i) => {
    const t = i / RATE
    out[start + i]! += v * gain * Math.sqrt(q) * 1.6 * (t < attack ? t / attack : Math.exp(-(t - attack) / fade))
  })
}
function ring(out: Track, at: number, hertz: number, fade: number, gain: number, to = hertz): void {
  let phase = random() * 6.28
  const start = Math.round(at * RATE)
  for (let i = Math.max(0, start); i < out.length; i++) {
    const t = (i - start) / RATE
    if (t > fade * 7) break
    phase += 2 * Math.PI * (to + (hertz - to) * Math.exp(-t / (fade * 0.8))) / RATE
    out[i]! += Math.sin(phase) * gain * Math.exp(-t / fade) * Math.min(1, t * 2500)
  }
}
function crumbs(out: Track, a: number, b: number, count: number, low: number, high: number, gain: number): void {
  for (let k = 0; k < count; k++) {
    const p = random() ** 1.6
    hiss(out, a + (b - a) * p, between(low, high), 2.5, between(0.0012, 0.005), gain * between(0.35, 1) * (1 - p * 0.7))
  }
}
/** El rebote de una bala: un silbido que cae y se va. */
function whine(out: Track, at: number, high: number, low: number, seconds: number, gain: number): void {
  const start = Math.round(at * RATE), count = Math.min(out.length - start, Math.round(seconds * RATE))
  let phase = 0
  const flutter = between(38, 62)
  for (let i = 0; i < count; i++) {
    const t = i / count
    phase += 2 * Math.PI * high * (low / high) ** (t ** 0.8) / RATE
    const shape = Math.min(1, t * 12) * (1 - t) ** 1.7
    out[start + i]! += (Math.sin(phase) + 0.45 * Math.sin(phase * 2.01)) * gain * shape * (0.72 + 0.28 * Math.sin(2 * Math.PI * flutter * i / RATE))
  }
}
/** Aprieta los picos: más cuerpo con el mismo tope. */
const squash = (x: Track, drive: number): Track => { const top = Math.tanh(drive); return x.map((v) => Math.tanh(v * drive) / top) }
const ending = (x: Track, seconds: number): Track => { const n = seconds * RATE; return x.map((v, i) => v * Math.min(1, (x.length - 1 - i) / n)) }

/** Cuánto se oye: el tramo más fuerte de un octavo de segundo, con el peso del oído (K, BS.1770), en decibeles. */
function loudness(x: Track): number {
  const heard = filter(filter(x, 'high', 38, 0.5), 'bell', 4500, 0.4, 4)
  const window = Math.round(RATE / 8)
  let sum = 0, top = 0
  for (let i = 0; i < Math.max(heard.length, window); i++) {
    sum += (heard[i] ?? 0) ** 2 - (i >= window ? heard[i - window]! ** 2 : 0)
    top = Math.max(top, sum)
  }
  return 10 * Math.log10(top / window + 1e-12)
}
/** Todos al mismo volumen; si no entra, se aprietan los picos hasta que entre. */
function level(x: Track, target: number, top = 0.97): Track {
  let out = scaled(x, 1 / peakOf(x))
  for (let k = 0; k < 14; k++) {
    const want = 10 ** ((target - loudness(out)) / 20)
    out = scaled(out, want)
    const peak = peakOf(out)
    if (peak <= top) return out
    out = scaled(squash(scaled(out, 1 / peak), Math.min(3, 0.35 + peak / top)), top)
    if (Math.abs(loudness(out) - target) < 0.3) return out
  }
  return out
}

// ——— Disparos ———

type Source = readonly [gun: string, file: string, channel: 0 | 1, at: number]
interface Gun {
  name: string
  near: readonly Source[]
  mid: readonly Source[]
  /** Golpe grave que se siente en el pecho: hertz, cuánto dura y cuánto se suma. */
  thump: readonly [hertz: number, fade: number, gain: number]
  /** El cuerpo: cuánto aire revuelto queda atrás del golpe, cuánto tarda en irse y hasta qué agudos llega. */
  body: readonly [gain: number, fade: number, bright: number]
  /** Cuánto filo se le suma al primer golpe. */
  crack: number
  drive: number
  /** Segundos de la toma de cerca y de la cola. */
  seconds: number
  tail: number
  tune: readonly (readonly [hertz: number, q: number, gain: number])[]
  /** Lo que se mueve adentro del arma: después del tiro y cuánto se oye. */
  works?: readonly [at: number, gain: number]
  /** Hueco del caño: hertz y cuánto resuena. */
  pipe?: readonly (readonly [hertz: number, gain: number])[]
}
const L = 0, R = 1
const GUNS: readonly Gun[] = [
  { // Walther PPQ, 9 mm: seca y rápida.
    name: 'pistola', near: [['Walther PPQ', 'X_39', L, 1.41], ['Walther PPQ', 'X_39', R, 6.44], ['Walther PPQ', 'X_39', L, 10.66], ['Walther PPQ', 'X_39', R, 1.41]],
    mid: [['Walther PPQ', 'X_31', L, 1.08], ['Walther PPQ', 'X_31', R, 5.24], ['Walther PPQ', 'X_31', L, 5.24]],
    thump: [124, 0.024, 0.16], body: [0.55, 0.020, 4200], crack: 0.9, drive: 1.5, seconds: 0.40, tail: 1.2, tune: [[80, 0.7, -3], [1500, 0.8, 5]], works: [0.030, 0.16],
  },
  { // Mossberg de un tiro y Benelli, por un caño corto: hueca y desprolija.
    name: 'pistola de caño', near: [['Mossberg', 'N_30', L, 1.70], ['Nova', 'O_21', R, 0.43], ['Mossberg', 'N_30', R, 4.96], ['Nova', 'O_21', L, 3.46]],
    mid: [['Mossberg', 'N_26', L, 0.79], ['Mossberg', 'N_26', R, 4.57], ['Mossberg', 'N_26', L, 7.95]],
    thump: [92, 0.036, 0.22], body: [0.85, 0.034, 2200], crack: 0.45, drive: 2.0, seconds: 0.46, tail: 1.3, tune: [[430, 1.1, 5], [4200, 0.7, -4]], pipe: [[236, 0.26], [512, 0.20], [905, 0.12]],
  },
  { // Carl Gustav M45, 9 mm a cerrojo abierto: opaca, corta y con traqueteo.
    name: 'subfusil', near: [['Carl Gustav M45', 'G_31', L, 0.31], ['Carl Gustav M45', 'G_31', R, 3.50], ['Carl Gustav M45', 'G_31', L, 6.72], ['Carl Gustav M45', 'G_31', R, 0.31], ['Carl Gustav M45', 'G_31', L, 3.50]],
    mid: [['Carl Gustav M45', 'G_20', L, 0.34], ['Carl Gustav M45', 'G_20', R, 2.25], ['Carl Gustav M45', 'G_20', L, 5.26]],
    thump: [132, 0.020, 0.13], body: [0.45, 0.017, 3200], crack: 0.5, drive: 1.5, seconds: 0.30, tail: 1.0, tune: [[850, 0.9, 4], [6500, 0.7, -3]], works: [0.044, 0.30],
  },
  { // AK-47, 7,62 × 39: golpe pesado en los medios graves.
    name: 'fusil automático', near: [['AK-47', 'C_28', L, 0.61], ['AK-47', 'C_28', R, 3.25], ['AK-47', 'C_28', L, 6.02], ['AK-47', 'C_28', R, 9.15], ['AK-47', 'C_28', L, 3.25]],
    mid: [['AK-47', 'C_31', L, 0.34], ['AK-47', 'C_31', R, 4.40], ['AK-47', 'C_34', L, 5.17]],
    thump: [98, 0.028, 0.20], body: [0.75, 0.027, 3400], crack: 1.1, drive: 2.0, seconds: 0.36, tail: 1.3, tune: [[70, 0.7, -3], [230, 0.9, 4], [1900, 0.8, 4]], works: [0.052, 0.18],
  },
  { // Winchester Model 12 y Charles Daly, calibre 12: la más ancha y grave.
    name: 'escopeta', near: [['Model 12', 'K_22', L, 0.84], ['CD', 'H_21', R, 0.46], ['Model 12', 'K_22', R, 7.45], ['CD', 'H_21', L, 3.08]],
    mid: [['Model 12', 'K_17', L, 0.91], ['CD', 'H_16', R, 0.60], ['Model 12', 'K_17', R, 7.05]],
    thump: [68, 0.052, 0.34], body: [1.0, 0.048, 2000], crack: 0.6, drive: 2.2, seconds: 0.58, tail: 1.5, tune: [[90, 0.8, -3], [340, 0.8, 5]],
  },
  { // Mosin Nagant, 7,62 × 54: un latigazo y una cola larga.
    name: 'fusil de cerrojo', near: [['Mosin Nagant', 'M_21', L, 1.03], ['Mosin Nagant', 'M_21', R, 5.01], ['Mosin Nagant', 'M_21', L, 9.15], ['Mosin Nagant', 'M_21', R, 14.13]],
    mid: [['Mosin Nagant', 'M_26', L, 1.14], ['Mosin Nagant', 'M_26', R, 6.10], ['Mosin Nagant', 'M_26', L, 10.74]],
    thump: [84, 0.036, 0.17], body: [0.75, 0.034, 5200], crack: 1.6, drive: 1.9, seconds: 0.55, tail: 1.9, tune: [[80, 0.7, -5], [900, 0.8, 3], [3600, 0.8, 6]],
  },
]
const clack = cut('S2-assaultriflereload1_0.wav', 1.19, 1.30)

function near(gun: Gun, k: number): Track {
  const take = shot(...gun.near[k]!, gun.seconds)
  let out: Track = take
  for (const [hertz, q, gain] of gun.tune) out = filter(out, 'bell', hertz, q, gain)
  out = scaled(out, 1 / peakOf(out))
  // El filo: solo los agudos de los primeros milisegundos.
  const edge = filter(take, 'high', 2600)
  out = out.map((v, i) => v + edge[i]! * gun.crack * Math.exp(-i / RATE / 0.007))
  const [air, linger, bright] = gun.body
  const cloud = filter(filter(blank(linger * 7).map(() => random() * 2 - 1), 'low', bright), 'high', 220).map((v, i) => v * Math.exp(-i / RATE / linger) * Math.min(1, i / 60))
  const burst = convolve(ending(take.slice(0, Math.round(0.006 * RATE)), 0.003), cloud, gun.seconds)
  lay(out, burst, air / peakOf(burst))
  const [hertz, fade, gain] = gun.thump
  const pitch = between(0.96, 1.05)
  ring(out, 0.0015, hertz * 1.9 * pitch, fade, gain, hertz * 0.55 * pitch)
  for (const [tone, loud] of gun.pipe ?? []) ring(out, 0.001, tone * pitch, 0.016, loud)
  out = squash(out, gun.drive)
  if (gun.works) lay(out, filter(clack, 'high', 700), gun.works[1], between(1.05, 1.25), gun.works[0] * between(0.92, 1.1), 0.05)
  // Lo que sigue lo pone la cola, que cambia con el lugar.
  return ending(out, gun.seconds * 0.55)
}
/** El mismo tiro rebotando en el campo: la grabación después del golpe, levantada. Va sumada a la de cerca, así que entra de a poco. */
function openTail(gun: Gun, k: number): Track {
  const take = shot(...gun.near[k * 2]!, gun.tail)
  const far = shot(...gun.mid[k]!, gun.tail)
  const out = filter(filter(take, 'low', 4200), 'high', 70)
  const other = filter(filter(far, 'low', 2600), 'high', 70)
  // Compresión lenta: lo que queda del tiro baja mucho menos de lo que bajó de verdad.
  let env = 0
  return ending(out.map((v, i) => {
    const x = v * 0.8 + other[i]! * 0.7, t = i / RATE
    env = Math.max(Math.abs(x), env * Math.exp(-1 / RATE / 0.03))
    return x / (0.05 + env) ** 0.55 * Math.min(1, Math.max(0, (t - 0.035) / 0.11)) * Math.exp(-t / (gun.tail * 0.42))
  }), 0.3)
}
/** Respuesta de un lugar: rebotes sueltos y después una nube que se apaga, cada vez más opaca. */
function space(seconds: number, decay: number, early: readonly number[], bright: number, dull: number): Track {
  const out = blank(seconds)
  const a = filter(out.map(() => random() * 2 - 1), 'low', bright), b = filter(out.map(() => random() * 2 - 1), 'low', dull)
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE, bend = Math.min(1, t / (decay * 1.2))
    out[i] = (a[i]! * (1 - bend) + b[i]! * bend * 1.6) * Math.exp(-t / decay) * Math.min(1, t / 0.012) * 0.10
  }
  early.forEach((t, n) => { out[Math.round(t * RATE)]! += (n % 2 ? -1 : 1) * 0.75 * 0.82 ** n })
  return out
}
function convolve(x: Track, ir: Track, seconds: number): Track {
  const out = blank(seconds)
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!
    if (Math.abs(v) < 1e-4) continue
    const end = Math.min(ir.length, out.length - i)
    for (let k = 0; k < end; k++) out[i + k]! += v * ir[k]!
  }
  return out
}
const ROOMS = [space(0.75, 0.115, [0.0062, 0.0091, 0.0137, 0.0178, 0.0236, 0.031], 5200, 1700), space(0.75, 0.135, [0.0049, 0.0113, 0.0151, 0.0212, 0.0273, 0.036], 4600, 1500)]
function roomTail(gun: Gun, k: number): Track {
  const dry = near(gun, k + 1).slice(0, Math.round(0.07 * RATE))
  return ending(filter(convolve(ending(dry, 0.02), ROOMS[k % 2]!, 0.75), 'high', 90), 0.2)
}
function mid(gun: Gun, k: number): Track {
  let out = shot(...gun.mid[k]!, 1.05)
  for (const [hertz, q, gain] of gun.tune) out = filter(out, 'bell', hertz, q, gain * 0.7)
  const [hertz, fade, gain] = gun.thump
  out = filter(out, 'low', 6200)
  ring(out, 0.001, hertz * 1.5, fade, gain * 0.7, hertz * 0.6)
  let env = 0
  // El eco del campo, un poco más presente que en la toma.
  return ending(squash(out, 1.6).map((v) => {
    env = Math.max(Math.abs(v), env * Math.exp(-1 / RATE / 0.05))
    return v / (0.10 + env) ** 0.35
  }), 0.45)
}
/** Detrás de las lomas: queda el bombo y un rodar que vuelve dos o tres veces. */
const HILLS = [[0, 0.21, 0.47, 0.83], [0, 0.27, 0.55, 0.96]].map((bounces, n) => {
  const out = blank(1.9)
  const cloud = filter(filter(out.map(() => random() * 2 - 1), 'low', 1300), 'high', 110)
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    let v = 0
    for (const [k, at] of bounces.entries()) if (t >= at) v += Math.min(1, (t - at) / (0.01 + k * 0.03)) * Math.exp(-(t - at) / (0.10 + 0.06 * k)) * 0.62 ** k
    out[i] = cloud[i]! * v * 0.055
  }
  out[4 + n]! += 1
  return out
})
function far(gun: Gun, k: number): Track {
  // Con medios: si solo quedan graves, se confunde con el viento.
  const dry = filter(filter(filter(shot(...gun.mid[k]!, 0.16), 'low', 2800), 'low', 3600), 'bell', 800, 0.7, 5)
  const [hertz, fade, gain] = gun.thump
  ring(dry, 0.001, hertz * 1.4, fade * 1.3, gain * 0.5, hertz * 0.6)
  return ending(convolve(ending(dry, 0.06), HILLS[k % 2]!, 1.9), 0.6)
}

// ——— Lo demás ———

const mixed = (seconds: number, build: (out: Track) => void, soft = 0.03): Track => { const out = blank(seconds); build(out); return ending(out, soft) }
const takes = (count: number, build: (k: number) => Track): Track[] => Array.from({ length: count }, (_, k) => build(k))

const s2rifle = 'S2-assaultriflereload1_0.wav', s2gun = 'S2-gunreload1.wav', s2pump = 'S2-shotguncock_0.wav', s3 = 'S3-reload.wav'
const shells = 's4/ShotgunSounds'
const parts = {
  pistolOut: cut(s3, 0.09, 0.24), pistolIn: cut(s3, 0.585, 0.80), slideBack: cut(s3, 1.035, 1.165), slideHome: cut(s3, 1.17, 1.50), slideHome2: cut(s2gun, 1.265, 1.55),
  gunOut: cut(s2gun, 0.05, 0.30), gunIn: cut(s2gun, 0.175, 0.46),
  rifleOut: cut(s2rifle, 0.225, 0.42), rifleSeat: cut(s2rifle, 0.045, 0.20), rifleBack: cut(s2rifle, 1.025, 1.185), rifleHome: cut(s2rifle, 1.19, 1.52),
  clip1: cut('S5-clipload1.wav', 0.02, 0.25), clip2: cut('S5-clipload2.wav', 0.055, 0.20), round: cut('S5-singlebullet1.wav', 0.10, 0.28),
  pumpBack: cut(s2pump, 0.04, 0.20), pumpHome: cut(s2pump, 0.21, 0.46), rackBack: cut(`${shells}/Rack.mp3`, 0.61, 0.80), rackHome: cut(`${shells}/Rack.mp3`, 0.81, 1.08),
  shell1: cut(`${shells}/First Shell.mp3`, 0.35, 0.72), shell2: cut(`${shells}/Subsequent Shells.mp3`, 0.67, 1.0), shell3: cut(`${shells}/4 Shell Reload.mp3`, 2.20, 2.52),
}
type Layer = readonly [part: Track, gain: number, speed: number, at?: number]
/** Tres tomas de un ruido de manos: mismas piezas, con otro tono, otro orden de milímetros y otro peso. */
const handled = (seconds: number, layers: readonly Layer[], extra?: (out: Track, k: number) => void): Track[] => takes(3, (k) => mixed(seconds, (out) => {
  const pitch = [1, 0.955, 1.05][k]!
  for (const [part, gain, speed, at = 0] of layers) lay(out, part, gain * between(0.85, 1.12), speed * pitch * between(0.985, 1.015), at * between(0.9, 1.15))
  extra?.(out, k)
}))
const thud = (hertz: number, gain: number, at = 0) => (out: Track): void => { ring(out, at, hertz * 1.5, 0.022, gain, hertz) }

/** Números de `amon.client.Sound`: van también en `client/game/shots.blood`. */
const SHOT = 78, HANDS = 108, HARD = 134
const bank: Array<readonly [name: string, sound: number, rate: number, list: Track[]]> = []
GUNS.forEach((gun, g) => {
  const id = SHOT + g * 5
  bank.push([`${gun.name}, cerca`, id, RATE, takes(gun.near.length, (k) => level(near(gun, k), -10.5))])
  bank.push([`${gun.name}, media distancia`, id + 1, RATE, takes(3, (k) => level(mid(gun, k), -13))])
  bank.push([`${gun.name}, lejos`, id + 2, LOW_RATE, takes(2, (k) => level(far(gun, k), -14))])
  bank.push([`${gun.name}, cola afuera`, id + 3, LOW_RATE, takes(2, (k) => level(openTail(gun, k), -19))])
  bank.push([`${gun.name}, cola adentro`, id + 4, LOW_RATE, takes(2, (k) => level(roomTail(gun, k), -15))])
})
const hands: ReadonlyArray<readonly [string, number, Track[]]> = [
  ['pistola: sale el cargador', -22, handled(0.20, [[parts.pistolOut, 0.9, 1], [parts.gunOut, 0.35, 1.1, 0.01]])],
  ['pistola: entra el cargador', -19, handled(0.24, [[parts.pistolIn, 0.9, 1], [parts.clip2, 0.4, 1.05, 0.045]], thud(170, 0.25, 0.06))],
  ['pistola: corredera atrás', -20, handled(0.15, [[parts.slideBack, 0.95, 1.02]])],
  ['pistola: corredera adelante', -18, handled(0.30, [[parts.slideHome, 0.9, 1.04], [parts.slideHome2, 0.35, 1.1]])],
  ['fusil: sale el cargador', -21, handled(0.24, [[parts.rifleOut, 0.9, 0.92], [parts.rifleSeat, 0.5, 0.85, 0.03]])],
  ['fusil: entra el cargador', -18, handled(0.27, [[parts.rifleSeat, 0.7, 0.86], [parts.clip1, 0.85, 0.80, 0.02]], thud(120, 0.35, 0.10))],
  ['fusil: manija atrás', -19, handled(0.19, [[parts.rifleBack, 0.95, 0.95]])],
  ['fusil: manija adelante', -17, handled(0.32, [[parts.rifleHome, 0.95, 0.95]], thud(140, 0.22, 0.01))],
  ['subfusil: sale el cargador', -21, handled(0.22, [[parts.gunOut, 0.8, 0.92], [parts.clip2, 0.3, 0.9, 0.05]], (out) => { ring(out, 0.02, 1450, 0.035, 0.07) })],
  ['subfusil: entra el cargador', -18.5, handled(0.24, [[parts.gunIn, 0.6, 0.95], [parts.clip2, 0.8, 0.86, 0.03]], thud(150, 0.28, 0.07))],
  ['subfusil: cerrojo atrás', -19, handled(0.18, [[parts.rackBack, 0.8, 1.22], [parts.rifleBack, 0.4, 1.1]])],
  ['subfusil: cerrojo adelante', -17.5, handled(0.24, [[parts.rackHome, 0.7, 1.25], [parts.slideHome2, 0.5, 0.9]], thud(165, 0.2, 0.01))],
  ['cerrojo: atrás', -18, handled(0.24, [[parts.pumpBack, 0.85, 0.86], [parts.slideBack, 0.35, 0.8, 0.02]], (out) => { ring(out, 0.01, 980, 0.03, 0.06) })],
  ['cerrojo: adelante', -17.5, handled(0.30, [[parts.pumpHome, 0.9, 0.90]], thud(135, 0.22, 0.03))],
  ['cerrojo: sale el cargador', -21, handled(0.24, [[parts.rifleOut, 0.8, 0.84], [parts.gunOut, 0.35, 0.8]])],
  ['cerrojo: entra el cargador', -18.5, handled(0.27, [[parts.clip1, 0.9, 0.74], [parts.rifleSeat, 0.45, 0.8]], thud(112, 0.32, 0.12))],
  ['escopeta: se quiebra', -18, handled(0.30, [[parts.rackBack, 0.8, 0.82], [parts.clip2, 0.5, 0.72]], (out) => { thud(105, 0.35, 0.05)(out); ring(out, 0.05, 740, 0.05, 0.06) })],
  ['escopeta: entran los cartuchos', -19, handled(0.30, [[parts.shell2, 0.8, 0.95], [parts.shell1, 0.45, 1.05, 0.055]])],
  ['escopeta: se cierra', -16.5, handled(0.32, [[parts.rackHome, 0.7, 0.78], [parts.clip1, 0.55, 0.66]], (out) => { thud(92, 0.50, 0.02)(out); ring(out, 0.02, 610, 0.06, 0.08) })],
  ['caño: corre adelante', -20, handled(0.26, [[parts.pumpBack, 0.6, 0.72], [parts.gunOut, 0.4, 0.75]], (out) => { ring(out, 0.0, 690, 0.06, 0.12); ring(out, 0.01, 1530, 0.04, 0.07) })],
  ['caño: entra el cartucho', -20, handled(0.28, [[parts.shell3, 0.85, 0.92]], (out) => { ring(out, 0.10, 520, 0.03, 0.08) })],
  ['caño: vuelve y traba', -17, handled(0.30, [[parts.pumpHome, 0.65, 0.76], [parts.clip2, 0.55, 0.68, 0.01]], (out) => { thud(118, 0.38, 0.03)(out); ring(out, 0.03, 655, 0.08, 0.16); ring(out, 0.03, 1480, 0.05, 0.09) })],
  ['ballesta: engancha la cuerda', -19, handled(0.26, [[parts.clip2, 0.7, 0.62], [parts.slideBack, 0.35, 0.7, 0.02]], (out) => { ring(out, 0.03, 196, 0.07, 0.30, 172); ring(out, 0.03, 392, 0.04, 0.12) })],
  ['ballesta: apoya el virote', -22, handled(0.18, [[parts.round, 0.8, 0.8], [scaled(hit(7, 1), 1), 0.35, 1.5, 0.01]])],
  ['gatillo vacío', -23, handled(0.10, [[parts.clip2, 0.8, 1.35], [parts.pistolOut, 0.3, 1.3]], (out) => { hiss(out, 0, 3300, 1.2, 0.004, 0.5) })],
  ['levantar el arma', -27, handled(0.30, [[hit(68, 0), 0.6, 1.15], [parts.gunOut, 0.16, 0.7, 0.09]])],
]
hands.forEach(([name, target, list], k) => { bank.push([name, HANDS + k, RATE, list.map((x) => level(x, target))]) })

const impacts: ReadonlyArray<readonly [string, number, (out: Track, k: number) => void, number]> = [
  ['bala en tierra', -17, (out, k) => {
    lay(out, hit(6, k), 0.8, between(1.1, 1.3)); hiss(out, 0, between(700, 1000), 0.6, 0.018, 0.9); ring(out, 0, 210, 0.018, 0.5, 90)
    hiss(out, 0.012, between(2200, 3000), 0.6, 0.05, 0.22, 0.02); crumbs(out, 0.03, 0.24, 14, 900, 4200, 0.26)
  }, 0.27],
  ['bala en madera', -16, (out, k) => {
    lay(out, hit(7, k), 0.7, between(1.25, 1.45)); hiss(out, 0, between(2400, 3200), 0.8, 0.005, 1.1)
    for (const [hertz, fade, gain] of [[480, 0.020, 0.4], [1130, 0.012, 0.3], [1980, 0.008, 0.2]] as const) ring(out, 0, hertz * between(0.93, 1.08), fade, gain)
    crumbs(out, 0.008, 0.20, 15, 1400, 5200, 0.42)
  }, 0.23],
  ['bala en piedra', -16, (out, k) => {
    lay(out, hit(8, k), 0.6, between(1.3, 1.55)); hiss(out, 0, between(3600, 4800), 0.7, 0.005, 1.3); hiss(out, 0, 1300, 0.7, 0.012, 0.6)
    crumbs(out, 0.01, 0.26, 18, 1800, 6500, 0.40)
    if (k % 5 < 2) whine(out, 0.012, between(3100, 3900), between(1300, 1700), between(0.30, 0.42), 0.20)
  }, 0.44],
  ['bala en chapa', -16, (out, k) => {
    lay(out, hit(9, k), 0.6, between(1.15, 1.35)); hiss(out, 0, between(3000, 4200), 0.7, 0.004, 1.2); ring(out, 0, 260, 0.02, 0.4, 170)
    for (const [hertz, fade, gain] of [[870, 0.06, 0.26], [1630, 0.09, 0.24], [2710, 0.07, 0.18], [4230, 0.04, 0.12]] as const) ring(out, 0, hertz * between(0.94, 1.07), fade, gain)
    if (k % 5 < 2) whine(out, 0.010, between(3600, 4300), between(1700, 2100), between(0.28, 0.40), 0.20)
  }, 0.44],
  ['bala en un cuerpo', -17, (out, k) => {
    lay(out, hit(10, k), 0.9, between(1.0, 1.18)); ring(out, 0, 170, 0.028, 0.6, 72); hiss(out, 0, between(1100, 1600), 0.7, 0.010, 0.7); hiss(out, 0.012, between(500, 800), 0.8, 0.035, 0.35, 0.01)
  }, 0.20],
]
impacts.forEach(([name, target, build, seconds], k) => { bank.push([name, HARD + k, RATE, takes(5, (n) => level(squash(mixed(seconds, (out) => { build(out, n) }, 0.06), 1.2), target))]) })

/** Pega, salta y vuelve a pegar cada vez más seguido. */
const bounces = (seconds: number, first: number, count: number, sound: (out: Track, at: number, gain: number) => void): Track => mixed(seconds, (out) => {
  let at = 0, gap = first * between(0.85, 1.15), gain = 1
  for (let k = 0; k < count && at < seconds - 0.03; k++) { sound(out, at, gain); at += gap; gap *= between(0.55, 0.7); gain *= between(0.42, 0.6) }
}, 0.05)
bank.push(['vaina en piso duro', 139, RATE, takes(4, () => {
  const pitch = between(0.93, 1.09)
  return level(bounces(0.42, 0.13, 5, (out, at, gain) => {
    lay(out, parts.round, 0.35 * gain, 1.7 * pitch, at, 0.02)
    for (const [hertz, fade, loud] of [[3150, 0.030, 0.42], [5480, 0.024, 0.34], [7900, 0.014, 0.20]] as const) ring(out, at, hertz * pitch * between(0.99, 1.01), fade, loud * gain)
  }), -26)
})])
bank.push(['vaina en tierra', 140, RATE, takes(4, () => level(bounces(0.20, 0.08, 2, (out, at, gain) => {
  hiss(out, at, between(900, 1500), 0.8, 0.010, 0.8 * gain); ring(out, at, between(2900, 3300), 0.008, 0.18 * gain); hiss(out, at + 0.01, 3000, 0.7, 0.02, 0.14 * gain)
}), -30))])
bank.push(['cartucho en piso duro', 141, RATE, takes(4, () => {
  const pitch = between(0.92, 1.1)
  return level(bounces(0.36, 0.11, 4, (out, at, gain) => {
    lay(out, parts.clip2, 0.25 * gain, 1.5 * pitch, at, 0.012)
    for (const [hertz, fade, loud] of [[1180, 0.012, 0.5], [2240, 0.010, 0.35], [4300, 0.012, 0.16]] as const) ring(out, at, hertz * pitch, fade, loud * gain)
  }), -26)
})])

// ——— Archivo ———

const INDEX = [-1, -1, -1, -1, 2, 4, 6, 8]
const STEPS: number[] = [7]
{ // La tabla de IMA.
  const table = '7 8 9 10 11 12 13 14 16 17 19 21 23 25 28 31 34 37 41 45 50 55 60 66 73 80 88 97 107 118 130 143 157 173 190 209 230 253 279 307 337 371 408 449 494 544 598 658 724 796 876 963 1060 1166 1282 1411 1552 1707 1878 2066 2272 2499 2749 3024 3327 3660 4026 4428 4871 5358 5894 6484 7132 7845 8630 9493 10442 11487 12635 13899 15289 16818 18500 20350 22385 24623 27086 29794 32767'
  STEPS.splice(0, 1, ...table.split(' ').map(Number))
}
/** Comprime desde `start` y devuelve también el error, para elegir el mejor arranque, y el pico que queda al abrirla. */
function pack(pcm: Int16Array<ArrayBuffer>, start: number): { bytes: Uint8Array<ArrayBuffer>; error: number; peak: number } {
  const bytes = new Uint8Array(Math.ceil(pcm.length / 2))
  let last = 0, index = start, error = 0, peak = 0
  for (let i = 0; i < pcm.length; i++) {
    const step = STEPS[index]!
    let rest = pcm[i]! - last, code = 0
    if (rest < 0) { code = 8; rest = -rest }
    if (rest >= step) { code |= 4; rest -= step }
    if (rest >= step >> 1) { code |= 2; rest -= step >> 1 }
    if (rest >= step >> 2) code |= 1
    const move = (step >> 3) + (code & 4 ? step : 0) + (code & 2 ? step >> 1 : 0) + (code & 1 ? step >> 2 : 0)
    last = Math.max(-32_768, Math.min(32_767, last + (code & 8 ? -move : move)))
    index = Math.max(0, Math.min(88, index + INDEX[code & 7]!))
    error += (pcm[i]! - last) ** 2
    peak = Math.max(peak, Math.abs(last))
    bytes[i >> 1]! |= i & 1 ? code << 4 : code
  }
  return { bytes, error, peak }
}
const halved = (x: Track): Track => {
  const soft = filter(filter(x, 'low', 6800, 0.54), 'low', 6800, 1.31)
  return Float32Array.from({ length: x.length >> 1 }, (_, i) => soft[i * 2]!)
}
const rows = bank.flatMap(([name, sound, rate, list]) => list.map((x) => {
  const samples = rate === RATE ? x : halved(x)
  let pcm = new Int16Array(), best = pack(pcm, 0), start = 0
  // El compresor se pasa un poco en los golpes: si toca el tope, la toma baja hasta que entre.
  for (let gain = 1; ; gain *= 0.97) {
    pcm = Int16Array.from(samples, (v) => Math.round(Math.max(-1, Math.min(1, v * gain)) * 32_767))
    best = pack(pcm, start = 0)
    for (let k = 8; k <= 88; k += 8) { const tried = pack(pcm, k); if (tried.error < best.error) { best = tried; start = k } }
    if (best.peak < 32_300) break
  }
  const energy = pcm.reduce((s, v) => s + v * v, 0)
  return { name, sound, rate, start, x, samples: pcm.length, bytes: best.bytes, clean: 10 * Math.log10(energy / (best.error + 1)) }
}))
const header = new Uint32Array(2 + rows.length * 4)
header.set([0x32534d41, rows.length])
rows.forEach(({ sound, samples, rate, start }, i) => { header.set([sound, samples, rate, start], 2 + i * 4) })
const out = join(import.meta.dir, '../../assets/sounds/armas.bin')
await Bun.write(out, new Blob([header, ...rows.map(({ bytes }) => bytes)]))
console.log(`armas.bin: ${rows.length} tomas, ${(rows.reduce((s, r) => s + r.samples / r.rate, 0)).toFixed(1)} s, ${Math.round(Bun.file(out).size / 1024)} KB`)

if (process.argv.includes('--medir')) {
  for (const [name, sound] of bank) {
    const mine = rows.filter((r) => r.sound === sound)
    const bright = (x: Track): number => { // Centro del espectro, a grandes rasgos: cruces por cero de los primeros 120 ms.
      const n = Math.min(x.length, 0.12 * RATE); let c = 0
      for (let i = 1; i < n; i++) if ((x[i]! >= 0) !== (x[i - 1]! >= 0)) c++
      return Math.round(c / 2 / (n / RATE))
    }
    console.log(`${String(sound).padStart(3)} ${name.padEnd(34)} ${mine.map((r) => `${loudness(r.x).toFixed(1)}/${peakOf(r.x).toFixed(2)}`).join('  ')}   brillo ${mine.map((r) => bright(r.x)).join(' ')}   ruido −${Math.min(...mine.map((r) => r.clean)).toFixed(0)} dB`)
  }
}
const listen = option('--escuchar')
if (listen) {
  mkdirSync(listen, { recursive: true })
  for (const [name, sound] of bank) {
    const gap = blank(0.3)
    const all = rows.filter((r) => r.sound === sound).flatMap((r) => [...r.x, ...gap])
    Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', join(listen, `${sound} ${name.replaceAll(/[:,]/g, '')}.wav`)], { stdin: new Uint8Array(Float32Array.from(all).buffer) })
  }
}
