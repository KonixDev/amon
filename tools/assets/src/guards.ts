import { join } from 'node:path'
import { rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { rawPlayer } from './player.ts'

/** La ropa de cada rango, en el orden de `GuardRank`: `GUARD_MODELS` en `blood/entities/guards.blood`. */
export const GUARD_RANKS = {
  lookout: 'models/player/guard_lookout.glb',
  soldier: 'models/player/guard_soldier.glb',
  heavy: 'models/player/guard_heavy.glb',
} as const

export async function buildGuards(): Promise<void> {
  const body = await rawPlayer()
  await Promise.all(Object.entries(GUARD_RANKS).map(async ([rank, path]) => {
    const raw = ensureDir(rawDir(`guard_${rank}`))
    await runBlender('guards.py', [body, raw, rank])
    await packModel(join(raw, 'guard.glb'), join(ASSETS_DIR, path))
  }))
}
