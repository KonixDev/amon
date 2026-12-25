import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { GAME_NAME, GAME_VERSION } from '@amon/shared/config'
import { createWorld } from '@amon/shared/worldgen'
import { buildClient, clientIsStale } from './client-build.ts'
import { ConfigError, loadConfig } from './config.ts'
import { GameServer } from './game/server.ts'
import { startHttp } from './http.ts'
import { Store, StoreError } from './store.ts'

const BACKUP_EVERY_MS = 60 * 60_000
const root = join(import.meta.dir, '../..')

function fail(error: unknown): never {
  if (error instanceof ConfigError || error instanceof StoreError) {
    console.error(error.message)
    process.exit(1)
  }
  throw error
}

function open() {
  try {
    const loaded = loadConfig(process.argv.slice(2), process.env, join(root, 'data'))
    return { ...loaded, store: new Store(loaded.dir, loaded.config) }
  } catch (error) {
    return fail(error)
  }
}

const { config, dir, store } = open()
// `AMON_NO_CLIENT=1`: solo el juego, sin construir la página (pruebas y servidores sin navegador).
if (!process.env['AMON_NO_CLIENT'] && clientIsStale(root)) {
  console.log('Construyendo el cliente…')
  await buildClient(root)
}

const world = createWorld({ seed: config.seed, size: config.size })
const game = new GameServer(config, { world, store, now: performance.now(), log: (line) => console.log(line) })

function listen() {
  try {
    return startHttp(config, join(root, 'client/dist'), game)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EADDRINUSE') {
      return fail(new ConfigError(`El puerto ${config.port} está ocupado. Cerrá el otro programa o usá --port.`))
    }
    throw error
  }
}
const server = listen()

console.log(`\n${GAME_NAME} ${GAME_VERSION} · semilla ${config.seed} · ${config.size} m · partida en ${dir}`)
console.log(`  En esta PC:   http://localhost:${server.port}`)
for (const addresses of Object.values(networkInterfaces())) {
  for (const address of addresses ?? []) {
    if (address.family === 'IPv4' && !address.internal) {
      console.log(`  Red local:    http://${address.address}:${server.port}`)
    }
  }
}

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

createInterface({ input: process.stdin }).on('line', (line) => {
  if (line.trim() === '') return
  if (line.trim() === 'stop') void stop()
  else console.log(game.command(line))
})
