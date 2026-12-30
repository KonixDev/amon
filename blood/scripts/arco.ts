/**
 * Arma `assets/sounds/arco.bin`: las tomas grabadas del arco, todas CC0 de Freesound, cortadas, niveladas y por capas.
 *
 *   bun blood/scripts/arco.ts <carpeta con las fuentes descargadas> [--medir] [--escuchar <carpeta>]
 *
 * En la carpeta van los mp3 de Freesound con los nombres de `FILES` (ver los enlaces en `assets/CREDITOS.md`).
 * Los números de `Sound` son los de `blood/client/game/sounds.blood`: 187 a 194, antes de las voces.
 */
import { join } from 'node:path'
import { RATE, type Track, between, blank, ending, filter, lay, level, mix, option, peakOf, readTrack, scaled, sow, writeBank } from './tomas.ts'

const dir = process.argv[2]
if (!dir || dir.startsWith('--')) throw new Error('falta la carpeta con las grabaciones CC0 del arco')
sow(14_032_026)

/** Los archivos y de quién es cada grabación; los enlaces están en `CREDITOS.md`. */
export const FILES = {
  bowDrawn: 'bow_drawn.mp3',              // Paveroux — «Bow Drawn»
  bowString: 'bow_string.mp3',            // matthewHoldenSound — «OWI_Bow string thwang.wav»
  bowRelease: 'bow_release.mp3',          // PorkMuncher — «Bow_release.wav»
  bowRelease3: 'bow_release3.mp3',        // Ali_6868 — «Bow Release (Bow and Arrow) 3»
  arrowLoose: 'arrow_loose.mp3',          // saturdaysoundguy — «Arrow Loose.wav»
  arrowFlyby: 'arrow_loose_flyby.mp3',    // saturdaysoundguy — «Arrow Loose and Flyby»
  arrowWhoosh: 'arrow_whoosh.mp3',        // Ali_6868 — «Arrow Whoosh 1»
  arrowWood: 'arrow_wood.mp3',            // JoeDinesSound — «ARROW_WOOD_IMPACT_SINGLE_ARCHERY_01»
  arrowHit: 'arrow_hit1.mp3',             // Mythmazter — «Arrow_Hit_1»
  arrowTarget: 'arrow_target.mp3',        // cyoung510 — «arrow_.hits_target.wav»
  arrowImpact1: 'arrow_impact1.mp3',      // omerbhatti34 — «Arrow Impact»
  arrowImpact2: 'arrow_impact2.mp3',      // Twisted_Euphoria — «Arrow Impact»
  sticksDirt: 'sticks_dirt.mp3',          // worthahep88 — «Sticks in dirt 2.wav»
  rockImpact: 'rock_impact.mp3',          // kevinklang — «ROCK_IMPACT_GALETS_OUTDOORS_260128 50»
  pepperStab: 'pepper_stab.mp3',          // greenlinker — «Bell Pepper Stab»
} as const

const cache = new Map<string, Track>()
const whole = (name: keyof typeof FILES): Track => {
  const known = cache.get(name)
  if (known) return known
  const track = readTrack(join(dir!, FILES[name]))
  cache.set(name, track)
  return track
}
/** Un tramo de una grabación, con sus puntas fundidas para que no haga clic. */
function cut(name: keyof typeof FILES, a: number, b: number, fade = 0.012): Track {
  const all = whole(name)
  const from = Math.max(0, Math.round(a * RATE)), to = Math.min(all.length, Math.round(b * RATE))
  const part = all.slice(from, to)
  const edge = Math.max(1, Math.round(fade * RATE))
  return part.map((v, i) => v * Math.min(1, i / edge, (part.length - 1 - i) / edge))
}
/** La misma toma a otra velocidad; cambia el tono y el largo, como una cuerda distinta. */
function respeed(x: Track, speed: number): Track {
  const count = Math.floor(x.length / speed)
  const out = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const p = i * speed, k = Math.floor(p), f = p - k
    out[i] = (x[k] ?? 0) + ((x[k + 1] ?? 0) - (x[k] ?? 0)) * f
  }
  return ending(out, 0.02)
}
/** Dos grabaciones sumadas: la segunda entra en `at` y con `gain`. */
function add(main: Track, extra: Track, gain: number, at = 0, speed = 1): Track {
  const seconds = Math.max(main.length / RATE, at + extra.length / RATE / speed)
  const out = blank(seconds)
  lay(out, main, 1, 1)
  lay(out, extra, gain, speed, at)
  return ending(out, 0.025)
}
const quiet = (x: Track, target: number): Track => level(x, target)

// ——— Tomas ———

const draws: Track[] = [
  quiet(add(cut('bowDrawn', 0.02, 0.62), cut('bowDrawn', 0.04, 0.5, 0.05), 0.35, 0.08, 0.86), -20),
  quiet(respeed(cut('bowDrawn', 0.0, 0.68), 0.94), -20),
  quiet(add(respeed(cut('bowDrawn', 0.02, 0.58), 1.08), cut('bowDrawn', 0.35, 0.62), 0.3, 0.05, 1.0), -20),
]

const nocks: Track[] = [
  quiet(add(cut('bowString', 0.40, 1.20), cut('arrowHit', 0.38, 0.66), 0.35, 0.0, 1.1), -17),
  quiet(add(respeed(cut('bowString', 0.40, 1.12), 0.95), cut('arrowLoose', 0.0, 0.22), 0.35, 0.0, 1.25), -17),
  quiet(add(respeed(cut('bowString', 0.42, 1.22), 1.07), cut('arrowHit', 0.40, 0.7), 0.3, 0.01, 0.92), -17),
]

const releases: Track[] = [
  quiet(add(cut('bowRelease', 0.08, 0.62), cut('bowRelease3', 0.05, 0.45), 0.35, 0.0, 0.98), -14),
  quiet(add(cut('bowRelease', 0.62, 1.05), cut('arrowLoose', 0.0, 0.4), 0.4, 0.0, 1.04), -14),
  quiet(add(cut('bowRelease3', 0.04, 0.72), cut('bowRelease', 0.10, 0.42), 0.3, 0.0, 1.06), -14),
]

const whooshes: Track[] = [
  quiet(cut('arrowWhoosh', 0.0, 0.54), -23),
  quiet(cut('arrowFlyby', 0.06, 0.58), -23),
  quiet(respeed(cut('arrowWhoosh', 0.02, 0.50), 1.14), -23),
]

const woods: Track[] = [
  quiet(add(cut('arrowTarget', 0.25, 0.55), cut('arrowWood', 0.06, 0.32), 0.55, 0.0, 1.0), -14),
  quiet(add(cut('arrowTarget', 2.88, 3.18), cut('arrowWood', 0.07, 0.30), 0.45, 0.0, 1.06), -14),
  quiet(add(cut('arrowTarget', 6.16, 6.46), cut('arrowWood', 0.05, 0.28), 0.5, 0.0, 0.94), -15),
]

const dirts: Track[] = [
  quiet(add(cut('sticksDirt', 0.20, 0.62), cut('arrowImpact1', 0.0, 0.18), 0.55, 0.0, 0.9), -15),
  quiet(add(cut('sticksDirt', 1.98, 2.45), cut('arrowImpact1', 0.01, 0.20), 0.5, 0.0, 1.02), -15),
  quiet(add(cut('sticksDirt', 3.68, 4.18), cut('arrowImpact1', 0.0, 0.19), 0.55, 0.0, 0.96), -16),
]

const stones: Track[] = [
  quiet(add(cut('rockImpact', 0.30, 0.72), cut('arrowImpact2', 0.02, 0.25), 0.45, 0.0, 1.05), -15),
  quiet(add(respeed(cut('rockImpact', 0.45, 0.98), 1.08), cut('arrowImpact2', 0.04, 0.3), 0.4, 0.0, 0.95), -15),
  quiet(add(respeed(cut('rockImpact', 0.62, 1.05), 0.92), cut('arrowImpact1', 0.0, 0.17), 0.45, 0.0, 1.1), -16),
]

const fleshes: Track[] = [
  quiet(add(cut('pepperStab', 0.25, 0.65), cut('arrowImpact2', 0.0, 0.28), 0.55, 0.0, 0.9), -15),
  quiet(add(respeed(cut('pepperStab', 0.27, 0.64), 1.08), cut('arrowImpact2', 0.02, 0.3), 0.5, 0.0, 0.96), -15),
  quiet(add(respeed(cut('pepperStab', 0.24, 0.58), 0.93), cut('arrowImpact1', 0.0, 0.2), 0.5, 0.0, 0.9), -16),
]

const bank = [
  ['arco: crujido al tensar', 187, RATE, draws],
  ['arco: flecha en la cuerda', 188, RATE, nocks],
  ['arco: suelta', 189, RATE, releases],
  ['arco: silbido de flecha', 190, RATE, whooshes],
  ['arco: impacto en tierra', 191, RATE, dirts],
  ['arco: impacto en madera', 192, RATE, woods],
  ['arco: impacto en piedra', 193, RATE, stones],
  ['arco: impacto en carne', 194, RATE, fleshes],
] as const

await writeBank('arco.bin', bank)
