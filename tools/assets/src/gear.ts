import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { SOURCE_DIR, rawDir, runBlender } from './blender.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { modelGltf } from './polyhaven.ts'
import { rawMaterial } from './trees.ts'

export interface Look {
  source: string
  saturation?: number
  brightness?: number
  /** Giro de tono en grados. */
  hue?: number
  /** Cuánto de metal, de 0 a 1. */
  metal?: number
}

/** Materiales propios de las piezas armadas por código, desde texturas CC0. */
const MATERIALS: Readonly<Record<string, Look>> = {
  wood: { source: 'rough_wood', saturation: 1.5, brightness: 0.95 },
  planks: { source: 'rough_wood', saturation: 1.3, brightness: 1.05 },
  hide: { source: 'fabric_leather_02', saturation: 0.45, brightness: 0.6 },
  sack: { source: 'hessian_230', saturation: 0.7, brightness: 0.85 },
  string: { source: 'hessian_230', saturation: 0.35, brightness: 1.25 },
  flint: { source: 'rock_face_03', saturation: 0.2, brightness: 0.75 },
  feather: { source: 'rough_linen', saturation: 0.05, brightness: 0.8 },
}

/** Baja las texturas y deja cada material con su color corregido en la carpeta cruda. */
export async function prepareMaterials(looks: Readonly<Record<string, Look>>, dir: string): Promise<void> {
  await Promise.all(
    Object.entries(looks).map(async ([name, look]) => {
      await rawMaterial(look.source, dir, name, Math.round((look.metal ?? 0) * 255))
      await sharp(join(dir, `${name}.color.jpg`))
        .modulate({ saturation: look.saturation ?? 1, brightness: look.brightness ?? 1, hue: look.hue ?? 0 })
        .png()
        .toFile(join(dir, `${name}.color.png`))
    }),
  )
}

const small = { hide: 512, string: 256, flint: 256, feather: 256, sack: 1024 }

const scanColor = async (id: string): Promise<string> =>
  join(dirname(await modelGltf(id)), 'textures', `${id}_diff_1k.jpg`)

let prepared: Promise<void> | undefined

async function buildGear(group: string, names: readonly string[]): Promise<void> {
  const raw = ensureDir(rawDir('gear'))
  prepared ??= prepareMaterials(MATERIALS, raw)
  await prepared
  await Promise.all(names.map(async (name) => {
    await runBlender('gear.py', [SOURCE_DIR, raw, name])
    await packModel(join(raw, `${name}.glb`), join(ASSETS_DIR, 'models', group, `${name}.glb`), { textureSize: small })
  }))
}

export async function buildWeapons(): Promise<void> {
  await Promise.all(['service_pistol', 'rock_07', 'rock_09'].map((id) => modelGltf(id)))
  const raw = ensureDir(rawDir('gear'))
  // Los cantos rodados son del desierto: se les baja el naranja.
  for (const id of ['rock_07', 'rock_09']) {
    await sharp(await scanColor(id)).modulate({ saturation: 0.3, brightness: 0.85 }).png().toFile(join(raw, `${id}.color.png`))
  }
  await buildGear('weapons', ['pistol', 'hatchet', 'rock_tool', 'bow', 'arrow'])
}

export const buildProps = (): Promise<void> => buildGear('props', ['loot_bag'])
export const buildPieces = (): Promise<void> => buildGear('build', ['foundation_wood', 'wall_wood'])
