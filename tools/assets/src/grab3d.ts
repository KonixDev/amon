import { join } from 'node:path'
import { CACHE_DIR, ensureDir } from './paths.ts'
import { download } from './polyhaven.ts'

/** Animales de grab3d.com (CC0). El lobo gris y el oso polar no traen esqueleto. */
const FILES = ['red-deer-stag-rigged', 'wild-boar-rigged', 'arctic-wolf-rigged', 'grizzly-bear-rigged', 'wolf', 'polar-bear'] as const
/** El sitio contesta 403 a quien no se presenta como navegador. */
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (asset-pipeline)' }

/** Baja los originales y devuelve su carpeta. */
export async function grab3dAnimals(): Promise<string> {
  const dir = ensureDir(join(CACHE_DIR, 'grab3d'))
  await Promise.all(FILES.map((name) => {
    const url = `https://grab3d.com/dl/${name}/${name}.glb`
    return download(url, join(dir, `${name}.glb`), () => fetch(url, { headers: HEADERS }))
  }))
  return dir
}
