/** Modelos sueltos de Sketchfab con licencia CC BY 4.0: hay que nombrar al autor (`credits.ts` lo saca de acá). */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { NodeIO, type Texture } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import sharp from 'sharp'
import { SOURCE_DIR } from './blender.ts'
import { CACHE_DIR, ensureDir } from './paths.ts'
import { download } from './polyhaven.ts'

interface Shared {
  /** Ficha de Sketchfab: ahí se ve la licencia. */
  page: string
  title: string
  author: string
  /** Copia pública del original en Objaverse: Sketchfab pide cuenta para bajarlo. */
  file: string
  /** Lo que se le cambia al color, sobre los píxeles RGB de una imagen cuadrada de `side`. */
  repaint?: (pixels: Buffer, side: number) => void
}

const OBJAVERSE = 'https://huggingface.co/datasets/allenai/objaverse/resolve/d77892b9b88fbd7967754d6f022fe8fe2bec15a9/glbs'

/**
 * La venda trae impresas dos cruces rojas, un emblema protegido, y avisos en inglés: las cruces pasan al verde del botiquín y
 * los avisos se borran con la tela de al lado.
 */
function calmPrint(pixels: Buffer, side: number): void {
  const at = (x: number, y: number): number => (y * side + x) * 3
  for (let y = 0; y < side; y++) {
    const v = y / side
    const written = (v > 0.115 && v < 0.175) || (v > 0.715 && v < 0.77)
    for (let x = 0; x < side * 0.33; x++) {
      const i = at(x, y)
      const [r, g, b] = [pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0]
      if (written) {
        // Una franja lisa del mismo alto.
        const from = at(x, Math.round((v < 0.5 ? v + 0.285 : v + 0.10) * side))
        for (let k = 0; k < 3; k++) pixels[i + k] = pixels[from + k] ?? 0
        continue
      }
      const red = Math.min(1, Math.max(0, (r - Math.max(g, b)) / Math.max(r, 1) - 0.12) / 0.38)
      if (red <= 0) continue
      const ink = [r * 0.20, r * 0.46, r * 0.27]
      for (let k = 0; k < 3; k++) pixels[i + k] = Math.round((pixels[i + k] ?? 0) * (1 - red) + (ink[k] ?? 0) * red)
    }
  }
}

export const SHARED: Readonly<Record<string, Shared>> = {
  syringe: {
    page: 'https://sketchfab.com/3d-models/syringe-cdcc401bf48d42e3895965d52eb2f3d8',
    title: 'Syringe',
    author: 'DJMaesen',
    file: `${OBJAVERSE}/000-090/cdcc401bf48d42e3895965d52eb2f3d8.glb`,
    // Casi negra, en la mano no se distinguían las piezas.
    repaint: (pixels) => { for (let i = 0; i < pixels.length; i++) pixels[i] = Math.min(255, Math.round((pixels[i] ?? 0) * 1.7)) },
  },
  bandage_roll: {
    page: 'https://sketchfab.com/3d-models/bandage-roll-dd33fad87aec468daeb0398ea4a6389f',
    title: 'Bandage Roll',
    author: 'Tactical_Beard',
    file: `${OBJAVERSE}/000-138/dd33fad87aec468daeb0398ea4a6389f.glb`,
    repaint: calmPrint,
  },
}

/** Baja uno y lo deja como los de Poly Haven (`<id>/1k/<id>.gltf` y sus mapas al lado): así lo lee `scan` de `kit.py`. */
export async function sharedGltf(id: string): Promise<string> {
  const model = SHARED[id]
  if (!model) throw new Error(`No está en SHARED: ${id}`)
  const dir = join(SOURCE_DIR, id, '1k')
  const target = join(dir, `${id}.gltf`)
  const original = await download(model.file, join(CACHE_DIR, 'sketchfab', `${id}.glb`))
  if (existsSync(target)) return target
  const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(original)
  const material = doc.getRoot().listMaterials()[0]
  if (!material) throw new Error(`Sin material: ${id}`)
  material.setName(id)
  ensureDir(join(dir, 'textures'))
  const keep = async (texture: Texture | null, key: string, repaint?: Shared['repaint']): Promise<void> => {
    const image = texture?.getImage()
    if (!image) throw new Error(`${id} no trae el mapa ${key}`)
    const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    repaint?.(data, info.width)
    await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toFile(join(dir, 'textures', `${id}_${key}_1k.jpg`))
  }
  await Promise.all([
    keep(material.getBaseColorTexture(), 'diff', model.repaint),
    keep(material.getNormalTexture(), 'nor_gl'),
    keep(material.getMetallicRoughnessTexture(), 'arm'),
  ])
  // Los mapas van aparte: el .gltf queda solo con la forma.
  for (const texture of doc.getRoot().listTextures()) texture.dispose()
  await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(target, doc)
  return target
}
