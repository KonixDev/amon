import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { CACHE_DIR, ensureDir } from './paths.ts'

/** Microsoft Rocketbox (MIT). Fijo en un commit: lo que se baja es siempre lo mismo. */
const ROOT = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/Assets/Avatars'
const MAPS = ['body_color', 'body_normal', 'body_specular', 'head_color', 'head_normal', 'head_specular'] as const

/** Baja solo la malla y las texturas de una persona, y devuelve su carpeta. `prefix` = el de sus texturas. */
export async function rocketbox(group: 'Professions' | 'Adults', name: string, prefix: string): Promise<string> {
  const dir = ensureDir(join(CACHE_DIR, 'rocketbox', name))
  const wanted = [[`${name}.fbx`, `Export/${name}.fbx`], ...MAPS.map((map) => [`${prefix}_${map}.tga`, `Textures/${prefix}_${map}.tga`])] as const
  await Promise.all(wanted.map(async ([file, path]) => {
    const target = join(dir, file!)
    if (existsSync(target)) return
    const response = await fetch(`${ROOT}/${group}/${name}/${path}`)
    if (!response.ok) throw new Error(`Rocketbox respondió ${response.status} para ${path}`)
    await Bun.write(target, await response.arrayBuffer())
  }))
  return dir
}
