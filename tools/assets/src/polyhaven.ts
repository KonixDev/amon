import { existsSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { CACHE_DIR, ensureDir } from './paths.ts'

const API = 'https://api.polyhaven.com'
const HEADERS = { 'User-Agent': 'asset-pipeline/1.0' }

interface RemoteFile {
  url: string
  include?: Record<string, { url: string }>
}
type FileTree = { [key: string]: FileTree | RemoteFile }

const inFlight = new Map<string, Promise<string>>()

/** Dos materiales pueden pedir el mismo mapa a la vez: se baja una sola vez. */
export function download(url: string, target: string): Promise<string> {
  const pending = inFlight.get(target) ?? fetchTo(url, target).finally(() => inFlight.delete(target))
  inFlight.set(target, pending)
  return pending
}

async function fetchTo(url: string, target: string): Promise<string> {
  if (existsSync(target)) return target
  const response = await fetch(url, { headers: HEADERS })
  if (!response.ok) throw new Error(`No se pudo bajar ${url}: ${response.status}`)
  ensureDir(dirname(target))
  const partial = `${target}.part`
  await Bun.write(partial, await response.arrayBuffer())
  renameSync(partial, target)
  return target
}

async function fileTree(id: string): Promise<FileTree> {
  const cached = await download(`${API}/files/${id}`, join(CACHE_DIR, 'polyhaven', id, 'files.json'))
  return (await Bun.file(cached).json()) as FileTree
}

function pick(tree: FileTree, id: string, ...path: string[]): RemoteFile {
  let node: FileTree | RemoteFile | undefined = tree
  for (const key of path) node = (node as FileTree | undefined)?.[key]
  if (!node || typeof (node as RemoteFile).url !== 'string') {
    throw new Error(`Poly Haven no tiene ${id}/${path.join('/')}`)
  }
  return node as RemoteFile
}

export type TextureMap = 'Diffuse' | 'nor_gl' | 'AO' | 'Rough' | 'Displacement'

/** Baja un mapa de una textura CC0 y devuelve la ruta local. */
export async function textureMap(
  id: string,
  map: TextureMap,
  resolution = '1k',
  format = 'jpg',
): Promise<string> {
  const file = pick(await fileTree(id), id, map, resolution, format)
  return download(file.url, join(CACHE_DIR, 'polyhaven', id, `${map}_${resolution}.${format}`))
}

/** Baja un modelo CC0 en glTF con sus texturas y devuelve la ruta del .gltf. */
export async function modelGltf(id: string, resolution = '1k'): Promise<string> {
  const file = pick(await fileTree(id), id, 'gltf', resolution, 'gltf')
  const dir = join(CACHE_DIR, 'polyhaven', id, resolution)
  await Promise.all(
    Object.entries(file.include ?? {}).map(([name, item]) => {
      if (name.includes('..') || name.startsWith('/')) throw new Error(`Ruta insegura: ${name}`)
      return download(item.url, join(dir, name))
    }),
  )
  return download(file.url, join(dir, `${id}.gltf`))
}
