/**
 * Casos de `amon.nature` sacados del cliente TypeScript de hoy: dispersión, luces por hora, formas simples y las
 * matrices de los Workers (el pasto ya no es el mismo: se prueba en `ground_tests.blood`). Escribe `casos.txt` al lado. Desde la raíz: `bun blood/nature/pruebas/casos.ts`.
 */
import { writeFileSync } from 'node:fs'
import { Scene, PerspectiveCamera } from '../../../client/node_modules/three/build/three.module.js'
import type { BufferGeometry, DataTexture } from '../../../client/node_modules/three/build/three.module.js'
import { skyRadiance, sunTransmittance } from '../../../client/src/render/world/scattering.ts'
import type { Vec3 } from '../../../client/src/render/world/scattering.ts'
import { Sky, createSkyTable, sunDirection } from '../../../client/src/render/world/sky.ts'
import { fallbackModel } from '../../../client/src/render/world/models.ts'
import { PROP_KINDS } from '../../../shared/src/worldgen/index.ts'
import { Cases, bytes, f, list, n } from '../../golden/gen/formato.ts'
import * as mundo from '../../mundo/index.ts'
import { Vector3 } from '../../../client/node_modules/three/build/three.module.js'

const cases = new Cases('nature', ['Generado por blood/nature/pruebas/casos.ts.'])
const HOURS = [0, 0.05, 0.2, 0.24, 0.255, 0.27, 0.3, 0.4, 0.5, 0.62, 0.7, 0.73, 0.75, 0.77, 0.8, 0.93]

for (const day of HOURS) {
  const s = sunDirection(day, new Vector3())
  cases.add('sun_direction', [f(day)], [f(s.x), f(s.y), f(s.z)])
  for (const [yaw, up] of [[0, 0.08], [1, 0.3], [2.5, 0.02], [4, 0.8], [5.5, -0.2], [0.3, 0.999]] as const) {
    const side = Math.sqrt(1 - up * up)
    const dir: Vec3 = [Math.sin(yaw) * side, up, Math.cos(yaw) * side]
    const out = skyRadiance(dir, [s.x, s.y, s.z], [0, 0, 0])
    cases.add('sky_radiance', [...dir, s.x, s.y, s.z].map(f), out.map(f))
  }
  cases.add('sun_transmittance', [f(s.y)], sunTransmittance(s.y, [0, 0, 0]).map(f))
}

/** Luces de un cielo terminado a esa hora, y una fila de su tabla. */
const table: DataTexture = createSkyTable()
const sky = new Sky(new Scene(), 'medium', { skyTable: { value: table }, noise: { value: table }, time: { value: 0 } })
for (const day of HOURS) {
  sky.setDay(day)
  sky.finishTable()
  const yaw = day * 17
  sky.update(new PerspectiveCamera(), yaw)
  const { ambient, keyDirection: d, keyColor: k, fog } = sky
  const u = (sky as unknown as { dome: { material: { uniforms: Record<string, { value: unknown }> } } }).dome.material.uniforms
  const c = (name: string): number[] => (u[name]!.value as { toArray(): number[] }).toArray()
  cases.add('light', [f(day), f(yaw)], [
    ...d.toArray(), ...k.toArray(), ...ambient.color.toArray(), ...ambient.groundColor.toArray(), ...fog.color.toArray(), fog.near, fog.far, sky.exposure,
    ...c('moonDir'), ...c('sunColor'), u['night']!.value as number, ...c('cloudLight'), ...c('cloudDark'),
  ].map(f))
  const linear = (sky as unknown as { linear: Float32Array }).linear
  for (const row of [3, 23, 26, 40]) cases.add('table_row', [f(day), n(row)], [list([...linear.subarray(row * 192, row * 192 + 192)], f)])
}

const flat = (g: BufferGeometry, name: string): Float32Array => {
  const whole = g.index ? g.toNonIndexed() : g
  return new Float32Array(whole.getAttribute(name).array)
}
const raw = (v: Float32Array): string => bytes(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))
PROP_KINDS.forEach((name, kind) => {
  const model = fallbackModel(name)
  model.lods.forEach((parts, level) => parts.forEach((part, i) => {
    cases.add('simple_part', [n(kind), n(2 - level), n(i)], [
      raw(flat(part.geometry, 'position')), raw(flat(part.geometry, 'normal')),
      part.geometry.getAttribute('sway') ? raw(flat(part.geometry, 'sway')) : '-', ...part.material.color.toArray().map(f), f(part.material.roughness),
    ])
  }))
})

// El Worker de verdad, con un `self` de mentira y sobre el mundo de Blood: los objetos son otros, las matrices se arman igual.
Bun.plugin({ name: 'mundo de Blood', setup(build) { build.module('@amon/shared/worldgen', () => ({ exports: { ...mundo, worldFromGlobals: () => { throw new Error('acá el mundo se pide con create') } }, loader: 'object' })) } })
let last: Record<string, unknown> = {}
const self = { postMessage: (m: Record<string, unknown>) => { last = m }, onmessage: (_: unknown): void => {} }
Object.assign(globalThis, { self })
await import('../../../client/src/workers/world.worker.ts')
const ask = (data: unknown): Record<string, unknown> => { self.onmessage({ data }); return last }
const WORLD = { seed: 7, size: 2048 }
ask({ type: 'create', params: WORLD })
for (const [sx, sz] of [[10, 12], [16, 16], [19, 9], [22, 14], [13, 20], [8, 17]] as const) {
  const { matrices } = ask({ type: 'sector', id: 1, sx, sz }) as { matrices: Float32Array }
  cases.add('prop_matrices', [n(sx), n(sz)], [raw(matrices)])
}
writeFileSync(new URL('casos.txt', import.meta.url), cases.text())
for (const [name, count] of cases.counts) console.log(name, count)
