/**
 * Lo que comparten los guiones que arman sonidos (`disparos.ts`, `mundo.ts`): leer grabaciones, filtrar, nivelar por lo que
 * se oye y escribir el archivo de tomas.
 *
 * Formato, todo u32: «AMS2» y cantidad; por toma, número de sonido (`amon.client.Sound`), muestras, muestras por segundo y paso
 * inicial del compresor; después, las tomas seguidas en IMA ADPCM de 4 bits, el nibble bajo primero, cada una en bytes enteros.
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

export const RATE = 32_000
/** Las colas y lo lejano no tienen agudos: a la mitad pesan la mitad. */
export const LOW_RATE = 16_000
export const option = (name: string): string | undefined => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }

let seed = 1
/** Cada archivo arranca con la suya: retocar uno no cambia los demás. */
export const sow = (from: number): void => { seed = from }
export const random = (): number => {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
  return (seed >>> 0) / 2 ** 32
}
export const between = (a: number, b: number): number => a + (b - a) * random()

export type Track = Float32Array<ArrayBuffer>
export const blank = (seconds: number): Track => new Float32Array(Math.ceil(seconds * RATE))
export const peakOf = (x: Track): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
export const scaled = (x: Track, k: number): Track => x.map((v) => v * k)

/** Un archivo de sonido entero, a `RATE`: los dos canales sumados, uno, o pasado por filtros de ffmpeg (`af`). */
export function readTrack(path: string, channel: 0 | 1 | 'mix' = 'mix', af = ''): Track {
  const pan = af ? ['-ac', '1', '-af', af] : channel === 'mix' ? ['-ac', '1'] : ['-af', `pan=mono|c0=c${channel}`]
  const { stdout } = Bun.spawnSync(['ffmpeg', '-v', 'error', '-i', path, ...pan, '-ar', String(RATE), '-f', 'f32le', '-'])
  if (stdout.length === 0) throw new Error(`no se pudo leer ${path}`)
  return new Float32Array(new Uint8Array(stdout).buffer)
}

// ——— Herramientas ———

export type Kind = 'low' | 'high' | 'band' | 'bell'
/** Filtro de dos polos (RBJ). `gain`, en decibeles, solo para `bell`. */
export function filter(x: Track, kind: Kind, hertz: number, q = 0.707, gain = 0): Track {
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
export function lay(out: Track, src: Track, gain: number, speed = 1, at = 0, fade = 0): void {
  const start = Math.round(at * RATE)
  for (let i = start; i < out.length; i++) {
    const p = (i - start) * speed, k = Math.floor(p)
    if (k + 1 >= src.length) break
    const v = src[k]! + (src[k + 1]! - src[k]!) * (p - k)
    out[i]! += v * gain * Math.min(1, (src.length - 1 - p) / 200) * (fade > 0 ? Math.exp(-(i - start) / RATE / fade) : 1)
  }
}
export function hiss(out: Track, at: number, hertz: number, q: number, fade: number, gain: number, attack = 0): void {
  const count = Math.min(out.length - Math.round(at * RATE), Math.round((attack + fade * 8) * RATE))
  if (count <= 0) return
  const noise = filter(Float32Array.from({ length: count }, () => random() * 2 - 1), 'band', hertz, q)
  const start = Math.round(at * RATE)
  noise.forEach((v, i) => {
    const t = i / RATE
    out[start + i]! += v * gain * Math.sqrt(q) * 1.6 * (t < attack ? t / attack : Math.exp(-(t - attack) / fade))
  })
}
export function ring(out: Track, at: number, hertz: number, fade: number, gain: number, to = hertz): void {
  let phase = random() * 6.28
  const start = Math.round(at * RATE)
  for (let i = Math.max(0, start); i < out.length; i++) {
    const t = (i - start) / RATE
    if (t > fade * 7) break
    phase += 2 * Math.PI * (to + (hertz - to) * Math.exp(-t / (fade * 0.8))) / RATE
    out[i]! += Math.sin(phase) * gain * Math.exp(-t / fade) * Math.min(1, t * 2500)
  }
}
export function crumbs(out: Track, a: number, b: number, count: number, low: number, high: number, gain: number): void {
  for (let k = 0; k < count; k++) {
    const p = random() ** 1.6
    hiss(out, a + (b - a) * p, between(low, high), 2.5, between(0.0012, 0.005), gain * between(0.35, 1) * (1 - p * 0.7))
  }
}
/** El rebote de una bala: un silbido que cae y se va. */
export function whine(out: Track, at: number, high: number, low: number, seconds: number, gain: number): void {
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
export const squash = (x: Track, drive: number): Track => { const top = Math.tanh(drive); return x.map((v) => Math.tanh(v * drive) / top) }
export const ending = (x: Track, seconds: number): Track => { const n = seconds * RATE; return x.map((v, i) => v * Math.min(1, (x.length - 1 - i) / n)) }

/** Cuánto se oye: el tramo más fuerte de un octavo de segundo, con el peso del oído (K, BS.1770), en decibeles. */
export function loudness(x: Track): number {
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
export function level(x: Track, target: number, top = 0.97): Track {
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

// ——— Pedazos ———

/**
 * Las grabaciones de dos carpetas: las de FSD50K por su número y las de Yellowstone por su nombre. `clean` = decibeles de fondo que
 * se le sacan; `low`, lo que se corta abajo, en hertz.
 */
export function library(fsd: string, parks: string): (name: number | string, clean?: number, low?: number) => Track {
  const read = new Map<string, Track>()
  return (name, clean = 0, low = 60) => {
    const key = `${name}|${clean}|${low}`
    const known = read.get(key)
    if (known) return known
    const af = [`highpass=f=${low}`, `highpass=f=${low}`, ...(clean ? [`afftdn=nr=${clean}:nf=-42:tn=1`] : [])].join(',')
    const track = readTrack(typeof name === 'number' ? join(fsd, `${name}.wav`) : join(parks, `${name}.mp3`), 'mix', af)
    read.set(key, track)
    return track
  }
}
/** Un pedazo, a otra velocidad (menos de 1 = más grave y más largo), con el pico en 1 y las puntas suaves. */
export function cut(x: Track, a: number, b: number, speed = 1, rise = 0.012, fall = 0.12): Track {
  const part = x.slice(Math.round(a * RATE), Math.round(b * RATE))
  const out = blank((b - a) / speed)
  lay(out, scaled(part, 1 / peakOf(part)), 1, speed)
  return ending(out.map((v, i) => v * Math.min(1, i / (rise * RATE))), Math.min(fall, (b - a) / speed / 2))
}
export const both = (...layers: readonly (readonly [x: Track, gain: number, at?: number])[]): Track => {
  const out = blank(Math.max(...layers.map(([x, , at = 0]) => x.length / RATE + at)))
  for (const [x, gain, at = 0] of layers) lay(out, x, gain, 1, at)
  return out
}
// ——— Pasos ———

export const HOP = Math.round(RATE * 0.005)
/** Cuánto suena cada 5 ms, sin que mande el grave. */
export function shape(x: Track): Float32Array<ArrayBuffer> {
  const heard = filter(x, 'high', 260, 0.5)
  const raw = Float32Array.from({ length: Math.max(1, Math.floor(x.length / HOP)) }, (_, i) => {
    let sum = 0
    for (let k = i * HOP; k < (i + 1) * HOP; k++) sum += heard[k]! ** 2
    return Math.sqrt(sum / HOP)
  })
  return raw.map((_, i) => ((raw[i - 1] ?? 0) + raw[i]! + (raw[i + 1] ?? 0)) / 3)
}

/** Dónde buscar: de `a` a `b` segundos; `gap`, lo menos que hay entre un pie y el otro; `most`, lo más que dura un paso; `fade`, con
 * qué parte de su golpe se da por terminado; `lead`, cuánto antes del golpe puede empezar. */
export interface Walk { a?: number; b?: number; gap?: number; most?: number; fade?: number; lead?: number }
/** Cómo suena un paso, en tres números: cuánto hay abajo de 250 Hz, arriba de 2500 Hz y cuánto dura. */
function looks(x: Track): readonly number[] {
  const energy = (y: Track): number => 10 * Math.log10(y.reduce((sum, v) => sum + v * v, 0) + 1e-9)
  const all = energy(x)
  return [energy(filter(x, 'low', 250)) - all, energy(filter(x, 'high', 2500)) - all, 20 * Math.log10(x.length / RATE)]
}
const middle = (list: readonly number[]): number => list.toSorted((m, n) => m - n)[list.length >> 1]!
/** Los `count` pasos más limpios de una caminata, con el pico en 1, en el orden en que fueron. Los que no se parecen a los demás (un
 * tropiezo, un pájaro, el que prende el grabador) quedan afuera. */
export function cleanSteps(track: Track, { a = 0, b = 999, gap = 0.34, most = 0.42, fade = 0.035, lead = 0.18 }: Walk, count: number, name: string): Track[] {
  const x = track.slice(Math.round(a * RATE), Math.round(b * RATE))
  const env = shape(x), reach = Math.round(gap / 2 / 0.005)
  const found: Array<{ first: number; last: number; clean: number }> = []
  for (let i = 0; i < env.length; i++) {
    let highest = true
    for (let k = Math.max(0, i - reach); k <= Math.min(env.length - 1, i + reach); k++) if (env[k]! > env[i]! || (env[k] === env[i] && k < i)) { highest = false; break }
    if (!highest || env[i]! < 1e-4) continue
    // Para atrás hasta que arranca: el talón puede venir antes que el golpe más fuerte.
    let first = i
    while (first > 0 && (i - first) * 0.005 < lead && env[first - 1]! > env[i]! * 0.10) first--
    let last = i, low = env[i]!
    while (last < env.length - 1 && (last - first) * 0.005 < most && env[last + 1]! > env[i]! * fade) {
      last++
      low = Math.min(low, env[last]!)
      // Lo que vuelve a crecer ya es el paso siguiente.
      if (last - i > reach && env[last]! > low * 2.2 && env[last]! > env[i]! * 0.2) break
    }
    const quiet = Math.min(...env.slice(Math.max(0, first - 24), first + 1), ...env.slice(last, Math.min(env.length, last + 12)))
    found.push({ first, last, clean: env[i]! / (quiet + 1e-5) })
  }
  const cut = ({ first, last }: { first: number; last: number }): Track => {
    const out = x.slice(Math.max(0, first * HOP - 90), (last + 1) * HOP)
    const top = peakOf(out), tail = Math.min(out.length * 0.45, 0.11 * RATE)
    return out.map((v, i) => v / top * Math.min(1, i / 90) * Math.min(1, (out.length - 1 - i) / tail))
  }
  const clean = found.toSorted((m, n) => n.clean - m.clean).slice(0, Math.max(count, Math.ceil(count * 1.7)))
  if (clean.length < count) throw new Error(`${name}: ${clean.length} pasos de ${count}`)
  const all = clean.map((one) => { const track = cut(one); return { ...one, track, looks: looks(track) } })
  const usual = [0, 1, 2].map((k) => middle(all.map((one) => one.looks[k]!)))
  const odd = (one: { looks: readonly number[] }): number => one.looks.reduce((sum, v, k) => sum + Math.abs(v - usual[k]!), 0)
  return all.toSorted((m, n) => odd(m) - odd(n)).slice(0, count).toSorted((m, n) => m.first - n.first).map((one) => one.track)
}
/** Varias capas en una toma: la grabación principal y lo que la acompaña. */
export type Layer = readonly [from: Track[], gain: number, speed?: number, at?: number]
export const mix = (count: number, layers: readonly Layer[], after: (x: Track) => Track = (x) => x): Track[] => Array.from({ length: count }, (_, k) => {
  const seconds = Math.max(...layers.map(([list, , speed = 1, at = 0]) => list[k % list.length]!.length / RATE / speed + at))
  const out = blank(seconds)
  for (const [list, gain, speed = 1, at = 0] of layers) lay(out, list[k % list.length]!, gain * between(0.9, 1.1), speed * between(0.98, 1.02), at)
  return ending(after(out), 0.03)
})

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
/** Nombre, número de `amon.client.Sound`, muestras por segundo con que se guarda y tomas. */
export type Bank = ReadonlyArray<readonly [name: string, sound: number, rate: number, list: Track[]]>
/** Escribe `assets/sounds/<file>`. Con `--medir` dice volumen y pico de cada toma; con `--escuchar <carpeta>` deja un .wav por sonido. */
export async function writeBank(file: string, bank: Bank): Promise<void> {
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
  const out = join(import.meta.dir, '../../assets/sounds', file)
  await Bun.write(out, new Blob([header, ...rows.map(({ bytes }) => bytes)]))
  console.log(`${file}: ${rows.length} tomas, ${(rows.reduce((s, r) => s + r.samples / r.rate, 0)).toFixed(1)} s, ${Math.round(Bun.file(out).size / 1024)} KB`)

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
}
