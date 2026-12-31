import { join } from 'node:path'
import { buildAnimals } from './animals.ts'
import { buildClothes } from './clothes.ts'
import { creditsMarkdown } from './credits.ts'
import { buildFirstPerson } from './firstperson.ts'
import { buildArchery, buildProps, buildWeapons } from './gear.ts'
import { buildGuards } from './guards.ts'
import { buildHolds } from './holds.ts'
import { ARM_ICONS, buildIcons, drawIcons } from './icons.ts'
import { buildArms, buildCures, buildEvents, buildFood, buildHandfuls, buildPlaceables } from './items.ts'
import { buildLitter } from './litter.ts'
import { MANIFEST_PATH, buildManifest, totalBytes } from './manifest.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { buildPieces } from './pieces.ts'
import { buildPlayer } from './player.ts'
import { buildAcantilados, buildReemplazos, buildVariantes } from './reemplazos.ts'
import { buildRocks } from './rocks.ts'
import { buildTerrain } from './terrain.ts'
import { buildTrees } from './trees.ts'
import { buildVoices } from './voices.ts'
import { buildWild } from './wild.ts'
import { buildWorldArms } from './worldarms.ts'
import { buildBowFirstPerson } from './firstperson/bow.ts'

const GROUPS: Readonly<Record<string, () => Promise<void>>> = {
  terrain: buildTerrain,
  litter: buildLitter,
  trees: buildTrees,
  rocks: buildRocks,
  /** Originales elegidos por el cliente (C-1739) a los slots que reemplazan. */
  reemplazos: buildReemplazos,
  /** Variantes visuales deterministas de esos slots (mismo choque y topes). */
  variantes: buildVariantes,
  /** Acantilados elegidos, sus variantes y las cajas de choque. */
  acantilados: buildAcantilados,
  wild: buildWild,
  weapons: buildWeapons,
  archery: buildArchery,
  firstbow: buildBowFirstPerson,
  props: buildProps,
  arms: buildArms,
  food: buildFood,
  handfuls: buildHandfuls,
  cures: buildCures,
  placeables: buildPlaceables,
  events: buildEvents,
  build: buildPieces,
  player: buildPlayer,
  clothes: buildClothes,
  guards: buildGuards,
  firstperson: buildFirstPerson,
  /** Cómo agarra la mano cada objeto: escribe `blood/entities/hold_data.blood`, no `assets/`. */
  holds: buildHolds,
  animals: buildAnimals,
  voices: buildVoices,
  /** Las armas en manos de otros y en el piso, desde las de la primera persona. */
  world: buildWorldArms,
  icons: buildIcons,
  /** Solo los íconos y grabados de esas armas. */
  armicons: () => drawIcons(ARM_ICONS),
  /** Solo los créditos y el manifiesto, con lo que ya está en el disco. */
  listas: async () => {},
}

const asked = process.argv.slice(2)
const unknown = asked.filter((group) => !(group in GROUPS))
if (unknown.length > 0) {
  console.error(`Grupo desconocido: ${unknown.join(', ')}. Hay: ${Object.keys(GROUPS).join(', ')}`)
  process.exit(1)
}

ensureDir(ASSETS_DIR)
const groups = asked.length > 0 ? asked : Object.keys(GROUPS)
await Promise.all(groups.filter((group) => !['icons', 'armicons', 'clothes', 'holds', 'world', 'firstbow'].includes(group)).map((group) => GROUPS[group]?.()))
// La ropa se corta sobre el jugador ya armado.
if (groups.includes('clothes')) await buildClothes()
// El arco 1P sale del modelo del arma ya armado por Blender.
if (groups.includes('firstbow')) await buildBowFirstPerson()
// Salen de la primera persona ya armada.
if (groups.includes('world')) await buildWorldArms()
// Los agarres se resuelven sobre los modelos ya armados.
if (groups.includes('holds')) await buildHolds()
// Los íconos se dibujan con los modelos: van al final.
if (asked.includes('armicons')) await drawIcons(ARM_ICONS)
if (groups.includes('icons')) await buildIcons()
await Bun.write(join(ASSETS_DIR, 'CREDITOS.md'), creditsMarkdown())
const manifest = await buildManifest()
await Bun.write(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`assets/: ${(totalBytes(manifest) / 1024 / 1024).toFixed(1)} MB`)
