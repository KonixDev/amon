import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import sharp from 'sharp'
import { type ModelInfo, inspectModel } from './glb.ts'
import { type Collider, MODELS } from './limits.ts'
import { ASSETS_DIR, CACHE_DIR } from './paths.ts'
import { TERRAIN, TERRAIN_SIZE } from './terrain.ts'

export interface Impostor {
  color: string
  normal: string
  views: number
  /** Metros que cubre cada vista: ancho centrado en el tronco, alto desde `bottom`. */
  width: number
  height: number
  bottom: number
}

export interface Manifest {
  version: 1
  terrain: {
    size: number
    order: string[]
    materials: Record<string, { color: string; normal: string; orm: string; color2k: string; detail2k: string; average: readonly number[]; meters: number }>
  }
  models: Record<string, ModelInfo & { impostor?: Impostor; collider?: Collider }>
  files: Record<string, number>
}

export const MANIFEST_PATH = join(ASSETS_DIR, 'manifest.json')

/** Rutas con `/` en cualquier sistema: son claves del manifiesto y las usa el cliente como URL. */
export function listAssets(): string[] {
  return readdirSync(ASSETS_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => relative(ASSETS_DIR, join(entry.parentPath, entry.name)).replaceAll(sep, '/'))
    .sort()
}

async function impostorOf(model: string, previous?: Impostor): Promise<Impostor | undefined> {
  const base = model.replace(/\.glb$/, '')
  const color = `${base}_impostor.webp`
  if (!existsSync(join(ASSETS_DIR, color))) return undefined
  const frame = join(CACHE_DIR, 'raw', `${base.replace('models/', '')}_impostor.json`)
  // Sin caché local (por ejemplo al reconstruir solo el terreno) se conserva lo ya medido.
  const size = existsSync(frame)
    ? ((await Bun.file(frame).json()) as Pick<Impostor, 'width' | 'height' | 'bottom'>)
    : previous
  if (!size) throw new Error(`Falta la medida del impostor de ${model}`)
  const { width, height, bottom } = size
  return { color, normal: `${base}_impostor_normal.webp`, views: 8, width, height, bottom }
}

/** El total no se guarda: con un solo número para todos, dos ramas que tocan recursos chocan siempre ahí. */
export const totalBytes = ({ files }: Pick<Manifest, 'files'>): number => Object.values(files).reduce((sum, bytes) => sum + bytes, 0)

export async function buildManifest(): Promise<Manifest> {
  const previous = existsSync(MANIFEST_PATH) ? ((await Bun.file(MANIFEST_PATH).json()) as Manifest) : undefined
  const models: Manifest['models'] = {}
  for (const [model, { collider }] of Object.entries(MODELS)) {
    const path = join(ASSETS_DIR, model)
    if (!existsSync(path)) continue
    const impostor = await impostorOf(model, previous?.models[model]?.impostor)
    models[model] = { ...(await inspectModel(path)), ...(impostor ? { impostor } : {}), ...(collider ? { collider } : {}) }
  }
  const files: Record<string, number> = {}
  for (const path of listAssets()) {
    // Los créditos no son un recurso del juego, y en Windows git les cambia los finales de línea (y el peso).
    if (path !== 'manifest.json' && path !== 'CREDITOS.md') files[path] = statSync(join(ASSETS_DIR, path)).size
  }
  const names = Object.keys(TERRAIN)
  return {
    version: 1,
    terrain: {
      size: TERRAIN_SIZE,
      order: names,
      materials: Object.fromEntries(
        Object.entries(TERRAIN).map(([name, material]) => [
          name,
          {
            color: `terrain/${name}_color.webp`,
            normal: `terrain/${name}_normal.webp`,
            orm: `terrain/${name}_orm.webp`,
            color2k: `terrain/${name}_color_2k.webp`,
            detail2k: `terrain/${name}_detail_2k.webp`,
            average: material.average,
            meters: material.meters,
          },
        ]),
      ),
    },
    models,
    files,
  }
}

export async function imageSize(path: string): Promise<{ width: number; height: number }> {
  const { width, height } = await sharp(path).metadata()
  return { width: width ?? 0, height: height ?? 0 }
}
