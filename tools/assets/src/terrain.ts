import { join } from 'node:path'
import sharp from 'sharp'
import { ASSETS_DIR, ensureDir } from './paths.ts'
import { textureMap } from './polyhaven.ts'

export const TERRAIN_SIZE = 1024

interface TerrainMaterial {
  source: string
  /** Metros que cubre una repetición (medida del escaneo). */
  meters: number
  /** Corrección hacia la paleta fría: brillo, saturación y multiplicador por canal. */
  brightness: number
  saturation: number
  tint: readonly [number, number, number]
}

/** El orden es el de MATERIALS en shared: es la capa dentro de la texture array. */
export const TERRAIN: Readonly<Record<string, TerrainMaterial>> = {
  grass: { source: 'leafy_grass', meters: 2, brightness: 0.95, saturation: 0.55, tint: [1, 1, 0.98] },
  dryGrass: { source: 'withered_grass', meters: 2, brightness: 0.9, saturation: 0.75, tint: [0.98, 1, 0.9] },
  dirt: { source: 'dirt', meters: 2, brightness: 0.95, saturation: 0.7, tint: [0.98, 1, 1.03] },
  forestFloor: { source: 'forrest_ground_01', meters: 2, brightness: 0.75, saturation: 0.3, tint: [1.04, 0.96, 0.86] },
  gravel: { source: 'gravel_floor_02', meters: 2, brightness: 1, saturation: 0.6, tint: [0.98, 1, 1.03] },
  rock: { source: 'rock_face_03', meters: 2.7, brightness: 1.05, saturation: 0.3, tint: [0.97, 1, 1.04] },
  sand: { source: 'damp_sand', meters: 2.04, brightness: 1.15, saturation: 0.5, tint: [0.98, 1, 1.03] },
  snow: { source: 'snow_02', meters: 2, brightness: 1.25, saturation: 0.6, tint: [0.98, 1, 1.02] },
}

async function channel(path: string, normalise: boolean): Promise<Buffer> {
  const base = sharp(path).resize(TERRAIN_SIZE, TERRAIN_SIZE, { fit: 'fill' })
  const image = normalise ? base.normalise({ lower: 0.5, upper: 99.5 }) : base
  return image.toColourspace('b-w').extractChannel(0).raw({ depth: 'uchar' }).toBuffer()
}

export async function buildTerrain(): Promise<void> {
  const out = ensureDir(join(ASSETS_DIR, 'terrain'))
  await Promise.all(Object.entries(TERRAIN).map(async ([name, material]) => {
    const [color, normal, ao, rough, height] = await Promise.all([
      textureMap(material.source, 'Diffuse'),
      textureMap(material.source, 'nor_gl'),
      textureMap(material.source, 'AO'),
      textureMap(material.source, 'Rough'),
      textureMap(material.source, 'Displacement', '1k', 'png'),
    ])
    await sharp(color)
      .resize(TERRAIN_SIZE, TERRAIN_SIZE, { fit: 'fill' })
      .removeAlpha()
      .modulate({ brightness: material.brightness, saturation: material.saturation })
      .linear([...material.tint], [0, 0, 0])
      .webp({ quality: 82, effort: 6, smartSubsample: true })
      .toFile(join(out, `${name}_color.webp`))
    await sharp(normal)
      .resize(TERRAIN_SIZE, TERRAIN_SIZE, { fit: 'fill' })
      .removeAlpha()
      .webp({ quality: 86, effort: 6, smartSubsample: true })
      .toFile(join(out, `${name}_normal.webp`))
    const planes = await Promise.all([channel(ao, false), channel(rough, false), channel(height, true)])
    const pixels = Buffer.alloc(TERRAIN_SIZE * TERRAIN_SIZE * 3)
    planes.forEach((plane, offset) => {
      if (plane.length !== TERRAIN_SIZE * TERRAIN_SIZE) throw new Error(`Canal inesperado en ${name}`)
      for (let i = 0; i < plane.length; i++) pixels[i * 3 + offset] = plane[i] ?? 0
    })
    await sharp(pixels, { raw: { width: TERRAIN_SIZE, height: TERRAIN_SIZE, channels: 3 } })
      .webp({ quality: 84, effort: 6, smartSubsample: true })
      .toFile(join(out, `${name}_orm.webp`))
    console.log(`terreno: ${name}`)
  }))
}
