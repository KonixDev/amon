import { join } from 'node:path'
import { rawDir, runBlender } from './blender.ts'
import { prepareMaterials } from './gear.ts'
import { packModel } from './glb.ts'
import { grab3dPeople } from './grab3d.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { rawPerson } from './player.ts'
import { animationLibrary } from './quaternius.ts'

/** Un guardia de cuerpo entero por rango, en el orden de `GuardRank`: `GUARD_MODELS` en `blood/entities/guards.blood`. */
export const GUARD_RANKS = {
  lookout: 'models/player/guard_lookout.glb',
  soldier: 'models/player/guard_soldier.glb',
  heavy: 'models/player/guard_heavy.glb',
} as const

/** Tela y lana de la armadura del pesado. */
const CLOTHS = {
  knit: { source: 'knitted_fleece', saturation: 0.5, brightness: 0.95 },
  canvas: { source: 'hessian_230', saturation: 0.55, brightness: 0.62 },
} as const

/** Lleva un modelo de grab3d (entero o una prenda) al esqueleto del juego y devuelve su carpeta. */
export async function rawOutfit(what: keyof typeof GUARD_RANKS | 'coat' | 'pants' | 'boots'): Promise<string> {
  const dir = ensureDir(rawDir(what))
  const [source, clips, man, woman] = await Promise.all([grab3dPeople(), animationLibrary(), rawPerson('player'), rawPerson('person_2')])
  await runBlender('outfits.py', [source, dir, what, clips, man, woman])
  return dir
}

async function armored(): Promise<string> {
  const dir = ensureDir(rawDir('guard_heavy'))
  const cloths = ensureDir(rawDir('guard_cloths'))
  const [uniform, man] = await Promise.all([rawOutfit('heavy'), rawPerson('player'), prepareMaterials(CLOTHS, cloths)])
  await runBlender('armor.py', [uniform, dir, man, cloths])
  return dir
}

export async function buildGuards(): Promise<void> {
  await Promise.all(Object.entries(GUARD_RANKS).map(async ([rank, path]) => {
    const dir = rank === 'heavy' ? await armored() : await rawOutfit(rank as 'lookout' | 'soldier')
    await packModel(join(dir, 'guard.glb'), join(ASSETS_DIR, path), {
      textureSize: { uniform: 1536, hands: 256, gloves: 256, gear: 768 },
      maps: { normal: { size: 1024, quality: 84 }, orm: { size: 512, quality: 80 } },
      steps: { position: 4096, uv: 4096, normal: 512 },
    })
  }))
}
