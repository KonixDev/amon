/** Elige dónde se juega la prueba: un pino con un claro plano al lado, un arbusto cerca y el mar más próximo a un punto. */
import { SECTOR_SIZE } from '@amon/shared/config'
import { PROP_SHAPES } from '@amon/shared/sim'
import { PropKind, findSpawn, generateSector, heightAt, sitesOf, waterLevelAt } from '../../mundo.ts'
import type { World } from '../../mundo.ts'

/** Parado en `x`, `z` con el pino en `tx`, `tz` a la espalda; el claro queda hacia `away`. */
export interface Place { x: number; z: number; tx: number; tz: number; yaw: number; away: { x: number; z: number } }

const TREES: readonly number[] = [PropKind.PineA, PropKind.PineB, PropKind.PineC]

function* sectorsNear(world: World, x: number, z: number, reach: number) {
  const { size } = world.params
  const last = size / SECTOR_SIZE - 1
  const cx = Math.floor((x + size / 2) / SECTOR_SIZE)
  const cz = Math.floor((z + size / 2) / SECTOR_SIZE)
  for (let sz = Math.max(cz - reach, 1); sz <= Math.min(cz + reach, last - 1); sz++) {
    for (let sx = Math.max(cx - reach, 1); sx <= Math.min(cx + reach, last - 1); sx++) yield generateSector(world, sx, sz).props
  }
}

export function findPlace(world: World): Place {
  const h = (x: number, z: number): number => heightAt(world, x, z)
  const spawn = findSpawn(world, 0)
  const sites = sitesOf(world)
  let best: Place | null = null
  let bestScore = Infinity
  for (const props of sectorsNear(world, spawn.x, spawn.z, 8)) {
    for (let i = 0; i < props.count; i++) {
      if (!TREES.includes(props.kind[i]!)) continue
      const tx = props.x[i]!
      const tz = props.z[i]!
      for (let k = 0; k < 8; k++) {
        const yaw = k * Math.PI / 4
        const away = { x: Math.sin(yaw), z: Math.cos(yaw) }
        const x = tx + away.x * 1.6
        const z = tz + away.z * 1.6
        let low = Infinity
        let high = -Infinity
        for (let d = 0; d <= 12; d += 3) {
          for (const w of [-4, 0, 4]) {
            const y = h(x + away.x * d + away.z * w, z + away.z * d - away.x * w)
            low = Math.min(low, y)
            high = Math.max(high, y)
          }
        }
        // El piso de un sitio es el más llano de todos, y está lleno de cosas; y en los que tienen tarjetas no se construye hasta 10 m del borde.
        if (sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.radius + 30)) continue
        if (low < 3 || waterLevelAt(world, x, z) !== null) continue
        let near = 0
        for (let j = 0; j < props.count; j++) {
          // Lo que solo existe en el mundo de Blood (peñascos, autos, postes) no está en la tabla y mide hasta 4 m.
          const later = props.kind[j]! > PropKind.Bush
          if (j === i || (!later && !PROP_SHAPES[props.kind[j] as PropKind])) continue
          const dx = props.x[j]! - x
          const dz = props.z[j]! - z
          const along = dx * away.x + dz * away.z
          const wide = later ? 3 : 0
          if (along > -1 - wide && along < 13 + wide && Math.abs(dx * away.z - dz * away.x) < 5 + wide) near++
        }
        const score = high - low + near * 2
        if (score < bestScore) {
          bestScore = score
          best = { x, z, tx, tz, yaw, away }
        }
      }
    }
  }
  if (!best) throw new Error('no hay un claro con un pino cerca de la costa')
  return best
}

/** El arbusto más cercano. */
export function findBush(world: World, x: number, z: number): { x: number; z: number } {
  let best = { x: 0, z: 0 }
  let nearest = Infinity
  for (const props of sectorsNear(world, x, z, 3)) {
    for (let i = 0; i < props.count; i++) {
      if (props.kind[i] !== PropKind.Bush) continue
      const d = Math.hypot(props.x[i]! - x, props.z[i]! - z)
      if (d >= nearest) continue
      nearest = d
      best = { x: props.x[i]!, z: props.z[i]! }
    }
  }
  if (nearest === Infinity) throw new Error('no hay arbustos cerca')
  return best
}

/** El lugar más cercano con agua para nadar, yendo derecho. */
export function findDeepWater(world: World, x: number, z: number): { x: number; z: number; distance: number } {
  for (let distance = 4; distance < 300; distance += 2) {
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2
      const at = { x: x + Math.cos(a) * distance, z: z + Math.sin(a) * distance }
      const level = waterLevelAt(world, at.x, at.z)
      if (level !== null && level - heightAt(world, at.x, at.z) > 2) return { ...at, distance }
    }
  }
  throw new Error('no hay agua honda cerca')
}
