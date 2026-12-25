import { createWorld, generateSector, hashSector } from '@amon/shared/worldgen'
import type { WorldParams } from '@amon/shared/worldgen'

export const HASH_WORLDS: readonly WorldParams[] = [
  { seed: 1, size: 4096 },
  { seed: 3735928559, size: 8192 },
]

/** Hash de 64 sectores repartidos en una cuadrícula de 8 × 8 sobre todo el mapa. */
export function sectorHashes(params: WorldParams): number[] {
  const world = createWorld(params)
  const step = params.size / 64 / 8
  const out: number[] = []
  for (let i = 0; i < 64; i++) {
    const sx = (i % 8) * step + ((i * 5) % step)
    const sz = Math.floor(i / 8) * step + ((i * 3) % step)
    out.push(hashSector(generateSector(world, sx, sz)))
  }
  return out
}
