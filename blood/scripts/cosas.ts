/**
 * Arma `assets/sounds/cosas.bin`: lo suelto del ambiente (truenos, lechuza, cuervos, madera que se queja) y las cosas que se rompen,
 * se abren, prenden o explotan. Las carpetas, como en `animales.ts`.
 *
 *   bun blood/scripts/cosas.ts <carpeta de FSD50K> <carpeta de Yellowstone> [--escuchar <carpeta>] [--medir]
 */
import { type Bank, LOW_RATE, RATE, type Track, both, cut, level, library, sow, squash, writeBank } from './tomas.ts'

const [fsd, parks] = process.argv.slice(2)
if (!fsd || !parks || parks.startsWith('--')) throw new Error('faltan las carpetas de FSD50K y de Yellowstone')
sow(14_220_180)
const source = library(fsd, parks)
const bank: Bank[number][] = []
/** Una fila: número de `Sound`, volumen y sus tomas. */
const row = (name: string, sound: number, target: number, list: Track[], rate = RATE, drive = 1.15): void => { bank.push([name, sound, rate, list.map((x) => level(squash(x, drive), target))]) }

// ——— Lo suelto del ambiente: `client/game/ambience.blood` ———

const near = source('nri-Thunder', 6, 35), storm = source('yell-Thunderandbirds140704', 8, 40)
row('trueno', 180, -9, [cut(near, 2.4, 14, 1, 0.05, 5), cut(storm, 73.6, 85, 1, 0.2, 4), cut(storm, 119, 129, 1, 0.2, 4), cut(storm, 147, 160, 1, 0.1, 5)], LOW_RATE, 1.6)
const owl = source('nri-SpottedOwlYOSE', 12, 320), ravens = source('yell-RavenBlackSandBasin', 12, 350)
row('lechuza', 181, -14, [cut(owl, 0.3, 5.1, 1, 0.05, 0.5), cut(owl, 0.3, 5.1, 0.93, 0.05, 0.5)], LOW_RATE)
row('cuervo', 182, -13, [cut(ravens, 3.7, 6.35, 1, 0.03, 0.4), cut(ravens, 6.25, 8.9, 0.97, 0.03, 0.4), cut(ravens, 4.75, 6.35, 0.94, 0.03, 0.4)], RATE)
// Un árbol seco que cruje de cerca, una rama podrida que cede de a poco y un tronco que se raja.
const dry = source(95264, 16, 700), bough = source(354098, 8, 200), trunk = source(354104, 6, 90)
row('madera que se queja', 183, -17, [cut(dry, 7.85, 9.1, 0.82, 0.03, 0.3), cut(dry, 14.7, 15.75, 0.78, 0.03, 0.3), cut(bough, 7.7, 8.8, 0.7, 0.05, 0.4), cut(trunk, 2.0, 3.2, 0.72, 0.05, 0.5)], LOW_RATE)

// ——— Lo que se rompe: reemplaza a los de `sounds.blood` y `golpes.bin` del mismo número ———

const chops = source(386222, 0, 60), axe = source(386223, 0, 60)
/** El hacha entra y salta la astilla: cinco golpes de verdad, desde el golpe. */
row('talar', 7, -12.5, [cut(chops, 2.94, 3.42, 1, 0.001, 0.2), cut(chops, 5.93, 6.45, 1, 0.001, 0.2), cut(chops, 8.88, 9.36, 1, 0.001, 0.2), cut(chops, 11.95, 12.45, 1, 0.001, 0.2), cut(axe, 0, 0.5, 1, 0.001, 0.2), cut(chops, 2.94, 3.42, 0.92, 0.001, 0.2)])
// Un árbol talado de verdad: las fibras que se cortan cada vez más seguido, la copa que baja y el golpe.
const pile = source(354099, 0, 60), blast = source(414515, 0, 40), felled = source(169127, 0, 60)
row('tronco que cede', 20, -15, [cut(felled, 12.9, 16.2, 1, 0.1, 0.5), cut(felled, 13.6, 16.3, 0.86, 0.1, 0.5), both([cut(trunk, 0, 3.3, 0.85, 0.05, 0.6), 1], [cut(bough, 7.6, 8.9, 0.9), 0.5, 2.4])])
/** Suena cuando el tronco toca el suelo: el golpe va primero, después la copa que se aplasta y lo que sigue cayendo. */
const crash = (k: number): Track => both(
  [cut(felled, 16.35, 19.4, 1 - k * 0.06, 0.02, 1.4), 1], [cut(blast, 0.28, 1.6, 1.1 + k * 0.08, 0.004, 0.9), 0.30, 0], [cut(pile, 0.05, 1.9, 0.85 - k * 0.05, 0.01, 0.5), 0.5, 0.05], [cut(source(278930, 0, 45), 3 + k, 3.4 + k, 0.45, 0.01, 0.4), 0.7, 0.02])
row('árbol que cae', 21, -9.5, [crash(0), crash(1), crash(2)])
const boom = source(162455, 0, 32)

const stones = source(369981, 0, 130)
/** Varias piedras de la misma toma, cada una por su lado. */
const spill = (k: number, seconds: number): Track => both([cut(stones, 4.55, 5.6, 0.9 + k * 0.06, 0.002, 0.3), 1], [cut(stones, 6.88, 7.7, 1.1 - k * 0.05, 0.002, 0.3), 0.7, 0.13 + k * 0.03], [cut(stones, 9.35, 10.9, 1.05 + k * 0.05, 0.002, 0.4), 0.8, 0.27 - k * 0.04], [cut(stones, 0.36, 1.5, 1.2, 0.002, 0.3), 0.45, seconds * 0.55])
row('piedra que se parte', 22, -13, [spill(0, 0.6), spill(1, 0.6), spill(2, 0.6), spill(3, 0.6)])
row('piedras de la cinta', 147, -13, [spill(1, 1.2), spill(2, 1.4), spill(4, 1.2)])
/** El golpe, el aire que se abre y los pedazos que caen. */
row('explosión', 11, -7.5, [0, 1, 2].map((k) => both([cut(boom, 0.05, 2.7, 0.82 + k * 0.07, 0.001, 1.4), 1], [cut(blast, 0.28, 3.6, 0.9 + k * 0.06, 0.001, 1.6), 0.8], [spill(k, 0.8), 0.22, 0.75 + k * 0.1], [spill(k + 2, 1.2), 0.12, 1.3])), RATE, 2.4)
const voice = source(319104, 4, 110), body = source(346692, 0, 50)
/** El golpe en el cuerpo y el aire que se escapa. */
row('dolor', 16, -13.5, ([[1.03, 1.55], [2.70, 3.25], [5.40, 5.85], [6.80, 7.30], [7.52, 7.90]] as const).map(([a, b], k) => both([cut(body, 0.42, 0.85, 1.1 + k * 0.03, 0.002, 0.2), 0.8], [cut(voice, a, b, 0.88, 0.01, 0.12), 0.75, 0.02])))
const shed = source(334683, 0, 55), vault = source(83507, 4, 55)
row('puerta de acero abre', 28, -15, [both([cut(vault, 0.6, 1.95, 0.8, 0.01, 0.4), 1], [cut(shed, 3.38, 3.9, 0.7, 0.002, 0.3), 0.5]), both([cut(vault, 2.1, 3.5, 0.85, 0.02, 0.4), 0.9], [cut(shed, 2.8, 3.3, 0.7, 0.002, 0.3), 0.6]), both([cut(vault, 0.9, 1.95, 0.7, 0.01, 0.4), 1], [cut(vault, 2.1, 3.2, 0.75, 0.05, 0.5), 0.6, 0.35])])
row('puerta de acero cierra', 29, -10, [cut(vault, 5.22, 7.3, 0.9, 0.002, 0.8), both([cut(shed, 0.74, 1.9, 0.72, 0.002, 0.6), 1], [cut(vault, 5.22, 7.2, 0.8, 0.002, 1), 0.6]), both([cut(vault, 5.22, 7.3, 1, 0.002, 0.8), 1], [cut(shed, 0.74, 1.6, 0.8, 0.002, 0.5), 0.5])])
row('palanca de la sala', 27, -15.5, [cut(shed, 3.38, 3.95, 0.85, 0.002, 0.25), cut(shed, 2.8, 3.3, 0.8, 0.002, 0.2), cut(shed, 3.38, 3.95, 0.95, 0.002, 0.25)])
const pool = source(316744, 0, 80), pond = source(189504, 6, 120), stone = source(164594, 0, 80)
row('chapuzón', 19, -18, [cut(pool, 0.02, 1.2, 1.05, 0.005, 0.5), cut(pool, 0.02, 1.0, 1.22, 0.005, 0.4), cut(stone, 0.05, 1.1, 0.95, 0.01, 0.4), both([cut(pool, 0.02, 1.2, 0.92, 0.005, 0.5), 1], [cut(pond, 0.02, 0.9, 1, 0.004, 0.3), 0.4, 0.05])])
const drops = source(34268, 14, 150)
row('gota', 41, -18, [cut(source(166318, 0, 200), 0.17, 0.5, 1, 0.002, 0.1), cut(source(166321, 0, 200), 0.1, 0.5, 1, 0.01, 0.1), cut(drops, 3.18, 3.6, 1.6, 0.002, 0.15), cut(drops, 7.3, 7.75, 1.9, 0.002, 0.15), cut(source(166318, 0, 200), 0.17, 0.5, 0.8, 0.002, 0.1)])

// ——— Fuego: 3,6 s que entran y salen suaves; sale otro a la mitad ———

const camp = source(378639, 0, 120)
const swell = (x: Track): Track => x.map((v, i) => v * Math.sin(Math.PI * i / x.length) ** 2)
row('fuego', 184, -20, [1.5, 4.2, 6.9, 9.6, 12.2].map((a) => swell(cut(camp, a, a + 3.6, 1, 0.01, 0.01))))

/** Motores de hélice de un Hércules: tramos de 1,2 s, uno cada 0,6 (`HUM_EVERY_MS`). */
const plane = source(330816, 0, 45)
row('motor del avión', 142, -11, [5.0, 5.7, 6.4, 7.1, 7.8, 8.5].map((a) => swell(cut(plane, a, a + 1.2, 1, 0.01, 0.01))), LOW_RATE)

await writeBank('cosas.bin', bank)
