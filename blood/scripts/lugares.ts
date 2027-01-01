/** Dónde se para la cámara para mirar o medir el mundo de Blood: lo comparten `vistas.ts` y `gpu.ts`. */
import { WORLD_SIZES } from '../../shared/src/config.ts'
import type { WorldSize } from '../../shared/src/config.ts'
import { BIOMES, PropKind, biomeAt, forestAt, generateSector, heightAt, reservedSitesOf, sitesOf, waterLevelAt } from '../mundo/index.ts'
import type { Biome, World } from '../mundo/index.ts'

export interface Place { name: string; x: number; y: number; z: number; yaw: number; pitch: number }

/** Parado en un camino, con bosque a los costados y el camino adelante. */
export function road(world: World): Place {
  const h = (x: number, z: number): number => heightAt(world, x, z)
  const r = world.globals.roads
  let best = { score: -Infinity, x: 0, z: 0, yaw: 0 }
  for (let i = 0; i + 7 < r.length; i += 8) {
    const [x, z, y, , x1, z1, y1] = [r[i]!, r[i + 1]!, r[i + 2]!, 0, r[i + 4]!, r[i + 5]!, r[i + 6]!]
    const length = Math.hypot(x1 - x, z1 - z)
    if (length < 1 || y < 4) continue
    const [dx, dz] = [(x1 - x) / length, (z1 - z) / length]
    let trees = 0
    for (const [ahead, side] of [[15, 14], [15, -14], [35, 16], [35, -16], [60, 20], [60, -20]] as const) {
      const [px, pz] = [x + dx * ahead - dz * side, z + dz * ahead + dx * side]
      trees += Math.min(forestAt(world, px, pz, h(px, pz)), 0.7)
    }
    const score = trees - Math.abs(y1 - y) / length * 6
    if (score > best.score) best = { score, x, z, yaw: Math.atan2(-dx, -dz) }
  }
  return { name: 'camino', x: best.x, y: h(best.x, best.z) + 1.65, z: best.z, yaw: best.yaw, pitch: -0.08 }
}

const EYES = 1.65
/** Hasta dónde se mira para elegir el rumbo. */
const FAR = 600

/** Qué tan buena es la vista hacia un rumbo; `null` si lo de adelante tapa. `skyline` = pendiente hasta el horizonte. */
function outlook(world: World, biome: number, x: number, eye: number, z: number, yaw: number): { score: number; skyline: number } | null {
  const [dx, dz] = [-Math.sin(yaw), -Math.cos(yaw)]
  let skyline = -Infinity
  let [seen, own, sea, trees, count] = [0, 0, 0, 0, 0]
  for (let d = 4; d <= FAR; d *= 1.18) {
    const [px, pz] = [x + dx * d, z + dz * d]
    const h = heightAt(world, px, pz)
    const rise = (Math.max(h, 0) - eye) / d
    if (d < 45 && rise > 0) return null
    if (rise > skyline) {
      skyline = rise
      if (d > 45) seen++
    }
    count++
    if (h < 0) sea++
    if (d < 100) trees += forestAt(world, px, pz, h)
    own += biomeAt(world, px, pz)[biome]!
  }
  // Lomas o montañas adelante, pero no una pared: más de unos 14 grados ya no suma. Un bosque cerrado cerca tapa todo.
  return { score: seen / count + Math.min(Math.max(skyline, 0), 0.25) * 5 + own / count * 1.5 - (sea + trees) / count * 2, skyline }
}

/** Nada pegado a la cámara, y ningún tronco ni roca cerca en el medio del cuadro. */
function clear(world: World, x: number, z: number, yaw: number): boolean {
  const { size } = world.params
  const cell = (v: number): number => Math.min(Math.max(Math.floor((v + size / 2) / 64), 0), size / 64 - 1)
  for (let sz = cell(z - 12); sz <= cell(z + 12); sz++) for (let sx = cell(x - 12); sx <= cell(x + 12); sx++) {
    const { props } = generateSector(world, sx, sz)
    for (let i = 0; i < props.count; i++) {
      if (props.kind[i] === PropKind.Bush) continue
      const [px, pz] = [props.x[i]! - x, props.z[i]! - z]
      const distance = Math.hypot(px, pz)
      const ahead = (-Math.sin(yaw) * px - Math.cos(yaw) * pz) / distance
      if (distance < 4 || distance < 12 && ahead > 0.8) return false
    }
  }
  return true
}

/**
 * Tres vistas de un bioma a la altura de los ojos: en lugares llanos y secos, bien adentro (peso > 0,95), lejos de los sitios
 * y mirando hacia donde hay más paisaje. La primera, la mejor, se llama como el bioma.
 */
export function biomeViews(world: World, name: Biome): Place[] {
  const biome = BIOMES.indexOf(name)
  const sites = [...sitesOf(world), ...reservedSitesOf(world)]
  const inside = (x: number, z: number): boolean => biomeAt(world, x, z)[biome]! > 0.95
  const half = world.params.size / 2 - 200
  const found: { score: number; place: Place }[] = []
  for (let z = -half; z <= half; z += 40) for (let x = -half; x <= half; x += 40) {
    if (!inside(x, z) || ![[60, 0], [-60, 0], [0, 60], [0, -60]].every(([dx, dz]) => inside(x + dx!, z + dz!))) continue
    const y = heightAt(world, x, z)
    if (y < 2 || waterLevelAt(world, x, z) !== null) continue
    if (Math.hypot(heightAt(world, x + 6, z) - heightAt(world, x - 6, z), heightAt(world, x, z + 6) - heightAt(world, x, z - 6)) / 12 > 0.12) continue
    if (sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.radius * 1.8 + 80)) continue
    for (let k = 0; k < 16; k++) {
      const yaw = k / 16 * Math.PI * 2
      const view = outlook(world, biome, x, y + EYES, z, yaw)
      if (view) found.push({ score: view.score, place: { name, x, y: y + EYES, z, yaw, pitch: Math.min(Math.max(view.skyline / 2 - 0.04, -0.08), 0.1) } })
    }
  }
  found.sort((a, b) => b.score - a.score)
  const picked: Place[] = []
  // Primero, tres lejos entre sí; si el bioma es chico, más juntas.
  for (const apart of [400, 150, 40]) for (const { place } of found) {
    if (picked.length === 3) return picked
    if (picked.some((p) => Math.hypot(p.x - place.x, p.z - place.z) < apart) || !clear(world, place.x, place.z, place.yaw)) continue
    picked.push(picked.length === 0 ? place : { ...place, name: `${name}-${picked.length + 1}` })
  }
  if (picked.length === 0) throw new Error(`El mundo ${world.params.seed} de ${world.params.size} m no tiene un lugar llano bien adentro de ${name}`)
  return picked
}

/** Parado en `count` puntos de tierra al azar, mirando a cualquier lado: lo que se encuentra de verdad quien camina, sin elegir. */
export function randomViews(world: World, count: number): Place[] {
  let state = world.params.seed + 1
  const random = (): number => { state = Math.imul(state, 1_664_525) + 1_013_904_223 | 0; return (state >>> 8) / 2 ** 24 }
  const places: Place[] = []
  while (places.length < count) {
    const [x, z, yaw] = [(random() - 0.5) * world.params.size, (random() - 0.5) * world.params.size, random() * Math.PI * 2]
    const y = heightAt(world, x, z)
    if (y < 3 || waterLevelAt(world, x, z) !== null || !clear(world, x, z, yaw)) continue
    places.push({ name: `azar-${places.length + 1}`, x, y: y + EYES, z, yaw, pitch: -0.02 })
  }
  return places
}

/** Parado cerca de `count` cosas de ese tipo, repartidas por el mundo o dentro de un bioma. `away` = metros. */
export function thingViews(world: World, kind: number, count: number, away: number, biome?: Biome): Place[] {
  const side = world.params.size / 64
  const places: Place[] = []
  for (let i = 0; i < side * side && places.length < count; i++) {
    const at = i * 1597 % (side * side)
    const { props } = generateSector(world, at % side, Math.floor(at / side))
    const j = props.kind.findIndex((one, i) => one === kind && (!biome || biomeAt(world, props.x[i]!, props.z[i]!)[BIOMES.indexOf(biome)]! > 0.8))
    if (j < 0) continue
    for (let k = 0; k < 8; k++) {
      const yaw = k / 8 * Math.PI * 2
      const [x, z] = [props.x[j]! + Math.sin(yaw) * away, props.z[j]! + Math.cos(yaw) * away]
      const y = heightAt(world, x, z)
      if (y < 0.5 || Math.abs(y - props.y[j]!) > away * 0.25 || !clear(world, x + Math.sin(yaw) * 9, z + Math.cos(yaw) * 9, yaw + Math.PI)) continue
      places.push({ name: `cosa-${kind}${biome ? `-${biome}` : ''}-${places.length + 1}`, x, y: y + EYES, z, yaw, pitch: away < 6 ? -0.2 : -0.03 })
      break
    }
  }
  return places
}

export const isBiome = (name: string): name is Biome => (BIOMES as readonly string[]).includes(name)

export function sizeOf(text: string): WorldSize {
  const size = WORLD_SIZES.find((s) => s === Number(text))
  if (size === undefined) throw new Error(`mapa desconocido: ${text}. Hay: ${WORLD_SIZES.join(', ')}`)
  return size
}
