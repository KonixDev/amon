/** Carga de `assets/` tolerante: si un archivo falta, se reemplaza por algo generado en el momento. */
import {
  DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping,
  SRGBColorSpace, UnsignedByteType,
} from 'three'
import { MATERIALS } from '@amon/shared/worldgen'

export interface ImpostorInfo { color: string; normal: string; views: number; width: number; height: number; bottom: number }
export interface Manifest {
  terrain: { order: string[]; materials: Record<string, { color: string; normal: string; orm: string; meters: number }> }
  models: Record<string, { impostor?: ImpostorInfo }>
}

export const assetUrl = (path: string): string => new URL(path, document.baseURI).href

export async function loadManifest(): Promise<Manifest | null> {
  try {
    const response = await fetch(assetUrl('manifest.json'))
    // `vite dev` contesta index.html a lo que no existe.
    if (!response.ok || !(response.headers.get('content-type') ?? '').includes('json')) return null
    return await response.json() as Manifest
  } catch {
    return null
  }
}

/** Píxeles RGBA de una imagen a la medida pedida, o `null` si no está. */
export async function loadPixels(path: string, width: number, height: number): Promise<Uint8ClampedArray | null> {
  try {
    const response = await fetch(assetUrl(path))
    if (!response.ok) return null
    const bitmap = await createImageBitmap(await response.blob(), {
      resizeWidth: width, resizeHeight: height, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none',
    })
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    return ctx.getImageData(0, 0, width, height).data
  } catch {
    return null
  }
}

function setup(texture: DataArrayTexture, anisotropy: number): DataArrayTexture {
  texture.format = RGBAFormat
  texture.type = UnsignedByteType
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}

const FALLBACK: Record<(typeof MATERIALS)[number], [number, number, number]> = {
  grass: [84, 92, 52], dryGrass: [132, 120, 78], dirt: [96, 78, 58], forestFloor: [70, 58, 42],
  gravel: [118, 114, 108], rock: [104, 102, 98], sand: [168, 154, 124], snow: [226, 232, 238],
}

/** Corrección de color por capa (lineal): isla fría y húmeda, no desierto. */
const TINT: Record<(typeof MATERIALS)[number], [number, number, number]> = {
  grass: [0.65, 0.79, 0.77], dryGrass: [0.5, 0.64, 0.74], dirt: [0.39, 0.46, 0.63], forestFloor: [0.37, 0.45, 0.65],
  gravel: [0.24, 0.27, 0.34], rock: [0.61, 0.61, 0.59], sand: [0.46, 0.58, 0.73], snow: [0.8, 0.83, 0.88],
}

export interface TerrainTextures {
  /** RGB color, A oclusión. */
  color: DataArrayTexture
  /** RG normal, B rugosidad, A altura. */
  detail: DataArrayTexture
  /** Metros que cubre una repetición, por capa. */
  meters: number[]
  /** Color medio lineal por capa: con eso se pinta el pasto. */
  average: number[]
  tint: number[]
}

/** Junta tres imágenes por material en dos texturas: la mitad de lecturas por píxel. */
export async function loadTerrainTextures(manifest: Manifest | null, size: number, anisotropy: number): Promise<TerrainTextures> {
  const layer = size * size * 4
  const color = new Uint8Array(layer * MATERIALS.length)
  const detail = new Uint8Array(layer * MATERIALS.length)
  const meters: number[] = []
  const average: number[] = []
  await Promise.all(MATERIALS.map(async (name, k) => {
    const entry = manifest?.terrain.materials[name]
    const [c, n, o] = entry
      ? await Promise.all([entry.color, entry.normal, entry.orm].map((p) => loadPixels(p, size, size)))
      : [null, null, null]
    meters[k] = entry?.meters ?? 2
    const base = layer * k
    const flat = FALLBACK[name]
    const sum = [0, 0, 0]
    for (let i = 0; i < layer; i += 4) {
      const grain = c ? 0 : ((Math.imul((i >> 2) + k * 77, 2654435761) >>> 24) - 128) * 0.12
      for (let j = 0; j < 3; j++) {
        const value = c ? c[i + j]! : flat[j]! + grain
        color[base + i + j] = value
        sum[j]! += (value / 255) ** 2.2
      }
      color[base + i + 3] = o ? o[i]! : 255
      detail[base + i] = n ? n[i]! : 128
      detail[base + i + 1] = n ? n[i + 1]! : 128
      detail[base + i + 2] = o ? o[i + 1]! : 235
      detail[base + i + 3] = o ? o[i + 2]! : 128 + grain * 4
    }
    for (let j = 0; j < 3; j++) average[k * 3 + j] = (sum[j]! / (size * size)) * TINT[name][j]!
  }))
  const colorTexture = setup(new DataArrayTexture(color, size, size, MATERIALS.length), anisotropy)
  colorTexture.colorSpace = SRGBColorSpace
  return { color: colorTexture, detail: setup(new DataArrayTexture(detail, size, size, MATERIALS.length), anisotropy), meters, average, tint: MATERIALS.flatMap((name) => TINT[name]) }
}

/** Ruido que se repite sin costura: cuatro canales con distinta escala. Lo usan nubes, agua, suelo y viento. */
export function createNoiseTexture(anisotropy: number): DataTexture {
  const size = 256
  const data = new Uint8Array(size * size * 4)
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(size * size)
    let amplitude = 1
    for (let cells = 4 << (c & 1); cells <= 128; cells *= 2) {
      const grid = new Float32Array(cells * cells)
      for (let i = 0; i < grid.length; i++) {
        let h = Math.imul(i + 1, 374761393) ^ Math.imul(cells + c * 1013, 668265263)
        h = Math.imul(h ^ (h >>> 13), 1274126177)
        grid[i] = ((h ^ (h >>> 16)) >>> 0) / 4294967296
      }
      const step = cells / size
      for (let y = 0; y < size; y++) {
        const gy = y * step
        const iy = Math.floor(gy)
        const fy = gy - iy
        const wy = fy * fy * (3 - 2 * fy)
        for (let x = 0; x < size; x++) {
          const gx = x * step
          const ix = Math.floor(gx)
          const fx = gx - ix
          const wx = fx * fx * (3 - 2 * fx)
          const x1 = (ix + 1) % cells
          const y0 = iy * cells
          const y1 = ((iy + 1) % cells) * cells
          const a = grid[y0 + ix]! + (grid[y0 + x1]! - grid[y0 + ix]!) * wx
          const b = grid[y1 + ix]! + (grid[y1 + x1]! - grid[y1 + ix]!) * wx
          sum[y * size + x]! += (a + (b - a) * wy) * amplitude
        }
      }
      amplitude *= 0.55
    }
    let lo = Infinity
    let hi = -Infinity
    for (const v of sum) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
    for (let i = 0; i < sum.length; i++) data[i * 4 + c] = ((sum[i]! - lo) / (hi - lo)) * 255
  }
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.anisotropy = anisotropy
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}
