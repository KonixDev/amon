/**
 * Los agarres de lo que no es un arma de fuego, resueltos sobre los modelos, para `blood/entities/hold_data.blood`.
 * Se rehace al cambiar `firstperson/holds.ts`, los brazos o el modelo de un objeto: `bun tools/assets/src/build.ts holds`.
 */
import { join } from 'node:path'
import { Quaternion, Vector3 } from 'three'
import type { Hand } from './firstperson/grip.ts'
import { HOLDS, SAME, SHAPES, shaped } from './firstperson/holds.ts'
import { ARM_BONES, type Pose, pose } from './firstperson/rig.ts'
import { type Held, Solver } from './firstperson/solve.ts'
import { REPO_DIR } from './paths.ts'

export const HOLD_DATA = join(REPO_DIR, 'blood/entities/hold_data.blood')
const FINGERS = ARM_BONES.map(([bone]) => bone).filter((bone) => /^R_(?!arm|elbow|wrist)/.test(bone))
/** Décimas de milímetro y diezmilésimas: con eso no se nota y el archivo es chico. */
const whole = (n: number): string => { const out = Math.round(n * 10000); return String(out === 0 ? 0 : out) }
const spot = ({ x, y, z }: Vector3): string => [x, y, z].map(whole).join(', ')
/** Con `w` positivo alcanza con los otros tres. */
const turn = ({ x, y, z, w }: Quaternion): string => [x, y, z].map((n) => whole(w < 0 ? -n : n)).join(', ')
const fingers = (bones: Hand['bones']): string => FINGERS.map((bone) => { const one = bones.get(bone); if (!one) throw new Error(`Falta ${bone}`); return turn(one) }).join(', ')
const seat = ({ position, rotation }: Pose): string => `${spot(position)}, ${turn(rotation)}`

const stable = (_key: string, value: unknown): unknown => {
  if (typeof value !== 'number') return value
  const out = Math.round(value * 10000)
  return out === 0 ? 0 : out
}

/** De qué planilla y de qué cuenta salió: si cambian sin rehacerla, una prueba lo dice. Los modelos no entran: eso se mide. */
export async function mark(): Promise<string> {
  const code = await Promise.all(['grasp', 'solve'].map((name) => Bun.file(join(import.meta.dir, `firstperson/${name}.ts`)).text()))
  return new Bun.CryptoHasher('sha256').update(JSON.stringify([HOLDS, SAME, SHAPES], stable)).update(code.join('')).digest('hex').slice(0, 16)
}
/** Lee un renglón de lo escrito: la palma como derecha y sus dedos. */
export function readRow(line: string): { which: number; palm: Pose; bones: Map<string, Quaternion> } {
  const [, palm = [], bones = []] = [...line.matchAll(/\[([^\]]*)\]/g)].map(([, list = '']) => list.split(',').map((n) => Number(n) / 10000))
  const turn = (n: readonly number[]): Quaternion => { const [x = 0, y = 0, z = 0] = n; return new Quaternion(x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))) }
  return { which: Number(/, (\d), \[/.exec(line)?.[1]), palm: pose(new Vector3(...palm.slice(0, 3)), turn(palm.slice(3))), bones: new Map(FINGERS.map((bone, i) => [bone, turn(bones.slice(i * 3, i * 3 + 3))])) }
}

/** Los renglones de un objeto ya resuelto. */
export const rowLines = (name: string, held: Held): string[] => held.hands.map((hand, i) => {
    const palm = held.palms[i]
    if (!palm) throw new Error(`${name} sin palma`)
    return `    (amon.protocol.ItemId.${name}, ${i}, [${seat(held.place)}, ${whole(held.size)}], [${seat(palm)}], [${fingers(hand.bones)}])`
  })
export function holdData(solver: Solver, lines: readonly string[], from: string): string {
  const shapes = Object.entries(SHAPES).map(([name, shape]) => `    // ${name}\n    [${fingers(shaped(solver.rest, shape))}]`)
  return `/// Lo escribe \`bun tools/assets/src/build.ts holds\` desde \`tools/assets/src/firstperson/holds.ts\`: no se edita a mano.
/// Cómo agarra cada cosa la mano derecha de \`arms.glb\` (la izquierda es la misma, en el espejo). Todo por 10.000.
/// Huella: ${from}
namespace amon.entities

/// Los ejes de la mano vistos desde el hueso de la muñeca: el medio de la palma en el origen, los dedos hacia −Z, el índice arriba
/// y la palma hacia −X.
const PALM_IN_WRIST: [i32; 6] = [${seat(solver.inWrist)}]

/// Objeto; 0 = la mano que lo lleva, 1 = la otra o su segunda forma; el objeto respecto de la empuñadura (lugar, giro y tamaño); la
/// palma respecto de la empuñadura, y los 16 huesos de los dedos, cada uno respecto del suyo.
const HOLD_ROWS: [(u8, u8, [i32; 7], [i32; 6], [i32; 48]); ${lines.length}] = [
${lines.join('\n')}
]

/// Las formas de la mano libre, en el orden de \`FLAT\`, \`FIST\`… de \`hands.blood\`.
const SHAPE_ROWS: [[i32; 48]; ${shapes.length}] = [
${shapes.join('\n')}
]
`
}
/** Los nombres de una parte de la planilla. */
const share = (part: number, parts: number): string[] => Object.keys(HOLDS).filter((_, i) => i % parts === part)
async function solveShare(part: number, parts: number): Promise<Record<string, string[]>> {
  const solver = await Solver.make(), out: Record<string, string[]> = {}
  for (const name of share(part, parts)) { const spec = HOLDS[name]; if (spec) out[name] = rowLines(name, await solver.solve(spec)) }
  return out
}
/** Es pura cuenta y tarda: se reparte en unos procesos. */
const PARTS = 4
export async function buildHolds(): Promise<void> {
  const shares = await Promise.all(Array.from({ length: PARTS }, async (_, part) => {
    const child = Bun.spawn(['bun', import.meta.path, String(part), String(PARTS)], { stdout: 'pipe', stderr: 'inherit' }), text = await new Response(child.stdout).text()
    if (await child.exited !== 0) throw new Error('No se pudieron resolver los agarres')
    return JSON.parse(text) as Record<string, string[]>
  }))
  const rows: Record<string, string[]> = Object.assign({}, ...shares)
  const lines = [...Object.keys(HOLDS).map((name) => [name, name] as const), ...Object.entries(SAME)].flatMap(([name, like]) => (rows[like] ?? []).map((line) => line.replace(`ItemId.${like},`, `ItemId.${name},`)))
  await Bun.write(HOLD_DATA, holdData(await Solver.make(), lines, await mark()))
}

if (import.meta.main) {
  const [part = 0, parts = 1] = process.argv.slice(2).map(Number)
  console.log(JSON.stringify(await solveShare(part, parts)))
}
