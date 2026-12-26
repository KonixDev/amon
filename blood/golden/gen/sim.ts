/** Casos de `amon.sim`: cada paso, rayo y tiro por separado, con la entrada completa. */
import { HitZone, PieceKind } from '../../../shared/src/protocol/index.ts'
import type { SelfState } from '../../../shared/src/protocol/index.ts'
import { Structures, WEAPONS, pieceColliders, socketTransform } from '../../../shared/src/game/index.ts'
import type { PlacedPiece } from '../../../shared/src/game/index.ts'
import {
  JUMP_SPEED, createPlayerState, createProjectile, createRay, createRayHit, eyeHeight, playerFlags, playerHeight, projectileRay,
  propCollider, propColliderAt, raycastPlayer, raycastWorld, resetHit, restorePlayer, setRayBetween, setRayFromView, stepPlayer,
  stepProjectile, sweepProjectile,
} from '../../../shared/src/sim/index.ts'
import type { Collider, PlayerState, ProjectileDef, ProjectileState, Ray, RayHit } from '../../../shared/src/sim/index.ts'
import { TERRAIN_NOTES, plane, realGround, scene, terrain, writeCollider, writeColliders, writeTerrain } from './escenas.ts'
import type { Scene, Terrain } from './escenas.ts'
import { Cases, Rand, b, f, n, near, option } from './formato.ts'

const KINDS: readonly RayHit['kind'][] = ['none', 'terrain', 'cylinder', 'box', 'player']
type Num = (v: number) => string

const writeState = (s: PlayerState, num: Num = f): string => [
  num(s.x), num(s.y), num(s.z), num(s.vx), num(s.vy), num(s.vz), b(s.grounded), b(s.crouching), b(s.running), b(s.inWater),
].join(' ')
const writeRay = (r: Ray, num: Num = f): string => [r.ox, r.oy, r.oz, r.dx, r.dy, r.dz, r.max].map(num).join(' ')
/** Sin golpe va solo el tipo: el resto no dice nada. */
const writeHit = (h: RayHit, num: Num = f): string => (h.kind === 'none' ? '0'
  : [n(KINDS.indexOf(h.kind)), n(h.id), h.kind === 'player' ? n(h.zone) : '0', ...[h.distance, h.x, h.y, h.z, h.nx, h.ny, h.nz].map(num)].join(' '))
const writeProjectile = (p: ProjectileState, num: Num = f): string => [p.x, p.y, p.z, p.vx, p.vy, p.vz, p.px, p.py, p.pz, p.age].map(num).join(' ')
const writeFlight = (d: ProjectileDef): string => [d.gravity, d.drag, d.life].map(f).join(' ')

const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw = 0, id = 1, passable = false): Collider =>
  ({ kind: 'box', x, y, z, yaw, hx, hy, hz, id, passable })
const cylinder = (x: number, y: number, z: number, radius: number, height: number, id = 1): Collider => ({ kind: 'cylinder', x, y, z, radius, height, id })
const prism = (x: number, y: number, z: number, inner: number, hy: number, yaw = 0, id = 1): Collider => ({ kind: 'prism', x, y, z, yaw, inner, hy, id })

/** Casa de dos ambientes con escalera, techo, puerta abierta y un triángulo al costado. */
function house(yaw: number): Collider[] {
  const all = new Map<number, PlacedPiece>()
  const put = (piece: PlacedPiece['piece'], target: number, socket: number, state = 0): number => {
    const at = target === 0 ? { x: 0, y: 0, z: 0, yaw } : socketTransform(piece, all.get(target)!, socket)
    if (!at) throw new Error(`la pieza ${piece} no encastra en ${target}`)
    const id = all.size + 1
    all.set(id, { id, piece, pos: { x: at.x, y: at.y, z: at.z }, yaw: at.yaw, state })
    return id
  }
  const K = PieceKind
  const base = put(K.Foundation, 0, 0)
  const next = put(K.Foundation, base, 1)
  const tri = put(K.FoundationTri, base, 3)
  const frame = put(K.DoorFrame, base, 2)
  put(K.Door, frame, 6, 1)
  const wall = put(K.Wall, base, 0)
  put(K.WindowFrame, next, 0)
  put(K.HalfWall, next, 1)
  put(K.Wall, tri, 1)
  put(K.Stairs, next, 4)
  const floor = put(K.Floor, wall, 4)
  put(K.FloorTri, floor, 3)
  const up = put(K.HalfWall, floor, 0)
  put(K.Roof, up, 4)
  const structures = new Structures()
  for (const p of all.values()) structures.add(p)
  // Los lugares salen de senos y cosenos, y su última cifra depende de la máquina: van redondeados.
  return [...all.values()].flatMap((p) => pieceColliders(p))
    .map((c) => ({ ...c, x: Math.fround(c.x), y: Math.fround(c.y), z: Math.fround(c.z), yaw: Math.fround(c.yaw) }))
}

function scenes(rand: Rand): Scene[] {
  const out: Scene[] = []
  const add = (t: Terrain, colliders: readonly Collider[] = []): void => { out.push(scene(out.length, t, colliders)) }
  add(terrain())
  // 1 a 4: laderas justo por debajo y por encima de la que se camina (1,19175), y una escalonada.
  add(terrain(plane(0, 0.6, 0.2)))
  add(terrain(plane(0, 0, -1.19)))
  add(terrain(plane(2, 1.1, 0.5)))
  add(terrain({ kind: 'step', at: 1.5, low: 0, high: 0.44 }))
  add(terrain({ kind: 'step', at: 1.5, low: 0, high: 0.7 }))
  // 6 a 8: agua para vadear, para nadar y con salida a una rampa.
  add(terrain(plane(0, 0.12, 0), { water: { level: 0.9, to: 8 } }))
  add(terrain(plane(-3), { water: { level: 0, to: 1000 } }), [box(3, -1.1, 0, 1, 0.3, 1), box(-3, 0.6, 0, 1, 0.2, 1), cylinder(0, -4, 3, 0.5, 5)])
  add(terrain(plane(-1.5, 0.45, 0), { water: { level: 0, to: 1000 } }))
  // 9: borde de lo cargado; 10: borde del mundo.
  add(terrain(plane(), { loadedTo: 1.2 }), [cylinder(-1.5, 0, 0, 0.4, 2)])
  add(terrain(plane(), { size: 8 }))
  // 11 y 12: casas.
  add(terrain(), house(0))
  add(terrain(plane(-0.2, 0.02, 0.01)), house(0.7))
  // 13 y 14: lomas del mundo de verdad, con árboles y rocas.
  for (const rank of [0, 9]) {
    const ground = realGround(rank, 25)
    const at = scene(0, terrain(ground), []).world
    add(terrain(ground), Array.from({ length: 9 }, (_, i) => {
      const [x, z] = [rand.between(-10, 10), rand.between(-10, 10)]
      return cylinder(x, at.ground(x, z)! - 0.3, z, rand.between(0.2, 1.7), rand.between(0.6, 9), 1000 + i)
    }))
  }
  // 15: escalones, techos bajos, rincones, pasillos y cosas que se atraviesan.
  add(terrain(), [
    box(0, 0.2, -2, 1, 0.2, 0.5), box(0, 0.62, -3, 1, 0.22, 0.5, 0, 2), box(3, 0.25, 0, 0.5, 0.25, 3, 0, 3), box(-3, 1.9, 0, 1, 0.2, 1, 0, 4),
    box(-3, 1.5, 4, 1, 0.2, 1, 0.4, 5), box(4, 1.5, 6, 0.1, 1.5, 1.5, 0, 6), box(4.78, 1.5, 6, 0.1, 1.5, 1.5, 0, 7),
    box(0, 1.5, 7, 1.5, 1.5, 0.1, 0.5, 8), box(1.2, 1.5, 8.2, 1.5, 1.5, 0.1, 0.5 + Math.PI / 2, 9), box(-2, 0.2, -3, 0.4, 0.2, 1, 0, 10, true),
  ])
  // 16: prismas y cilindros sueltos.
  add(terrain(), [
    prism(0, 0.3, -2.5, 0.866, 0.3, 0.3, 1), prism(3, 1, 0, 0.866, 1, 2, 2), prism(-3, 0.2, 0, 0.866, 0.2, 0, 3), prism(-3, 2.1, 3, 0.866, 0.1, 1, 4),
    cylinder(1.5, -0.2, 2.5, 0.24, 14, 5), cylinder(-0.4, -0.5, 3, 1.05, 1, 6), cylinder(2.6, 0, 3.2, 0.4, 0.4, 7),
  ])
  // 17: sin nada cargado. 18: muchos choques juntos.
  add(terrain(plane(), { loadedTo: -100 }), [box(0, 1, -3, 1, 1, 1)])
  add(terrain(plane(0, 0.05, -0.08)), Array.from({ length: 70 }, (_, i) => {
    const [x, z, yaw] = [rand.between(-6, 6), rand.between(-6, 6), rand.between(-4, 4)]
    if (i % 3 === 0) return cylinder(x, rand.between(-0.5, 0.5), z, rand.between(0.1, 0.6), rand.between(0.2, 3), i + 1)
    if (i % 3 === 1) return prism(x, rand.between(0, 2), z, rand.between(0.1, 0.5), rand.between(0.05, 0.6), yaw, i + 1)
    return box(x, rand.between(0, 2.5), z, rand.between(0.1, 0.8), rand.between(0.05, 0.6), rand.between(0.05, 0.5), yaw, i + 1, i % 9 === 2)
  }))
  // 19: techos a la altura justa de la cabeza, parado (1,8) y agachado (1,2), de a uno cada 3 m.
  add(terrain(), CEILINGS.map((bottom, i) => box(i * 3, bottom + 0.1, 0, 1, 0.1, 1, 0, i + 1)))
  return out
}
const CEILINGS = [1.785, 1.789, 1.791, 1.795, 1.8, 1.805, 1.809, 1.811, 1.83, 1.195, 1.2, 1.205, 1.211]

const [F, B, L, R, JUMP, RUN, DUCK, AIM] = [1, 2, 4, 8, 16, 32, 64, 128]
const HALF_PI = Math.PI / 2

export function build(): Cases {
  const rand = new Rand(51966)
  const cases = new Cases('sim', [
    'escena: número, terreno y colliders. Donde la firma pide un mundo va el número; `Scratch` no va.', ...TERRAIN_NOTES,
    'Golpe: 0 = ninguno (y nada más) | tipo id zona distancia x y z nx ny nz; la zona vale solo en jugadores.',
  ])
  const worlds = scenes(rand)
  for (const s of worlds) cases.add('escena', [n(s.id), writeTerrain(s), writeColliders(s.colliders)], [])

  cases.add('jump_speed', [], [f(JUMP_SPEED)])
  for (const crouching of [false, true]) {
    cases.add('player_height', [b(crouching)], [f(playerHeight({ crouching }))])
    cases.add('eye_height', [b(crouching)], [f(eyeHeight({ crouching }))])
  }
  for (let i = 0; i < 64; i++) {
    const s: PlayerState = {
      ...createPlayerState(rand.between(-9, 9), 1, 2), grounded: (i & 1) !== 0, crouching: (i & 2) !== 0, running: (i & 4) !== 0, inWater: (i & 8) !== 0,
    }
    cases.add('player_flags', [writeState(s), b((i & 16) !== 0), b((i & 32) !== 0)], [n(playerFlags(s, (i & 16) !== 0, (i & 32) !== 0))])
    const vec = (): { x: number; y: number; z: number } => ({ x: rand.between(-900, 900), y: rand.between(-9, 90), z: rand.between(-900, 900) })
    const me: SelfState = { pos: vec(), vel: vec(), flags: i, hp: rand.int(0, 255), hunger: 3, thirst: 4 }
    const before = writeState(s)
    restorePlayer(s, me)
    const fields = [me.pos.x, me.pos.y, me.pos.z, me.vel.x, me.vel.y, me.vel.z].map(f)
    cases.add('restore_player', [before, ...fields, n(me.flags), n(me.hp), n(me.hunger), n(me.thirst)], [writeState(s)])
  }

  // --- Pasos ---
  const step = (w: Scene, s: PlayerState, buttons: number, yaw: number, dt = 1 / 30, pitch = 0): void => {
    const before = [writeState(s), n(buttons), f(yaw), f(pitch), f(dt), n(w.id)]
    stepPlayer(s, { buttons, yaw, pitch }, dt, w.world)
    cases.add('step_player', before, [writeState(s, near)])
  }
  const start = (w: Scene, x: number, z: number, y?: number): PlayerState => {
    const s = createPlayerState(Math.fround(x), Math.fround(y ?? w.world.ground(x, z) ?? 0), Math.fround(z))
    for (let i = 0; i < 2; i++) stepPlayer(s, { buttons: 0, yaw: 0, pitch: 0 }, 1 / 30, w.world)
    return s
  }
  /** Camina `steps` pasos y guarda uno de cada `every`. */
  const walk = (w: Scene, s: PlayerState, buttons: number, yaw: number, steps: number, every = 1, dt = 1 / 30): void => {
    for (let i = 0; i < steps; i++) {
      if (i % every === 0) step(w, s, buttons, yaw, dt)
      else stepPlayer(s, { buttons, yaw, pitch: 0 }, dt, w.world)
    }
  }
  const [flat] = worlds as [Scene]
  // Todas las combinaciones de botones, con el giro en cada cuadrante.
  for (let buttons = 0; buttons < 256; buttons++) {
    const s = start(flat, 0, 0)
    walk(flat, s, buttons, rand.pick([0, HALF_PI, Math.PI, -HALF_PI, 0.6, 2.4, -2.2, -0.9, 7, 100]), 3, 2)
  }
  for (const dt of [0, 1 / 60, 0.05, 0.1, 0.25]) {
    const s = start(flat, 1, 1)
    walk(flat, s, F | RUN, 0.3, 4, 1, dt)
    walk(flat, s, F | RUN | JUMP, 0.3, 6, 1, dt)
  }
  const jump = start(flat, 0, 0)
  walk(flat, jump, F | JUMP | RUN, 1, 26)
  walk(flat, start(flat, 0, 0, 60), 0, 0, 110, 9)
  // Cada escena, desde varios lugares y en muchas direcciones.
  const reach: Readonly<Record<number, number>> = { 9: 1, 10: 3.4, 11: 5, 12: 5, 13: 8, 14: 8, 15: 6, 16: 4, 18: 5 }
  for (const w of worlds) {
    const far = reach[w.id] ?? 3
    for (let i = 0; i < (w.colliders.length > 5 ? 14 : 6); i++) {
      const s = start(w, rand.between(-far, far), rand.between(-far, far), rand.chance(0.35) ? rand.between(0.5, 4.5) : undefined)
      const moves = [F, F | RUN, F | RUN | JUMP, F | L, B | R, F | DUCK, B, L | RUN, F | RUN | AIM, JUMP, 0]
      for (let k = 0; k < 3; k++) walk(w, s, rand.pick(moves), rand.between(-Math.PI, Math.PI), 14, 7)
    }
  }
  // Los bordes a propósito: cada escalón, pared, techo y agua de frente.
  const at = (id: number): Scene => worlds[id]!
  const toward: [number, number, number, number, number][] = [
    [4, 0, 0, -HALF_PI, F], [5, 0, 0, -HALF_PI, F | RUN], [5, 0, 0, -HALF_PI, F | RUN | JUMP], [6, 7.5, 0, HALF_PI, F | RUN], [8, 6, 0, HALF_PI, F],
    [8, 0, 0, -HALF_PI, F], [7, 0, 0, -HALF_PI, F], [7, 0, 0, HALF_PI, F], [9, 0, 1, -HALF_PI, F | RUN], [10, 2, 2, -2.3, F | RUN], [10, -2, -2, 0.8, F | RUN | JUMP],
    [15, 0, 0, 0, F], [15, 0, 0, 0, F | RUN | JUMP], [15, 1.5, 0, -HALF_PI, F], [15, -1, 0.3, HALF_PI, F], [15, -1, 0.3, HALF_PI, F | DUCK], [15, 4.39, 9, 0, F],
    [15, 0.5, 5, Math.PI + 0.3, F], [16, 0, 0, 0, F], [16, 1, 0, -HALF_PI, F | RUN], [16, -1, 0, HALF_PI, F], [2, 0, 0, 0, F], [3, 0, 0, -1.2, F | RUN],
    [11, 0, 5, 0, F], [11, -3, 4, 0, F | RUN], [12, 1, 5, 0.2, F | RUN],
  ]
  for (const [id, x, z, yaw, buttons] of toward) {
    const s = start(at(id), x, z)
    walk(at(id), s, buttons, yaw, 40, 4)
    walk(at(id), s, 0, yaw, 4)
  }
  // Pararse debajo de un techo bajo no se puede; al salir, sí.
  const low = start(at(15), -3, 5.6)
  walk(at(15), low, F | DUCK, 0, 30, 3)
  walk(at(15), low, F, 0, 45, 3)
  // Bajo cada techo: saltar, agacharse y pararse, y entrar caminando.
  CEILINGS.forEach((_, i) => {
    const x = Math.fround(i * 3)
    for (const crouching of [false, true]) {
      const still = { ...createPlayerState(x, 0, 0), grounded: true, crouching }
      walk(at(19), { ...still }, JUMP | (crouching ? DUCK : 0), 0, 3)
      walk(at(19), { ...still }, F, 0, 2)
      walk(at(19), { ...still, z: 1.4 }, F | (crouching ? DUCK : 0), 0, 4)
      walk(at(19), { ...still, grounded: false, vy: 1 }, crouching ? DUCK : 0, 0, 2)
    }
  })
  // Adentro de algo, y una velocidad enorme que llegó por red.
  for (const [id, x, z] of [[11, 0, -1.5], [16, 3, 0], [15, 0, -2], [18, 0, 0]] as const) walk(at(id), createPlayerState(x, 0.1, z), F, 0.4, 5)
  walk(at(18), { ...createPlayerState(0, 1, 0), vx: 30, vy: 12, vz: -20 }, F, 2, 5)
  walk(at(3), { ...createPlayerState(0, 2, 0), vx: -14, vz: 3, grounded: true }, 0, 0, 6)

  // --- Rayos ---
  const ray = createRay()
  const hit = createRayHit()
  for (let i = 0; i < 40; i++) {
    const p = i === 0 ? [1, 2, 3, 1, 2, 3] : i === 1 ? [0, 0, 0, 0, -5, 0] : Array.from({ length: 6 }, () => rand.between(-60, 60))
    const [x0, y0, z0, x1, y1, z1] = p as [number, number, number, number, number, number]
    setRayBetween(ray, x0, y0, z0, x1, y1, z1)
    cases.add('ray_between', p.map(f), [writeRay(ray)])
    const view = [x0, y0, z0, rand.pick([0, HALF_PI, -HALF_PI, Math.PI, x1 / 9]), rand.pick([0, 1.5, -1.5, y1 / 40, HALF_PI]), rand.between(0, 300)] as const
    setRayFromView(ray, ...view)
    cases.add('ray_from_view', view.map(f), [writeRay(ray, near)])
  }
  let hits = 0
  const cast = (w: Scene, r: Ray, from?: RayHit): void => {
    const h = from ? { ...from } : createRayHit()
    const before = [n(w.id), writeRay(r), writeHit(h)]
    const better = raycastWorld(w.world, r, h)
    if (better) hits++
    cases.add('raycast_world', before, [b(better), writeHit(h, near)])
    // A la misma distancia que lo anotado no lo pisa. Solo sin seno ni coseno: ahí la igualdad es exacta.
    if (better && !from && hits % 9 === 0 && (h.kind === 'cylinder' || h.kind === 'terrain')) cast(w, r, { ...h, id: 77, nx: 0, ny: 1, nz: 0 })
  }
  // El rumbo de la mirada sale de senos y cosenos: entra redondeado, así el caso es el mismo en cualquier máquina.
  const steady = (r: Ray): void => { [r.dx, r.dy, r.dz] = [Math.fround(r.dx), Math.fround(r.dy), Math.fround(r.dz)] }
  for (const w of worlds) {
    const far = (reach[w.id] ?? 3) + 1
    for (let i = 0; i < (w.colliders.length > 5 ? 47 : 18); i++) {
      const from: [number, number, number] = [rand.between(-far, far), rand.between(0.1, 6), rand.between(-far, far)]
      if (i % 3 === 0) {
        setRayFromView(ray, ...from, rand.between(-4, 4), rand.between(-1.5, 0.6), rand.pick([2, 3, 16, 40, 100]))
        steady(ray)
      } else {
        // Hacia algo: a un collider, o a un punto cualquiera.
        const c = w.colliders.length > 0 && i % 3 === 1 ? rand.pick(w.colliders) : null
        setRayBetween(ray, ...from, c ? c.x + rand.between(-0.3, 0.3) : rand.between(-far, far), c ? c.y + rand.between(-0.2, 0.4) : rand.between(-2, 4), c ? c.z + rand.between(-0.3, 0.3) : rand.between(-far, far))
        if (i % 2 === 0) ray.max *= 1.7
      }
      cast(w, ray)
      if (i % 8 === 0) cast(w, ray, { ...createRayHit(), kind: 'box', id: 77, distance: rand.between(0.2, 5), x: 1, y: 2, z: 3, nx: 0, ny: 1, nz: 0 })
    }
  }
  // Rectos por los ejes, desde adentro, rozando la tapa y de largo 0.
  const straight: [number, number[]][] = [
    [15, [0, 3, -2, 0, -1, 0, 9]], [15, [0, 0.2, 0, 0, 0, -1, 9]], [15, [3, 0.25, 0, 1, 0, 0, 5]], [15, [-3, 0, 0, 0, 1, 0, 5]], [15, [0, 0.2, 5, 0, 0, -1, 4]],
    [16, [1.5, 20, 2.5, 0, -1, 0, 30]], [16, [1.5, 1, 6, 0, 0, -1, 30]], [16, [1.5, 5, 2.5, 0, 1, 0, 30]], [16, [-3, 0.1, -5, 0, 0, 1, 30]], [16, [-3, 5, 0, 0, -1, 0, 30]],
    [16, [-0.4, 0.2, 3, 1, 0, 0, 5]], [0, [0, 1, 0, 1, 0, 0, 40]], [0, [0, 1, 0, 0, -1, 0, 1]], [0, [0, 1, 0, 0, -1, 0, 0.99]], [0, [0, 0, 0, 1, 0, 0, 5]], [0, [0, -1, 0, 0, 1, 0, 5]],
    [0, [0, 5, 0, 0, 0, 0, 0]], [9, [0, 1, 0, 1, 0, 0, 10]], [9, [3, 1, 0, -0.6, -0.8, 0, 10]], [17, [0, 1, 0, 0, 0, -1, 10]], [4, [0, 0.2, 0, 1, 0, 0, 5]], [15, [0, 0.4, 0, 0, 0, -1, 9]],
  ]
  for (const [id, r] of straight) {
    const [ox, oy, oz, dx, dy, dz, max] = r as [number, number, number, number, number, number, number]
    cast(at(id), { ox, oy, oz, dx, dy, dz, max })
  }
  if (hits < 250) throw new Error(`pocos rayos aciertan: ${hits}`)

  const zones = new Set<number>()
  for (let i = 0; i < 320; i++) {
    const pose = { x: rand.between(-3, 3), y: rand.between(-1, 1), z: rand.between(-3, 3), crouching: rand.chance(0.4) }
    const height = playerHeight(pose)
    if (i % 10 === 0) setRayBetween(ray, pose.x + rand.between(-0.2, 0.2), 9, pose.z, pose.x + 0.05, -9, pose.z)
    else setRayBetween(ray, rand.between(-9, 9), rand.between(0, 3), rand.between(-9, 9), pose.x + rand.between(-0.33, 0.33), pose.y + rand.between(-0.05, 1.05) * height, pose.z + rand.between(-0.33, 0.33))
    ray.max *= rand.pick([1, 1.6, 0.98])
    resetHit(hit)
    hit.zone = HitZone.Torso
    if (i % 6 === 0) Object.assign(hit, { kind: 'box', id: 9, distance: rand.between(1, 12), x: 0, y: 0, z: 0, nx: 1, ny: 0, nz: 0 })
    const before = [f(pose.x), f(pose.y), f(pose.z), b(pose.crouching), n(i + 1), writeRay(ray), writeHit(hit)]
    const better = raycastPlayer(pose, i + 1, ray, hit)
    if (better) zones.add(hit.zone)
    cases.add('raycast_player', before, [b(better), writeHit(hit)])
  }
  if (zones.size !== 3) throw new Error('falta alguna zona del cuerpo')
  for (const kind of [0, 3] as const) {
    const h: RayHit = { kind: KINDS[kind]!, id: 5, zone: 1, distance: 3, x: 1, y: 1, z: 1, nx: 0, ny: 1, nz: 0 }
    const before = writeHit(h)
    resetHit(h)
    cases.add('reset_hit', [before], [writeHit(h)])
  }

  // --- Proyectiles ---
  const flights: ProjectileDef[] = [
    ...Object.values(WEAPONS).flatMap((w) => (w?.kind === 'ranged' ? [w.projectile] : [])), { gravity: 0, drag: 0, life: 1 }, { gravity: 20, drag: 0.5, life: 9 },
  ]
  for (let i = 0; i < 130; i++) {
    const w = at(rand.pick([0, 1, 11, 12, 13, 14, 15, 16, 18, 9]))
    const speed = rand.pick([55, 75, 330, 750, 8])
    const input = [rand.between(-6, 6), rand.between(1, 7), rand.between(-6, 6), rand.between(-0.7, 0.7) * speed, rand.between(-0.4, 0.2) * speed, rand.between(-0.7, 0.7) * speed] as const
    const p = createProjectile(...input)
    const def = rand.pick(flights)
    if (i < 12) cases.add('create_projectile', input.map(f), [writeProjectile(p)])
    const swept = { ...p }
    for (let k = 0; k < 4; k++) {
      const dt = rand.pick([1 / 30, 1 / 30, 1 / 60, 0.2])
      if (i < 70) {
        const before = [writeProjectile(p), writeFlight(def), f(dt)]
        stepProjectile(p, def, dt)
        cases.add('step_projectile', before, [writeProjectile(p)])
        projectileRay(p, ray)
        if (k === 0) cases.add('projectile_ray', [writeProjectile(p)], [writeRay(ray)])
      }
      resetHit(hit)
      const before = [writeProjectile(swept), writeFlight(def), f(dt), n(w.id)]
      const better = sweepProjectile(swept, def, dt, w.world, ray, hit)
      cases.add('sweep_projectile', before, [b(better), writeProjectile(swept), writeRay(ray), writeHit(hit, near)])
      if (better) break
    }
  }

  // --- Objetos naturales ---
  const scales = [1, 0.7, 1.28, 0, Math.fround(1.45)]
  for (const kind of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 255]) {
    for (const scale of scales) {
      const shape = propCollider(kind as Parameters<typeof propCollider>[0], scale)
      cases.add('prop_collider', [n(kind), f(scale)], [option(shape, (v) => `${f(v.radius)} ${f(v.height)}`)])
    }
  }
  const count = 11
  const floats = (min: number, max: number): Float32Array => Float32Array.from({ length: count }, () => rand.between(min, max))
  const props = {
    kind: Uint8Array.from({ length: count }, (_, i) => i), x: floats(-2000, 2000), y: floats(-3, 190), z: floats(-2000, 2000), yaw: floats(0, 6), scale: floats(0.5, 1.5), count,
  }
  const all = [n(count), ...Array.from(props.kind, n), ...[props.x, props.y, props.z, props.yaw, props.scale].flatMap((v) => Array.from(v, f))]
  for (let i = 0; i < count; i++) {
    const id = rand.int(0, 4294967295)
    cases.add('prop_collider_at', [...all, n(i), n(id)], [option(propColliderAt(props, i, id), (c) => writeCollider(c))])
  }
  return cases
}
