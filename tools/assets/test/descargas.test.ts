import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HASHES_FILE, downloader } from '../src/polyhaven.ts'

/** Todo contra un servidor de esta máquina: `served` es lo que contesta cada ruta. */
const served = new Map<string, string>()
let hits = 0
let server: ReturnType<typeof Bun.serve>
let dir = ''

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'amon-descargas-'))
  server = Bun.serve({
    port: 0,
    fetch: (request) => {
      hits++
      const body = served.get(new URL(request.url).pathname)
      return body === undefined ? new Response('no', { status: 404 }) : new Response(body)
    },
  })
})
afterAll(async () => {
  await server.stop(true)
  await rm(dir, { recursive: true })
})

const sha = (text: string): string => new Bun.CryptoHasher('sha256').update(text).digest('hex')
const url = (path: string): string => `http://localhost:${server.port}${path}`
async function hashes(name: string, entries: Record<string, string>): Promise<string> {
  const file = join(dir, `${name}.json`)
  await Bun.write(file, JSON.stringify(entries))
  return file
}

test('lo anotado se baja, y lo que ya está en el caché se vuelve a controlar sin pedirlo de nuevo', async () => {
  served.set('/a.bin', 'original')
  const get = downloader(await hashes('bien', { [url('/a.bin')]: sha('original') }), false)
  const target = join(dir, 'cache/a.bin')
  expect(await get(url('/a.bin'), target)).toBe(target)
  const before = hits
  await get(url('/a.bin'), target)
  expect(hits).toBe(before)

  await Bun.write(target, 'tocado')
  await expect(get(url('/a.bin'), target)).rejects.toThrow(/no coincide con el hash anotado/)
})

test('si llega otra cosa, falla y no queda nada en el caché', async () => {
  served.set('/b.bin', 'cambiado')
  const get = downloader(await hashes('mal', { [url('/b.bin')]: sha('original') }), false)
  const target = join(dir, 'cache/b.bin')
  await expect(get(url('/b.bin'), target)).rejects.toThrow(/no coincide con el hash anotado/)
  expect(existsSync(target)).toBe(false)
  expect(existsSync(`${target}.part`)).toBe(false)
})

test('una dirección sin anotar falla, esté o no en el caché', async () => {
  served.set('/c.bin', 'algo')
  const get = downloader(await hashes('vacio', {}), false)
  const target = join(dir, 'cache/c.bin')
  await expect(get(url('/c.bin'), target)).rejects.toThrow(/No está anotado el hash/)
  await Bun.write(target, 'algo')
  await expect(get(url('/c.bin'), target)).rejects.toThrow(/AMON_ASSETS_ANOTAR=1/)
})

test('anotar: baja de nuevo lo que haya en el caché, escribe el hash y deja el archivo ordenado', async () => {
  served.set('/d.bin', 'de arriba')
  served.set('/0.bin', 'primero')
  const file = await hashes('anotar', {})
  const target = join(dir, 'cache/d.bin')
  await Bun.write(target, 'vaya a saber qué')
  const get = downloader(file, true)
  await Promise.all([get(url('/d.bin'), target), get(url('/0.bin'), join(dir, 'cache/0.bin'))])
  expect(await Bun.file(target).text()).toBe('de arriba')
  const written = (await Bun.file(file).json()) as Record<string, string>
  expect(written).toEqual({ [url('/0.bin')]: sha('primero'), [url('/d.bin')]: sha('de arriba') })
  expect(Object.keys(written)).toEqual([url('/0.bin'), url('/d.bin')])
  // Lo ya anotado no se pisa: si cambió, falla igual.
  served.set('/d.bin', 'otra cosa')
  await rm(target)
  await expect(get(url('/d.bin'), target)).rejects.toThrow(/no coincide/)
})

test('lo que se pide de otra manera (itch.io) se controla igual', async () => {
  const get = downloader(await hashes('propio', { 'https://ejemplo/paquete': sha('zip') }), false)
  const target = join(dir, 'cache/paquete.zip')
  await get('https://ejemplo/paquete', target, async () => new Response('zip'))
  expect(await Bun.file(target).text()).toBe('zip')
  await rm(target)
  await expect(get('https://ejemplo/paquete', target, async () => new Response('otro'))).rejects.toThrow(/no coincide/)
  await expect(get('https://ejemplo/paquete', target, async () => new Response('', { status: 503 }))).rejects.toThrow(/503/)
})

test('lo anotado en el repo: direcciones fijas y hashes completos', async () => {
  const entries = Object.entries((await Bun.file(HASHES_FILE).json()) as Record<string, string>)
  expect(entries.length).toBeGreaterThan(300)
  for (const [address, hash] of entries) {
    expect(address).toStartWith('https://')
    expect(address).not.toMatch(/\/(master|main)\/|api\.polyhaven\.com/)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
  }
  // Cada fuente tiene lo suyo.
  for (const host of ['dl.polyhaven.org', 'raw.githubusercontent.com/makehumancommunity', 'files.makehumancommunity.org', 'download.blender.org', 'github.com/makehumancommunity/mpfb2', 'grab3d.com', 'quaternius.itch.io']) {
    expect(entries.some(([address]) => address.includes(host))).toBe(true)
  }
})
