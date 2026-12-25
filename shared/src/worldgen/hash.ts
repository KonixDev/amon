import type { SectorData } from './types.ts'

function fnv(h: number, data: Uint8Array | Float32Array): number {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193)
  return h
}

/** FNV-1a de 32 bits sobre todos los bytes del sector (little-endian, como toda máquina que soportamos). */
export function hashSector(data: SectorData): number {
  let h = fnv(0x811c9dc5, data.heights)
  h = fnv(h, data.materials)
  const p = data.props
  h = fnv(h, p.kind)
  h = fnv(h, p.x)
  h = fnv(h, p.y)
  h = fnv(h, p.z)
  h = fnv(h, p.yaw)
  h = fnv(h, p.scale)
  return h >>> 0
}
