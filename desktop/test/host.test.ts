import { afterEach, beforeEach, expect, test } from 'bun:test'
import { chmod, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import type { AddressInfo, Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_PORT } from '@amon/shared/config'
import type { HostGame } from '../../client/src/net/desktop.ts'
import { GameHost, hostStatus, isPortFree, writeGame } from '../src/host.ts'
import { hostPaths } from '../src/paths.ts'

const ROOT = join(import.meta.dir, '../..')
let dir = ''
let data = ''
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'amon-host-'))
  data = join(dir, 'partida')
})
afterEach(() => rm(dir, { recursive: true, force: true }))
const game = (extra: Partial<HostGame> = {}): HostGame => ({ name: 'Partida de Ana', port: 28901, password: '', size: 2048, ...extra })
const saved = async (): Promise<Record<string, unknown>> => JSON.parse(await readFile(join(data, 'server.json'), 'utf8')) as Record<string, unknown>

function listen(port = 0, host = '127.0.0.1'): Promise<Server> {
  return new Promise((resolve) => {
    const server = createServer().listen(port, host, () => { resolve(server) })
  })
}
const portOf = (server: Server): number => (server.address() as AddressInfo).port
async function freePort(): Promise<number> {
  const probe = await listen()
  const port = portOf(probe)
  await new Promise((resolve) => probe.close(resolve))
  return port
}

test('la partida vive en los datos de la persona, no en la carpeta instalada', () => {
  const paths = hostPaths('/instalado/resources', '/datos', 'win32')
  expect(paths).toEqual({
    server: join('/instalado/resources', 'server', 'amon-server.exe'), client: join('/instalado/resources', 'client'), data: join('/datos', 'partida'),
  })
  expect(hostPaths('/r', '/d', 'darwin').server).toEndWith('amon-server')
})

test('sin partida: valores por defecto; con partida: los suyos', () => {
  expect(hostStatus(data)).toMatchObject({ saved: false, game: { port: DEFAULT_PORT, password: '', size: 4096 } })
  writeGame(data, game({ password: 'faro' }))
  expect(hostStatus(data)).toMatchObject({ saved: true, game: game({ password: 'faro' }) })
})

test('al volver cambia nombre, puerto y clave, pero nunca la semilla, el tamaño ni lo tocado a mano', async () => {
  writeGame(data, game())
  const first = await saved()
  await Bun.write(join(data, 'server.json'), JSON.stringify({ ...first, pvp: false, admins: ['0123456789abcdef'] }))
  writeGame(data, game({ port: 30000, password: 'x', size: 8192 }))
  expect(await saved()).toEqual({ ...first, pvp: false, admins: ['0123456789abcdef'], port: 30000, password: 'x' })
})

test('un server.json roto no se pisa', async () => {
  await Bun.write(join(data, 'server.json'), '{ roto')
  writeGame(data, game())
  expect(await readFile(join(data, 'server.json'), 'utf8')).toBe('{ roto')
})

test('puerto ocupado, también si el otro escucha solo en esta PC', async () => {
  for (const host of ['0.0.0.0', '127.0.0.1']) {
    const server = await listen(0, host)
    expect(await isPortFree(portOf(server))).toBe(false)
    const host1 = new GameHost({ server: '/no/existe', client: dir, data })
    expect(await host1.start(game({ port: portOf(server) }))).toEqual({ ok: false, error: 'port', detail: '' })
    await new Promise((resolve) => server.close(resolve))
  }
})

test('sin el ejecutable: falla, no se cuelga', async () => {
  const host = new GameHost({ server: join(dir, 'nada'), client: dir, data })
  expect(await host.start(game({ port: await freePort() }))).toMatchObject({ ok: false, error: 'failed' })
  expect(host.running).toBe(false)
})

/** El servidor desde el código, con la forma de un ejecutable. */
async function serverScript(): Promise<string> {
  const file = join(dir, 'amon-server')
  await Bun.write(file, `#!/bin/sh\nexec "${process.execPath}" "${join(ROOT, 'server/src/main.ts')}" "$@"\n`)
  await chmod(file, 0o755)
  return file
}

test.skipIf(process.platform === 'win32')('levanta el servidor de verdad, da el motivo si no abre y al cerrar guarda', async () => {
  const host = new GameHost({ server: await serverScript(), client: dir, data })
  const port = await freePort()
  // Dos clics: uno detrás del otro, y queda un solo servidor.
  const results = await Promise.all([host.start(game({ port })), host.start(game({ port }))])
  expect(results).toEqual([{ ok: true }, { ok: true }])
  expect(await (await fetch(`http://127.0.0.1:${port}/info`)).json()).toMatchObject({ name: 'Partida de Ana', size: 2048 })
  await host.stop()
  expect(host.running).toBe(false)
  expect(await isPortFree(port)).toBe(true)
  expect(await Bun.file(join(data, 'world.sqlite')).exists()).toBe(true)

  await Bun.write(join(data, 'server.json'), '{ roto')
  const broken = await host.start(game({ port }))
  expect(broken).toMatchObject({ ok: false, error: 'failed' })
  expect(broken.ok ? '' : broken.detail).toContain('no es un JSON válido')

  await host.close()
  expect(await host.start(game({ port }))).toMatchObject({ ok: false })
}, 20_000)
