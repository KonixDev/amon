/**
 * Arma `assets/sounds/pasos.bin`: pisadas grabadas en nueve suelos, caminando, corriendo y agachado, y el cuerpo que cae.
 *
 *   bun blood/scripts/pasos.ts <carpeta con las fuentes> [--escuchar <carpeta>] [--medir]
 *
 * En la carpeta, un .wav por toma con su número de Freesound (`FSD50K.dev_audio`, https://zenodo.org/records/4060432: todas
 * CC0, con sus autores en `assets/CREDITOS.md`). No van al repo. Necesita ffmpeg.
 *
 * Casi todas son caminatas largas: de cada una salen los pasos sueltos (`steps`), los que más se despegan del fondo.
 */
import { join } from 'node:path'
import { type Bank, RATE, type Track, between, blank, ending, filter, lay, level, peakOf, readTrack, scaled, sow, squash, writeBank } from './tomas.ts'

const from = process.argv[2]
if (!from || from.startsWith('--')) throw new Error('falta la carpeta con las fuentes')
sow(14_220_150)

const read = new Map<number, Track>()
const source = (id: number): Track => {
  const known = read.get(id)
  if (known) return known
  // Lo de abajo de 70 Hz es viento y mano en el micrófono.
  const track = filter(filter(readTrack(join(from, `${id}.wav`)), 'high', 70), 'high', 70)
  read.set(id, track)
  return track
}

const HOP = Math.round(RATE * 0.005)
/** Cuánto suena cada 5 ms, sin que mande el grave. */
function shape(x: Track): Float32Array<ArrayBuffer> {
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
interface Walk { id: number; a?: number; b?: number; gap?: number; most?: number; fade?: number; lead?: number }
/** Cómo suena un paso, en tres números: cuánto hay abajo de 250 Hz, arriba de 2500 Hz y cuánto dura. */
function looks(x: Track): readonly number[] {
  const energy = (y: Track): number => 10 * Math.log10(y.reduce((sum, v) => sum + v * v, 0) + 1e-9)
  const all = energy(x)
  return [energy(filter(x, 'low', 250)) - all, energy(filter(x, 'high', 2500)) - all, 20 * Math.log10(x.length / RATE)]
}
const middle = (list: readonly number[]): number => list.toSorted((m, n) => m - n)[list.length >> 1]!
/** Los `count` pasos más limpios de una caminata, con el pico en 1, en el orden en que fueron. Los que no se parecen a los demás (un
 * tropiezo, un pájaro, el que prende el grabador) quedan afuera. */
function steps({ id, a = 0, b = 999, gap = 0.34, most = 0.42, fade = 0.035, lead = 0.18 }: Walk, count: number): Track[] {
  const x = source(id).slice(Math.round(a * RATE), Math.round(b * RATE))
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
  if (clean.length < count) throw new Error(`${id}: ${clean.length} pasos de ${count}`)
  const all = clean.map((one) => { const track = cut(one); return { ...one, track, looks: looks(track) } })
  const usual = [0, 1, 2].map((k) => middle(all.map((one) => one.looks[k]!)))
  const odd = (one: { looks: readonly number[] }): number => one.looks.reduce((sum, v, k) => sum + Math.abs(v - usual[k]!), 0)
  return all.toSorted((m, n) => odd(m) - odd(n)).slice(0, count).toSorted((m, n) => m.first - n.first).map((one) => one.track)
}
/** Varias capas en una toma: la grabación principal y lo que la acompaña. */
type Layer = readonly [from: Track[], gain: number, speed?: number, at?: number]
const mix = (count: number, layers: readonly Layer[], after: (x: Track) => Track = (x) => x): Track[] => Array.from({ length: count }, (_, k) => {
  const seconds = Math.max(...layers.map(([list, , speed = 1, at = 0]) => list[k % list.length]!.length / RATE / speed + at))
  const out = blank(seconds)
  for (const [list, gain, speed = 1, at = 0] of layers) lay(out, list[k % list.length]!, gain * between(0.9, 1.1), speed * between(0.98, 1.02), at)
  return ending(after(out), 0.03)
})
/** Lo que se corre bajo el pie y se queda quieto. */
const settling = (hertz: number, seconds: number) => (x: Track): Track => filter(x, 'low', hertz, 0.6).map((v, i) => v * Math.exp(-(Math.max(0, i / RATE - 0.05) / seconds)))
/** El pie que se apoya de a poco: sin el golpe del talón y sin filo. */
const sneaky = (hertz: number, slow = 0.03) => (x: Track): Track => {
  const soft = filter(x, 'low', hertz, 0.6)
  return soft.map((v, i) => v * Math.min(1, i / (slow * RATE)) ** 0.7)
}
const warm = (hertz: number, gain: number) => (x: Track): Track => filter(x, 'bell', hertz, 0.7, gain)

/** Números de `Floor` en `client/game/steps.blood`: tres seguidos por suelo, caminar, correr y agachado. */
const FOOT = 150, LAND = 177
const COUNT = 6
/** Lo que se oye cada andar, en decibeles: el volumen lo termina de poner el juego. */
const LOUD = [-20, -18.5, -22] as const
/** Un pie que entra al agua: salpicones sueltos, sin el silencio de atrás. */
const splashes = [166960, 166961, 166966, 166967, 166969, 166953].map((id) => { const x = source(id).slice(0, Math.round(0.5 * RATE)); return ending(scaled(x, 1 / peakOf(x)), 0.2) })
const floors: ReadonlyArray<readonly [name: string, walk: Track[], run: Track[], sneak: Track[]]> = [
  ['pasto y tierra',
    mix(COUNT, [[steps({ id: 353799, gap: 0.6, most: 0.5 }, 6), 0.8, 0.94], [steps({ id: 48248, gap: 0.4, most: 0.42 }, 8), 0.8]], warm(170, 4)),
    mix(COUNT, [[steps({ id: 278930, a: 1, gap: 0.34, most: 0.3 }, 7), 1], [steps({ id: 426315, a: 1.5, b: 9, gap: 0.26, most: 0.3 }, 9), 0.7]]),
    mix(COUNT, [[steps({ id: 48248, gap: 0.4, most: 0.45 }, 8), 1, 0.93], [steps({ id: 278931, a: 1, gap: 0.34, most: 0.34 }, 7), 0.5, 0.95]], sneaky(3000, 0.04))],
  ['hojarasca',
    mix(COUNT, [[steps({ id: 264470, b: 9.3, gap: 0.45, most: 0.45, fade: 0.02 }, 9), 1], [steps({ id: 421791, b: 5.2, gap: 0.5, most: 0.45 }, 5), 0.35]]),
    mix(COUNT, [[steps({ id: 264470, a: 10, gap: 0.26, most: 0.32, fade: 0.02 }, 9), 1], [steps({ id: 106115, gap: 0.4, most: 0.34 }, 4), 0.5]]),
    mix(COUNT, [[steps({ id: 62591, a: 0.8, gap: 0.4, most: 0.45 }, 9), 1, 0.95], [steps({ id: 264470, b: 9.3, gap: 0.45, most: 0.4 }, 9), 0.3]], sneaky(4200, 0.05))],
  ['nieve',
    mix(COUNT, [[steps({ id: 382275, a: 1, gap: 0.5, most: 0.55 }, 9), 1]]),
    mix(COUNT, [[steps({ id: 382275, a: 1, gap: 0.5, most: 0.38 }, 9), 1, 1.1], [steps({ id: 94345, a: 0.5, gap: 0.3, most: 0.34 }, 9), 0.7]]),
    mix(COUNT, [[steps({ id: 94322, a: 0.5, gap: 0.5, most: 0.55 }, 9), 1]], sneaky(3000, 0.05))],
  // Arena removida a mano, que es el roce, y el peso del cuerpo de un paso en tierra.
  ['arena',
    mix(COUNT, [[steps({ id: 162254, b: 7, gap: 0.5, most: 0.42, fade: 0.2 }, 7), 0.8], [steps({ id: 278931, a: 1, gap: 0.34, most: 0.34 }, 7), 0.9, 0.92]], settling(5200, 0.13)),
    mix(COUNT, [[steps({ id: 162254, b: 7, gap: 0.5, most: 0.3, fade: 0.25 }, 7), 0.8, 1.12], [steps({ id: 278930, a: 1, gap: 0.34, most: 0.3 }, 7), 1, 0.94]], settling(5600, 0.10)),
    mix(COUNT, [[steps({ id: 162254, b: 7, gap: 0.5, most: 0.42, fade: 0.2 }, 7), 1, 0.92], [steps({ id: 278931, a: 1, gap: 0.34, most: 0.34 }, 7), 0.35, 0.9]], (x) => settling(3600, 0.18)(sneaky(3600, 0.05)(x)))],
  ['grava',
    mix(COUNT, [[steps({ id: 398778, a: 0.8, b: 7.2, gap: 0.36, most: 0.45, fade: 0.05 }, 8), 1], [steps({ id: 249922, a: 0.5, gap: 0.3, most: 0.4, fade: 0.02 }, 8), 0.3]]),
    mix(COUNT, [[steps({ id: 401346, gap: 0.3, most: 0.36, fade: 0.012 }, 9), 1], [steps({ id: 174936, a: 0.3, gap: 0.24, most: 0.3, fade: 0.012 }, 9), 0.55]]),
    mix(COUNT, [[steps({ id: 398778, a: 0.8, b: 7.2, gap: 0.36, most: 0.45, fade: 0.05 }, 8), 1, 0.88]], sneaky(3400, 0.05))],
  ['piedra',
    mix(COUNT, [[steps({ id: 219673, gap: 0.4, most: 0.26, fade: 0.09 }, 8), 1], [steps({ id: 431902, a: 1, b: 3.4, gap: 0.4, most: 0.26 }, 4), 0.6]]),
    mix(COUNT, [[steps({ id: 273104, a: 1.5, gap: 0.3, most: 0.28, fade: 0.05 }, 9), 1], [steps({ id: 431902, a: 1, b: 3.4, gap: 0.4, most: 0.2 }, 4), 0.35, 0.94]]),
    mix(COUNT, [[steps({ id: 219673, gap: 0.4, most: 0.26, fade: 0.09 }, 8), 1, 0.9]], sneaky(1900))],
  ['madera',
    mix(COUNT, [[steps({ id: 405112, gap: 0.6, most: 0.36 }, 7), 1]]),
    mix(COUNT, [[steps({ id: 273409, a: 2, gap: 0.3, most: 0.32 }, 9), 1], [steps({ id: 405112, gap: 0.6, most: 0.25 }, 7), 0.35]]),
    mix(COUNT, [[steps({ id: 405114, gap: 0.6, most: 0.4 }, 5), 1, 0.92]], sneaky(1500))],
  ['metal',
    mix(COUNT, [[steps({ id: 39473, gap: 0.5, most: 0.5, fade: 0.06 }, 9), 1], [[filter(source(421134), 'high', 120)], 0.35]]),
    mix(COUNT, [[steps({ id: 219303, a: 2.2, b: 9, gap: 0.3, most: 0.27, fade: 0.12, lead: 0.02 }, 9), 1], [[filter(source(421134), 'high', 120)], 0.4, 1.06]]),
    mix(COUNT, [[[filter(source(421147), 'high', 90)], 0.8, 0.95], [steps({ id: 39473, gap: 0.5, most: 0.4, fade: 0.1 }, 9), 0.6, 0.92]], sneaky(2400, 0.02))],
  ['agua',
    mix(COUNT, [[steps({ id: 249911, a: 2.6, b: 7.6, gap: 0.4, most: 0.5, fade: 0.06 }, 6), 1, 0.86], [splashes, 0.55, 0.8]], warm(420, 5)),
    mix(COUNT, [[splashes, 1, 0.82], [steps({ id: 249930, a: 1, gap: 0.24, most: 0.36, fade: 0.06 }, 8), 0.7]], warm(320, 6)),
    mix(COUNT, [[steps({ id: 249911, a: 2.6, b: 7.6, gap: 0.4, most: 0.5, fade: 0.06 }, 6), 1, 0.72]], (x) => sneaky(3800, 0.05)(warm(380, 6)(x)))],
]
/** El cuerpo que llega al piso: desde su golpe más fuerte, y corto. */
const fall = (id: number, drive: number): Track => {
  const all = source(id), env = shape(all)
  const hit = env.indexOf(env.reduce((m, v) => Math.max(m, v), 0)) * HOP
  const x = all.slice(Math.max(0, hit - Math.round(0.018 * RATE)), hit + Math.round(0.42 * RATE))
  return ending(squash(filter(scaled(x, 1 / peakOf(x)), 'high', 55), drive).map((v, i) => v * Math.min(1, i / 60)), 0.25)
}
const falls = [fall(346692, 1.2), fall(346693, 1.2), fall(346694, 1.2), fall(346695, 1.2), fall(346692, 2.2)]
const bank: Bank[number][] = []
floors.forEach(([name, ...gaits], k) => {
  gaits.forEach((list, g) => { bank.push([`${name}, ${['caminando', 'corriendo', 'agachado'][g]}`, FOOT + k * 3 + g, RATE, list.map((x) => level(squash(x, 1.1), LOUD[g]!))]) })
})
bank.push(['el cuerpo que cae', LAND, RATE, falls.map((x) => level(x, -18))])
await writeBank('pasos.bin', bank)
