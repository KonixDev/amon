/**
 * El aspecto de taller de las armas caseras: óxido, veta de madera, cordones de soldadura y alambre, pintados sobre los mapas del
 * autor. Se pinta en el espacio del arma y no en el de la textura: así no hay costuras y la veta corre a lo largo de la culata.
 */
import { join } from 'node:path'
import sharp from 'sharp'
import { Vector3 } from 'three'
import type { Skinned } from './convert.ts'
import { noise, step } from './wear.ts'

type Range = readonly [number, number]
/** Un anillo de alambre, soldadura o trapo alrededor del eje `Z` del arma, en centímetros. */
export interface Band { kind: 'wire' | 'weld' | 'cloth'; z: Range; y?: Range; x?: Range }
export interface Look {
  /** Cuánto del metal está oxidado, de 0 a 1. */
  rust: number
  /** Cuánto se apaga el metal del autor, y hacia qué color: el bronce pasa a fierro. */
  iron?: { mix: number; tone: readonly [number, number, number] }
  /** Lo que no es metal pasa a madera de cajón; sin esto, solo se gasta. */
  wood?: { tone: readonly [number, number, number]; mix: number }
  /** Rectángulos de la hoja (0 a 1) que no se tocan: el cartucho. */
  keep?: ReadonlyArray<readonly [number, number, number, number]>
  bands?: readonly Band[]
}

const fbm = (x: number, y: number, z: number): number => noise(x, y, z) * 0.5 + noise(x * 2.1, y * 2.1, z * 2.1) * 0.27 + noise(x * 4.3, y * 4.3, z * 4.3) * 0.15 + noise(x * 8.7, y * 8.7, z * 8.7) * 0.08
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** Qué punto del arma cae en cada texel, en centímetros. `NaN`: ninguno. */
function positionsOnSheet(mesh: Pick<Skinned, 'position' | 'uv' | 'index'>, size: number): Float32Array {
  const out = new Float32Array(size * size * 3).fill(NaN), { position: P, uv: U, index: I } = mesh
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] ?? 0, I[t + 1] ?? 0, I[t + 2] ?? 0]
    const [ax, ay, bx, by, cx, cy] = [a, b, c].flatMap((v) => [(U[v * 2] ?? 0) * size, (U[v * 2 + 1] ?? 0) * size]) as [number, number, number, number, number, number]
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
    if (Math.abs(area) < 1e-9) continue
    // Un texel de más por lado: lo que el filtro toma del borde también tiene que estar pintado.
    const reach = 1.5 * Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by), Math.hypot(ax - cx, ay - cy)) / Math.abs(area)
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy) - 1)); y <= Math.min(size - 1, Math.max(ay, by, cy) + 1); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 1)); x <= Math.min(size - 1, Math.max(ax, bx, cx) + 1); x++) {
      const px = x + 0.5, py = y + 0.5
      const wb = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / area, wc = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / area, wa = 1 - wb - wc
      const at = (y * size + x) * 3, inside = wa >= 0 && wb >= 0 && wc >= 0
      if (!inside && (Math.min(wa, wb, wc) < -reach || !Number.isNaN(out[at] ?? NaN))) continue
      for (let k = 0; k < 3; k++) out[at + k] = 100 * (wa * (P[a * 3 + k] ?? 0) + wb * (P[b * 3 + k] ?? 0) + wc * (P[c * 3 + k] ?? 0))
    }
  }
  return out
}

const inside = (range: Range | undefined, value: number): boolean => range === undefined || (value >= range[0] && value <= range[1])

/** Rehace `<as>.color|normal|orm.png` de `dir`. */
export async function weather(dir: string, as: string, mesh: Pick<Skinned, 'position' | 'uv' | 'index'>, look: Look, size = 2048): Promise<void> {
  const open = async (kind: string): Promise<Uint8Array> => new Uint8Array(await sharp(join(dir, `${as}.${kind}.png`)).resize(size, size, { fit: 'fill' }).removeAlpha().raw().toBuffer())
  const [color, normal, orm] = await Promise.all([open('color'), open('normal'), open('orm')])
  const where = positionsOnSheet(mesh, size), height = new Float32Array(size * size), p = new Vector3()
  const lin = (v: number): number => Math.pow(v / 255, 2.2), out = (v: number): number => Math.min(255, Math.max(0, Math.round(255 * Math.pow(Math.max(0, v), 1 / 2.2))))
  for (let i = 0; i < size * size; i++) {
    const o = i * 3, x = where[o] ?? NaN
    if (Number.isNaN(x)) continue
    const u = (i % size) / size, v = Math.floor(i / size) / size
    if (look.keep?.some(([u0, v0, u1, v1]) => u >= u0 && u <= u1 && v >= v0 && v <= v1)) continue
    p.set(x, where[o + 1] ?? 0, where[o + 2] ?? 0)
    let r = lin(color[o] ?? 0), g = lin(color[o + 1] ?? 0), b = lin(color[o + 2] ?? 0)
    let ao = (orm[o] ?? 255) / 255, rough = (orm[o + 1] ?? 128) / 255, metal = (orm[o + 2] ?? 0) / 255, bump = 0
    const light = r * 0.3 + g * 0.59 + b * 0.11, isMetal = step(0.35, 0.65, metal)
    if (look.wood && isMetal < 1) {
      // Veta a lo largo, tablas distintas y nudos.
      const warp = fbm(p.x * 0.35, p.y * 0.35, p.z * 0.06) * 6, rings = noise(p.x * 1.4 + warp, p.y * 1.4 + warp, p.z * 0.09)
      const grain = noise(p.x * 16, p.y * 16, p.z * 0.7), dirt = fbm(p.x * 0.5 + 7, p.y * 0.5, p.z * 0.35)
      const shade = (0.62 + 0.55 * rings) * (0.72 + 0.4 * grain) * lerp(0.55, 1.15, step(0.3, 0.65, dirt)) * lerp(0.6, 1.1, step(0.01, 0.12, light))
      const mix = look.wood.mix * (1 - isMetal), [wr, wg, wb] = look.wood.tone
      r = lerp(r, wr * shade, mix); g = lerp(g, wg * shade, mix); b = lerp(b, wb * shade * lerp(1, 0.85, rings), mix)
      rough = lerp(rough, 0.62 + 0.25 * dirt, mix); bump += mix * (grain - 0.5) * 0.012
    }
    if (isMetal > 0) {
      if (look.iron) {
        const { mix, tone: [tr, tg, tb] } = look.iron, level = 0.55 + light * 1.6
        r = lerp(r, tr * level, mix * isMetal); g = lerp(g, tg * level, mix * isMetal); b = lerp(b, tb * level, mix * isMetal)
      }
      // El óxido junta en los rincones y en manchas grandes; adentro, granos.
      const patch = fbm(p.x * 0.55 + 3, p.y * 0.55, p.z * 0.4) + (1 - ao) * 0.35, speck = fbm(p.x * 5, p.y * 5, p.z * 5)
      const amount = isMetal * step(0.72 - look.rust * 0.42, 0.88 - look.rust * 0.36, patch + (speck - 0.5) * 0.45)
      const tone = 0.55 + speck * 0.9, deep = step(0.45, 0.7, speck)
      r = lerp(r, lerp(0.165, 0.075, deep) * tone, amount); g = lerp(g, lerp(0.068, 0.032, deep) * tone, amount); b = lerp(b, lerp(0.028, 0.017, deep) * tone, amount)
      rough = lerp(rough, 0.86, amount * 0.9); metal = lerp(metal, 0.25, amount); bump += amount * (speck - 0.5) * 0.02
      if (amount < 0.4) rough = Math.min(1, rough + 0.08 * speck)
    }
    for (const band of look.bands ?? []) {
      if (!inside(band.z, p.z) || !inside(band.x, p.x) || !inside(band.y, p.y)) continue
      const from = p.z - band.z[0], wide = band.z[1] - band.z[0], angle = Math.atan2(p.y - ((band.y?.[0] ?? 0) + (band.y?.[1] ?? 0)) / 2, p.x)
      if (band.kind === 'wire') {
        const turnWide = 0.2, s = (from + angle * turnWide / (2 * Math.PI)) / turnWide, across = s - Math.floor(s), round = Math.sqrt(Math.max(0, 1 - (across * 2 - 1) ** 2))
        const old = fbm(p.x * 3, p.y * 3, p.z * 3), shine = 0.115 * (0.3 + 1.0 * round) * lerp(1, 0.55, step(0.45, 0.65, old))
        r = shine * lerp(1, 1.5, step(0.5, 0.65, old)); g = shine * 0.93; b = shine * 0.84
        rough = 0.5 + 0.3 * old; metal = 0.85; ao = 0.25 + 0.75 * round; bump = 0.06 + 0.09 * round
      } else if (band.kind === 'weld') {
        // Un cordón hecho a mano: escamas parejas a medias, quemado alrededor.
        const wave = (noise(angle * 3, band.z[0], 1) - 0.5) * wide * 0.35, off = Math.abs(from - wide / 2 - wave) / (wide * 0.32)
        const burnt = 1 - step(0.7, 1.55, off), scale = (angle * 9 + off * off * 0.5 + noise(angle * 5, 2, 7) * 0.8) % 1, core = 1 - step(0.75, 1, off)
        r = lerp(r, 0.035, burnt * 0.75); g = lerp(g, 0.032, burnt * 0.75); b = lerp(b, 0.036, burnt * 0.75)
        const level = 0.10 + 0.16 * Math.abs(scale)
        r = lerp(r, level * 1.05, core); g = lerp(g, level * 0.97, core); b = lerp(b, level * 0.92, core)
        rough = lerp(rough, 0.42, core); metal = lerp(metal, 0.95, core); bump += core * (0.10 * Math.sqrt(Math.max(0, 1 - off * off)) + 0.03 * Math.abs(scale))
      } else {
        const s = (from + p.y * 0.18 + p.x * 0.12) / 0.9, across = s - Math.floor(s), weave = 0.5 + 0.25 * Math.sin(p.z * 60) + 0.25 * Math.sin((p.x + p.y) * 60), dirt = fbm(p.x, p.y, p.z * 0.8)
        const level = (0.7 + 0.35 * weave) * lerp(0.45, 1.1, dirt) * lerp(0.35, 1, step(0, 0.12, across))
        r = 0.20 * level; g = 0.155 * level; b = 0.10 * level
        rough = 0.95; metal = 0; ao = lerp(0.5, 1, step(0, 0.15, across)); bump = 0.05 + 0.03 * across + 0.006 * weave
      }
    }
    color[o] = out(r); color[o + 1] = out(g); color[o + 2] = out(b)
    orm[o] = Math.round(ao * 255); orm[o + 1] = Math.round(Math.min(1, rough) * 255); orm[o + 2] = Math.round(metal * 255)
    height[i] = bump
  }
  // El relieve pintado, sumado al del autor. Cuántos centímetros mide un texel se saca de la propia hoja.
  for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) {
    const i = y * size + x, here = i * 3, right = here + 3, below = here + size * 3
    if (Number.isNaN(where[here] ?? NaN) || Number.isNaN(where[right] ?? NaN) || Number.isNaN(where[below] ?? NaN)) continue
    const wide = Math.hypot((where[right] ?? 0) - (where[here] ?? 0), (where[right + 1] ?? 0) - (where[here + 1] ?? 0), (where[right + 2] ?? 0) - (where[here + 2] ?? 0))
    const tall = Math.hypot((where[below] ?? 0) - (where[here] ?? 0), (where[below + 1] ?? 0) - (where[here + 1] ?? 0), (where[below + 2] ?? 0) - (where[here + 2] ?? 0))
    if (wide < 1e-4 || tall < 1e-4 || wide > 0.3 || tall > 0.3) continue
    const dx = ((height[i + 1] ?? 0) - (height[i] ?? 0)) / wide, dy = ((height[i + size] ?? 0) - (height[i] ?? 0)) / tall
    if (Math.abs(dx) + Math.abs(dy) < 0.01) continue
    let nx = (normal[here] ?? 128) / 127.5 - 1 - Math.max(-1.5, Math.min(1.5, dx)), ny = (normal[here + 1] ?? 128) / 127.5 - 1 + Math.max(-1.5, Math.min(1.5, dy)), nz = (normal[here + 2] ?? 255) / 127.5 - 1
    const long = Math.hypot(nx, ny, nz); nx /= long; ny /= long; nz /= long
    normal[here] = Math.round((nx + 1) * 127.5); normal[here + 1] = Math.round((ny + 1) * 127.5); normal[here + 2] = Math.round((nz + 1) * 127.5)
  }
  await Promise.all(([['color', color], ['normal', normal], ['orm', orm]] as const).map(async ([kind, data]) => {
    await sharp(data, { raw: { width: size, height: size, channels: 3 } }).png({ compressionLevel: 3 }).toFile(join(dir, `${as}.${kind}.png`))
  }))
}
