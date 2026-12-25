import { join } from 'node:path'
import { creditsMarkdown } from './credits.ts'
import { buildProps, buildWeapons } from './gear.ts'
import { buildIcons } from './icons.ts'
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
  build: buildPieces,
  player: buildPlayer,
  icons: buildIcons,
}

const asked = process.argv.slice(2)
const unknown = asked.filter((group) => !(group in GROUPS))
if (unknown.length > 0) {
  console.error(`Grupo desconocido: ${unknown.join(', ')}. Hay: ${Object.keys(GROUPS).join(', ')}`)
  process.exit(1)
}

ensureDir(ASSETS_DIR)
await Promise.all((asked.length > 0 ? asked : Object.keys(GROUPS)).map((group) => GROUPS[group]?.()))
await Bun.write(join(ASSETS_DIR, 'CREDITOS.md'), creditsMarkdown())
const manifest = await buildManifest()
await Bun.write(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`assets/: ${(manifest.totalBytes / 1024 / 1024).toFixed(1)} MB`)
