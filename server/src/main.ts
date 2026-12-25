import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { GAME_NAME, GAME_VERSION } from '@amon/shared/config'
import { createWorld } from '@amon/shared/worldgen'
import { buildClient, clientIsStale } from './client-build.ts'
import { ConfigError, EXIT_PORT_BUSY, loadConfig } from './config.ts'
import { GameServer } from './game/server.ts'
import { startHttp } from './http.ts'
import { COMPILED, layoutOf } from './layout.ts'
import { lanAddresses } from './network.ts'
import { Store, StoreError } from './store.ts'
import { TEXTS } from './texts.ts'

const BACKUP_EVERY_MS = 60 * 60_000
/** Lo levantó el programa de escritorio: sin consola propia, y se cierra guardando cuando el programa deja de estar. */
const isChild = process.env['AMON_CHILD'] === '1'
const layout = layoutOf(COMPILED, process.execPath, join(import.meta.dir, '../..'), process.env['AMON_CLIENT'])

function fail(error: unknown): never {
  if (!COMPILED && !(error instanceof ConfigError || error instanceof StoreError)) throw error
  console.error(error instanceof Error ? error.message : String(error))
  // Con doble clic, la ventana se cierra junto con el proceso y nadie llega a leer el motivo.
  if (COMPILED && !isChild && process.stdin.isTTY) prompt(TEXTS.pressEnter)
  process.exit(error instanceof ConfigError ? error.exitCode : 1)
}

function open() {
  try {
    const loaded = loadConfig(process.argv.slice(2), process.env, layout.dataDir)
    return { ...loaded, store: new Store(loaded.dir, loaded.config) }
  } catch (error) {
    return fail(error)
  }
}

const { config, dir, store } = open()
// `AMON_NO_CLIENT=1`: solo el juego, sin construir la página (pruebas y servidores sin navegador).
if (layout.sourceRoot !== null && !process.env['AMON_NO_CLIENT'] && clientIsStale(layout.sourceRoot)) {
  console.log('Construyendo el cliente…')
  await buildClient(layout.sourceRoot)
}

const world = createWorld({ seed: config.seed, size: config.size })
const game = new GameServer(config, { world, store, now: performance.now(), log: (line) => console.log(line) })

function listen() {
  try {
    return startHttp(config, layout.clientDir, game)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EADDRINUSE') {
      return fail(new ConfigError(TEXTS.portBusy(config.port), EXIT_PORT_BUSY))
    }
    throw error
  }
}
const server = listen()

console.log(TEXTS.started({
  title: `${GAME_NAME} ${GAME_VERSION}`, name: config.name, port: server.port ?? config.port, seed: config.seed, size: config.size,
  dir, addresses: lanAddresses(networkInterfaces()),
}))

let timer: ReturnType<typeof setTimeout>
function loop(): void {
  game.step(performance.now())
  timer = setTimeout(loop, game.msUntilNextStep(performance.now()))
}
loop()

const backups = setInterval(() => {
  try {
    store.backup(new Date())
  } catch (error) {
    console.error(`No se pudo hacer la copia: ${error instanceof Error ? error.message : String(error)}`)
  }
}, BACKUP_EVERY_MS)

let stopping = false
async function stop(): Promise<void> {
  if (stopping) return
  stopping = true
  clearTimeout(timer)
  clearInterval(backups)
  const saved = game.shutdown()
  store.close()
  // Un instante para que salga el aviso de cierre antes de cortar.
  await Bun.sleep(50)
  await server.stop(true)
  process.exit(saved ? 0 : 1)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())
// En Windows, cerrar la ventana de la consola llega como SIGHUP.
process.on('SIGHUP', () => void stop())

const consoleInput = createInterface({ input: process.stdin })
consoleInput.on('line', (line) => {
  if (line.trim() === '') return
  if (line.trim() === 'stop') void stop()
  else console.log(game.command(line))
})
if (isChild) consoleInput.on('close', () => void stop())
