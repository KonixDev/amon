import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CSP, PAGE, isAllowedPermission, isGameUrl, servePage } from '../src/page.ts'

let dir = ''
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'amon-pagina-'))
  await Bun.write(join(dir, 'client/index.html'), '<h1>hola</h1>')
  await Bun.write(join(dir, 'client/models/a.glb'), 'glb')
  await Bun.write(join(dir, 'secreto.txt'), 'no')
})
afterAll(() => rm(dir, { recursive: true }))
const serve = (url: string, method = 'GET'): Promise<Response> => servePage(join(dir, 'client'), { url, method })

test('solo se navega a la página del juego', () => {
  expect(isGameUrl(PAGE)).toBe(true)
  expect(isGameUrl('amon://app/index.html?prueba=1')).toBe(true)
  for (const url of [
    'https://example.com/', 'http://127.0.0.1:28900/', 'http://192.168.0.10:28900/index.html', 'file:///etc/passwd', 'amon://otro/index.html',
    'amon://app.example.com/', 'https://app/', 'javascript:alert(1)', 'data:text/html,hola', 'about:blank', '', 'amon:app',
  ]) expect(isGameUrl(url)).toBe(false)
})

test('permisos: el mouse, pantalla completa y la red local, y solo para el juego', () => {
  for (const permission of ['pointerLock', 'fullscreen', 'local-network-access']) {
    expect(isAllowedPermission(permission, 'amon://app/')).toBe(true)
    expect(isAllowedPermission(permission, 'http://192.168.0.10:28900/')).toBe(false)
  }
  for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read', 'openExternal', 'hid']) {
    expect(isAllowedPermission(permission, 'amon://app/')).toBe(false)
  }
})

test('sirve los archivos instalados con CSP y tipo', async () => {
  const page = await serve(PAGE)
  expect(await page.text()).toBe('<h1>hola</h1>')
  expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8')
  expect(page.headers.get('content-security-policy')).toBe(CSP)
  expect((await serve('amon://app/models/a.glb')).headers.get('content-type')).toBe('model/gltf-binary')
  expect((await serve('amon://app/')).status).toBe(200)
})

test('nada de afuera de la carpeta, ni otro host, ni otro método', async () => {
  for (const url of ['amon://app/../secreto.txt', 'amon://app/%2e%2e/secreto.txt', 'amon://app/..%2fsecreto.txt', 'amon://app/..%5csecreto.txt', 'amon://app/nada', 'amon://app/models', 'amon://otro/index.html']) {
    expect((await serve(url)).status).toBe(404)
  }
  expect((await serve(PAGE, 'POST')).status).toBe(404)
})

test('la CSP no deja código de afuera ni armado al vuelo', () => {
  const scripts = CSP.split('; ').find((rule) => rule.startsWith('script-src'))
  expect(scripts).toBe("script-src 'self' 'wasm-unsafe-eval'")
  expect(CSP).toStartWith("default-src 'none'")
  expect(CSP).not.toContain('unsafe-inline')
})

test('la CSP deja cargar las fuentes instaladas y ninguna de afuera', () => {
  expect(CSP.split('; ')).toContain("font-src 'self'")
})
