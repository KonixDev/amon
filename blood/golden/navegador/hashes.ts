/** Lo que comparten la página y `correr.ts`: qué sectores se miran y cómo se le piden al `.wasm`. */
export interface HashWorld { seed: number; size: number }

/** Los 64 de `amon.worldgen.hashes_of_listed_world`: una cuadrícula de 8 × 8 sobre todo el mapa. */
export function sectorsOf(size: number): [sx: number, sz: number][] {
  const step = size / 64 / 8
  return Array.from({ length: 64 }, (_, i) => [(i % 8) * step + ((i * 5) % step), Math.floor(i / 8) * step + ((i * 3) % step)])
}

interface Exports {
  __wasm_call_ctors?(): void
  amon_hash_world(seed: number, size: number): bigint
  amon_hash_sector(world: bigint, sx: number, sz: number): number
}

export async function wasmHashes(wasm: Uint8Array<ArrayBuffer>, worlds: readonly HashWorld[]): Promise<number[][]> {
  const { instance } = await WebAssembly.instantiate(wasm, {})
  const blood = instance.exports as unknown as Exports
  blood.__wasm_call_ctors?.()
  return worlds.map(({ seed, size }) => {
    const world = blood.amon_hash_world(seed, size)
    // Un u32 de WASM llega a JavaScript con signo.
    return sectorsOf(size).map(([sx, sz]) => blood.amon_hash_sector(world, sx, sz) >>> 0)
  })
}
