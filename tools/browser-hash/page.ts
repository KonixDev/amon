import { HASH_WORLDS, sectorHashes } from '../../shared/test/sector-hashes.ts'

declare global {
  interface Window { hashes: number[][] }
}
window.hashes = HASH_WORLDS.map(sectorHashes)
