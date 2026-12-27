/**
 * Casos de `amon.world`: la malla de varias baldosas, los índices, el ruido y el agua. Las cuentas son las del TypeScript;
 * el mundo de las baldosas, el de Blood (`blood/mundo`).
 * Escribe `blood/world/pruebas/casos.txt`, que recorre `golden_tests.blood`. Desde la raíz: `bun blood/world/pruebas/casos.ts`
 */
import { createWorld, generateTile } from '../../mundo/index.ts'
import { createNoiseTexture } from '../../../client/src/render/world/textures.ts'
import { TILE_BYTES, buildTile, tileIndices } from '../../../client/src/workers/tile-mesh.ts'
import { Cases, f, n } from '../../golden/gen/formato.ts'

const fnv = (data: ArrayBufferView): number => {
  let h = 0x811c9dc5
  for (const b of new Uint8Array(data.buffer, data.byteOffset, data.byteLength)) h = Math.imul(h ^ b, 0x01000193)
  return h >>> 0
}
const cases = new Cases('world', ['Este sale de blood/world/pruebas/casos.ts. tile: semilla tamaño x z paso = FNV-1a de la malla, mínima y máxima.'], 'las mallas de client/ sobre el mundo de blood/mundo')
for (const [seed, size] of [[7, 2048], [1, 4096]] as const) {
  const world = createWorld({ seed, size })
  for (const [x, z, step] of [[0, 64, 1], [-128, 0, 2], [-256, 0, 4], [0, 0, 16], [-size / 2, -size / 2, 16], [320, -448, 1], [512, 256, 4]] as const) {
    const buffer = new ArrayBuffer(TILE_BYTES)
    const { min, max } = buildTile(generateTile(world, x, z, step), step, buffer)
    cases.add('tile', [n(seed), n(size), n(x), n(z), n(step)], [n(fnv(new Uint8Array(buffer))), f(min), f(max)])
  }
}
const indices = tileIndices()
cases.add('tile_indices', [], [n(indices.length), n(fnv(indices))])
cases.add('noise_pixels', [], [n(fnv(createNoiseTexture(1).image.data as Uint8Array))])
await Bun.write(new URL('casos.txt', import.meta.url), cases.text())
console.log([...cases.counts].map(([name, count]) => `${name} ${count}`).join(' · '))
