/** Lee un modelo de los originales y contesta dónde está cada nodo en cada cuadro, en los ejes del autor. */
import type { Accessor, Animation, Document, Node, Primitive } from '@gltf-transform/core'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { gltfIO } from '../glb.ts'

/** Sketchfab le agrega un número a cada nodo (`L_wrist_03`). */
export const plain = (name: string): string => name.replace(/_0?\d+$/, '')

interface Track { times: Float32Array; values: Float32Array; size: number }

const floats = (accessor: Accessor | null): Float32Array => {
  if (!accessor) throw new Error('Animación sin datos')
  const out = new Float32Array(accessor.getCount() * accessor.getElementSize())
  const element: number[] = []
  for (let i = 0; i < accessor.getCount(); i++) out.set(accessor.getElement(i, element), i * accessor.getElementSize())
  return out
}

export class Source {
  readonly doc: Document
  /** Todo se mide desde acá: es el nodo con los ejes del autor (centímetros, frente en `+Z`). Los modelos sueltos no lo traen. */
  private readonly base: Node | null
  private readonly tracks = new Map<Animation, Map<Node, Partial<Record<string, Track>>>>()

  private constructor(doc: Document, base: string) {
    this.doc = doc
    this.base = doc.getRoot().listNodes().find((node) => node.getName() === base) ?? null
  }

  static async open(path: string, base = 'RootNode'): Promise<Source> {
    return new Source(await (await gltfIO()).read(path), base)
  }

  /** Por nombre exacto o sin el número de Sketchfab. */
  node(name: string): Node {
    const nodes = this.doc.getRoot().listNodes()
    const found = nodes.find((node) => node.getName() === name) ?? nodes.find((node) => plain(node.getName()) === name)
    if (!found) throw new Error(`No está el nodo ${name}`)
    return found
  }

  clip(name: string): Animation {
    const found = this.doc.getRoot().listAnimations().find((clip) => clip.getName() === name)
    if (!found) throw new Error(`No está el clip ${name}`)
    return found
  }

  private tracksOf(clip: Animation): Map<Node, Partial<Record<string, Track>>> {
    const ready = this.tracks.get(clip)
    if (ready) return ready
    const made = new Map<Node, Partial<Record<string, Track>>>()
    for (const channel of clip.listChannels()) {
      const node = channel.getTargetNode(), sampler = channel.getSampler(), path = channel.getTargetPath()
      if (!node || !sampler || !path) continue
      if (sampler.getInterpolation() === 'CUBICSPLINE') throw new Error('Curva sin soporte')
      const own = made.get(node) ?? {}
      own[path] = { times: floats(sampler.getInput()), values: floats(sampler.getOutput()), size: sampler.getOutput()?.getElementSize() ?? 0 }
      made.set(node, own)
    }
    this.tracks.set(clip, made)
    return made
  }

  private local(node: Node, clip: Animation | null, time: number): Matrix4 {
    const own = clip ? this.tracksOf(clip).get(node) : undefined
    if (!own) return new Matrix4().fromArray(node.getMatrix())
    const at = (path: string): number[] | undefined => {
      const track = own[path]
      if (!track) return undefined
      const { times, values, size } = track
      let high = times.findIndex((t) => t >= time - 1e-5)
      if (high < 0) high = times.length - 1
      const low = Math.max(0, high - 1), from = times[low] ?? 0, to = times[high] ?? 0
      const mix = to > from ? Math.min(1, Math.max(0, (time - from) / (to - from))) : 0
      const a = Array.from(values.subarray(low * size, low * size + size)), b = Array.from(values.subarray(high * size, high * size + size))
      if (path === 'rotation') return new Quaternion().fromArray(a).slerp(new Quaternion().fromArray(b), mix).toArray()
      return a.map((value, i) => value + ((b[i] ?? 0) - value) * mix)
    }
    return new Matrix4().compose(
      new Vector3().fromArray(at('translation') ?? node.getTranslation()),
      new Quaternion().fromArray(at('rotation') ?? node.getRotation()),
      new Vector3().fromArray(at('scale') ?? node.getScale()),
    )
  }

  /** Dónde está `node`, en los ejes del autor. Sin clip, en reposo. */
  world(node: Node, clip: Animation | null = null, time = 0): Matrix4 {
    const out = this.local(node, clip, time)
    let up = node.getParentNode()
    while (up && up !== this.base) {
      out.premultiply(this.local(up, clip, time))
      up = up.getParentNode()
    }
    if (up !== this.base) throw new Error(`${node.getName()} no cuelga de la base`)
    return out
  }

  /** Reposo de cada hueso de la malla con piel que tiene `bone`, por nombre sin número, en los ejes de esa malla. */
  bindPose(bone: string): Map<string, Matrix4> {
    const skin = this.doc.getRoot().listSkins().find((one) => one.listJoints().some((joint) => plain(joint.getName()) === bone))
    const inverse = skin?.getInverseBindMatrices()
    if (!skin || !inverse) throw new Error(`Sin esqueleto con ${bone}`)
    return new Map(skin.listJoints().map((joint, i) => [plain(joint.getName()), new Matrix4().fromArray(inverse.getElement(i, [])).invert()]))
  }
}

export interface Geometry {
  position: number[]
  normal: number[]
  uv: number[]
  index: number[]
}

/** Copia una malla pasando sus puntos por `matrix`. */
export function geometryOf(primitive: Primitive, matrix: Matrix4): Geometry {
  const read = (semantic: string): Accessor => {
    const found = primitive.getAttribute(semantic)
    if (!found) throw new Error(`Malla sin ${semantic}`)
    return found
  }
  const [p, n, t] = [read('POSITION'), read('NORMAL'), read('TEXCOORD_0')]
  const out: Geometry = { position: [], normal: [], uv: [], index: [...(primitive.getIndices()?.getArray() ?? Array.from({ length: p.getCount() }, (_, i) => i))] }
  const v = new Vector3(), element: number[] = []
  for (let i = 0; i < p.getCount(); i++) {
    out.position.push(...v.fromArray(p.getElement(i, element)).applyMatrix4(matrix).toArray())
    out.normal.push(...v.fromArray(n.getElement(i, element)).transformDirection(matrix).toArray())
    out.uv.push(...t.getElement(i, []).slice(0, 2))
  }
  // Un espejo da vuelta las caras.
  if (matrix.determinant() < 0) for (let i = 0; i < out.index.length; i += 3) out.index.splice(i, 3, out.index[i] ?? 0, out.index[i + 2] ?? 0, out.index[i + 1] ?? 0)
  return out
}
