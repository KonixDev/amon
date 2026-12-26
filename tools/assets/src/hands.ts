import { join } from 'node:path'
import { rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, CACHE_DIR, ensureDir } from './paths.ts'
import { download, textureMap } from './polyhaven.ts'

/** Las formas en que la mano agarra las cosas: un clip quieto por cada una. */
export const HAND_POSES = ['pistol', 'grip', 'stock', 'tool', 'tool_thin', 'guard', 'draw', 'sheet', 'cradle', 'relaxed', 'rock', 'cup', 'shaft'] as const

/** Cómo se visten y en qué archivo va cada una. Se eligen jugando: el orden es el de `HANDS_MODELS` en `blood/entities/hands.blood`. */
export const HAND_LOOKS = {
  mitones: 'models/player/hands.glb',
  guantes: 'models/player/hands_gloves.glb',
  vendas: 'models/player/hands_wraps.glb',
  desnuda: 'models/player/hands_bare.glb',
} as const
export type HandLook = keyof typeof HAND_LOOKS
const LOOK_NAMES = Object.keys(HAND_LOOKS) as HandLook[]

/** Cueros y telas que se leen punto por punto sobre la mano. */
export const HAND_CLOTHS = ['brown_leather', 'rough_linen', 'denim_fabric'] as const

const MAKEHUMAN = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data'
const SOURCES: ReadonlyArray<readonly [url: string, file: string]> = [
  ['https://download.blender.org/demo/asset-bundles/human-base-meshes/human-base-meshes-bundle-v1.4.1.zip', 'studio/bundle.zip'],
  ['https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip', 'mh/sys.zip'],
  [`${MAKEHUMAN}/3dobjs/base.obj`, 'mh/base.obj'],
  [`${MAKEHUMAN}/rigs/default.mhskel`, 'mh/default.mhskel'],
  [`${MAKEHUMAN}/rigs/default_weights.mhw`, 'mh/weights.mhw'],
]

/** Mano y antebrazo de la primera persona: ver `blender/hands.py`. */
export async function buildHands(): Promise<void> {
  await handSources()
  for (const look of LOOK_NAMES) await buildLook(look, join(ASSETS_DIR, HAND_LOOKS[look]))
}

async function handSources(): Promise<void> {
  await Promise.all([
    ...SOURCES.map(([url, file]) => download(url, join(CACHE_DIR, 'humanos', file))),
    ...HAND_CLOTHS.flatMap((id) => [textureMap(id, 'Diffuse', '2k'), textureMap(id, 'Displacement', '2k')]),
  ])
}

async function buildLook(look: HandLook, target: string): Promise<void> {
  const raw = ensureDir(rawDir(`hands-${look}`))
  await runBlender('hands.py', [CACHE_DIR, raw, look])
  await packModel(join(raw, 'hands.glb'), target, { textureSize: { hands: 2048 } })
}

if (import.meta.main) {
  const [asked, file] = process.argv.slice(2)
  const look = LOOK_NAMES.find((name) => name === asked)
  if (!look || !file) throw new Error(`Uso: bun src/hands.ts <${LOOK_NAMES.join('|')}> <archivo.glb>`)
  await handSources()
  await buildLook(look, file)
}
