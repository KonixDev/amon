/** Modelos que vienen sin animación: se parten en piezas, se ponen en las manos de otra arma y cada pieza copia lo que hace la suya. */
import { join } from 'node:path'
import type { Material } from '@gltf-transform/core'
import sharp from 'sharp'
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { OriginFile } from './origins.ts'
import { append, type Skinned } from './convert.ts'
import { type Geometry, type Source, geometryOf } from './source.ts'

type Triple = readonly [number, number, number]

/** Un pedazo suelto de la malla: triángulos que se tocan. Medidas del original. */
export interface Piece { node: string; material: string; triangles: number; min: Triple; max: Triple }

export interface Body {
  source: OriginFile
  /** Cómo entra en el arma que presta las manos: grados, escala y centímetros del juego. */
  turn: Triple
  scale: number
  at: Triple
  /** A qué hueso va cada pedazo; `null` = no se usa. */
  sort: (piece: Piece) => string | null
  /** Piezas que se mueven: de dónde copian el movimiento y su eje, en centímetros del juego respecto del arma. */
  bones: Readonly<Record<string, { copies: string; pivot: Triple; /** Cuadros en los que la copia; en los demás está quieta. */ frames?: readonly [number, number] }>>
  /** Dónde va cada material en la lámina única: esquina y lado, de 0 a 1. */
  sheet: Readonly<Record<string, readonly [x: number, y: number, side: number]>>
  sheetSize: readonly [width: number, height: number]
}

export const bodyMatrix = ({ turn, scale, at }: Body): Matrix4 => new Matrix4().compose(
  new Vector3(...at).multiplyScalar(0.01),
  new Quaternion().setFromEuler(new Euler(...turn.map((degrees) => degrees * Math.PI / 180) as [number, number, number])),
  new Vector3(scale, scale, scale),
)

/** Separa los triángulos que no se tocan. */
function islands(geometry: Geometry): number[][] {
  const { position, index } = geometry
  const up = Array.from({ length: position.length / 3 }, (_, i) => i)
  const find = (i: number): number => {
    let at = i
    while (up[at] !== at) at = up[at] = up[up[at] ?? at] ?? at
    return at
  }
  const same = new Map<string, number>()
  for (let i = 0; i < up.length; i++) {
    const key = [0, 1, 2].map((k) => (position[i * 3 + k] ?? 0).toFixed(5)).join()
    const first = same.get(key)
    if (first === undefined) same.set(key, i)
    else up[find(i)] = find(first)
  }
  for (let t = 0; t < index.length; t += 3) for (const k of [1, 2]) up[find(index[t] ?? 0)] = find(index[t + k] ?? 0)
  const groups = new Map<number, number[]>()
  for (let t = 0; t < index.length; t += 3) {
    const root = find(index[t] ?? 0), group = groups.get(root) ?? []
    group.push(t)
    groups.set(root, group)
  }
  return [...groups.values()]
}

/** Solo esos triángulos, con sus puntos. */
function part(geometry: Geometry, triangles: readonly number[]): Geometry {
  const out: Geometry = { position: [], normal: [], uv: [], index: [] }
  const moved = new Map<number, number>()
  for (const t of triangles) for (let k = 0; k < 3; k++) {
    const i = geometry.index[t + k] ?? 0
    let to = moved.get(i)
    if (to === undefined) {
      to = moved.size
      moved.set(i, to)
      out.position.push(...geometry.position.slice(i * 3, i * 3 + 3))
      out.normal.push(...geometry.normal.slice(i * 3, i * 3 + 3))
      out.uv.push(...geometry.uv.slice(i * 2, i * 2 + 2))
    }
    out.index.push(to)
  }
  return out
}

export function bodyMesh(source: Source, body: Body, jointOf: (bone: string) => number, into: Skinned): void {
  const place = bodyMatrix(body), turn = new Matrix4().extractRotation(place)
  const push = (piece: Geometry, material: string, bone: string): void => {
    const [x, y, side] = body.sheet[material] ?? (() => { throw new Error(`Falta ${material} en la lámina`) })()
    const [width, height] = body.sheetSize
    const p = new Vector3()
    for (let i = 0; i < piece.position.length; i += 3) {
      p.fromArray(piece.position, i).applyMatrix4(place).toArray(piece.position, i)
      p.fromArray(piece.normal, i).applyMatrix4(turn).toArray(piece.normal, i)
    }
    for (let i = 0; i < piece.uv.length; i += 2) {
      piece.uv[i] = x + (piece.uv[i] ?? 0) * side
      piece.uv[i + 1] = y + (piece.uv[i + 1] ?? 0) * side * width / height
    }
    append(into, piece, jointOf(bone))
  }
  for (const node of source.doc.getRoot().listNodes()) for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
    const material = primitive.getMaterial()?.getName() ?? '', all = geometryOf(primitive, new Matrix4().fromArray(node.getWorldMatrix()))
    for (const triangles of islands(all)) {
      const at = triangles.flatMap((t) => [0, 1, 2].map((k) => (all.index[t + k] ?? 0) * 3))
      const range = (pick: (...values: number[]) => number): Triple => [0, 1, 2].map((k) => at.reduce((best, i) => pick(best, all.position[i + k] ?? 0), pick === Math.min ? Infinity : -Infinity)) as unknown as Triple
      const bone = body.sort({ node: node.getName(), material, triangles: triangles.length, min: range(Math.min), max: range(Math.max) })
      if (bone === null) continue
      push(part(all, triangles), material, bone)
    }
  }
}

/** Los materiales del original en una sola lámina: una textura y un dibujo por arma. */
export async function bodyMaps(source: Source, body: Body, dir: string): Promise<void> {
  const [width, height] = body.sheetSize
  const image = async (material: Material, kind: 'color' | 'normal' | 'orm', side: number): Promise<Buffer | null> => {
    const texture = kind === 'color' ? material.getBaseColorTexture() : kind === 'normal' ? material.getNormalTexture() : material.getMetallicRoughnessTexture()
    const data = texture?.getImage()
    if (!data) return null
    const small = sharp(data).resize(side, side).removeAlpha()
    // Sin oclusión pintada, el rojo del mapa no dice nada.
    return (kind === 'orm' && !material.getOcclusionTexture() ? small.linear([0, 1, 1], [255, 0, 0]) : small).png({ compressionLevel: 2 }).toBuffer()
  }
  for (const kind of ['color', 'normal', 'orm'] as const) {
    const tiles = await Promise.all(source.doc.getRoot().listMaterials().map(async (material) => {
      const place = body.sheet[material.getName()]
      if (!place) return null
      const input = await image(material, kind, Math.round(place[2] * width))
      return input && { input, left: Math.round(place[0] * width), top: Math.round(place[1] * height) }
    }))
    const background = kind === 'normal' ? { r: 128, g: 128, b: 255 } : kind === 'orm' ? { r: 255, g: 160, b: 0 } : { r: 60, g: 55, b: 50 }
    await sharp({ create: { width, height, channels: 3, background } }).composite(tiles.filter((tile) => tile !== null)).png({ compressionLevel: 3 }).toFile(join(dir, `gun.${kind}.png`))
  }
}
