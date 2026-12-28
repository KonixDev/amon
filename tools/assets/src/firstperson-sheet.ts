/**
 * Láminas de la primera persona: `bun src/firstperson-sheet.ts <carpeta> [arma...]`. Cinco momentos de cada clip desde el ojo y,
 * arriba, el agarre visto de los cuatro costados y la mira. `BRAZOS=arms_bare` cambia los brazos.
 */
import { join, resolve } from 'node:path'
import { type Cell, drawCells } from './firstperson/draw.ts'
import type { Shot } from './firstperson/page.ts'
import { FIRST_PERSON, type FirstPerson } from './firstperson/weapons.ts'
import { gltfIO } from './glb.ts'
import { ASSETS_DIR, ensureDir } from './paths.ts'

const MOMENTS = 5
const [folder = 'laminas', ...asked] = process.argv.slice(2)
const out = ensureDir(resolve(folder))
const arms = `models/firstperson/${process.env.BRAZOS ?? 'arms'}.glb`
const names = Object.keys(FIRST_PERSON) as FirstPerson[]

for (const name of asked.length > 0 ? names.filter((one) => asked.includes(one)) : names) {
  const model = `models/firstperson/${name}.glb`
  const base = { model, arms, width: 384, height: 216, fov: 54 } satisfies Partial<Shot>
  const clips = (await (await gltfIO()).read(join(ASSETS_DIR, model))).getRoot().listAnimations()
  const sides = [['izquierda', [-0.45, 0.05, 0]], ['derecha', [0.45, 0.05, 0]], ['abajo', [-0.2, -0.32, -0.25]], ['arriba', [-0.07, 0.36, 0.27]]] as const
  const cells: Cell[] = sides.map(([label, from]) => ({ label: `${name} · ${label}`, shot: { ...base, clip: 'idle', time: 0, fov: 45, focus: 'trigger', from } }))
  cells.push({ label: `${name} · por la mira`, shot: { ...base, clip: 'idle', time: 0, fov: 20, ...('markers' in FIRST_PERSON[name] ? { aim: 0.3 } : {}) } })
  for (const clip of clips) {
    const { seconds } = clip.getExtras() as { seconds: number }
    for (let i = 0; i < MOMENTS; i++) {
      const time = seconds * i / (MOMENTS - 1)
      cells.push({ label: `${clip.getName()} · ${time.toFixed(2)} s`, shot: { ...base, clip: clip.getName(), time } })
    }
  }
  await drawCells(cells, MOMENTS, join(out, `${name}.jpg`))
  console.log(join(out, `${name}.jpg`))
}
