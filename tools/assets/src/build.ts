import { join } from 'node:path'
import { buildAnimals } from './animals.ts'
import { creditsMarkdown } from './credits.ts'
import { buildProps, buildWeapons } from './gear.ts'
import { buildHands } from './hands.ts'
import { buildIcons } from './icons.ts'
import { buildArms, buildPlaceables } from './items.ts'
import { MANIFEST_PATH, buildManifest } from './manifest.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { buildPieces } from './pieces.ts'
import { buildPlayer } from './player.ts'
import { buildRocks } from './rocks.ts'
import { buildTerrain } from './terrain.ts'
import { buildTrees } from './trees.ts'

const GROUPS: Readonly<Record<string, () => Promise<void>>> = {
  terrain: buildTerrain,
  trees: buildTrees,
  rocks: buildRocks,
  weapons: buildWeapons,
  props: buildProps,
  arms: buildArms,
  placeables: buildPlaceables,
  build: buildPieces,
  player: buildPlayer,
  hands: buildHands,
  animals: buildAnimals,
  icons: buildIcons,
}

const asked = process.argv.slice(2)
const unknown = asked.filter((group) => !(group in GROUPS))
if (unknown.length > 0) {
  console.error(`Grupo desconocido: ${unknown.join(', ')}. Hay: ${Object.keys(GROUPS).join(', ')}`)
  process.exit(1)
}

ensureDir(ASSETS_DIR)
const groups = asked.length > 0 ? asked : Object.keys(GROUPS)
await Promise.all(groups.filter((group) => group !== 'icons').map((group) => GROUPS[group]?.()))
// Los íconos se dibujan con los modelos: van al final.
if (groups.includes('icons')) await buildIcons()
await Bun.write(join(ASSETS_DIR, 'CREDITOS.md'), creditsMarkdown())
const manifest = await buildManifest()
await Bun.write(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`assets/: ${(manifest.totalBytes / 1024 / 1024).toFixed(1)} MB`)
