/** Escenas armadas sin servidor, con el dibujo de verdad: una base grande, una casa, los colocables y lo que va en la mano. */
import { buildBase, buildHouse, buildPlaceables } from './scenes.ts'
import type { ScenePiece } from './scenes.ts'
import { createRenderer } from '../../../client/src/render/api.ts'
import type { Quality, RenderStats } from '../../../client/src/render/api.ts'
import { createEntities } from '../../../client/src/render/entities/api.ts'
import type { ItemId } from '@amon/shared/protocol'

export interface SceneHandle {
  ready: boolean
  /** Milisegundos de `init`, para comparar la entrada. */
  initMs: number
  origin: { x: number; y: number; z: number }
  show(name: 'base' | 'house' | 'placeables' | 'none', state?: number): number
  set(piece: ScenePiece): void
  look(dx: number, dy: number, dz: number, yaw: number, pitch: number, fov?: number): void
  time(day: number): void
  hold(item: ItemId, aiming: boolean, other?: boolean): void
  use(what: 'swing' | 'shoot' | 'reload'): void
  stats(): RenderStats
  /** Promedia llamadas y triángulos, y mide los cuadros por segundo. */
  measure(seconds: number): Promise<{ fps: number; lowFps: number; calls: number; triangles: number; cpuMs: number; worstMs: number }>
  clear(): void
  /** Suelta las entidades y deja el mundo: lo que queda en la placa es de él. */
  drop(): void
  memory(): { geometries: number; textures: number }
  dispose(): void
}
declare global { interface Window { __escena: SceneHandle } }

const query = new URLSearchParams(location.search)
const asked = query.get('calidad')
const quality: Quality = asked === 'low' || asked === 'high' ? asked : 'medium'
const canvas = document.querySelector('canvas')
if (!canvas) throw new Error('falta el canvas')
const [renderer, entities] = await Promise.all([createRenderer(), createEntities()])
if (!query.has('vacio')) renderer.entities = entities
renderer.setDayTime(Number(query.get('hora') ?? 0.42))
const started = performance.now()
await renderer.init(canvas, { seed: Number(query.get('semilla') ?? 7), size: 2048 }, quality)
const initMs = performance.now() - started
const spawn = (renderer as unknown as { spawns: { x: number; y: number; z: number }[] }).spawns[0]
if (!spawn) throw new Error('sin lugar')
const origin = { x: Math.round(spawn.x), y: spawn.y + 1.2, z: Math.round(spawn.z) }

let ids: number[] = []
let aiming = false
let other = false
let held: ItemId = 0
const samples: { calls: number; triangles: number; ms: number; cpu: number }[] = []
let sampling = false
const put = (p: ScenePiece): void => {
  entities.setPiece(p.id, p.piece, origin.x + p.x, origin.y + p.y, origin.z + p.z, p.yaw, p.tier, p.state)
}
const camera = { x: 0, y: 1.6, z: 0, yaw: 0, pitch: 0, fov: 75 }
let last = performance.now()
function loop(): void {
  const now = performance.now()
  const dt = Math.min((now - last) / 1000, 0.1)
  renderer.setCamera(origin.x + camera.x, origin.y + camera.y, origin.z + camera.z, camera.yaw, camera.pitch, camera.fov)
  entities.setMotion(0, true, aiming, 0, 0)
  if (other) {
    for (const [i, flags] of [1, 9].entries()) {
      entities.setPlayer(9000 + i, `${i}`, { x: origin.x + camera.x - 0.9 + i * 1.8, y: origin.y + camera.y - 1.6, z: origin.z + camera.z - 2.6, yaw: i === 0 ? 1.2 : 2, pitch: 0, flags, item: held })
    }
  }
  renderer.frame(dt)
  const s = renderer.stats()
  if (sampling) samples.push({ calls: s.calls, triangles: s.triangles, ms: now - last, cpu: s.frameMs })
  last = now
  requestAnimationFrame(loop)
}
requestAnimationFrame(loop)

window.__escena = {
  ready: true, initMs, origin,
  show(name, state = 0) {
    for (const id of ids) entities.removePiece(id)
    const list = name === 'base' ? buildBase(500) : name === 'house' ? buildHouse() : name === 'placeables' ? buildPlaceables(state) : []
    for (const piece of list) put(piece)
    ids = list.map((p) => p.id)
    return list.length
  },
  set: put,
  look(dx, dy, dz, yaw, pitch, fov = 75) { Object.assign(camera, { x: dx, y: dy, z: dz, yaw, pitch, fov }) },
  time(day) { renderer.setDayTime(day) },
  hold(item, aim, others = false) {
    held = item
    aiming = aim
    if (other && !others) for (const id of [9000, 9001]) entities.removePlayer(id)
    other = others
    entities.setHeld(item, !others)
  },
  use(what) {
    if (what === 'swing') entities.swing()
    else if (what === 'shoot') entities.shoot()
    else entities.reload(2)
  },
  stats: () => renderer.stats(),
  async measure(seconds) {
    samples.length = 0
    sampling = true
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000))
    sampling = false
    const mean = (pick: (s: (typeof samples)[number]) => number): number => samples.reduce((sum, s) => sum + pick(s), 0) / samples.length
    const slow = samples.map((s) => s.ms).sort((a, b) => b - a)
    const worst = slow.slice(0, Math.max(Math.floor(slow.length / 100), 1))
    return {
      fps: 1000 / mean((s) => s.ms), lowFps: 1000 / (worst.reduce((a, b) => a + b, 0) / worst.length),
      calls: mean((s) => s.calls), triangles: mean((s) => s.triangles), cpuMs: mean((s) => s.cpu), worstMs: slow[0] ?? 0,
    }
  },
  clear() { entities.clear() },
  drop() {
    renderer.entities = null
    entities.dispose()
  },
  memory() {
    const { geometries, textures } = (renderer as unknown as { renderer: { info: { memory: { geometries: number; textures: number } } } }).renderer.info.memory
    return { geometries, textures }
  },
  dispose() { renderer.dispose() },
}
