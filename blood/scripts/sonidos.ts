/**
 * Arma `assets/sounds/golpes.bin`: varias tomas de cada golpe, paso, tapa y puerta, para que ninguna suene dos veces seguidas.
 * Cada toma junta grabaciones de «Impact Sounds» y «RPG Audio» de Kenney (CC0: el cuerpo) con lo que les falta, hecho acá: el
 * chasquido del filo, las fibras que se rompen, la bisagra que sube, el cajón que resuena. Necesita ffmpeg y las carpetas
 * `Audio/` de los dos paquetes, que no van al repo.
 *
 *   bun blood/scripts/sonidos.ts <Audio de Impact Sounds> <Audio de RPG Audio> [--escuchar <carpeta>]
 *
 * `--escuchar` deja además un .wav por sonido, con todas sus tomas.
 *
 * Formato, todo u32 salvo las muestras: «AMS1», muestras por segundo, cantidad; por toma, número de sonido
 * (`amon.client.Sound`) y muestras; al final, las muestras seguidas, i16.
 */
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const RATE = 32_000
const [source, rpgSource] = process.argv.slice(2)
if (!source || !rpgSource || rpgSource.startsWith('--')) throw new Error('faltan las carpetas Audio de «Impact Sounds» y de «RPG Audio»')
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
const decode = (file: string): Track => {
  const { stdout } = Bun.spawnSync(['ffmpeg', '-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'])
  if (stdout.length === 0) throw new Error(`no se pudo leer ${file}`)
  return new Float32Array(new Uint8Array(stdout).buffer)
}
/** Las cinco tomas de un nombre; el paquete original escribe `impactWood`, sus copias `impact_wood`. */
const recorded = (name: string): Track[] => names
  .filter((file) => file.toLowerCase().replaceAll('_', '').startsWith(name.toLowerCase().replaceAll('_', '')) && file.endsWith('.ogg')).toSorted()
  .map((file) => {
    const all = decode(join(source, file))
    const peak = all.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    // Arranca en el golpe: el silencio de adelante es atraso.
    return all.slice(Math.max(0, all.findIndex((v) => Math.abs(v) > peak * 0.12) - 24))
  })

/** Un pedazo de una grabación de «RPG Audio», en segundos y con el pico en 1: traen varios ruidos seguidos y muy distinto volumen. */
const cut = (name: string, from: number, to: number): Track => {
  const part = decode(join(rpgSource, `${name}.ogg`)).slice(Math.round(from * RATE), Math.round(to * RATE))
  const peak = part.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  return part.map((v, i) => v / peak * Math.min(1, i / 48))
}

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
/** Una bisagra o una tabla que cede: se traba y se suelta muchas veces por segundo, cada vez más rápido, y cada tirón hace sonar `modes`. */
function hinge(out: Track, at: number, seconds: number, from: number, to: number, modes: readonly number[], gain: number): void {
  const start = Math.round(at * RATE), count = Math.round(seconds * RATE)
  const pulses = new Float32Array(count)
  for (let i = 0; i < count;) {
    const p = i / count
    pulses[i] = between(0.3, 1) * Math.sin(Math.PI * Math.min(1, p * 1.02)) ** 0.7
    i += Math.max(1, Math.round(RATE / (from * (to / from) ** p) * between(0.72, 1.3)))
  }
  for (const mode of modes) {
    // Un resonador por modo, distinto en cada toma; cada uno sube a su manera con la bisagra.
    const hertz = mode * between(0.88, 1.13), climb = between(0.06, 0.34)
    const r = Math.exp(-1 / (RATE * 0.0035))
    let y1 = 0, y2 = 0
    for (let i = 0; i < count + 400 && start + i < out.length; i++) {
      const w = 2 * Math.PI * hertz * (1 + climb * Math.min(1, i / count)) / RATE
      const y = (pulses[i] ?? 0) * Math.sin(w) + 2 * r * Math.cos(w) * y1 - r * r * y2
      y2 = y1; y1 = y
      out[start + i]! += y * gain / Math.sqrt(modes.length) * Math.min(1, (count + 400 - i) / 400)
    }
  }
}
/** Una grabación que crece, sube de velocidad y se va: el quejido de verdad. */
function bend(out: Track, from: Track, gain: number, slow: number, fast: number, at: number, seconds: number): void {
  const start = Math.round(at * RATE), count = Math.min(Math.round(seconds * RATE), Math.floor((from.length - 2) / ((slow + fast) / 2)))
  let p = 0
  for (let i = 0; i < count && start + i < out.length; i++) {
    const t = i / count, k = Math.floor(p)
    if (k + 1 >= from.length) break
    out[start + i]! += (from[k]! + (from[k + 1]! - from[k]!) * (p - k)) * gain * Math.sin(Math.PI * t) ** 0.5
    p += slow + (fast - slow) * t
  }
}
/** El peso: un grave que cae de tono. */
function thud(out: Track, at: number, hertz: number, fade: number, gain: number): void {
  const start = Math.round(at * RATE)
  let phase = 0
  for (let i = start; i < out.length; i++) {
    const t = (i - start) / RATE
    phase += 2 * Math.PI * hertz * (1 + 0.9 * Math.exp(-t / 0.012)) / RATE
    out[i]! += Math.sin(phase) * gain * Math.exp(-t / fade)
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
/** Como `makeTakes`, para las tandas que siguen: semilla propia (retocar un sonido no cambia los demás), sin lo que está por
 * debajo de lo audible, y el volumen se mide donde más fuerte suena, que al abrir no es el principio. */
const freshTakes = (sound: number, count: number, seconds: number, loud: number, make: (out: Track, k: number) => void): Track[] => {
  seed = 1_261_000 + sound * 7919
  return Array.from({ length: count }, (_, k) => {
    const out = blank(seconds)
    make(out, k)
    let x1 = 0, y1 = 0
    const keep = Math.exp(-2 * Math.PI * 48 / RATE)
    for (let i = 0; i < out.length; i++) { const x = out[i]!; y1 = keep * (y1 + x - x1); x1 = x; out[i] = y1 }
    const window = Math.min(out.length, Math.round(0.12 * RATE))
    let energy = 0, most = 0, first = 0
    for (let i = 0; i < out.length; i++) {
      energy += out[i]! ** 2 - (i >= window ? out[i - window]! ** 2 : 0)
      if (energy > most) most = energy
      if (i === window - 1) first = energy
    }
    return finish(out, loud * Math.sqrt((first + 1e-9) / (most + 1e-9)))
  })
}

const pick = (from: Track[], k: number): Track => from[k % from.length]!
const woodHeavy = recorded('impactWood_heavy'), wood = recorded('impactWood_medium'), plank = recorded('impactPlank_medium')
const mining = recorded('impactMining'), metal = recorded('impactMetal_medium'), metalHeavy = recorded('impactMetal_heavy')
const soft = recorded('impactSoft_medium'), punch = recorded('impactPunch_heavy'), light = recorded('impactGeneric_light')
const grass = recorded('footstep_grass'), snow = recorded('footstep_snow'), boards = recorded('footstep_wood'), concrete = recorded('footstep_concrete')
const plate = recorded('impactPlate_medium'), plateHeavy = recorded('impactPlate_heavy'), plateLight = recorded('impactPlate_light')
const tin = recorded('impactTin_medium'), metalLight = recorded('impactMetal_light'), woodLight = recorded('impactWood_light')
const latch = [cut('metalLatch', 0.040, 0.12), cut('metalClick', 0.088, 0.16), cut('beltHandle1', 0.112, 0.17), cut('metalClick', 0.310, 0.38)]
const creak = [cut('creak3', 0.070, 0.25), cut('creak1', 0.172, 0.31), cut('creak2', 0.425, 0.66), cut('creak1', 0.360, 0.55)]
const handle = [cut('doorOpen_1', 0.050, 0.16), cut('doorOpen_2', 0.038, 0.15), cut('doorClose_4', 0.105, 0.17), cut('doorClose_1', 0.010, 0.09)]
const books = [cut('bookPlace1', 0.066, 0.2), cut('bookPlace2', 0.078, 0.2), cut('bookPlace3', 0.040, 0.18), cut('bookClose', 0.074, 0.2)]
const cloth = [cut('cloth1', 0.100, 0.26), cut('cloth2', 0.074, 0.25), cut('cloth3', 0.050, 0.24), cut('cloth4', 0.030, 0.2), cut('cloth2', 0.225, 0.36)]
const leather = [cut('handleSmallLeather', 0.080, 0.2), cut('dropLeather', 0.050, 0.3), cut('handleSmallLeather2', 0.098, 0.25), cut('dropLeather', 0.120, 0.32)]
const coins = [cut('handleCoins2', 0.050, 0.17), cut('handleCoins2', 0.165, 0.31)]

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
  // Desde acá, la segunda tanda. Lo que abre: la traba, la bisagra que sube y el aire que entra.
  ['tapa de madera abre', 47, freshTakes(49, 4, 0.26, 0.15, (out, k) => {
    lay(out, pick(latch, k), 0.75, between(0.72, 0.85), 0, 0.02)
    lay(out, pick(woodLight, k), 0.95, between(0.85, 1), 0.002, 0.035)
    bend(out, pick(creak, k), 0.62, between(0.62, 0.72), between(0.95, 1.1), 0.04, 0.21)
    hinge(out, 0.04, between(0.17, 0.2), between(105, 130), between(210, 260), [430, 910, 1580], 0.40)
    hiss(out, 0.07, between(420, 560), 0.9, 0.04, 0.16, 0.10)
  })],
  ['tapa de madera cierra', 48, freshTakes(50, 4, 0.18, 0.20, (out, k) => {
    const pitch = between(0.94, 1.07)
    lay(out, pick(woodHeavy, k), 0.5, pitch * 0.85)
    lay(out, pick(books, k), 0.38, pitch * 0.9, 0, 0.04)
    hiss(out, 0, between(1100, 1500), 0.9, 0.006, 0.85)
    // El cajón vacío contesta grave.
    thud(out, 0, 92 * pitch, 0.036, 0.42)
    for (const [hertz, fade, gain] of [[172, 0.040, 0.42], [286, 0.034, 0.30], [447, 0.024, 0.18]] as const) ring(out, 0, hertz * pitch * between(0.97, 1.03), fade, gain)
    lay(out, pick(latch, k + 1), 0.10, 0.8, between(0.016, 0.026), 0.012)
  })],
  ['tapa de hierro abre', 49, freshTakes(51, 4, 0.34, 0.15, (out, k) => {
    lay(out, pick(latch, k), 0.95, between(0.8, 0.95), 0, 0.03)
    lay(out, pick(metal, k), 0.75, between(0.85, 1), 0.001, 0.04)
    bend(out, pick(creak, k + 1), 0.52, between(0.68, 0.78), between(1.15, 1.35), 0.05, 0.27)
    hinge(out, 0.055, between(0.22, 0.25), between(150, 185), between(310, 380), [760, 1490, 2710], 0.36)
    ring(out, 0.002, between(1180, 1300), 0.05, 0.10)
    hiss(out, 0.10, between(560, 720), 0.9, 0.05, 0.14, 0.13)
  })],
  ['tapa de hierro cierra', 50, freshTakes(52, 4, 0.20, 0.20, (out, k) => {
    const pitch = between(0.95, 1.06)
    lay(out, pick(metalHeavy, k), 0.55, pitch * 0.9)
    lay(out, pick(plate, k), 0.45, pitch, 0, 0.07)
    hiss(out, 0, between(2600, 3400), 0.9, 0.006, 0.7)
    thud(out, 0, 105 * pitch, 0.035, 0.40)
    for (const [hertz, fade, gain] of [[412, 0.040, 0.26], [905, 0.046, 0.26], [1620, 0.042, 0.21], [2740, 0.032, 0.14]] as const) ring(out, 0, hertz * pitch * between(0.98, 1.02), fade, gain)
    lay(out, pick(latch, k + 2), 0.20, 1, between(0.022, 0.034), 0.02)
  })],
  ['tapa de chatarra abre', 51, freshTakes(53, 4, 0.26, 0.15, (out, k) => {
    lay(out, pick(tin, k), 0.80, between(1.1, 1.3), 0, 0.03)
    lay(out, pick(latch, k + 1), 0.70, between(0.7, 0.8), 0.001, 0.025)
    hinge(out, 0.035, between(0.17, 0.2), between(80, 105), between(170, 215), [640, 1180, 2230], 0.42)
    bend(out, pick(creak, k + 3), 0.40, between(0.85, 1), between(1.2, 1.4), 0.04, 0.2)
    // Chapa floja: tiembla mientras sube.
    for (let n = 0; n < 5; n++) lay(out, pick(metalLight, k + n), between(0.14, 0.34), between(0.7, 1.1), 0.05 + n * 0.036 + between(0, 0.02), 0.010)
    hiss(out, 0.06, between(700, 900), 0.8, 0.04, 0.14, 0.10)
  })],
  ['tapa de chatarra cierra', 52, freshTakes(54, 4, 0.21, 0.20, (out, k) => {
    const pitch = between(0.93, 1.08)
    lay(out, pick(plateLight, k), 0.55, pitch * 0.9, 0, 0.06)
    lay(out, pick(tin, k + 1), 0.45, pitch)
    hiss(out, 0, between(2000, 2700), 0.8, 0.007, 0.95)
    for (const [hertz, fade, gain] of [[338, 0.030, 0.26], [690, 0.028, 0.26], [1240, 0.024, 0.20], [2050, 0.018, 0.14]] as const) ring(out, 0, hertz * pitch * between(0.96, 1.04), fade, gain)
    // Rebota contra el borde, cada vez más seguido y más bajo.
    let at = 0
    for (let n = 0; n < 5; n++) {
      at += between(0.040, 0.050) * 0.84 ** n
      const level = 0.62 ** (n + 1)
      lay(out, pick(metalLight, k + n), 0.42 * level, between(0.62, 0.95), at, 0.013)
      hiss(out, at, between(1500, 2600), 1.2, 0.006, 0.55 * level)
    }
  })],
  ['puerta de madera abre', 53, freshTakes(55, 4, 0.295, 0.15, (out, k) => {
    lay(out, pick(handle, k), 0.80, between(0.92, 1.05), 0, 0.05)
    lay(out, pick(woodLight, k), 0.70, between(0.75, 0.9), 0, 0.03)
    lay(out, pick(latch, k + 2), 0.55, between(0.8, 0.9), between(0.028, 0.04), 0.02)
    bend(out, pick(creak, k + 2), 0.62, between(0.52, 0.6), between(0.8, 0.92), 0.06, 0.205)
    hinge(out, 0.07, between(0.18, 0.2), between(82, 105), between(165, 205), [340, 780, 1420], 0.40)
    hiss(out, 0.08, between(300, 420), 0.8, 0.05, 0.18, 0.12)
  })],
  ['puerta de madera cierra', 54, freshTakes(56, 4, 0.19, 0.22, (out, k) => {
    const pitch = between(0.94, 1.06)
    lay(out, pick(woodHeavy, k + 1), 0.6, pitch * 0.72)
    lay(out, pick(plank, k), 0.4, pitch * 0.8, 0.001, 0.05)
    hiss(out, 0, between(850, 1200), 0.9, 0.009, 0.6)
    // Más ancha que una tapa, y el marco pegado a la pared.
    thud(out, 0, 74 * pitch, 0.042, 0.6)
    for (const [hertz, fade, gain] of [[134, 0.043, 0.40], [221, 0.036, 0.30], [372, 0.026, 0.18]] as const) ring(out, 0, hertz * pitch * between(0.97, 1.03), fade, gain)
    lay(out, pick(latch, k), 0.24, 0.85, between(0.024, 0.036), 0.022)
  })],
  ['puerta de chapa abre', 55, freshTakes(57, 4, 0.30, 0.15, (out, k) => {
    lay(out, pick(latch, k), 0.85, between(0.62, 0.75), 0, 0.035)
    lay(out, pick(metalHeavy, k + 1), 0.80, between(0.95, 1.1), 0.001, 0.05)
    lay(out, pick(latch, k + 1), 0.55, 0.9, between(0.034, 0.046), 0.018)
    bend(out, pick(creak, k), 0.50, between(0.58, 0.68), between(0.95, 1.12), 0.06, 0.23)
    hinge(out, 0.07, between(0.18, 0.2), between(115, 140), between(235, 280), [560, 1130, 2050], 0.38)
    for (const hertz of [237, 518]) ring(out, 0.003, hertz * between(0.97, 1.03), 0.06, 0.10)
    hiss(out, 0.09, between(380, 520), 0.8, 0.05, 0.16, 0.12)
  })],
  ['puerta de chapa cierra', 56, freshTakes(58, 4, 0.22, 0.22, (out, k) => {
    const pitch = between(0.95, 1.05)
    lay(out, pick(plateHeavy, k), 0.5, pitch, 0, 0.09)
    lay(out, pick(metalHeavy, k + 2), 0.5, pitch * 0.75)
    hiss(out, 0, between(1700, 2300), 0.8, 0.009, 0.7)
    thud(out, 0, 82 * pitch, 0.050, 0.5)
    // La hoja entera vibra.
    for (const [hertz, fade, gain] of [[193, 0.050, 0.28], [431, 0.050, 0.25], [788, 0.046, 0.20], [1370, 0.040, 0.15], [2210, 0.030, 0.10]] as const) ring(out, 0, hertz * pitch * between(0.98, 1.02), fade, gain)
    lay(out, pick(latch, k + 3), 0.26, 0.8, between(0.028, 0.042), 0.025)
  })],
  // Se repite cada 0,22 s mientras se fuerza: muerde, aprieta y algo cede.
  ['palanca', 57, freshTakes(59, 4, 0.18, 0.17, (out, k) => {
    lay(out, pick(metalLight, k), 0.22, between(0.6, 0.75), 0, 0.012)
    const gives = between(0.085, 0.105)
    hinge(out, 0.004, gives, between(105, 130), between(230, 290), [390, 870, 1720], 0.50)
    bend(out, pick(creak, k), 0.36, between(0.8, 0.95), between(1.3, 1.5), 0.004, gives)
    lay(out, pick(k % 2 ? plank : wood, k), 0.95, between(1.0, 1.25), gives, 0.03)
    hiss(out, gives, between(1500, 2200), 0.9, 0.007, 0.65)
    lay(out, pick(tin, k), 0.22, between(1.2, 1.5), gives + 0.004, 0.02)
    crumbs(out, gives, 0.17, 7, 1500, 4600, 0.36)
  })],
  ['palanca en hierro', 58, freshTakes(60, 4, 0.18, 0.17, (out, k) => {
    lay(out, pick(metal, k), 0.35, between(0.9, 1.05), 0, 0.014)
    const gives = between(0.088, 0.108)
    hinge(out, 0.004, gives, between(170, 205), between(360, 430), [980, 1840, 3150], 0.44)
    bend(out, pick(creak, k + 1), 0.32, between(1.15, 1.3), between(1.7, 1.95), 0.004, gives)
    lay(out, pick(metalHeavy, k + 1), 0.95, between(1.05, 1.25), gives, 0.03)
    hiss(out, gives, between(2800, 3800), 0.9, 0.006, 0.55)
    for (const [hertz, gain] of [[640, 0.24], [1490, 0.22], [2580, 0.15]] as const) ring(out, gives, hertz * between(0.94, 1.06), 0.022, gain)
  })],
  // Se escuchan hasta diez en medio segundo: un toque seco y corto, sin nota que se quede.
  ['aparece', 59, freshTakes(61, 5, 0.08, 0.10, (out, k) => {
    lay(out, pick(light, k), 0.45, between(1.15, 1.35), 0, 0.014)
    ring(out, 0, between(980, 1130), between(0.011, 0.015), 0.30)
    ring(out, 0, between(1950, 2300), 0.007, between(0.08, 0.16))
  })],
  ['aparece algo bueno', 60, freshTakes(62, 4, 0.14, 0.12, (out, k) => {
    // Sol y re, los de la marca, una octava arriba.
    lay(out, pick(light, k), 0.32, between(1.3, 1.45), 0, 0.014)
    const second = between(0.018, 0.034)
    ring(out, 0, 1568 * between(0.998, 1.002), 0.030, between(0.28, 0.36))
    ring(out, second, 2349 * between(0.998, 1.002), 0.028, between(0.20, 0.30))
    ring(out, second, 3136, 0.016, between(0.04, 0.10))
  })],
  ['aparece algo raro', 61, freshTakes(63, 4, 0.33, 0.14, (out, k) => {
    // Sol, si y re, uno atrás del otro, como láminas de madera: tibio, sin campanitas.
    const step = between(0.048, 0.060)
    for (const [n, hertz] of [784, 987.8, 1174.7].entries()) {
      const at = n * step, tune = between(0.9985, 1.0015)
      lay(out, pick(woodLight, k + n), 0.16, 1.4, at, 0.012)
      ring(out, at, hertz * tune, 0.060, 0.34)
      ring(out, at, hertz * 2 * tune, 0.035, between(0.07, 0.13))
      ring(out, at, hertz * 3.93 * tune, 0.014, 0.06)
    }
  })],
  ['asienta madera', 62, freshTakes(64, 4, 0.13, 0.20, (out, k) => {
    const pitch = between(0.93, 1.08)
    lay(out, pick(wood, k), 0.6, pitch * 0.8)
    lay(out, pick(plank, k + 1), 0.35, pitch * 0.85, 0.001, 0.04)
    hiss(out, 0, between(900, 1300), 0.9, 0.008, 0.5)
    thud(out, 0, 98 * pitch, 0.035, 0.45)
    for (const [hertz, fade, gain] of [[236, 0.030, 0.28], [410, 0.020, 0.18]] as const) ring(out, 0, hertz * pitch, fade, gain)
    crumbs(out, 0.016, 0.115, 8, 1300, 4200, 0.40)
  })],
  ['asienta piedra', 63, freshTakes(65, 4, 0.14, 0.20, (out, k) => {
    const pitch = between(0.93, 1.07)
    lay(out, pick(mining, k), 0.45, pitch * 0.75, 0, 0.05)
    lay(out, pick(concrete, k), 0.55, pitch * 0.7)
    hiss(out, 0, between(1500, 2100), 0.9, 0.008, 0.6)
    thud(out, 0, 84 * pitch, 0.035, 0.55)
    ring(out, 0, 720 * pitch, 0.014, 0.18)
    crumbs(out, 0.016, 0.125, 13, 900, 3800, 0.46)
  })],
  ['asienta metal', 64, freshTakes(66, 4, 0.14, 0.19, (out, k) => {
    const pitch = between(0.95, 1.06)
    lay(out, pick(metalHeavy, k), 0.5, pitch * 0.85)
    lay(out, pick(plate, k + 2), 0.35, pitch * 0.9, 0, 0.05)
    hiss(out, 0, between(2300, 3000), 0.9, 0.007, 0.6)
    thud(out, 0, 96 * pitch, 0.032, 0.45)
    for (const [hertz, fade, gain] of [[520, 0.035, 0.24], [1160, 0.034, 0.20], [2090, 0.026, 0.13]] as const) ring(out, 0, hertz * pitch * between(0.98, 1.02), fade, gain)
    crumbs(out, 0.016, 0.12, 7, 1200, 3600, 0.30)
  })],
  // El inventario: tela y un objeto en la mano, bajito.
  ['agarrar', 65, freshTakes(67, 4, 0.05, 0.10, (out, k) => {
    lay(out, pick(cloth, k), 0.40, between(1.5, 1.8))
    hiss(out, 0, between(1700, 2300), 0.8, 0.012, 0.30, 0.004)
    lay(out, pick(light, k), 0.35, between(1.25, 1.45), 0.006, 0.010)
  })],
  ['soltar', 66, freshTakes(68, 4, 0.06, 0.11, (out, k) => {
    lay(out, pick(light, k + 1), 0.55, between(0.8, 0.95), 0, 0.016)
    lay(out, pick(leather, k), 0.35, between(1.2, 1.4), 0.002, 0.03)
    hiss(out, 0, between(800, 1100), 0.9, 0.012, 0.30)
    thud(out, 0, 150, 0.014, 0.22)
  })],
  ['partir', 67, freshTakes(69, 4, 0.06, 0.10, (out, k) => {
    // Dos toques: la pila se hace dos.
    lay(out, pick(light, k), 0.42, between(1.2, 1.35), 0, 0.009)
    lay(out, pick(light, k + 2), 0.42, between(1.45, 1.6), between(0.028, 0.034), 0.010)
    hiss(out, 0.002, between(2000, 2600), 0.8, 0.014, 0.22, 0.004)
  })],
  ['bolsa', 68, freshTakes(70, 4, 0.27, 0.14, (out, k) => {
    lay(out, pick(cloth, k), 0.55, between(0.95, 1.15))
    lay(out, pick(leather, k + 1), 0.45, between(0.95, 1.1), between(0.05, 0.08))
    hiss(out, 0, between(900, 1300), 0.7, 0.05, 0.26, 0.03)
    hiss(out, 0.10, between(1500, 2100), 0.8, 0.04, 0.18, 0.04)
    // Lo de adentro se acomoda.
    lay(out, pick(coins, k), 0.16, between(0.7, 0.85), between(0.12, 0.15))
    for (let n = 0; n < 3; n++) lay(out, pick(light, k + n), between(0.12, 0.26), between(0.7, 1), 0.10 + n * 0.05 + between(0, 0.02), 0.014)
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
