/** Con qué se pinta el desgaste de cada material (`wear.ts`). */
import { type Painter, blend, clamp, noise, rough, step } from './wear.ts'

const grey = ([r, g, b]: readonly [number, number, number]): number => r * 0.3 + g * 0.59 + b * 0.11
/** Nogal aceitado: el naranja del original baja, la veta se marca, y donde se agarra o roza queda la madera clara y seca. */
export const wood: Painter = ({ x, y, z, edge, open }, was) => {
  const grain = rough(x * 420, y * 420, z * 26), patch = rough(x * 30, y * 30, z * 14), light = grey(was.color)
  let color = blend(blend(was.color, [light, light, light], 0.38), [0.205, 0.118, 0.066], 0.45)
  const tone = 0.72 + grain * 0.42 + (patch - 0.5) * 0.55
  color = [color[0] * tone, color[1] * tone, color[2] * tone]
  // Las manos la oscurecen: garganta de la culata y guardamanos.
  const handled = Math.max(1 - Math.abs(z - 0.03) / 0.09, 1 - Math.abs(z + 0.26) / 0.10, 0) * step(0.35, 0.65, patch + 0.12)
  color = blend(color, [0.050, 0.030, 0.019], handled * 0.45)
  const worn = step(0.40, 0.95, edge * (0.45 + rough(x * 160, y * 160, z * 60) * 0.95))
  const dents = step(0.70, 0.78, rough(x * 95 + 11, y * 95, z * 40)) * 0.35
  color = blend(color, [0.36, 0.245, 0.150], clamp(worn * 0.75 + dents * 0.5))
  const dirt = step(0.75, 0.25, open)
  color = blend(color, [0.030, 0.022, 0.016], dirt * 0.6)
  return { color, rough: clamp(0.50 + (grain - 0.5) * 0.22 - handled * 0.12 + worn * 0.22 + dirt * 0.25), metal: 0 }
}
/** Pavonado casi negro, pulido en los cantos, con algo de óxido en lo que no se toca. */
export const steel = (polish: number): Painter => ({ x, y, z, edge, open }, was) => {
  const patch = rough(x * 60, y * 60, z * 60), fine = rough(x * 700, y * 700, z * 260), light = grey(was.color)
  const base = 0.105 + light * 0.44 + polish * 0.13
  let color: [number, number, number] = [base * (0.97 + patch * 0.06), base, base * (1.06 - patch * 0.08)]
  const scratch = step(0.66, 0.80, noise(x * 1500, y * 1500, z * 90)) * 0.18
  const worn = clamp(step(0.38, 1.05, edge * (0.20 + patch * 0.95 + fine * 0.42)) + scratch * (0.4 + polish))
  color = blend(color, [0.50, 0.485, 0.46], worn * 0.80)
  const rust = step(0.60, 0.80, rough(x * 38 + 5, y * 38, z * 38 + 9)) * (1 - worn) * (1 - polish) * (0.35 + step(0.8, 0.3, open) * 0.65)
  color = blend(color, [0.155, 0.075, 0.036], rust * 0.75)
  return { color, rough: clamp(0.56 + (fine - 0.5) * 0.18 + (patch - 0.5) * 0.18 - worn * 0.18 - polish * 0.10 + rust * 0.30), metal: clamp(1 - rust * 0.8) }
}

/** La pistola: pavonado con el filo de la corredera comido por la funda, y cachas de goma opacas. Las balas quedan como están. */
export const sidearm: Painter = (at, was) => {
  const { x, y, z, edge, open } = at, [r, g, b] = was.color
  if (r - b > 0.12) return was
  const patch = rough(x * 90, y * 90, z * 90), fine = rough(x * 800, y * 800, z * 320), light = grey([r, g, b])
  // El autor marcó todo como no metálico: las cachas se reconocen por lo ásperas.
  if (was.rough > 0.56) {
    const shine = step(0.5, 0.95, edge * (0.5 + patch * 0.8)) * 0.5
    return { color: blend([0.030 + light * 0.7, 0.029 + light * 0.7, 0.028 + light * 0.7], [0.12, 0.115, 0.108], shine), rough: clamp(0.62 + (patch - 0.5) * 0.2 - shine * 0.2), metal: 0 }
  }
  const base = 0.115 + light * 0.95 + (patch - 0.5) * 0.03
  const holster = step(0.05, 0.13, -z) * 0.22
  const scratch = step(0.70, 0.84, noise(x * 1700, y * 1700, z * 110)) * (0.10 + holster * 0.5)
  const worn = clamp(step(0.40, 0.95, edge * (0.34 + holster + patch * 0.55 + fine * 0.4)) + scratch)
  const grime = step(0.7, 0.25, open)
  return {
    color: blend(blend([base * 1.02, base, base * 1.03], [0.50, 0.485, 0.46], worn * 0.8), [0.030, 0.024, 0.019], grime * 0.5),
    rough: clamp(0.50 + (fine - 0.5) * 0.18 + (patch - 0.5) * 0.12 - worn * 0.12 + grime * 0.25), metal: 1,
  }
}
