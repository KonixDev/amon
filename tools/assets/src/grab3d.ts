import { join } from 'node:path'
import { CACHE_DIR, ensureDir } from './paths.ts'
import { download } from './polyhaven.ts'

/** Animales de grab3d.com (CC0). El lobo gris y el oso polar no traen esqueleto. */
const FILES = ['red-deer-stag-rigged', 'wild-boar-rigged', 'arctic-wolf-rigged', 'grizzly-bear-rigged', 'wolf', 'polar-bear'] as const
/** El sitio contesta 403 a quien no se presenta como navegador. */
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (asset-pipeline)' }

/** Gente vestida, también CC0: el soldado, la piloto y la soldada. */
export const PEOPLE_FILES = ['soldier-rigged', 'female-pilot-rigged', 'female-soldier-rigged'] as const

async function grab(files: readonly string[]): Promise<string> {
  const dir = ensureDir(join(CACHE_DIR, 'grab3d'))
  await Promise.all(files.map((name) => {
    const url = `https://grab3d.com/dl/${name}/${name}.glb`
    return download(url, join(dir, `${name}.glb`), () => fetch(url, { headers: HEADERS }))
  }))
  return dir
}

/** Bajan los originales y devuelven su carpeta. */
export const grab3dAnimals = (): Promise<string> => grab(FILES)
export const grab3dPeople = (): Promise<string> => grab(PEOPLE_FILES)
