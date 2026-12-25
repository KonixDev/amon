import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { NetworkInterfaceInfo } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { staticPath } from '../src/http.ts'
import { layoutOf } from '../src/layout.ts'
import { lanAddresses } from '../src/network.ts'

test('compilado: datos y cliente al lado del ejecutable, y nunca construye', () => {
  const exe = join('/juegos', 'amon', 'amon-server.exe')
  expect(layoutOf(true, exe, '/$bunfs', undefined)).toEqual({
    dataDir: join('/juegos', 'amon', 'data'), clientDir: join('/juegos', 'amon', 'client'), sourceRoot: null,
  })
  expect(layoutOf(true, exe, '/$bunfs', '/recursos/client').clientDir).toBe(resolve('/recursos/client'))
})

test('desde el código: carpetas del repo', () => {
  expect(layoutOf(false, '/bin/bun', '/repo', undefined)).toEqual({
    dataDir: join('/repo', 'data'), clientDir: join('/repo', 'client/dist'), sourceRoot: '/repo',
  })
  expect(layoutOf(false, '/bin/bun', '/repo', '/otro').sourceRoot).toBeNull()
})

test('AMON_CLIENT relativo o con barra final se resuelve a ruta absoluta sin barra final, y vacío equivale a sin definir', () => {
  const rel = layoutOf(false, '/bin/bun', '/repo', 'client/dist')
  expect(rel.clientDir).toBe(resolve('client/dist'))
  expect(isAbsolute(rel.clientDir)).toBe(true)
  expect(rel.clientDir.endsWith('/') || rel.clientDir.endsWith(sep)).toBe(false)
  expect(rel.sourceRoot).toBeNull()

  const relSlash = layoutOf(false, '/bin/bun', '/repo', 'client/dist/')
  expect(relSlash.clientDir).toBe(resolve('client/dist'))
  expect(relSlash.clientDir.endsWith('/') || relSlash.clientDir.endsWith(sep)).toBe(false)

  const absSlash = layoutOf(true, join('/juegos', 'amon', 'amon-server.exe'), '/$bunfs', '/recursos/client/')
  expect(absSlash.clientDir).toBe(resolve('/recursos/client'))
  expect(absSlash.clientDir.endsWith('/') || absSlash.clientDir.endsWith(sep)).toBe(false)

  expect(layoutOf(false, '/bin/bun', '/repo', '')).toEqual(layoutOf(false, '/bin/bun', '/repo', undefined))
  const exe = join('/juegos', 'amon', 'amon-server.exe')
  expect(layoutOf(true, exe, '/$bunfs', '')).toEqual(layoutOf(true, exe, '/$bunfs', undefined))
})

test('AMON_CLIENT relativo con barra final sirve index.html a través de staticPath', () => {
  const dir = mkdtempSync(join(process.cwd(), '.amon-layout-test-'))
  try {
    writeFileSync(join(dir, 'index.html'), '<h1>amon</h1>')
    const relWithSlash = `${relative(process.cwd(), dir)}/`
    const layout = layoutOf(false, '/bin/bun', '/repo', relWithSlash)
    const index = staticPath(layout.clientDir, '/')
    expect(index).toBe(join(dir, 'index.html'))
    if (index === null) throw new Error('expected index path')
    expect(readFileSync(index, 'utf8')).toBe('<h1>amon</h1>')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('IP de la red: primero la de la casa, al final las virtuales; sin internas, IPv6 ni placas sin red', () => {
  const ip = (address: string, family: 'IPv4' | 'IPv6' = 'IPv4', internal = false) =>
    ({ address, family, internal, netmask: '', mac: '', cidr: null, scopeid: 0 }) as NetworkInterfaceInfo
  expect(lanAddresses({
    'vEthernet (WSL)': [ip('172.20.0.1')],
    'VirtualBox Host-Only': [ip('192.168.56.1')],
    lo: [ip('127.0.0.1', 'IPv4', true)],
    Bluetooth: [ip('169.254.3.4')],
    Ethernet: [ip('fe80::1', 'IPv6'), ip('10.0.0.5')],
    'Wi-Fi': [ip('192.168.0.10')],
    nada: undefined,
  })).toEqual(['192.168.0.10', '10.0.0.5', '192.168.56.1', '172.20.0.1'])
})
