/** Dispersión simple de la luz en la atmósfera. En CPU: da la tabla del cielo y también la luz ambiente. */
export type Vec3 = [number, number, number]

const EARTH = 6_360_000
const TOP = 6_420_000
const RAYLEIGH: Vec3 = [5.8e-6, 13.5e-6, 33.1e-6]
const OZONE: Vec3 = [0.65e-6, 1.88e-6, 0.085e-6]
const MIE = 1.1e-5
const HR = 8000
const HM = 1200
const G = 0.72
const STEPS = 14
const LIGHT_STEPS = 6
const SUN = 21

const exit = (y: number, r2: number, dy: number): number => {
  const b = y * dy
  return -b + Math.sqrt(Math.max(b * b - r2 + TOP * TOP, 0))
}

/** Luz que llega desde `dir` (unitario, `y` arriba) con el astro en `sun`. */
export function skyRadiance(dir: Vec3, sun: Vec3, out: Vec3): Vec3 {
  const dy = Math.max(dir[1], 0.0)
  const y0 = EARTH + 60
  const length = exit(y0, y0 * y0, dy)
  const mu = dir[0] * sun[0] + dir[1] * sun[1] + dir[2] * sun[2]
  const phaseR = 0.0596831 * (1 + mu * mu)
  const phaseM = (0.1193662 * (1 - G * G) * (1 + mu * mu)) / ((2 + G * G) * Math.pow(1 + G * G - 2 * G * mu, 1.5))
  let odR = 0
  let odM = 0
  out[0] = out[1] = out[2] = 0
  // Pasos más cortos cerca del ojo, donde el aire es denso.
  let previous = 0
  for (let i = 0; i < STEPS; i++) {
    const f = (i + 1) / STEPS
    const t1 = length * f * f
    const step = t1 - previous
    const t = previous + step * 0.5
    previous = t1
    const px = dir[0] * t
    const py = y0 + dy * t
    const pz = dir[2] * t
    const r = Math.sqrt(px * px + py * py + pz * pz)
    const h = r - EARTH
    const dR = Math.exp(-h / HR) * step
    const dM = Math.exp(-h / HM) * step
    odR += dR
    odM += dM
    const muS = (px * sun[0] + py * sun[1] + pz * sun[2]) / r
    // Sombra de la Tierra, con borde suave.
    const horizon = -Math.sqrt(Math.max(1 - (EARTH / r) * (EARTH / r), 0))
    const lit = Math.min(Math.max((muS - horizon + 0.035) / 0.05, 0), 1)
    if (lit <= 0) continue
    const b = r * muS
    const lightLength = -b + Math.sqrt(Math.max(b * b - r * r + TOP * TOP, 0))
    let lR = 0
    let lM = 0
    for (let j = 0; j < LIGHT_STEPS; j++) {
      const tl = (lightLength * (j + 0.5)) / LIGHT_STEPS
      const hl = Math.max(Math.sqrt(r * r + tl * tl + 2 * r * tl * muS) - EARTH, 0)
      lR += Math.exp(-hl / HR)
      lM += Math.exp(-hl / HM)
    }
    lR *= lightLength / LIGHT_STEPS
    lM *= lightLength / LIGHT_STEPS
    for (let c = 0; c < 3; c++) {
      const tau = RAYLEIGH[c]! * (odR + lR) + MIE * 1.1 * (odM + lM) + OZONE[c]! * (odR + lR) * 0.9
      out[c]! += Math.exp(-tau) * lit * (dR * RAYLEIGH[c]! * phaseR + dM * MIE * phaseM)
    }
  }
  for (let c = 0; c < 3; c++) out[c]! *= SUN
  return out
}

/** Color de la luz directa después de cruzar el aire. */
export function sunTransmittance(sunY: number, out: Vec3): Vec3 {
  const y0 = EARTH + 60
  const mu = Math.max(sunY, 0.004)
  const length = exit(y0, y0 * y0, mu)
  let odR = 0
  let odM = 0
  for (let i = 0; i < 24; i++) {
    const f0 = i / 24
    const f1 = (i + 1) / 24
    const t0 = length * f0 * f0
    const t1 = length * f1 * f1
    const t = (t0 + t1) / 2
    const h = Math.sqrt(y0 * y0 + t * t + 2 * y0 * t * mu) - EARTH
    odR += Math.exp(-h / HR) * (t1 - t0)
    odM += Math.exp(-h / HM) * (t1 - t0)
  }
  for (let c = 0; c < 3; c++) out[c] = Math.exp(-(RAYLEIGH[c]! + OZONE[c]! * 0.9) * odR - MIE * 1.1 * odM)
  return out
}
