/** La página: `correr.ts` le pasa el `.wasm` en base64 y espera los hashes. */
import { wasmHashes } from './hashes.ts'
import type { HashWorld } from './hashes.ts'

declare global {
  interface Window { hashesOf(wasm: string, worlds: readonly HashWorld[]): Promise<number[][]> }
}
window.hashesOf = (wasm, worlds) => wasmHashes(Uint8Array.from(atob(wasm), (c) => c.charCodeAt(0)), worlds)
