import { join } from 'node:path'
import { rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { grab3dAnimals } from './grab3d.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'

/** Los de `AnimalKind` en `blood/protocol/enums.blood`, con el nombre de su archivo. */
export const ANIMALS = ['stag', 'doe', 'boar', 'wolf', 'bear', 'white_wolf', 'polar_bear'] as const
const CLIPS = ['idle', 'alert', 'graze', 'walk', 'trot', 'run', 'threat', 'attack', 'rest', 'swim', 'hurt', 'death'] as const
export const animalClips = (name: string): readonly string[] => (name.endsWith('wolf') ? [...CLIPS, 'howl', 'stalk'] : CLIPS)

/** `AMON_ANIMALES=wolf,bear` rehace solo esos; `AMON_ANIMALES_PASO=clips` no vuelve a hornear la malla. */
export async function buildAnimals(): Promise<void> {
  const raw = ensureDir(rawDir('animals'))
  const only = process.env.AMON_ANIMALES?.split(',')
  const source = await grab3dAnimals()
  await Promise.all(ANIMALS.filter((name) => !only || only.includes(name)).map(async (name) => {
    await runBlender('animals.py', [source, raw, name, process.env.AMON_ANIMALES_PASO ?? 'todo'])
    await packModel(join(raw, `${name}.glb`), join(ASSETS_DIR, `models/animals/${name}.glb`), {
      maps: { color: { size: 1280, quality: 80 }, normal: { size: 768, quality: 82 }, orm: { size: 512, quality: 74 } },
      mover: 'root',
      steps: { position: 1024, uv: 8192, normal: 127 },
      resample: true,
    })
  }))
}
