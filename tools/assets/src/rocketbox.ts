import { join } from 'node:path'
import { CACHE_DIR, ensureDir } from './paths.ts'
import { download } from './polyhaven.ts'

/** Microsoft Rocketbox (MIT). Fijo en un commit: lo que se baja es siempre lo mismo. */
const COMMIT = '0943055db6ec570bcef9f2c8b41c9e5467c808f9'
const ROOT = `https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/${COMMIT}/Assets/Avatars`
const MAPS = ['body_color', 'body_normal', 'body_specular', 'head_color', 'head_normal', 'head_specular'] as const

/** Baja solo la malla y las texturas de una persona, y devuelve su carpeta. `prefix` = el de sus texturas. */
export async function rocketbox(group: 'Professions' | 'Adults', name: string, prefix: string): Promise<string> {
  const dir = ensureDir(join(CACHE_DIR, 'rocketbox', name))
  const wanted = [[`${name}.fbx`, `Export/${name}.fbx`], ...MAPS.map((map) => [`${prefix}_${map}.tga`, `Textures/${prefix}_${map}.tga`])] as const
  await Promise.all(wanted.map(([file, path]) => download(`${ROOT}/${group}/${name}/${path}`, join(dir, file!))))
  return dir
}
