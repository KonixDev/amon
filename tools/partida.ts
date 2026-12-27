/** Las pruebas arman y leen partidas con el `Store` del TypeScript, también las del servidor Blood: las tablas son las mismas. */
import { Database } from 'bun:sqlite'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { WORLDGEN_VERSION } from '../shared/src/config.ts'
import type { WorldParams } from '../shared/src/worldgen/types.ts'
import { Store } from '../server/src/store.ts'

function stamp(dir: string, version: number): void {
  const file = join(dir, 'world.sqlite')
  if (!existsSync(file)) return
  const db = new Database(file, { readwrite: true })
  db.run("UPDATE meta SET value = ? WHERE key = 'worldgen'", [version])
  db.close()
}

/**
 * Una partida de un servidor cuyo mundo es el de `version`. Un servidor que abre una partida de otra versión del mundo borra
 * lo talado y las cajas de los sitios: mientras está abierta acá dice la del TypeScript, y al cerrarla vuelve a la suya.
 */
export class SavedGame extends Store {
  readonly #dir: string
  readonly #version: number
  constructor(dir: string, params: WorldParams, version: number) {
    if (version !== WORLDGEN_VERSION) stamp(dir, WORLDGEN_VERSION)
    super(dir, params)
    this.#dir = dir
    this.#version = version
  }
  override close(): void {
    super.close()
    if (this.#version !== WORLDGEN_VERSION) stamp(this.#dir, this.#version)
  }
}
