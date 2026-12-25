import { expect, test } from 'bun:test'
import type { NetworkInterfaceInfo } from 'node:os'
import { join } from 'node:path'
import { layoutOf } from '../src/layout.ts'
import { lanAddresses } from '../src/network.ts'

test('compilado: datos y cliente al lado del ejecutable, y nunca construye', () => {
  const exe = join('/juegos', 'amon', 'amon-server.exe')
  expect(layoutOf(true, exe, '/$bunfs', undefined)).toEqual({
    dataDir: join('/juegos', 'amon', 'data'), clientDir: join('/juegos', 'amon', 'client'), sourceRoot: null,
  })
  expect(layoutOf(true, exe, '/$bunfs', '/recursos/client').clientDir).toBe('/recursos/client')
})

test('desde el código: carpetas del repo', () => {
  expect(layoutOf(false, '/bin/bun', '/repo', undefined)).toEqual({
    dataDir: join('/repo', 'data'), clientDir: join('/repo', 'client/dist'), sourceRoot: '/repo',
  })
  expect(layoutOf(false, '/bin/bun', '/repo', '/otro').sourceRoot).toBeNull()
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
