/**
 * Saca del cliente en TypeScript los números contra los que se prueba `entities`: dónde queda el arma en cada momento, el
 * brazo de la primera persona, la pose de los demás jugadores y los colocables achicados en la mano. Deja `casos.txt`, en
 * el formato de `golden/golden.blood`. Desde la raíz del repo: `bun blood/entities/pruebas/casos.ts`
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Texture } from '../../../client/node_modules/three/build/three.module.js'
import { GLTFLoader } from '../../../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from '../../../client/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js'
import { bakeArm } from '../../../client/src/render/entities/arm.ts'
import { itemPath } from '../../../client/src/render/entities/catalog.ts'
import { itemModel } from '../../../client/src/render/entities/models.ts'
import type { Models } from '../../../client/src/render/entities/models.ts'
import { PlayerFigure } from '../../../client/src/render/entities/players.ts'
import { ViewModel } from '../../../client/src/render/entities/viewmodel.ts'

const here = new URL('.', import.meta.url).pathname
const assets = new URL('../../../assets/', import.meta.url).pathname
const bits = new DataView(new ArrayBuffer(8))
const f = (v: number): string => {
  bits.setFloat64(0, v)
  return `x${bits.getBigUint64(0).toString(16).padStart(16, '0')}`
}
const list = (values: ArrayLike<number>): string => Array.from(values, f).join(' ')
const out: string[] = []
const row = (name: string, input: string[], output: string[]): void => { out.push([name, ...input, '=', ...output].join(' ')) }

// Sin página: el nombre se dibuja en un canvas que no hace nada.
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => null }), baseURI: 'http://localhost/' } })

const loader = new GLTFLoader()
loader.setMeshoptDecoder(MeshoptDecoder)
loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) }))
const load = (path: string) => {
  const bytes = readFileSync(assets + path)
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
}
const empty: Models = { player: null, items: new Map(), farItems: new Map(), library: null, bag: new Group(), arrow: new Group(), missing: [] }

// — El arma: se saca, se camina, se golpea y se tira, se recarga y se apunta —
for (let item = 1; item <= 47; item++) {
  const view = new ViewModel(empty, new Texture())
  const camera = new PerspectiveCamera()
  const [pivot] = view.root.children
  if (!pivot) throw new Error('falta el pivote')
  const show = (moment: number): void => {
    pivot.updateMatrix()
    row('view', [String(item), String(moment)], [list(pivot.matrix.elements)])
  }
  const run = (frames: number, speed: number, aiming: boolean, turn: number): void => {
    for (let i = 0; i < frames; i++) {
      view.setMotion(speed, true, aiming, turn, -turn * 2)
      view.update(1 / 60, camera)
    }
  }
  view.setHeld(item as Parameters<ViewModel['setHeld']>[0], true)
  run(6, 0, false, 0); show(0)
  run(40, 3.2, false, 0.01); show(1)
  view.swing()
  run(5, 5.8, false, 0); show(2)
  run(12, 5.8, false, 0); show(3)
  view.shoot()
  run(3, 0, true, 0); show(4)
  view.reload(1.2)
  run(20, 0, true, 0.02); show(5)
  run(90, 0, true, 0); show(6)
}

// — El personaje —
const { scene, animations } = await load('models/player/player.glb')
const player = { scene, clips: new Map(animations.map((clip) => [clip.name, clip])) } as unknown as NonNullable<Models['player']>
const models: Models = { ...empty, player }
const arm = bakeArm(player)
arm?.children.forEach((child, i) => {
  if (!(child instanceof Mesh)) return
  const { attributes, morphAttributes, index } = (child as unknown as { geometry: { attributes: Record<string, { array: Float32Array }>; morphAttributes: Record<string, { array: Float32Array }[]>; index: { count: number } } }).geometry
  // Cada número por su lugar: si algo cambia de orden o de valor, se nota.
  const sum = (a: Float32Array): number => a.reduce((total, v, k) => total + v * ((k % 7) + 1), 0)
  row('arm', [String(i)], [String(index.count), ...[attributes['position']!, attributes['normal']!, attributes['uv']!, morphAttributes['position']![0]!, morphAttributes['normal']![0]!].map((a) => `${a.array.length} ${f(sum(a.array))}`)])
})
{
  // Todo ciclo arranca en cero. Solo acá: con el azar en cero, Three.js les pone el mismo número a todos los clips.
  const { random } = Math
  Math.random = () => 0
  const figure = new PlayerFigure(models, 'Ana')
  Math.random = random
  const state = { x: 0, y: 0, z: 0, yaw: 0.4, pitch: 0, flags: 1, item: 0 }
  const run = (frames: number, speed: number): void => {
    for (let i = 0; i < frames; i++) {
      state.x -= Math.sin(state.yaw) * speed / 60
      state.z -= Math.cos(state.yaw) * speed / 60
      figure.set({ ...state } as Parameters<PlayerFigure['set']>[0])
      figure.update(1 / 60, 0, 0, 0)
    }
  }
  const show = (moment: number): void => {
    figure.root.updateMatrixWorld(true)
    for (const name of ['hand_r', 'foot_l', 'Head', 'spine_03']) row('figure', [String(moment), `s${Buffer.from(name).toString('hex')}`], [list(figure.root.getObjectByName(name)!.matrixWorld.elements)])
    // El agarre cuelga de la mano y es lo último que se le sumó.
    row('grip', [String(moment)], [list(figure.root.getObjectByName('hand_r')!.children.at(-1)!.matrixWorld.elements)])
  }
  run(10, 0); show(0)
  run(50, 3.2); show(1)
  state.pitch = 0.5; state.flags = 1 | 8; state.item = 5
  run(30, -2); show(2)
  // Sin golpes: con una herramienta, en Blood pega con el cuerpo entero (clip `swing`) y ya no es la seña de TypeScript.
  state.flags = 1 | 2; state.item = 1
  run(12, 1); show(3)
  run(8, 5.8); show(4)
  state.flags = 0
  run(20, 5.8); show(5)
  state.flags = 1 | 16
  run(60, 0); show(6)
  state.flags = 1
  run(15, 0); show(7)
}

// — Colocables en la mano —
for (let item = 35; item <= 47; item++) {
  const path = itemPath(item as Parameters<typeof itemPath>[0])
  if (!path) continue
  const gltf = await load(path)
  const lods = [0, 1].map((i) => {
    const parts: { name: string; material: MeshStandardMaterial; geometry: Mesh['geometry'] }[] = []
    gltf.scene.getObjectByName(`LOD${i}`)?.traverse((o: unknown) => { if (o instanceof Mesh) parts.push({ name: '', material: o.material as MeshStandardMaterial, geometry: o.geometry }) })
    return parts
  })
  const library = { get: () => ({ lods, lock: null }), forHand: (m: MeshStandardMaterial) => m } as unknown as Models['library']
  for (const far of [false, true]) {
    const model = itemModel({ ...empty, items: new Map(), farItems: new Map(), library }, item as Parameters<typeof itemModel>[1], far)
    model?.updateMatrixWorld(true)
    let first: number[] | null = null
    model?.traverse((o) => { if (o instanceof Mesh) first ??= [...o.matrixWorld.elements] })
    row('miniature', [String(item), far ? '1' : '0'], [list(first ?? [])])
  }
}
writeFileSync(`${here}casos.txt`, `# el cliente en TypeScript: generado por entities/pruebas/casos.ts\n${out.join('\n')}\n`)
console.log(`casos.txt: ${out.length} casos`)
