import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readConfig } from '../src/config.ts'
import { startHttp, staticPath } from '../src/http.ts'

let dir = ''
let server: Bun.Server<undefined>
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'amon-'))
  await Bun.write(join(dir, 'index.html'), '<h1>hola</h1>')
  server = startHttp(readConfig({ AMON_PORT: '0', AMON_SEED: '9', AMON_SIZE: '2048' }), dir)
})
afterAll(async () => {
  await server.stop(true)
  await rm(dir, { recursive: true })
})
const get = (path: string): Promise<Response> => fetch(`http://localhost:${server.port}${path}`)

test('GET /info', async () => {
  expect(await (await get('/info')).json()).toMatchObject({ game: 'AMON', seed: 9, size: 2048, players: 0, password: false })
})

test('sirve el cliente y 404 para lo demás', async () => {
  expect(await (await get('/')).text()).toBe('<h1>hola</h1>')
  expect((await get('/nada.js')).status).toBe(404)
  expect((await fetch(`http://localhost:${server.port}/`, { method: 'POST' })).status).toBe(405)
})

test('ninguna ruta sale de la carpeta del cliente', () => {
  for (const path of ['/../package.json', '/%2e%2e/package.json', '/a/../../x', '/..%5cx', '/%00', '/%E0%A4%A']) {
    expect(staticPath('/srv/client', path)).toBeNull()
  }
  expect(staticPath('/srv/client', '/')).toBe('/srv/client/index.html')
})

test('configuración inválida: error claro', () => {
  expect(() => readConfig({ AMON_SIZE: '3000' })).toThrow('AMON_SIZE')
  expect(() => readConfig({ AMON_SEED: '-1' })).toThrow('AMON_SEED')
})
