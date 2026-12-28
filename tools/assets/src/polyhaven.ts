import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { CACHE_DIR, TOOL_DIR, ensureDir } from './paths.ts'

const API = 'https://api.polyhaven.com'
const HEADERS = { 'User-Agent': 'asset-pipeline/1.0' }

interface RemoteFile {
  url: string
  include?: Record<string, { url: string }>
}
type FileTree = { [key: string]: FileTree | RemoteFile }

/** SHA-256 de cada original que se baja: lo que llega, y lo que ya está en el caché, tiene que coincidir. */
export const HASHES_FILE = join(TOOL_DIR, 'descargas.json')

type Get = () => Promise<Response>

async function body(url: string, get: Get): Promise<Uint8Array> {
  const response = await get()
  if (!response.ok) throw new Error(`No se pudo bajar ${url}: ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

function save(target: string, data: Uint8Array): void {
  ensureDir(dirname(target))
  writeFileSync(`${target}.part`, data)
  renameSync(`${target}.part`, target)
}

const readHashes = (file: string): Record<string, string> => JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>

function annotate(file: string, url: string, hash: string): void {
  const all = Object.entries({ ...readHashes(file), [url]: hash }).sort(([a], [b]) => (a < b ? -1 : 1))
  writeFileSync(file, `${JSON.stringify(Object.fromEntries(all), null, 2)}\n`)
}

/**
 * Baja `url` a `target` y controla el hash anotado. `record` anota las direcciones que faltan con lo que contesta el
 * servidor en ese momento; las ya anotadas se controlan igual. `get` = cómo pedirlo, si no es un GET directo.
 */
export function downloader(hashesFile: string, record: boolean): (url: string, target: string, get?: Get) => Promise<string> {
  const inFlight = new Map<string, Promise<string>>()

  async function fetchTo(url: string, target: string, get: Get): Promise<string> {
    const expected = readHashes(hashesFile)[url]
    if (expected === undefined && !record) {
      throw new Error(`No está anotado el hash de ${url}. Para sumarlo, corré lo mismo con AMON_ASSETS_ANOTAR=1 (tools/assets/README.md).`)
    }
    // Para anotar no vale lo del caché: nadie sabe de dónde salió.
    const cached = expected !== undefined && existsSync(target)
    const data = cached ? new Uint8Array(await Bun.file(target).arrayBuffer()) : await body(url, get)
    const hash = new Bun.CryptoHasher('sha256').update(data).digest('hex')
    if (expected !== undefined && hash !== expected) {
      const what = cached ? `${target} (borralo y volvé a correr)` : `Lo que llegó de ${url}`
      throw new Error(`${what} no coincide con el hash anotado: tiene ${hash} y se esperaba ${expected}`)
    }
    if (!cached) save(target, data)
    if (expected === undefined) annotate(hashesFile, url, hash)
    return target
  }

  /** Dos materiales pueden pedir el mismo mapa a la vez: se baja una sola vez. */
  return (url, target, get = () => fetch(url, { headers: HEADERS })) => {
    const pending = inFlight.get(target) ?? fetchTo(url, target, get).finally(() => inFlight.delete(target))
    inFlight.set(target, pending)
    return pending
  }
}

export const download = downloader(HASHES_FILE, process.env['AMON_ASSETS_ANOTAR'] === '1')

/** La lista de archivos cambia del lado de Poly Haven: no se anota. Lo que se controla son los archivos que nombra. */
async function fileTree(id: string): Promise<FileTree> {
  const file = join(CACHE_DIR, 'polyhaven', id, 'files.json')
  if (!existsSync(file)) save(file, await body(`${API}/files/${id}`, () => fetch(`${API}/files/${id}`, { headers: HEADERS })))
  return (await Bun.file(file).json()) as FileTree
}

function pick(tree: FileTree, id: string, ...path: string[]): RemoteFile {
  let node: FileTree | RemoteFile | undefined = tree
  for (const key of path) node = (node as FileTree | undefined)?.[key]
  if (!node || typeof (node as RemoteFile).url !== 'string') {
    throw new Error(`Poly Haven no tiene ${id}/${path.join('/')}`)
  }
  return node as RemoteFile
}

export type TextureMap = 'Diffuse' | 'nor_gl' | 'AO' | 'Rough' | 'Displacement' | 'Alpha'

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
