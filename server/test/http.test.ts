import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { connect } from 'node:net'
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

test('toda respuesta HTTP cierra la conexión', async () => {
  const url = `http://localhost:${server.port}`
  const all = [await get('/info'), await get('/'), await get('/nada.js'), await fetch(url, { method: 'POST' }), await fetch(url, { method: 'HEAD' })]
  expect(all.map((r) => r.headers.get('connection'))).toEqual(all.map(() => 'close'))
})

/** Manda `data` por una conexión cruda y junta lo que vuelve hasta que el servidor corta. */
function raw(data: string, pauseMs = 0): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const got: Buffer[] = []
    const socket = connect(server.port!, '127.0.0.1', () => {
      socket.write(data)
      if (pauseMs > 0) {
        socket.pause()
        setTimeout(() => socket.resume(), pauseMs)
      }
    })
    const timer = setTimeout(() => { socket.destroy(); reject(new Error('el servidor no cortó')) }, 4000)
    const done = (): void => { clearTimeout(timer); resolve(Buffer.concat(got)) }
    socket.on('data', (chunk: Buffer) => got.push(chunk))
    socket.on('error', done)
    socket.on('close', done)
  })
}

test('miles de pedidos encadenados: contesta uno, corta y sigue atendiendo a los demás', async () => {
  const flood = raw('GET /x HTTP/1.1\r\nHost: a\r\n\r\n'.repeat(20_000))
  expect((await fetch(`http://localhost:${server.port}/info`, { signal: AbortSignal.timeout(1000) })).status).toBe(200)
  expect((await flood).toString().split('HTTP/1.1 404').length - 1).toBe(1)
})

test('un pedido que hace fallar al servidor tampoco deja la conexión abierta', async () => {
  const got = await raw('GET /x HTTP/1.1\r\nHost: a b\r\n\r\n'.repeat(50))
  expect(got.toString().split('HTTP/1.1 500').length - 1).toBe(1)
})

test('un archivo de varios MB llega entero aunque se corte la conexión', async () => {
  const big = new Uint8Array(6 * 1024 * 1024).map((_, i) => i % 251)
  await Bun.write(join(dir, 'grande.bin'), big)
  const got = await raw('GET /grande.bin HTTP/1.1\r\nHost: a\r\n\r\n', 200)
  const body = got.subarray(got.indexOf('\r\n\r\n') + 4)
  expect(body.length).toBe(big.length)
  expect(body.equals(big)).toBe(true)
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
