/** El servidor de verdad, en otro proceso, con puerto y carpeta temporales y los jugadores ya ubicados. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WorldSize } from '@amon/shared/config'
import { createStarterInventory, takeItem } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import { ItemId } from '@amon/shared/protocol'
import { identityOf } from '../../../server/src/game/identity.ts'
import { WORLDGEN_VERSION } from '../../mundo.ts'
import { SavedGame } from '../../partida.ts'

const ROOT = join(import.meta.dir, '../../..')
/** `AMON_SERVIDOR=<binario>` prueba otro servidor. */
const SERVER = process.env['AMON_SERVIDOR'] ? [process.env['AMON_SERVIDOR']] : [process.execPath, 'server/src/main.ts']

export interface Place { x: number; y: number; z: number; yaw: number }

/** Clave fija del jugador `i`: el servidor lo reconoce y lo hace entrar donde estaba. */
export function tokenOf(i: number): Uint8Array {
  return new Uint8Array(32).fill(i + 1)
}

export interface TestServer {
  url: string
  pid: number
  stop(): Promise<void>
}

/** El equipo de prueba sin la madera: que construyan con lo que juntan. */
function kit(): Inventory {
  const inventory = takeItem(createStarterInventory('prueba'), ItemId.Wood, 1000)
  if (!inventory) throw new Error('el equipo de prueba cambió')
  return inventory
}

/** Deja escrita una partida guardada con un jugador en cada lugar, con ese equipo, y la abre. */
export async function startServer(seed: number, size: WorldSize, places: readonly Place[]): Promise<TestServer> {
  const dir = await mkdtemp(join(tmpdir(), 'amon-bots-'))
  const store = new SavedGame(dir, { seed, size }, WORLDGEN_VERSION)
  store.save({
    world: { nextId: places.length + 1, worldMs: 0, dayTime: 0.5 },
    players: places.map((place, i) => ({
      id: i + 1, identity: identityOf(tokenOf(i)), name: `Bot ${i + 1}`, ...place,
      hp: 100, dead: false, selected: 0, inventory: kit(),
    })),
    pieces: [], removedPieces: [], bags: [], removedBags: [], resources: [], removedResources: [],
  })
  store.close()

  const log = Bun.file(join(dir, 'server.log'))
  const child = Bun.spawn(
    [...SERVER, '--port', '0', '--seed', String(seed), '--size', String(size), '--data', dir],
    { cwd: ROOT, env: { ...process.env, AMON_NO_CLIENT: '1', AMON_KIT: 'prueba' }, stdin: 'ignore', stdout: log, stderr: log },
  )
  const stop = async (): Promise<void> => {
    child.kill()
    await child.exited
    await rm(dir, { recursive: true, force: true })
  }
  // El puerto lo elige el sistema: se lee de lo que escribe al arrancar.
  for (let tries = 0; tries < 200 && child.exitCode === null; tries++) {
    const port = /http:\/\/localhost:(\d+)/.exec(await log.text())?.[1]
    if (port) return { url: `ws://127.0.0.1:${port}/ws`, pid: child.pid, stop }
    await Bun.sleep(50)
  }
  const output = await log.text()
  await stop()
  throw new Error(`el servidor no arrancó:\n${output}`)
}
