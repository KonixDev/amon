import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Document, NodeIO, type Node } from '@gltf-transform/core'
import { KHRMaterialsPBRSpecularGlossiness } from '@gltf-transform/extensions'
import sharp from 'sharp'
import { type ExternalOptions, packExterno } from '../src/externo.ts'
import { gltfIO } from '../src/glb.ts'

type V3 = [number, number, number]
interface Mesh { position: number[]; normal: number[]; uv: number[]; index: number[] }
interface Part { mesh: Mesh; name: string; at?: V3; scale?: V3; material?: string; bare?: boolean }

let dir = ''
let made = 0
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'amon-externo-')) })
afterAll(async () => { await rm(dir, { recursive: true }) })

/** Un tambor de radio 1 y alto `height`, con la costura de la lámina en el ángulo 0: u da la vuelta, v sube. Como en cualquier original, el punto de la costura está dos veces. */
function drum(height: number, sides = 64, rings = 24): Mesh {
  const mesh: Mesh = { position: [], normal: [], uv: [], index: [] }
  for (let r = 0; r <= rings; r++) for (let s = 0; s <= sides; s++) {
    const a = (s % sides) / sides * Math.PI * 2
    mesh.position.push(Math.cos(a), r / rings * height, Math.sin(a))
    mesh.normal.push(Math.cos(a), 0, Math.sin(a))
    mesh.uv.push(s / sides, r / rings)
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < sides; s++) {
    const [a, b] = [r * (sides + 1) + s, (r + 1) * (sides + 1) + s]
    mesh.index.push(a, b, a + 1, a + 1, b, b + 1)
  }
  return mesh
}

/** Una caja de caras afuera, con las esquinas partidas; cada cara se corta en 2×2 triángulos. */
function block([w, h, d]: V3): Mesh {
  const mesh: Mesh = { position: [], normal: [], uv: [], index: [] }
  for (const axis of [0, 1, 2]) for (const side of [-1, 1]) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
    const base = mesh.position.length / 3
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const p: V3 = [0, 0, 0], n: V3 = [0, 0, 0]
      p[axis] = side; p[u] = s; p[v] = t; n[axis] = side
      mesh.position.push(p[0] * w / 2, p[1] * h / 2, p[2] * d / 2)
      mesh.normal.push(...n)
      mesh.uv.push((s + 1) / 2, (t + 1) / 2)
    }
    mesh.index.push(...(side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((i) => base + i))
  }
  return mesh
}

async function write(parts: readonly Part[]): Promise<string> {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const scene = doc.createScene()
  const image = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: '#a04020' } }).png().toBuffer())
  const texture = doc.createTexture('color').setMimeType('image/png').setImage(image)
  const materials = new Map<string, ReturnType<Document['createMaterial']>>()
  for (const { mesh, name, at, scale, material: id = 'chapa', bare } of parts) {
    let material = materials.get(id)
    if (!material) {
      material = doc.createMaterial(id)
      if (!bare) material.setBaseColorTexture(texture)
      materials.set(id, material)
    }
    const accessor = (type: 'VEC3' | 'VEC2' | 'SCALAR', array: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
    const primitive = doc.createPrimitive().setMaterial(material)
      .setAttribute('POSITION', accessor('VEC3', new Float32Array(mesh.position)))
      .setAttribute('NORMAL', accessor('VEC3', new Float32Array(mesh.normal)))
      .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(mesh.uv)))
      .setIndices(accessor('SCALAR', new Uint32Array(mesh.index)))
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(primitive)).setTranslation(at ?? [0, 0, 0]).setScale(scale ?? [1, 1, 1]))
  }
  const file = join(dir, `${made++}.glb`)
  await new NodeIO().write(file, doc)
  return file
}

interface Level { position: Float32Array; normal: number[][]; uv: number[][]; index: number[] }
function level(node: Node): Level {
  const [primitive, ...more] = node.getMesh()!.listPrimitives()
  if (!primitive || more.length > 0) throw new Error('Un solo material por modelo')
  const rows = (name: string): number[][] => {
    const accessor = primitive.getAttribute(name)!
    return Array.from({ length: accessor.getCount() }, (_, i) => accessor.getElement(i, []))
  }
  return { position: Float32Array.from(rows('POSITION').flat()), normal: rows('NORMAL'), uv: rows('TEXCOORD_0'), index: Array.from(primitive.getIndices()!.getArray()!) }
}

async function pack(parts: readonly Part[], options: ExternalOptions): Promise<Level[]> {
  const target = join(dir, `${made++}.out.glb`)
  await packExterno(await write(parts), target, options)
  const nodes = (await (await gltfIO()).read(target)).getRoot().listNodes()
  return [0, 1, 2].map((i) => level(nodes.find((node) => node.getName() === `LOD${i}`)!))
}

function box({ position }: Level): { min: V3; max: V3; size: V3 } {
  const axis = (k: number): number[] => Array.from(position).filter((_, i) => i % 3 === k)
  const min = [0, 1, 2].map((k) => Math.min(...axis(k))) as V3
  const max = [0, 1, 2].map((k) => Math.max(...axis(k))) as V3
  return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] }
}

/** Seis veces el volumen que encierran las caras: positivo si miran para afuera. */
function volume({ position: p, index }: Level): number {
  let sum = 0
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t]! * 3, index[t + 1]! * 3, index[t + 2]! * 3]
    sum += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)
  }
  return sum
}

describe('simplificar', () => {
  test('ninguna cara cruza la costura de la lámina, y cada punto conserva su lugar en ella', async () => {
    const levels = await pack([{ mesh: drum(3), name: 'tambor' }], { size: { axis: 'y', meters: 3 }, limits: [1500, 400, 120] })
    for (const [i, { position, uv, index }] of levels.entries()) {
      expect(index.length / 3).toBeLessThanOrEqual([1500, 400, 120][i]!)
      let worst = 0
      for (let t = 0; t < index.length; t += 3) {
        const around = [0, 1, 2].map((k) => uv[index[t + k]!]![0]!)
        worst = Math.max(worst, Math.max(...around) - Math.min(...around))
      }
      // Una cara que cruza la costura estira toda la lámina de punta a punta.
      expect([i, worst < 0.5]).toEqual([i, true])
      for (const [at, [u = 0, v = 0]] of uv.entries()) {
        const turn = Math.atan2(position[at * 3 + 2]!, position[at * 3]!) / (Math.PI * 2)
        const off = Math.abs(u - turn - Math.round(u - turn))
        expect([i, off < 0.02, Math.abs(v - position[at * 3 + 1]! / 3) < 0.02]).toEqual([i, true, true])
      }
    }
  })

  test('las aristas vivas siguen vivas: cada normal es la de su cara', async () => {
    const [near] = await pack([{ mesh: block([2, 1, 4]), name: 'cajón' }], { size: { axis: 'z', meters: 4 }, limits: [12, 12, 12] })
    for (const [x = 0, y = 0, z = 0] of near!.normal) expect(Math.max(Math.abs(x), Math.abs(y), Math.abs(z))).toBeGreaterThan(0.99)
  })
})

describe('medida y postura', () => {
  test('una sola escala para los tres ejes, apoyado y centrado', async () => {
    const [near] = await pack([{ mesh: block([2, 1, 4]), name: 'auto', at: [7, 3, -2] }], { size: { axis: 'z', meters: 4.2 }, sink: 0.1, limits: [100] })
    const { min, max, size } = box(near!)
    expect(size.map((v) => Math.round(v * 1000))).toEqual([2100, 1050, 4200])
    expect(Math.round(min[1] * 1000)).toBe(-100)
    expect([Math.abs(min[0] + max[0]) < 1e-3, Math.abs(min[2] + max[2]) < 1e-3]).toEqual([true, true])
  })

  test('girar no espeja: las letras siguen derechas y las caras, para afuera', async () => {
    // Una caja con un espejo lateral: del lado +X mirando hacia -Z.
    const [near] = await pack([{ mesh: block([2, 1, 4]), name: 'caja' }, { mesh: block([0.2, 0.2, 0.2]), name: 'espejo', at: [1.1, 0, -1.5] }], { size: { axis: 'z', meters: 4 }, turn: [['y', 180]], limits: [200] })
    expect(volume(near!)).toBeGreaterThan(0)
    const mirror = Array.from({ length: near!.position.length / 3 }, (_, i) => [near!.position[i * 3]!, near!.position[i * 3 + 2]!]).filter(([x]) => x! < -1)
    expect(mirror.length).toBeGreaterThan(0)
    for (const [, z] of mirror) expect(z!).toBeGreaterThan(1)
  })

  test('un nodo espejado en el original no queda con las caras para adentro', async () => {
    const [near] = await pack([{ mesh: block([2, 1, 4]), name: 'caja', scale: [-1, 1, 1] }], { size: { axis: 'z', meters: 4 }, limits: [200] })
    expect(volume(near!)).toBeGreaterThan(0)
  })
})

describe('un escaneo sin fondo', () => {
  /** Los cuatro lados y la tapa de una caja de 2 × 1 × 4: abierta por abajo. */
  const open = (): Mesh => { const mesh = block([2, 1, 4]); return { ...mesh, index: mesh.index.filter((_, i) => { const t = (i - i % 3); return ![0, 1, 2].every((k) => mesh.position[mesh.index[t + k]! * 3 + 1]! < 0) }) } }
  const edges = ({ position: p, index }: Level): number[] => {
    const seen = new Map<string, { times: number; y: number }>()
    const name = (i: number): string => [0, 1, 2].map((k) => Math.round(p[i * 3 + k]! * 1e3)).join()
    for (let t = 0; t < index.length; t++) {
      const [a, b] = [index[t]!, index[t % 3 === 2 ? t - 2 : t + 1]!], key = [name(a), name(b)].sort().join(';')
      seen.set(key, { times: (seen.get(key)?.times ?? 0) + 1, y: Math.max(p[a * 3 + 1]!, p[b * 3 + 1]!) })
    }
    return [...seen.values()].filter(({ times }) => times === 1).map(({ y }) => y)
  }
  test('el borde de abajo baja bajo tierra, mirando para afuera, y no queda ninguno a la vista', async () => {
    const [bare] = await pack([{ mesh: open(), name: 'roca' }], { size: { axis: 'z', meters: 4 }, limits: [200] })
    expect(Math.max(...edges(bare!))).toBeCloseTo(0, 3)
    const [near] = await pack([{ mesh: open(), name: 'roca' }], { size: { axis: 'z', meters: 4 }, limits: [200], skirt: 0.5 })
    expect(box(near!).min[1]).toBeCloseTo(-0.5, 3)
    expect(Math.max(...edges(near!))).toBeLessThan(-0.49)
    for (const [i, [nx = 0, , nz = 0]] of near!.normal.entries()) if (near!.position[i * 3 + 1]! < -0.4) expect(nx * near!.position[i * 3]! + nz * near!.position[i * 3 + 2]!).toBeGreaterThan(0)
  })
  test('una fachada: el frente queda adelante, las puntas se doblan hacia atrás y no le queda un borde abierto', async () => {
    // Una sola cara, mirando a -Z, de 8 × 6 cuadros.
    const sheet: Mesh = { position: [], normal: [], uv: [], index: [] }
    for (let j = 0; j <= 6; j++) for (let i = 0; i <= 8; i++) { sheet.position.push(i, j, (i * 7 + j * 3) % 5 * 0.1); sheet.normal.push(0, 0, -1); sheet.uv.push(i / 8, j / 6) }
    for (let j = 0; j < 6; j++) for (let i = 0; i < 8; i++) { const a = j * 9 + i; sheet.index.push(a, a + 9, a + 1, a + 1, a + 9, a + 10) }
    const [near] = await pack([{ mesh: sheet, name: 'pared' }], { size: { axis: 'x', meters: 8 }, sink: 1, limits: [2000], facade: { deep: 4 } })
    const { min, max } = box(near!)
    expect([min[2], max[2], min[0], max[0], min[1]].map((v) => Math.round(v * 100) / 100)).toEqual([-2, 2, -4, 4, -1])
    expect(edges(near!)).toEqual([])
    expect(volume(near!)).toBeGreaterThan(0)
    const at = (x: number): number => Math.min(...Array.from({ length: near!.position.length / 3 }, (_, i) => i).filter((i) => Math.abs(near!.position[i * 3]! - x) < 0.1 && Math.abs(near!.position[i * 3 + 1]! - 2) < 0.4).map((i) => near!.position[i * 3 + 2]!))
    expect(at(4) - at(0)).toBeGreaterThan(1)
  })
  test('las migas que quedan al recortar se barren', async () => {
    const crumb: Part = { mesh: { position: [6, 0, 0, 6.2, 0, 0, 6, 0.2, 0], normal: [0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 0, 1, 0, 0, 1], index: [0, 1, 2] }, name: 'miga' }
    const [near] = await pack([{ mesh: drum(3, 24, 4), name: 'roca' }, crumb], { size: { axis: 'y', meters: 3 }, limits: [1000], trim: { min: [-9, -9, -9], max: [9, 9, 9] } })
    expect(box(near!).max[0]).toBeLessThan(1.1)
  })
})

describe('elegir', () => {
  const three: readonly Part[] = [
    { mesh: drum(3, 24, 4), name: 'parado' }, { mesh: drum(3, 24, 4), name: 'otro', at: [5, 0, 0] }, { mesh: block([1, 1, 1]), name: 'cajón', at: [0, 0, 9] },
  ]
  test('de un conjunto sale uno solo, por nodo o por pieza suelta', async () => {
    const size = { axis: 'y', meters: 0.9 } as const
    for (const pick of [{ nodes: ['parado'] }, { within: { min: [-2, -1, -2], max: [2, 4, 2] } }] as const) {
      const [near] = await pack(three, { size, limits: [1000], pick })
      expect(box(near!).size.map((v) => Math.round(v * 100))).toEqual([60, 90, 60])
    }
  })

  test('si no queda nada, o el nodo no existe, falla', async () => {
    const source = await write(three)
    const options = { size: { axis: 'y', meters: 1 }, limits: [1000] } as const
    await expect(packExterno(source, join(dir, 'x.glb'), { ...options, pick: { nodes: ['ninguno'] } })).rejects.toThrow(/ninguno/)
    await expect(packExterno(source, join(dir, 'x.glb'), { ...options, pick: { within: { min: [90, 90, 90], max: [91, 91, 91] } } })).rejects.toThrow(/Sin geometría/)
  })
})

describe('lo que no entra al juego', () => {
  const options: ExternalOptions = { size: { axis: 'y', meters: 1 }, limits: [1000] }
  test('sin textura de color falla, y nombra el material', async () => {
    const parts: Part[] = [{ mesh: block([1, 1, 1]), name: 'bien' }, { mesh: block([1, 1, 1]), name: 'piso', material: 'sin_pintar', bare: true }]
    await expect(packExterno(await write(parts), join(dir, 'x.glb'), options)).rejects.toThrow(/sin_pintar/)
    // Si lo que no tiene pintura se deja afuera, anda.
    expect((await pack(parts, { ...options, pick: { skip: ['sin_pintar'] } })).length).toBe(3)
  })

  test('la pintura guardada a la manera vieja también cuenta', async () => {
    const source = await write([{ mesh: block([1, 1, 1]), name: 'camión' }])
    const io = new NodeIO().registerExtensions([KHRMaterialsPBRSpecularGlossiness])
    const doc = await io.read(source)
    const [material] = doc.getRoot().listMaterials()
    const old = doc.createExtension(KHRMaterialsPBRSpecularGlossiness).createPBRSpecularGlossiness().setDiffuseTexture(material!.getBaseColorTexture())
    material!.setBaseColorTexture(null).setExtension(old.extensionName, old)
    await io.write(source, doc)
    await packExterno(source, join(dir, 'viejo.glb'), options)
    expect((await (await gltfIO()).read(join(dir, 'viejo.glb'))).getRoot().listMaterials()[0]!.getBaseColorTexture()).not.toBeNull()
  })

  test('varios materiales solo se admiten horneados en uno', async () => {
    const parts: Part[] = [{ mesh: block([1, 1, 1]), name: 'a' }, { mesh: block([1, 1, 1]), name: 'b', material: 'otro' }]
    await expect(packExterno(await write(parts), join(dir, 'x.glb'), options)).rejects.toThrow(/2 materiales/)
  })
})
