/** Las armas caseras, sobre los archivos que usa el juego: en todos los cuadros las manos agarran, sin flotar ni atravesar. */
import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import type { Primitive } from '@gltf-transform/core'
import { Matrix4, Vector3 } from 'three'
import { FINGER_NAMES, Glove, type Side, Surface, handOf } from '../src/firstperson/grip.ts'
import { ARM_BONES, type Pose, matrixOf, need, pose, seenFrom } from '../src/firstperson/rig.ts'
import { Source, geometryOf } from '../src/firstperson/source.ts'
import { gltfIO } from '../src/glb.ts'
import { ASSETS_DIR } from '../src/paths.ts'

const FPS = 30
const path = (name: string): string => join(ASSETS_DIR, 'models/firstperson', `${name}.glb`)
const poseOf = (matrix: Matrix4): Pose => { const one = pose(); matrix.decompose(one.position, one.rotation, new Vector3()); return one }
const numbers = (primitive: Primitive, name: string): number[] => {
  const found = primitive.getAttribute(name), out: number[] = []
  for (let i = 0; i < (found?.getCount() ?? 0); i++) out.push(...found?.getElement(i, []) ?? [])
  return out
}
/** La malla con piel de un archivo: sus puntos en metros y el reposo de cada hueso. */
async function skinned(file: string) {
  const root = (await (await gltfIO()).read(file)).getRoot(), node = root.listNodes().find((one) => one.getMesh() && one.getSkin()), skin = node?.getSkin()
  const primitive = node?.getMesh()?.listPrimitives()[0], inverse = skin?.getInverseBindMatrices()
  if (!skin || !primitive || !inverse) throw new Error(`${file} sin piel`)
  // El empaquetado deja la escala en las matrices de reposo: con la del primer hueso los puntos vuelven a metros.
  const names = skin.listJoints().map((joint) => joint.getName()), matrices = names.map((_, i) => new Matrix4().fromArray(inverse.getElement(i, [])))
  const scale = new Vector3().setFromMatrixScale(matrices[0] ?? new Matrix4()).x, first = matrices[0]?.clone() ?? new Matrix4()
  return { primitive, names, matrices, scale, first, joints: numbers(primitive, 'JOINTS_0'), weights: numbers(primitive, 'WEIGHTS_0') }
}

const arms = await skinned(path('arms'))
const rest = await (async () => {
  const source = await Source.open(path('arms'), 'root')
  return new Map(ARM_BONES.map(([name]) => [name, poseOf(source.world(source.node(name)))]))
})()
const glove = new Glove({ ...geometryOf(arms.primitive, matrixOf(need(rest, 'L_arm')).multiply(arms.first)), joints: arms.joints, weights: arms.weights }, rest)

interface Weapon { source: Source; surface: (world: ReadonlyMap<string, Pose>, gun: Pose) => Surface; parts: string[] }
async function weapon(name: string): Promise<Weapon> {
  const source = await Source.open(path(name), 'root'), { primitive, names, matrices, joints } = await skinned(path(name))
  const own = geometryOf(primitive, new Matrix4()), parts = names.slice(ARM_BONES.length)
  const geometry = new Map(parts.map((part, k) => [part, { ...own, index: own.index.filter((_, i) => joints[(own.index[i - i % 3] ?? 0) * 4] === ARM_BONES.length + k) }]))
  return {
    source, parts,
    surface: (world, gun) => new Surface(parts.map((part, k) => ({ geometry: need(geometry, part), matrix: matrixOf(seenFrom(gun, need(world, part))).multiply(matrices[ARM_BONES.length + k] ?? new Matrix4()) }))),
  }
}
function worldAt({ source, parts }: Weapon, clip: string, time: number): Map<string, Pose> {
  return new Map([...ARM_BONES.map(([bone]) => bone), ...parts].map((name) => [name, poseOf(source.world(source.node(name), source.clip(clip), time))]))
}
/** A cuántos milímetros está cada dedo del arma, en cada cuadro pedido. Un cuadro en que nada cambió respecto del arma mide lo mismo. */
function touches(one: Weapon, clip: string, side: Side, frames: readonly number[], groups: readonly string[]): Map<string, number>[] {
  const known = new Map<string, Map<string, number>>()
  return frames.map((frame) => {
    const world = worldAt(one, clip, frame / FPS), gun = need(world, 'gun')
    // A la derecha solo se le acerca el cerrojo: el cargador y el cartucho van y vienen por el otro lado.
    const near = [...ARM_BONES.map(([bone]) => bone).filter((bone) => bone.startsWith(side) && !/_(arm|elbow)$/.test(bone)), ...one.parts.filter((part) => side === 'L' || part === 'bolt')]
    const key = near.flatMap((bone) => { const { position, rotation } = seenFrom(gun, need(world, bone)), sign = rotation.w < 0 ? -1 : 1; return [...position.toArray().map((x) => Math.round(x * 5000)), ...rotation.toArray().map((x) => Math.round(x * sign * 500))] }).join()
    const ready = known.get(key) ?? new Map([...glove.touch(handOf(world, side, gun), side, one.surface(world, gun), groups)].map(([group, far]) => [group, far * 1000]))
    known.set(key, ready)
    return ready
  })
}
const every = (from: number, to: number, step = 1): number[] => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step)

const HAND = ['point', 'middle', 'ring', 'pink', 'palm'] as const
/** Un guante cede: el autor de los brazos hunde los dedos hasta 12,1 mm en sus propias armas (el índice, al tirar con la ballesta), y la palma hasta 21. */
const held = (moments: readonly Map<string, number>[], loose: number, deep = -12.5): void => {
  for (const [i, moment] of moments.entries()) for (const [group, far] of moment) {
    const where = `${group}, medida ${i}: ${far.toFixed(1)} mm`
    expect(far, where).toBeLessThan(loose)
    expect(far, where).toBeGreaterThan(group === 'palm' ? -22 : deep)
  }
}
const lengthOf = ({ source }: Weapon, clip: string): number => Math.round(Math.max(...source.clip(clip).listSamplers().map((one) => one.getInput()?.getMax([])[0] ?? 0)) * FPS)

describe.each(['pipe_pistol', 'shotgun', 'smg', 'crossbow'])('%s', (name) => {
  test('trae todos los movimientos', async () => {
    const { source } = await weapon(name)
    for (const clip of ['idle', 'fire', 'reload', 'reload_empty', 'draw', 'stow']) expect(source.clip(clip).listChannels().length).toBeGreaterThan(5)
  })
  test('la derecha empuña en todos los cuadros de todos los movimientos', async () => {
    const one = await weapon(name)
    for (const clip of ['idle', 'fire', 'draw', 'stow', 'reload', 'reload_empty']) {
      // En la escopeta la derecha sube a abrir la palanca: vuelve a la empuñadura en el cuadro 26.
      const from = name === 'shotgun' && clip.startsWith('reload') ? 26 : 0
      held(touches(one, clip, 'R', every(from, lengthOf(one, clip)), HAND), 3)
    }
  })
})

test.each(['shotgun', 'crossbow'])('%s: la izquierda sostiene en reposo, al tirar, al sacarla y al guardarla', async (name) => {
  const one = await weapon(name)
  for (const clip of ['idle', 'fire', 'draw', 'stow']) held(touches(one, clip, 'L', every(0, lengthOf(one, clip)), HAND), 6)
})

test('subfusil: la izquierda abraza el caño en reposo y el cargador mientras lo lleva', async () => {
  const one = await weapon('smg')
  held(touches(one, 'idle', 'L', every(0, 22), FINGER_NAMES), 2, -6)
  held(touches(one, 'reload', 'L', every(15, 44), FINGER_NAMES), 2, -6)
  held(touches(one, 'reload_empty', 'L', every(15, 44), FINGER_NAMES), 2, -6)
  // Tirando de la manija: la enganchan el anular y el meñique.
  held(touches(one, 'reload_empty', 'L', every(62, 68), ['ring', 'pink']), 2, -6)
})

test('pistola de caño: pellizca la perilla mientras tira de ella y el cartucho mientras lo lleva', async () => {
  const one = await weapon('pipe_pistol'), pinch = ['thumb', 'point', 'middle']
  held(touches(one, 'reload', 'L', every(11, 18), pinch), 3, -8)
  held(touches(one, 'reload', 'L', every(28, 37), pinch), 3, -8)
  // Al meterlo, el pulgar se abre para no chocar con el caño; los otros dos lo llevan hasta adentro. El autor lo hunde 10,8 en su escopeta.
  held(touches(one, 'reload', 'L', every(38, 44), ['point', 'middle']), 3, -8)
  held(touches(one, 'reload', 'L', every(38, 44), ['thumb']), 12, -10)
  // En reposo abraza a la otra mano: lo que toca del arma no la atraviesa.
  held(touches(one, 'idle', 'L', every(0, 31), HAND), 10)
})

test('la recarga de la pistola saca la vaina, mete un cartucho y termina como empezó', async () => {
  const one = await weapon('pipe_pistol'), at = (part: string, frame: number): Vector3 => { const world = worldAt(one, 'reload', frame / FPS); return seenFrom(need(world, 'gun'), need(world, part)).position }
  for (const frame of [17, 30, 45]) expect(at('bolt', frame).z - at('bolt', 0).z).toBeCloseTo(0.035, 3)
  // La vaina ya no está cuando aparece el cartucho nuevo.
  expect(at('round', 20).distanceTo(at('round', 0))).toBeGreaterThan(0.2)
  expect(at('round', 43).distanceTo(at('round', 17))).toBeLessThan(0.002)
  for (const part of ['bolt', 'round', 'trigger']) expect(at(part, 60).distanceTo(at(part, 0))).toBeLessThan(1e-3)
})

test('ballesta: la flecha sale con el tiro y no queda flotando hasta que la mano trae otra', async () => {
  const one = await weapon('crossbow'), ahead = (clip: string, frame: number): number => { const world = worldAt(one, clip, frame / FPS); return -seenFrom(need(world, 'gun'), need(world, 'bolt')).position.z }
  expect(ahead('idle', 0)).toBeLessThan(0.3)
  for (const frame of every(4, 11)) expect(ahead('fire', frame)).toBeGreaterThan(100)
  for (const clip of ['reload', 'reload_empty']) {
    for (const frame of every(0, 48)) expect(ahead(clip, frame)).toBeGreaterThan(100)
    for (const frame of every(56, 88)) expect(ahead(clip, frame)).toBeLessThan(0.3)
  }
})
