/** Regenera los hashes guardados. Solo cuando el mundo cambió a propósito (y con WORLDGEN_VERSION nueva). */
import { join } from 'node:path'
import { WORLDGEN_VERSION } from '@amon/shared/config'
import { HASH_WORLDS, sectorHashes } from '../../shared/test/sector-hashes.ts'

const worlds = HASH_WORLDS.map((params) => ({ ...params, hashes: sectorHashes(params) }))
const lines = worlds.map((w) => `    ${JSON.stringify(w)}`).join(',\n')
const path = join(import.meta.dir, '../../shared/test/sector-hashes.json')
await Bun.write(path, `{\n  "worldgenVersion": ${WORLDGEN_VERSION},\n  "worlds": [\n${lines}\n  ]\n}\n`)
console.log(`Guardado ${path}`)
