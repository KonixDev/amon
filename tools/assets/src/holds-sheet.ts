/**
 * Lámina de los agarres de `firstperson/holds.ts`, resueltos en el momento: `bun src/holds-sheet.ts <lámina.jpg> [OBJETO,…]`. Dos por
 * objeto: la mano como la pone la planilla, de frente y de costado. `BRAZOS=arms_bare` cambia los brazos.
 */
import { join } from 'node:path'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { HOLDS } from './firstperson/holds.ts'
import { type Hand, placeHand } from './firstperson/grip.ts'
import { ARM_BONES, type Pose, matrixOf, need, pose } from './firstperson/rig.ts'
import { type Body, type Tile, draw, picture, sheet } from './firstperson/soft.ts'
import { Solver, armsRest, surfaceOf } from './firstperson/solve.ts'
import { gltfIO } from './glb.ts'
import { ASSETS_DIR } from './paths.ts'

const [out = 'agarres.jpg', asked = ''] = process.argv.slice(2), look = process.env.BRAZOS ?? 'arms'
const solver = await Solver.make(), { mesh, rest } = await armsRest(look), names = asked.split(',').filter(Boolean)
const image = (await (await gltfIO()).read(join(ASSETS_DIR, `models/firstperson/${look}.glb`))).getRoot().listMaterials()[0]?.getBaseColorTexture()?.getImage()
const skin = image ? await picture(image) : [90, 95, 80] as const

/** La mano y su antebrazo, derecho. */
function handBody(hand: Hand): Body {
  const world = new Map<string, Pose>(), wrist = need(solver.grasper.locals, 'R_wrist')
  placeHand(hand, 'R', solver.grasper.locals, world)
  const turn = hand.wrist.rotation.clone().multiply(wrist.rotation.clone().invert())
  world.set('R_elbow', pose(hand.wrist.position.clone().sub(wrist.position.clone().applyQuaternion(turn)), turn))
  const moves = ARM_BONES.map(([bone]) => { const one = world.get(bone); return one ? matrixOf(one).multiply(matrixOf(need(rest, bone)).invert()) : null })
  const p = new Vector3(), n = new Vector3(), v = new Vector3()
  return { geometry: mesh, color: skin, move: (vertex, position, normal) => {
    p.set(0, 0, 0); n.set(0, 0, 0)
    for (let k = 0; k < 4; k++) {
      const weight = mesh.weights[vertex * 4 + k] ?? 0, move = moves[mesh.joints[vertex * 4 + k] ?? 0]
      if (weight <= 0) continue
      // Lo que no es de esta mano, fuera de la vista.
      if (!move) { position.set(0, 0, 99); return }
      p.addScaledVector(v.copy(position).applyMatrix4(move), weight); n.addScaledVector(v.copy(normal).transformDirection(move), weight)
    }
    position.copy(p); normal.copy(n)
  } }
}
/** El objeto, con las normales de sus caras: alcanza para mirar cómo apoya la mano. */
function flat(position: readonly number[], index: readonly number[], fit: Matrix4): Body {
  const points = index.map((i) => new Vector3().fromArray(position as number[], i * 3).applyMatrix4(fit))
  const normal = points.flatMap((_, i) => { const at = i - i % 3, [a, b, c] = [points[at], points[at + 1], points[at + 2]]; return a && b && c ? b.clone().sub(a).cross(c.clone().sub(a)).normalize().toArray() : [0, 1, 0] })
  return { geometry: { position: points.flatMap((p) => p.toArray()), normal, uv: [], index: points.map((_, i) => i) }, color: [176, 150, 112], move: () => {} }
}

const tiles: Tile[] = [], width = 320, height = 240
for (const [name, spec] of Object.entries(HOLDS)) {
  if (names.length > 0 && !names.includes(name)) continue
  const held = await solver.solve(spec), geometry = spec.model ? await surfaceOf(spec.model) : held.geometry
  held.hands.forEach((hand, i) => {
    const mirrored = (i === 0 ? spec : spec.second)?.left === true, fit = mirrored ? new Matrix4().makeScale(-1, 1, 1).multiply(held.fit) : held.fit
    const bodies = [...geometry.map(({ position, index }) => flat(position, index, fit)), handBody(hand)], target = hand.wrist.position.clone().add(new Vector3(0, 0, -0.08).applyQuaternion(new Quaternion()))
    for (const [side, from] of [['de atrás', [-0.05, 0.14, 0.34]], ['de la izquierda', [-0.33, 0.1, 0.05]]] as const) {
      tiles.push({ label: `${name}${i > 0 ? ' (2)' : ''}${mirrored ? ', en el espejo' : ''} · ${side}`, rgb: draw(bodies, { eye: target.clone().add(new Vector3(...from)), target, fov: 45, width, height }) })
    }
  })
}
await sheet(tiles, width, height, 6, out)
console.log(out)
