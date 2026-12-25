import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { GAME_NAME, GAME_VERSION } from '@amon/shared/config'
import { buildClient, clientIsStale } from './client-build.ts'
import { readConfig } from './config.ts'
import { startHttp } from './http.ts'

const root = join(import.meta.dir, '../..')
const config = readConfig(process.env)

if (clientIsStale(root)) {
  console.log('Construyendo el cliente…')
  await buildClient(root)
}
const server = startHttp(config, join(root, 'client/dist'))

console.log(`\n${GAME_NAME} ${GAME_VERSION} · semilla ${config.seed} · ${config.size} m`)
console.log(`  En esta PC:   http://localhost:${server.port}`)
for (const addresses of Object.values(networkInterfaces())) {
  for (const address of addresses ?? []) {
    if (address.family === 'IPv4' && !address.internal) {
      console.log(`  Red local:    http://${address.address}:${server.port}`)
    }
  }
}

const stop = (): void => {
  void server.stop(true).then(() => process.exit(0))
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
