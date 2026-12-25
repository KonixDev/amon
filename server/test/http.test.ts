import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readConfig } from '../src/config.ts'
import { startHttp, staticPath } from '../src/http.ts'
import type { HttpServer } from '../src/http.ts'
import { Harness } from './harness.ts'

let dir = ''
let server: HttpServer
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'amon-'))
  await Bun.write(join(dir, 'index.html'), '<h1>hola</h1>')
  server = startHttp(readConfig({ AMON_PORT: '0', AMON_SEED: '9', AMON_SIZE: '2048' }), dir, new Harness().game)
})
afterAll(async () => {
  await server.stop(true)
  await rm(dir, { recursive: true })
})
const get = (path: string): Promise<Response> => fetch(`http://localhost:${server.port}${path}`)

test('GET /info', async () => {
  expect(await (await get('/info')).json()).toMatchObject({ game: 'AMON', seed: 9, size: 2048, players: 0, password: false, step: { avgMs: 0 } })
})

test('sirve el cliente y 404 para lo demás', async () => {
  expect(await (await get('/')).text()).toBe('<h1>hola</h1>')
  expect((await get('/nada.js')).status).toBe(404)
  expect((await fetch(`http://localhost:${server.port}/`, { method: 'POST' })).status).toBe(405)
})

test('ninguna ruta sale de la carpeta del cliente', () => {
  const root = join('/srv', 'client')
  for (const path of ['/../package.json', '/%2e%2e/package.json', '/a/../../x', '/..%5cx', '/%00', '/%E0%A4%A']) {
    expect(staticPath(root, path)).toBeNull()
  }
  expect(staticPath(root, '/')).toBe(join(root, 'index.html'))
})

test('configuración inválida: error claro', () => {
  expect(() => readConfig({ AMON_SIZE: '3000' })).toThrow('AMON_SIZE')
  expect(() => readConfig({ AMON_SEED: '-1' })).toThrow('AMON_SEED')
})
