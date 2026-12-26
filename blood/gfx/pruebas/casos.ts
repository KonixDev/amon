/**
 * Saca de Three.js los valores contra los que se prueba `gfx`: `matematica.txt`, `modelos.txt` y `mezcla.txt`, en el
 * formato de `golden/golden.blood`. Desde la raíz del repo: `bun blood/gfx/pruebas/casos.ts`
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  AnimationMixer, Box3, BufferGeometry, Color, Euler, Frustum, LoopOnce, Matrix3, Matrix4, MeshStandardMaterial, OrthographicCamera, PerspectiveCamera, Quaternion, Sphere, Texture, Vector3,
} from '../../../client/node_modules/three/build/three.module.js'
import { GLTFLoader } from '../../../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from '../../../client/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js'

const here = new URL('.', import.meta.url).pathname
const models = new URL('../../../assets/models/', import.meta.url).pathname

const bits = new DataView(new ArrayBuffer(8))
const f = (v: number): string => {
  bits.setFloat64(0, v)
  return `x${bits.getBigUint64(0).toString(16).padStart(16, '0')}`
}
const s = (text: string): string => `s${Buffer.from(text).toString('hex')}`
const list = (values: ArrayLike<number>): string => Array.from(values, f).join(' ')
const out: string[] = []
const row = (name: string, input: string[], output: string[]): void => { out.push([name, ...input, '=', ...output].join(' ')) }
const save = (file: string, note: string): void => {
  writeFileSync(`${here}${file}`, `# ${note}: generado por gfx/pruebas/casos.ts\n${out.join('\n')}\n`)
  console.log(`${file}: ${out.length} casos`)
  out.length = 0
}

let seed = 7
const random = (): number => {
  seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 | 0
  return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296
}
const span = (k: number): number => (random() * 2 - 1) * k
const vec = (k: number): Vector3 => new Vector3(span(k), span(k), span(k))
const v3 = (v: Vector3): string => list([v.x, v.y, v.z])
const q4 = (q: Quaternion): string => list([q.x, q.y, q.z, q.w])

// — Matemática —
for (let i = 0; i < 24; i++) {
  const [a, b, c] = [span(3.1), span(3.1), span(3.1)]
  const q = new Quaternion().setFromEuler(new Euler(a, b, c, 'YXZ'))
  const r = new Quaternion().setFromEuler(new Euler(b, c, a, 'XYZ'))
  row('euler_yxz', [list([a, b, c])], [q4(q)])
  row('euler_xyz', [list([b, c, a])], [q4(r)])
  row('quat_mul', [q4(q), q4(r)], [q4(q.clone().multiply(r))])
  const t = i === 0 ? 0 : i === 1 ? 1 : random()
  row('slerp', [q4(q), q4(r), f(t)], [q4(q.clone().slerp(r, t))])
  const near = new Quaternion().setFromEuler(new Euler(a + 0.001, b, c, 'YXZ'))
  row('slerp', [q4(q), q4(near), f(t)], [q4(q.clone().slerp(near, t))])
  const axis = vec(1).normalize()
  row('axis_angle', [v3(axis), f(a)], [q4(new Quaternion().setFromAxisAngle(axis, a))])
  const to = i === 2 ? axis.clone().negate() : vec(1).normalize()
  row('unit_vectors', [v3(axis), v3(to)], [q4(new Quaternion().setFromUnitVectors(axis, to))])
  const v = vec(9)
  row('rotate', [v3(v), q4(q)], [v3(v.clone().applyQuaternion(q))])
  const p = vec(4000)
  const scale = new Vector3(random() + 0.2, random() + 0.2, (random() + 0.2) * (i % 5 === 0 ? -1 : 1))
  const m = new Matrix4().compose(p, q, scale)
  const n = new Matrix4().compose(vec(10), r, new Vector3(1, 2, 1))
  row('compose', [v3(p), q4(q), v3(scale)], [list(m.elements)])
  row('mat_mul', [list(m.elements), list(n.elements)], [list(m.clone().multiply(n).elements)])
  row('inverse', [list(m.elements)], [list(m.clone().invert().elements)])
  row('normal', [list(m.elements)], [list(new Matrix3().getNormalMatrix(m).elements)])
  row('point', [list(m.elements), v3(v)], [v3(v.clone().applyMatrix4(m))])
  const parts = [new Vector3(), new Quaternion(), new Vector3()] as const
  m.decompose(...parts)
  row('decompose', [list(m.elements)], [v3(parts[0]), q4(parts[1]), v3(parts[2])])
  const camera = new PerspectiveCamera(40 + random() * 60, 0.5 + random() * 2, 0.2, 12000)
  row('perspective', [list([camera.fov, camera.aspect, camera.near, camera.far])], [list(camera.projectionMatrix.elements)])
  const half = 10 + random() * 200
  row('orthographic', [list([half, 1, 900])], [list(new OrthographicCamera(-half, half, half, -half, 1, 900).projectionMatrix.elements)])
  const eye = vec(300)
  const target = i === 3 ? eye.clone().add(new Vector3(0, 5, 0)) : vec(300)
  camera.position.copy(eye)
  camera.lookAt(target)
  camera.updateMatrixWorld()
  const looked = new Matrix4().lookAt(eye, target, new Vector3(0, 1, 0)).setPosition(eye)
  row('look', [v3(eye), v3(target)], [list(looked.elements)])
  const view = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const frustum = new Frustum().setFromProjectionMatrix(view)
  row('frustum', [list(view.elements)], [frustum.planes.map((k) => `${v3(k.normal)} ${f(k.constant)}`).join(' ')])
  for (let k = 0; k < 12; k++) {
    const sphere = new Sphere(eye.clone().lerp(target, random()).add(vec(120)), random() * 40)
    row('see_sphere', [list(view.elements), v3(sphere.center), f(sphere.radius)], [frustum.intersectsSphere(sphere) ? '1' : '0'])
    const box = new Box3().setFromCenterAndSize(sphere.center, new Vector3(random() * 50, random() * 50, random() * 50))
    row('see_box', [list(view.elements), v3(box.min), v3(box.max)], [frustum.intersectsBox(box) ? '1' : '0'])
  }
  const hex = Math.floor(random() * 0xffffff)
  row('color', [String(hex)], [list(new Color(hex).toArray())])
}
save('matematica.txt', 'math.blood contra Three.js')

// — Modelos —
interface Attribute { count: number; itemSize: number; getComponent(i: number, k: number): number }
const sum = (a: Attribute | undefined, parts: number): string => {
  if (!a) return '-'
  let total = 0
  for (let i = 0; i < a.count; i++) for (let k = 0; k < parts; k++) total += a.getComponent(i, k) * (k + 1)
  return f(total)
}
const loader = new GLTFLoader()
loader.setMeshoptDecoder(MeshoptDecoder)
// Con el nombre de la extensión se reemplaza a quien bajaría las imágenes.
loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) }))
interface Track { name: string; times: Float32Array; values: Float32Array }
interface Clip { name: string; duration: number; tracks: Track[]; clone(): Clip }
interface Thing { name: string; matrixWorld: Matrix4 }
interface Part { geometry: BufferGeometry; material: MeshStandardMaterial; isGroup?: boolean; children: Part[] }
interface Gltf {
  parser: { json: Record<string, unknown[]>; getDependency(kind: 'mesh', index: number): Promise<Part> }
  animations: Clip[]
  scene: { updateMatrixWorld(force: boolean): void; getObjectByName(name: string): Thing }
}
const load = (path: string): Promise<Gltf> => {
  const bytes = readFileSync(models + path)
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
}
const files = (readdirSync(models, { recursive: true }) as string[]).filter((p) => p.endsWith('.glb')).sort()
for (const path of files) {
  const { parser, animations } = await load(path)
  const { json } = parser
  row('model', [s(path)], ['nodes', 'meshes', 'materials', 'images', 'skins', 'animations'].map((k) => String(json[k]?.length ?? 0)))
  for (let i = 0; i < (json['meshes'] ?? []).length; i++) {
    const object = await parser.getDependency('mesh', i)
    const list3 = object.isGroup ? object.children : [object]
    for (let k = 0; k < list3.length; k++) {
      const { geometry, material } = list3[k]!
      const a = geometry.attributes
      geometry.computeBoundingBox()
      geometry.computeBoundingSphere()
      const { min, max } = geometry.boundingBox
      row('primitive', [s(path), String(i), String(k)], [
        s(material.name), String(a.position.count), String(geometry.index.count), v3(min), v3(max), v3(geometry.boundingSphere.center), f(geometry.boundingSphere.radius),
        sum(a.position, 3), sum(a.normal, 3), sum(a.uv, 2), sum(a.color, 4), sum(a.skinIndex, 4), sum(a.skinWeight, 4), sum(geometry.index, 1),
        list([material.color.r, material.color.g, material.color.b, material.roughness, material.metalness, material.alphaTest]),
        material.side === 2 ? '1' : '0', material.map ? '1' : '0', material.normalMap ? '1' : '0', material.roughnessMap ? '1' : '0',
      ])
    }
  }
  for (const [i, clip] of animations.entries()) {
    let times = 0
    let values = 0
    for (const track of clip.tracks) {
      for (const t of track.times) times += t
      for (const v of track.values) values += v
    }
    row('clip', [s(path), String(i)], [s(clip.name), f(clip.duration), String(clip.tracks.length), f(times), f(values)])
  }
}
save('modelos.txt', 'cada .glb de assets/models contra GLTFLoader y meshoptimizer')

// — Mezcla de animaciones, con las órdenes que dan players.ts y arm.ts —
{
  const { scene, animations } = await load('player/player.glb')
  const mixer = new AnimationMixer(scene)
  const clip = (name: string): Clip => animations.find((c) => c.name === name)!
  const upper = clip('aim').clone()
  upper.tracks = upper.tracks.filter((t) => /^(?:spine_0[23]|neck_01|Head|clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/.test(t.name))
  const idle = mixer.clipAction(clip('idle')).setEffectiveWeight(1).play()
  const run = mixer.clipAction(clip('run')).setEffectiveWeight(0).play()
  const aim = mixer.clipAction(upper).setEffectiveWeight(0).play()
  const death = mixer.clipAction(clip('death')).setLoop(LoopOnce, 1)
  death.clampWhenFinished = true
  idle.time = 0.4
  const show = (label: string): void => {
    scene.updateMatrixWorld(true)
    for (const name of ['hand_r', 'foot_l', 'Head', 'spine_03', 'middle_01_r']) {
      const bone = scene.getObjectByName(name)
      row('pose', [s(label), s(name)], [list(bone.matrixWorld.elements)])
    }
  }
  mixer.update(0.016)
  show('quieto')
  idle.setEffectiveWeight(0.3); run.setEffectiveWeight(0.5).setEffectiveTimeScale(-1.4)
  mixer.update(0.25)
  show('mezcla')
  run.setEffectiveWeight(1); idle.setEffectiveWeight(0); aim.setEffectiveWeight(30)
  for (let i = 0; i < 40; i++) mixer.update(0.031)
  show('apunta')
  run.setEffectiveWeight(0); aim.setEffectiveWeight(0)
  death.reset().setEffectiveWeight(1).play()
  mixer.update(0.2)
  show('cae')
  for (let i = 0; i < 40; i++) mixer.update(0.2)
  show('caido')
  death.stop()
  idle.setEffectiveWeight(1)
  mixer.update(0.1)
  show('vuelve')
}
save('mezcla.txt', 'anim.blood contra AnimationMixer')
