/**
 * Armas y brazos de la primera persona, desde los modelos animados de los autores (CC BY 4.0). Ver `firstperson/rig.ts`.
 * Una sola: `AMON_ASSETS_SOLO=assault_rifle bun src/build.ts firstperson`.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Vector3 } from 'three'
import { type Arms, type Bone, type Clip, FPS, type Marker, append, armsMesh, armsOf, bent, emptyMesh, rawOf, saveMaps, writeRigged } from './firstperson/convert.ts'
import { seating } from './firstperson/limbs.ts'
import { Player } from './firstperson/player.ts'
import { ARM_BONES, type Frame, METERS, type Pose, between, need, pointsToGame, pose, toLocals, within } from './firstperson/rig.ts'
import { Source, geometryOf, plain } from './firstperson/source.ts'
import { ORIGINS, type OriginFile } from './firstperson/origins.ts'
import { type ArmsName, FIRST_PERSON, FIRST_PERSON_ARMS, type FirstPerson, type Segment, type Weapon } from './firstperson/weapons.ts'
import { buildAdapted, ADAPTED_NAMES } from './firstperson/adapt.ts'
import { writeEnfield } from './firstperson/enfield.ts'
import { buildPipePistol, buildSmg, saveHomemadeMaps } from './firstperson/homemade.ts'
import { wearDown } from './firstperson/wear.ts'
import { weather } from './firstperson/workshop.ts'
import { packModel } from './glb.ts'
import { ASSETS_DIR, REPO_DIR } from './paths.ts'

/** Los originales piden cuenta para bajarlos: no se bajan solos. */
const ORIGINALS = process.env.AMON_ARMAS ?? join(REPO_DIR, 'tmp/firstperson-originals')
export const FIRST_PERSON_DIR = 'models/firstperson'
/** En cuántos cuadros se acomoda la punta de un clip que no termina en el reposo, y desde cuánto (metros, radianes) hace falta. */
const EASE = 3
const OFF = { gap: 0.002, turn: 0.02 } as const
/** Cuadros en los que se funden dos tramos pegados. */
const JOIN = 6
/** Metros: donde ya no se ve lo que salió volando. */
const FAR = 200
const STEPS = { position: 8192, uv: 8192, normal: 256 } as const

/** Dónde está un original, comprobado que sea el anotado. */
async function locate(file: OriginFile): Promise<string> {
  const path = join(ORIGINALS, file)
  if (!existsSync(path)) throw new Error(`Falta ${path}: indicá la carpeta de los originales en AMON_ARMAS`)
  const hash = new Bun.CryptoHasher('sha256').update(await Bun.file(path).arrayBuffer()).digest('hex')
  if (hash !== ORIGINS[file].sha256) throw new Error(`${path} no es el original anotado: tiene ${hash}`)
  return path
}
const open = async (file: OriginFile, base?: string): Promise<Source> => Source.open(await locate(file), base)

async function buildArms(name: ArmsName, arms: Arms): Promise<void> {
  const raw = rawOf(name), source = await open(FIRST_PERSON_ARMS[name])
  await saveMaps(source, 'arms', raw, 'arms')
  await writeRigged(join(raw, `${name}.glb`), 'arms', armsMesh(source, arms), arms.bones, [], [])
  await packModel(join(raw, `${name}.glb`), join(ASSETS_DIR, FIRST_PERSON_DIR, `${name}.glb`), { steps: STEPS })
}

type State = Map<string, Pose>
const apart = (a: State, b: State): boolean => [...a].some(([bone, one]) => {
  const other = need(b, bone)
  return one.position.distanceTo(other.position) > OFF.gap || one.rotation.angleTo(other.rotation) > OFF.turn
})
const blend = (a: State, b: State, mix: number): State => new Map([...a].map(([bone, one]) => [bone, between(one, need(b, bone), mix)]))

async function buildWeapon(name: FirstPerson, arms: Arms): Promise<void> {
  const spec: Weapon = FIRST_PERSON[name]
  const source = await open(spec.source)
  const player = new Player(source, spec, arms)
  const local: Frame = { eye: new Vector3(), meters: METERS * (spec.scale ?? 1) }
  const mesh = emptyMesh()
  const raw = rawOf(name)

  /** Piezas: su reposo respecto del arma, de cuál cuelgan y cómo están en cada cuadro (respecto del arma). */
  const parents = new Map<string, string | null>([['gun', null]])
  const bind = new Map<string, Pose>([['gun', pose()]])
  const moves = new Map<string, (frame: number, clip?: string) => Pose>()
  let order = ['gun']

  const gun = source.node(spec.gun), animation = source.clip(spec.clip), idle = spec.idle / FPS
  const parts = new Map([...Object.entries(spec.parts), ...(spec.bends ?? []).map((bone) => [bone, bone] as const)].map(([part, node]) => [part, source.node(node)]))
  /** De qué cuelga cada pieza: de otra que la contenga (la bala, del cargador) o del arma. */
  const owner = (node: ReturnType<Source['node']>): string => {
    for (let up: typeof node | null = node; up; up = up.getParentNode()) {
      if (up === gun) return 'gun'
      for (const [part, own] of parts) if (own === up) return part
    }
    throw new Error(`${node.getName()} no es del arma`)
  }
  for (const [part, node] of parts) {
    parents.set(part, owner(node.getParentNode() ?? node))
    const gone = (spec.flown?.[part] ?? -Infinity) * 0.01
    moves.set(part, (frame, clip) => {
      const now = player.partAt(node.getName(), frame, clip)
      return now.position.z < gone ? pose(now.position.clone().setZ(-FAR), now.rotation) : now
    })
    bind.set(part, player.partAt(node.getName(), spec.idle))
  }
  const depth = (part: string): number => part === 'gun' ? 0 : 1 + depth(parents.get(part) ?? 'gun')
  order = ['gun', ...[...parts.keys()].sort((a, b) => depth(a) - depth(b))]
  const toGun = source.world(gun, animation, idle).invert()
  for (const node of source.doc.getRoot().listNodes()) {
    const drawn = node.getMesh(), skin = node.getSkin()
    if (!drawn) continue
    if (skin) {
      // La malla que se dobla está en el reposo de su esqueleto, que no es el del arma en la mano.
      const names = skin.listJoints().map((joint) => plain(joint.getName()))
      if (!names.some((bone) => spec.bends?.includes(bone))) continue
      const own = source.bindPose(spec.bends?.[0] ?? '')
      for (const primitive of drawn.listPrimitives()) append(mesh, ...bent(primitive, names, own, (bone) => {
        const at = order.indexOf(bone)
        return at < 0 ? null : { joint: ARM_BONES.length + at, bind: need(bind, bone) }
      }, local))
      continue
    }
    const to = pointsToGame(local).multiply(toGun).multiply(source.world(node, animation, idle))
    const joint = ARM_BONES.length + order.indexOf(owner(node))
    for (const primitive of drawn.listPrimitives()) append(mesh, geometryOf(primitive, to), joint)
  }
  await saveMaps(source, spec.material ?? '', raw, 'gun')
  const { finish } = spec
  if (finish) await wearDown(mesh, raw, () => finish)
  if (spec.look) await weather(raw, 'gun', mesh, spec.look)

  const allParents = new Map<string, string | null>([...ARM_BONES, ...parents])
  const seat = seating(arms)
  const at = (frame: number, clip?: string): State => {
    const gun = player.gunAt(frame, clip)
    const world = player.armsAt(frame, clip)
    world.set('gun', gun)
    for (const part of order) if (part !== 'gun') world.set(part, within(gun, (moves.get(part) ?? (() => pose()))(frame, clip)))
    if (spec.hip) seat(world, player.gunAt(spec.idle), new Vector3(...spec.hip))
    return toLocals(world, allParents)
  }
  const rests = { idle: at(spec.idle), empty: at(spec.empty ?? spec.idle) }

  const clips = Object.entries(spec.cuts).map(([clip, cut]): Clip => {
    const run = ({ from, to, clip: own }: Segment): State[] => Array.from({ length: to - from + 1 }, (_, i) => at(from + i, own))
    const frames = run(cut)
    const starts = [{ segment: cut as Segment, at: 0 }]
    for (const segment of cut.then ?? []) {
      const more = run(segment), first = frames.length - JOIN
      starts.push({ segment, at: first })
      more.forEach((state, i) => {
        const before = frames[first + i]
        if (before && i < JOIN) frames[first + i] = blend(before, state, (i + 1) / (JOIN + 1))
        else frames.push(state)
      })
    }
    for (const state of frames) for (const part of cut.still ?? []) state.set(part, need(rests.idle, part))
    const last = frames.length - 1
    // Solo si hace falta: un disparo arranca en el reposo y pega el salto en el cuadro siguiente, y fundirlo se lo come.
    for (const side of ['start', 'end'] as const) {
      const kind = cut[side] ?? 'idle', tip = frames[side === 'start' ? 0 : last]
      if (kind === 'away' || !tip || !apart(tip, rests[kind])) continue
      for (let i = 0; i < Math.min(EASE, frames.length >> 1); i++) {
        const index = side === 'start' ? i : last - i, here = frames[index]
        if (here) frames[index] = blend(here, rests[kind], 1 - i / EASE)
      }
    }
    const when = (frame: number): number => {
      const { segment, at: first } = starts.findLast(({ segment: { from, to } }) => frame >= from && frame <= to) ?? { segment: cut, at: 0 }
      return Math.round((first + frame - segment.from) / FPS * 1000) / 1000
    }
    return {
      name: clip, seconds: last / FPS,
      frames: new Map([...allParents.keys()].map((bone) => [bone, frames.map((one) => need(one, bone))])),
      events: Object.fromEntries(Object.entries(cut.events ?? {}).map(([event, frame]) => [event, when(frame)])),
    }
  })

  const bones: Bone[] = [
    ...arms.bones.map((bone) => ({ ...bone, local: need(rests.idle, bone.name) })),
    ...order.map((part) => ({ name: part, parent: parents.get(part) ?? null, bind: need(bind, part), local: need(rests.idle, part) })),
  ]
  const markers = Object.entries(spec.markers ?? {}).map(([marker, [x, y, z]]): Marker => ({ name: marker, parent: 'gun', at: new Vector3(x, y, z).multiplyScalar(0.01) }))
  await writeRigged(join(raw, `${name}.glb`), 'gun', mesh, bones, clips, markers)
  await packModel(join(raw, `${name}.glb`), join(ASSETS_DIR, FIRST_PERSON_DIR, `${name}.glb`), { textureSize: { gun: spec.textureSize ?? 1024 }, steps: STEPS })
}

/** El de cerrojo se arma aparte: el fusil de un autor con las manos de otros dos. */
async function buildBoltRifle(arms: Arms): Promise<void> {
  const [enfield, sniper, rifle] = await Promise.all([open('M3-lee-enfield.glb', 'Sketchfab_model'), open('M5-fps-animations-sniper-rifle.glb'), open('M6-fps-ak-animated.glb')])
  await packModel(await writeEnfield(enfield, sniper, rifle, arms), join(ASSETS_DIR, FIRST_PERSON_DIR, 'bolt_rifle.glb'), { textureSize: { gun: 2048 }, steps: STEPS })
}

/** Las que sus autores hicieron sin manos. */
async function buildHomemade(name: 'pipe_pistol' | 'smg', arms: Arms): Promise<void> {
  const [hands, rifle, pistol, shotgun, pipePistol, smg] = await Promise.all(([FIRST_PERSON_ARMS.arms, 'M6-fps-ak-animated.glb', 'M1-animated-pistol.glb', 'C3-sawnoff-animated.glb', 'C1-hand-made-pistol.glb', 'C5-handmade-smg.glb'] as const).map(locate))
  if (!hands || !rifle || !pistol || !shotgun || !pipePistol || !smg) throw new Error(`${name}: faltan originales`)
  const from = { arms: hands, rifle, pistol, shotgun, pipePistol, smg }, { hip, look } = FIRST_PERSON[name]
  const raw = rawOf(name), { mesh, bones, clips, markers } = await (name === 'smg' ? buildSmg : buildPipePistol)(from, arms, new Vector3(...hip))
  await saveHomemadeMaps(name, from, raw, 'gun')
  await weather(raw, 'gun', mesh, look)
  await writeRigged(join(raw, `${name}.glb`), 'gun', mesh, bones, clips, markers)
  await packModel(join(raw, `${name}.glb`), join(ASSETS_DIR, FIRST_PERSON_DIR, `${name}.glb`), { textureSize: { gun: 2048 }, steps: STEPS })
}

export async function buildFirstPerson(): Promise<void> {
  const only = process.env.AMON_ASSETS_SOLO?.split(',')
  // Las elegidas en C-1739 salen del modelo estático y del donante que ya está en `assets/`: no piden originales.
  if (!only || only.some((name) => (ADAPTED_NAMES as readonly string[]).includes(name))) {
    await buildAdapted(only?.filter((name) => (ADAPTED_NAMES as readonly string[]).includes(name)))
  }
  if (process.env.AMON_ARMAS === undefined && !existsSync(ORIGINALS)) {
    // Quien rehace todo desde cero en otra máquina se queda con los que ya están en el repo.
    console.warn(`firstperson: sin los originales en ${ORIGINALS}, quedan los de assets/`)
    return
  }
  const known = [...Object.keys(FIRST_PERSON_ARMS), ...Object.keys(FIRST_PERSON)]
  // La variable también la usan otros grupos: solo es un error si ninguno de los nombres es de acá.
  if (only && !only.some((name) => known.includes(name))) throw new Error(`Nada de la primera persona se llama ${only.join(', ')}. Hay: ${known.join(', ')}`)
  const arms = armsOf(await open(FIRST_PERSON_ARMS.arms))
  for (const name of Object.keys(FIRST_PERSON_ARMS) as ArmsName[]) if (!only || only.includes(name)) await buildArms(name, arms)
  for (const name of Object.keys(FIRST_PERSON) as FirstPerson[]) if (!only || only.includes(name)) {
    if ((ADAPTED_NAMES as readonly string[]).includes(name)) continue
    if (name === 'bolt_rifle') await buildBoltRifle(arms)
    else if (name === 'pipe_pistol' || name === 'smg') await buildHomemade(name, arms)
    else await buildWeapon(name, arms)
  }
}
