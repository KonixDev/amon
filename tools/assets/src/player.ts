import { join } from 'node:path'
import { rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { makeHuman } from './makehuman.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { animationLibrary } from './quaternius.ts'

/** Las personas que pueden tocar, en el orden de `PEOPLE_MODELS` en `blood/entities/people.blood`. La primera trae los clips. */
export const PEOPLE = ['player', 'person_1', 'person_2', 'person_3', 'person_4', 'person_5', 'person_6', 'person_7'] as const
export type Person = (typeof PEOPLE)[number]
/** Partes de la piel: lo que tapa la ropa no se dibuja. */
export const SKIN_PARTS = ['head', 'torso', 'hands', 'legs', 'shins', 'feet'] as const

const raw = new Map<Person, Promise<string>>()

/** Arma una persona (una vez por corrida) y devuelve su carpeta: `player.glb`, `body.blend` y los mapas. */
export function rawPerson(person: Person): Promise<string> {
  const known = raw.get(person)
  if (known) return known
  const made = (async () => {
    const dir = ensureDir(rawDir(person))
    const [clips, source] = await Promise.all([animationLibrary(), makeHuman()])
    await runBlender('people.py', [source, dir, person, clips])
    return dir
  })()
  raw.set(person, made)
  return made
}

export async function buildPlayer(): Promise<void> {
  await Promise.all(PEOPLE.map(async (person) => {
    const skin = Object.fromEntries(SKIN_PARTS.filter((part) => part !== 'head').map((part) => [part, 'head']))
    await packModel(join(await rawPerson(person), 'player.glb'), join(ASSETS_DIR, `models/player/${person}.glb`), {
      sameAs: { ...skin, hair_low: 'hair' },
      keepNames: true,
      cutout: ['hair', 'hair_low'],
      // Son ocho: cada una ocupa unos 20 MB en la placa. Entera (2048), 35.
      textureSize: { head: 1536, hair: 768 },
      maps: { normal: { size: 1024, quality: 84 }, orm: { size: 512, quality: 80 } },
      steps: { position: 4096, uv: 4096, normal: 512 },
    })
  }))
}
