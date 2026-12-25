import type { NetworkInterfaceInfo } from 'node:os'

const VIRTUAL = /vethernet|wsl|virtualbox|vmware|hyper-v|docker|tailscale|zerotier|^(utun|bridge|veth|br-|tun|tap)/i

function rank(name: string, address: string): number {
  const home = address.startsWith('192.168.') ? 0 : address.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(address) ? 2 : 3
  return home + (VIRTUAL.test(name) ? 10 : 0)
}

/** IPv4 de esta PC para pasarle a otro: primero la de la red de la casa, al final las de máquinas virtuales y VPN. */
export function lanAddresses(interfaces: Readonly<Record<string, readonly NetworkInterfaceInfo[] | undefined>>): string[] {
  return Object.entries(interfaces)
    .flatMap(([name, list]) => (list ?? []).map((info) => ({ name, info })))
    // 169.254: placa sin red.
    .filter(({ info }) => info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.'))
    .map(({ name, info }) => ({ address: info.address, rank: rank(name, info.address) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ address }) => address)
}
