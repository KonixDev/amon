import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import type { Animation, Document, Node } from '@gltf-transform/core'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { Donor } from '../src/firstperson/borrow.ts'
import { FPS } from '../src/firstperson/convert.ts'
import { ARM_BONES, need } from '../src/firstperson/rig.ts'
import { FIRST_PERSON, FIRST_PERSON_ARMS, type FirstPerson, type Weapon } from '../src/firstperson/weapons.ts'
import { gltfIO } from '../src/glb.ts'
import { ASSETS_DIR } from '../src/paths.ts'

const read = async (name: string): Promise<Document> => (await gltfIO()).read(join(ASSETS_DIR, `models/firstperson/${name}.glb`))
const docs = new Map(await Promise.all([...Object.keys(FIRST_PERSON_ARMS), ...Object.keys(FIRST_PERSON)].map(async (name) => [name, await read(name)] as const)))
const doc = (name: string): Document => docs.get(name) ?? (() => { throw new Error(`Falta ${name}`) })()

const bones = (one: Document): string[] => one.getRoot().listSkins()[0]?.listJoints().map((joint) => joint.getName()) ?? []
const inverses = (one: Document): number[][] => {
  const accessor = one.getRoot().listSkins()[0]?.getInverseBindMatrices()
  return Array.from({ length: accessor?.getCount() ?? 0 }, (_, i) => accessor?.getElement(i, []) ?? [])
}

/** Dónde está cada hueso en el primer cuadro del clip o en el último, sin sacarlo del padre. */
function poseAt(one: Document, clip: Animation, end: 'first' | 'last'): Map<string, { position: Vector3; rotation: Quaternion }> {
  const out = new Map(one.getRoot().listNodes().map((node) => [node.getName(), { position: new Vector3(...node.getTranslation()), rotation: new Quaternion(...node.getRotation()) }]))
  for (const channel of clip.listChannels()) {
    const values = channel.getSampler()?.getOutput(), pose = out.get(channel.getTargetNode()?.getName() ?? '')
    const value = values?.getElement(end === 'first' ? 0 : values.getCount() - 1, [])
    if (!pose || !value) continue
    if (channel.getTargetPath() === 'rotation') pose.rotation.fromArray(value).normalize()
    else pose.position.fromArray(value)
  }
  return out
}

describe('primera persona', () => {
  const names = Object.keys(FIRST_PERSON) as FirstPerson[]

  test('los brazos son el principio del esqueleto de cada arma, con el mismo reposo: se dibujan con sus huesos', () => {
    const arms = doc('arms'), first = inverses(arms)
    expect(bones(arms)).toEqual(ARM_BONES.map(([name]) => name))
    for (const name of ['arms_bare', ...names]) {
      expect([name, bones(doc(name)).slice(0, ARM_BONES.length)]).toEqual([name, bones(arms)])
      const own = inverses(doc(name))
      const worst = Math.max(...first.flatMap((matrix, i) => matrix.map((value, k) => Math.abs(value - (own[i]?.[k] ?? NaN)))))
      expect([name, worst < 1e-5]).toEqual([name, true])
    }
  })

  test('las piezas y los clips son los pedidos, y cada vértice usa huesos que existen', () => {
    for (const name of names) {
      const { parts, bends, cuts }: Weapon = FIRST_PERSON[name], one = doc(name)
      expect(bones(one).slice(ARM_BONES.length).sort()).toEqual(['gun', ...Object.keys(parts), ...(bends ?? [])].sort())
      for (const clip of one.getRoot().listAnimations()) {
        const { seconds, events } = clip.getExtras() as { seconds: number; events: Record<string, number> }
        const cut = cuts[clip.getName()]
        expect([name, clip.getName(), Object.keys(events)]).toEqual([name, clip.getName(), Object.keys(cut?.events ?? {})])
        for (const when of Object.values(events)) expect([name, clip.getName(), when >= 0 && when <= seconds]).toEqual([name, clip.getName(), true])
      }
    }
    for (const [name, one] of docs) for (const primitive of one.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives())) {
      const joints = primitive.getAttribute('JOINTS_0'), weights = primitive.getAttribute('WEIGHTS_0')
      const total = bones(one).length, first = name in FIRST_PERSON ? ARM_BONES.length : 0
      let bad = 0
      for (let i = 0; i < (joints?.getCount() ?? 0); i++) {
        const used = weights?.getElement(i, []) ?? []
        if (Math.abs(used.reduce((sum, weight) => sum + weight, 0) - 1) > 0.02) bad++
        if ((joints?.getElement(i, []) ?? []).some((joint, k) => (used[k] ?? 0) > 0.01 && (joint >= total || joint < first))) bad++
      }
      expect([name, bad]).toEqual([name, 0])
    }
  })

  test('los clips se enganchan sin salto: empiezan y terminan en el reposo que les toca', () => {
    for (const name of names) {
      const one = doc(name), clips = one.getRoot().listAnimations(), { cuts }: Weapon = FIRST_PERSON[name]
      const clip = (wanted: string): Animation => clips.find((found) => found.getName() === wanted) ?? (() => { throw new Error(`${name} sin ${wanted}`) })()
      const rests = { idle: poseAt(one, clip('idle'), 'first'), empty: 'idle_empty' in cuts ? poseAt(one, clip('idle_empty'), 'first') : null }
      for (const [cut, { start = 'idle', end = 'idle' }] of Object.entries(cuts)) for (const [side, kind] of [['first', start], ['last', end]] as const) {
        const rest = kind === 'away' ? null : rests[kind]
        if (!rest) continue
        let gap = 0, turn = 0
        for (const [bone, pose] of poseAt(one, clip(cut), side)) {
          gap = Math.max(gap, pose.position.distanceTo(rest.get(bone)?.position ?? new Vector3(Infinity)))
          turn = Math.max(turn, pose.rotation.angleTo(rest.get(bone)?.rotation ?? new Quaternion()))
        }
        expect([name, cut, side, gap < 0.002, turn < 0.02]).toEqual([name, cut, side, true, true])
      }
    }
  })

  test('el disparo pega de golpe: el arma ya saltó en el segundo cuadro', () => {
    for (const name of names) {
      if (name === 'knife') continue
      const fire = doc(name).getRoot().listAnimations().find((clip) => clip.getName() === 'fire')
      const kick = fire?.listChannels().find((channel) => channel.getTargetNode()?.getName() === 'gun' && channel.getTargetPath() === 'translation')?.getSampler()
      const times = kick?.getInput(), places = kick?.getOutput()
      if (!times || !places) throw new Error(`${name} no retrocede`)
      const at = (i: number): Vector3 => new Vector3().fromArray(places.getElement(i, []))
      const early = Array.from({ length: times.getCount() }, (_, i) => i).filter((i) => (times.getElement(i, [])[0] ?? 1) < 0.08)
      const most = Math.max(...Array.from({ length: places.getCount() }, (_, i) => at(i).distanceTo(at(0))))
      expect([name, Math.max(...early.map((i) => at(i).distanceTo(at(0)))) > most * 0.6]).toEqual([name, true])
    }
  })

  test('los brazos no pegan vueltas: ningún hueso gira de golpe de un cuadro al otro', () => {
    // El autor de la escopeta y la ballesta da vuelta la mano en dos cuadros; una vuelta de más serían 180°. El golpe con el arma no se usa.
    const most: Partial<Record<FirstPerson, number>> = { shotgun: 60, crossbow: 50 }
    for (const name of ['pistol', 'bolt_rifle', 'pipe_pistol', 'shotgun', 'smg', 'crossbow'] as const) for (const clip of doc(name).getRoot().listAnimations().filter((one) => one.getName() !== 'melee')) for (const channel of clip.listChannels()) {
      const bone = channel.getTargetNode()?.getName() ?? '', times = channel.getSampler()?.getInput(), turns = channel.getSampler()?.getOutput()
      if (!/_(arm|elbow|wrist)$/.test(bone) || channel.getTargetPath() !== 'rotation' || !times || !turns) continue
      const at = (i: number): Quaternion => new Quaternion().fromArray(turns.getElement(i, [])).normalize()
      const worst = Math.max(...Array.from({ length: times.getCount() - 1 }, (_, i) => at(i).angleTo(at(i + 1)) / Math.max(1, (times.getScalar(i + 1) - times.getScalar(i)) * 30)))
      expect([name, clip.getName(), bone, worst * 180 / Math.PI < (most[name] ?? 45)]).toEqual([name, clip.getName(), bone, true])
    }
  })

  test('en el rifle de caza la mano va al cerrojo con el pulgar plegado: estirado, al bajar de la mira quedaba delante del ojo', async () => {
    const rifle = await Donor.open('hunting_rifle')
    // Del principio al final de cada vez que la mano está en la perilla, en segundos del clip: cuánto se aparta la yema del nudillo del medio.
    for (const [clip, from, to] of [['fire', 0.22, 1.04], ['reload_empty', 0.27, 0.9], ['reload_empty', 3.46, 3.9]] as const) {
      let most = 0
      for (let t = from; t <= to; t += 1 / FPS) {
        const world = rifle.at(clip, t), thumb = need(world, 'R_thumb3')
        most = Math.max(most, new Vector3(0, 0, -0.018).applyQuaternion(thumb.rotation).add(thumb.position).distanceTo(need(world, 'R_middle1').position))
      }
      // Plegado son 5 cm; cerrado sobre la culata, 8; estirado, 13.
      expect([clip, from, most < 0.06 ? 'plegado' : `${(most * 100).toFixed(1)} cm`]).toEqual([clip, from, 'plegado'])
    }
  })

  test('cada hueso del arma mueve algo, y la boca está en la punta', () => {
    // El arma entera cuelga de `bowbase` en la ballesta.
    const bare = [
      'crossbow gun', ...['L', 'R'].flatMap((side) => ['bow', 'bow_2', 'bow_3', 'bow_4', 'bow_5', 'bow_6', 'bowtip', 'wire', 'wiretip'].map((bone) => `crossbow ${side}_${bone}`)),
      // Las armas de C-1739 son un modelo estático partido en las piezas que se mueven: los demás huesos del donante quedan sin vértices.
      ...['release', 'trigger', 'trigger_back', 'shell_left', 'shell_right', 'ejector'].map((bone) => `double_barrel ${bone}`),
      ...['trigger'].map((bone) => `sten_mk5 ${bone}`),
      ...['round'].map((bone) => `hunting_rifle ${bone}`),
      ...['round', 'trigger', 'release'].map((bone) => `sg553 ${bone}`),
    ]
    for (const name of names) {
      const one = doc(name), used = new Set<number>()
      let tip = 0
      for (const primitive of one.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives())) {
        const joints = primitive.getAttribute('JOINTS_0'), places = primitive.getAttribute('POSITION')
        for (let i = 0; i < (joints?.getCount() ?? 0); i++) {
          used.add(joints?.getElement(i, [])[0] ?? -1)
          tip = Math.min(tip, places?.getElement(i, [])[2] ?? 0)
        }
      }
      expect([name, bones(one).filter((bone, i) => i >= ARM_BONES.length && !used.has(i) && !bare.includes(`${name} ${bone}`))]).toEqual([name, []])
      const muzzle = one.getRoot().listNodes().find((node) => node.getName() === 'muzzle')?.getTranslation()[2]
      if (muzzle !== undefined) expect([name, Math.abs(muzzle - tip) < 0.012]).toEqual([name, true])
    }
  })

  test('las armas de fuego y la ballesta apuntan a -Z, con la mira derecha sobre la boca', () => {
    for (const name of names) {
      if (name === 'knife') continue
      const nodes = doc(name).getRoot().listNodes()
      const at = (wanted: string): Vector3 => new Vector3(...(nodes.find((node: Node) => node.getName() === wanted)?.getTranslation() ?? [NaN, NaN, NaN]))
      const rear = at('sight_rear'), front = at('sight_front'), muzzle = at('muzzle')
      expect([name, rear.x, front.x, muzzle.x]).toEqual([name, 0, 0, 0])
      expect([name, front.z < rear.z - 0.1, muzzle.z <= front.z, rear.y > muzzle.y]).toEqual([name, true, true, true])
      // En reposo el arma mira al frente: un desvío de más de 6° sería un cambio de ejes.
      const gun = new Matrix4().fromArray(nodes.find((node) => node.getName() === 'gun')?.getWorldMatrix() ?? [])
      const forward = new Vector3(0, 0, -1).transformDirection(gun)
      expect([name, forward.angleTo(new Vector3(0, 0, -1)) < 0.105]).toEqual([name, true])
    }
  })
})
