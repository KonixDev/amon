/** Los agarres de lo que no es un arma de fuego: la planilla del juego está al día y las manos apoyan de verdad en cada modelo. */
import { describe, expect, test } from 'bun:test'
import { Quaternion, Vector3 } from 'three'
import { wristAt } from '../src/firstperson/grasp.ts'
import { HOLDS, SAME } from '../src/firstperson/holds.ts'
import { pose } from '../src/firstperson/rig.ts'
import { Solver } from '../src/firstperson/solve.ts'
import { HOLD_DATA, holdData, mark, readRow, rowLines } from '../src/holds.ts'

const solver = await Solver.make(), written = await Bun.file(HOLD_DATA).text()
const rowsOf = (text: string, name: string): string[] => text.split('\n').filter((line) => line.includes(`ItemId.${name},`))
const TOUCHING = 0.004, THROUGH = -0.012

/** Lo que no cierra la mano entera sobre algo macizo, y cuántas partes de la mano tienen que tocarlo. */
const LOOSE: Readonly<Record<string, number>> = {
  // De dos o tres dedos.
  GREEN_CARD: 1, SYRINGE: 2, BUILDING_PLAN: 1, RAW_MEAT: 2, ROAST_MEAT: 2,
  // El alambre de donde cuelga pasa por el hueco del puño.
  LANTERN: 0,
}

/** Metros de cada dedo y de la palma al objeto, con lo que quedó escrito. */
async function gaps(name: string): Promise<{ part: string; gap: number }[]> {
  const spec = HOLDS[name], line = rowsOf(written, name)[0]
  if (!spec || !line) throw new Error(name)
  const { fit, geometry } = await solver.seat(spec), { palm, bones } = readRow(line), mirror = spec.left === true
  const right = mirror ? pose(new Vector3(-palm.position.x, palm.position.y, palm.position.z), new Quaternion(palm.rotation.x, -palm.rotation.y, -palm.rotation.z, palm.rotation.w)) : palm
  const on = solver.touchable(spec, geometry, fit), hand = { bones, wrist: wristAt(right, solver.inWrist) }
  return [...['thumb', 'point', 'middle', 'ring', 'pink'].map((finger) => ({ part: finger, gap: solver.grasper.gap(hand, on, [`R_${finger}2`, `R_${finger}3`]) })), { part: 'palm', gap: solver.grasper.gap(hand, on, ['R_wrist', 'R_palm']) }]
}

describe('agarres', () => {
  test('la planilla del juego es la que sale de acá: si no, `bun tools/assets/src/build.ts holds`', async () => {
    expect(written).toContain(`/// Huella: ${await mark()}\n`)
    const names = ['HAMMER', 'BOW', 'SYRINGE'], fresh = holdData(solver, (await Promise.all(names.map(async (name) => { const spec = HOLDS[name]; return spec ? rowLines(name, await solver.solve(spec)) : [] }))).flat(), '')
    for (const name of names) expect(rowsOf(written, name)).toEqual(rowsOf(fresh, name))
    // La palma y las formas de la mano libre.
    const rest = (text: string): string[] => text.split('\n').filter((line) => line.startsWith('const PALM') || /^ {4}\[/.test(line))
    expect(rest(written)).toEqual(rest(fresh))
    for (const name of [...Object.keys(HOLDS), ...Object.keys(SAME)]) expect(rowsOf(written, name).length).toBeGreaterThan(0)
  })

  test('cada objeto se toca de verdad: nada flota al lado de la mano', async () => {
    for (const name of Object.keys(HOLDS)) {
      const touching = (await gaps(name)).filter(({ gap }) => gap < TOUCHING).map(({ part }) => part)
      expect({ name, touching, enough: touching.length >= (LOOSE[name] ?? 3) }).toEqual({ name, touching, enough: true })
    }
  })

  test('en el mango los cinco dedos tocan y ninguno atraviesa', async () => {
    for (const name of ['STONE_HATCHET', 'METAL_HATCHET', 'STONE_PICKAXE', 'METAL_PICKAXE', 'HAMMER', 'MACHETE', 'TORCH', 'BOW', 'SPEAR']) {
      for (const { part, gap } of await gaps(name)) expect({ name, part, flota: gap > TOUCHING, atraviesa: gap < THROUGH }).toEqual({ name, part, flota: false, atraviesa: false })
    }
  })
})
