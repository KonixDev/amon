/**
 * Arma `assets/sounds/animales.bin`: las voces de lobos, osos, jabalíes y ciervos, y el peso de sus pisadas. Todo animales de verdad.
 *
 *   bun blood/scripts/animales.ts <carpeta de FSD50K> <carpeta de Yellowstone> [--escuchar <carpeta>] [--medir]
 *
 * La primera, como en `pasos.ts`. La segunda, los .mp3 de la fonoteca del Servicio de Parques de EE. UU. (dominio público), con el
 * nombre que tienen ahí: lobos, grizzlies y wapitíes en libertad. Enlaces y autores en `assets/CREDITOS.md`.
 *
 * Donde nadie grabó de cerca al animal hace de él un pariente: el lobo gruñe y muerde con un perro grande bajado de tono, el jabalí es
 * un chancho, el ciervo resopla con un caballo, y al rugido de los osos, que se grabó de lejos, le pone el pecho un león.
 */
import { type Bank, LOW_RATE, RATE, type Track, type Walk, both, cleanSteps, cut, filter, level, library, mix, sow, squash, writeBank } from './tomas.ts'

const [fsd, parks] = process.argv.slice(2)
if (!fsd || !parks || parks.startsWith('--')) throw new Error('faltan las carpetas de FSD50K y de Yellowstone')
sow(14_220_032)

const source = library(fsd, parks)
const steps = (id: number, walk: Walk, count: number): Track[] => cleanSteps(source(id), walk, count, String(id))

// ——— Lobos ———

const pack = source('yell-YELLWolves20160111T20ms2', 10, 200), christmas = source('yell-YELLWolvesDec252013', 14, 230), road = source('yell-YELLWolfvCar20160111T22ms2', 12, 230), denali = source('nri-WolfDENA', 10, 200)
const howls = [
  cut(denali, 0.2, 6.9, 1, 0.05, 1.2), cut(pack, 4.2, 10.6, 1, 0.05, 1.4), cut(pack, 13.1, 19.4, 1, 0.05, 1.4), cut(road, 3.35, 6.9, 0.97, 0.05, 0.9), cut(christmas, 16.1, 22.8, 1, 0.1, 1.5),
]
const angry = source(337167, 8)
const growls = [cut(angry, 11.3, 12.6, 0.78), cut(angry, 6.1, 7.7, 0.82), cut(angry, 8.9, 10.9, 0.88), cut(angry, 10.3, 12.4, 0.84), cut(angry, 9.6, 11.2, 0.80)]
const snaps = steps(332173, { gap: 0.16, most: 0.3, fade: 0.08, lead: 0.03 }, 6)
const bites = snaps.map((x, k) => both([cut(x, 0, x.length / RATE, 0.84 + k * 0.015, 0.002, 0.08), 1], [cut(growls[k % growls.length]!, 0.3, 0.75, 1, 0.02, 0.3), 0.5, 0.06]))
const whine = source(118969, 6, 150)
const yelps = [cut(whine, 0.18, 1.25, 0.9), cut(whine, 1.58, 2.42, 0.9), cut(whine, 3.02, 3.98, 0.88), cut(whine, 1.58, 2.42, 0.82)]

// ——— Osos ———

const bears = source('Grizzly_Bears_Roar_-_001', 12, 75), lions = source(69571, 6, 50)
const chest = [cut(lions, 7.35, 8.65, 0.80, 0.04, 0.5), cut(lions, 9.95, 11.1, 0.78, 0.04, 0.5), cut(lions, 12.4, 13.1, 0.66, 0.02, 0.4), cut(lions, 14.35, 15.35, 0.82, 0.03, 0.4), cut(lions, 16.5, 17.7, 0.80, 0.04, 0.5)]
const roars = ([[0.95, 3.0], [2.15, 4.2], [4.25, 6.3], [5.6, 7.5], [6.9, 8.8]] as const).map(([a, b], k) => filter(filter(both(
  [cut(bears, a, b, 0.92, 0.06, 0.5), 0.9], [filter(chest[k]!, 'high', 120), 0.45, 0.10],
  // Lo áspero de la garganta: sin esto, en un parlante chico no queda nada.
  [cut(angry, 6.1 + k * 0.25, 7.3 + k * 0.25, 0.62, 0.15, 0.7), 0.55, 0.06]), 'high', 95), 'bell', 620, 0.6, 6))

// ——— Jabalíes ———

const pig = (id: number, a: number, b: number, speed: number, rise = 0.008): Track => cut(source(id, 6, 50), a, b, speed, rise)
const grunts = [
  both([pig(233148, 0.10, 0.62, 0.84), 1], [pig(233158, 0.05, 0.25, 0.80), 0.8, 0.72]),
  both([pig(233159, 0.74, 1.16, 0.84), 1], [pig(233162, 0.18, 0.42, 0.82), 0.9, 0.62]),
  both([pig(233165, 0.18, 0.46, 0.78), 0.9], [pig(233148, 0.10, 0.50, 0.78), 1, 0.45]),
  both([pig(233156, 0.10, 0.28, 0.80), 0.8], [pig(233157, 0.28, 0.48, 0.80), 0.9, 0.30], [pig(233159, 0.74, 1.10, 0.78), 1, 0.62]),
  both([pig(233164, 0.10, 0.28, 0.76), 0.9], [pig(233162, 0.18, 0.42, 0.76), 1, 0.42]),
]
const squeals = [pig(233149, 0.05, 1.1, 0.86, 0.02), pig(233152, 0.25, 2.1, 0.86, 0.04), pig(233178, 0.42, 1.8, 0.84, 0.03), pig(233178, 2.1, 3.15, 0.86, 0.02), both([pig(233177, 0.13, 0.98, 0.84), 1])]

// ——— Ciervos ———

const horse = source(397236, 0, 90)
/** Avisa a los demás soltando el aire de golpe por la nariz. */
const snorts = [cut(horse, 0.36, 0.86, 1.28, 0.004), cut(horse, 1.88, 2.34, 1.32, 0.004), cut(horse, 0.36, 0.86, 1.45, 0.004), both([cut(horse, 1.88, 2.34, 1.4, 0.004), 1], [cut(horse, 0.5, 0.86, 1.5, 0.01), 0.5, 0.42])]
const calf = source('yell-YELLMJ23ElkCalf20051116', 0, 250)
const bleats = [cut(calf, 0.15, 2.3, 1.12, 0.02), cut(calf, 3.65, 5.75, 1.16, 0.02), cut(calf, 6.95, 9.05, 1.08, 0.02), cut(calf, 7.1, 8.5, 1.22, 0.02)]

// ——— Patas ———

const gallop = source(175356, 0, 80)
/** Una pezuña en tierra dura, y el peso de un oso: tierra pisada, bajada de tono. */
const hooves = mix(6, [[cleanSteps(gallop, { a: 0.5, gap: 0.14, most: 0.14, fade: 0.12, lead: 0.02 }, 8, 'galope'), 1, 0.9]])
const paws = mix(6, [[steps(278930, { a: 1, gap: 0.34, most: 0.3 }, 7), 1, 0.62]], (x) => filter(filter(x, 'low', 900), 'bell', 95, 0.8, 7))

const HOWL = 32, HOOF = 178
const bank: Bank[number][] = ([
  ['aullido', howls, -8, LOW_RATE], ['gruñido', growls, -11, RATE], ['mordida', bites, -10, RATE], ['quejido', yelps, -9.5, RATE], ['jabalí', grunts, -11, RATE], ['chillido', squeals, -8.5, RATE],
  ['rugido', roars, -8, RATE], ['resoplido', snorts, -13, RATE], ['balido', bleats, -10, RATE],
] as const).map(([name, list, target, rate], k) => [name, HOWL + k, rate, list.map((x) => level(squash(x, 1.15), target))] as const)
bank.push(['pezuña', HOOF, RATE, hooves.map((x) => level(x, -20))], ['zarpa', HOOF + 1, RATE, paws.map((x) => level(x, -19))])
await writeBank('animales.bin', bank)
