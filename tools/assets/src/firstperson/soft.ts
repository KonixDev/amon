/** Dibujante por programa, sin Chrome ni Blender: para mirar agarres mientras se ajustan. */
import sharp from 'sharp'
import { Matrix4, Vector3 } from 'three'
import type { Geometry } from './source.ts'

export interface Picture { data: Uint8Array; side: number }
export const picture = async (image: Uint8Array, side = 512): Promise<Picture> => ({ data: new Uint8Array(await sharp(image).resize(side, side, { fit: 'fill' }).removeAlpha().raw().toBuffer()), side })

export interface Body {
  geometry: Geometry
  /** De la malla al mundo, punto por punto. */
  move: (vertex: number, position: Vector3, normal: Vector3) => void
  color: Picture | readonly [number, number, number]
}
export interface View { eye: Vector3; target: Vector3; fov: number; width: number; height: number }
const NEAR = 0.02, BACK = [118, 128, 112] as const
const SUN = new Vector3(-0.5, 0.8, 0.45).normalize(), FILL = new Vector3(0.7, 0.2, 0.6).normalize()

export function draw(bodies: readonly Body[], { eye, target, fov, width, height }: View): Uint8Array {
  const rgb = new Uint8Array(width * height * 3), depth = new Float32Array(width * height).fill(Infinity)
  for (let i = 0; i < rgb.length; i++) rgb[i] = BACK[i % 3] ?? 0
  const camera = new Matrix4().lookAt(eye, target, new Vector3(0, 1, 0)).setPosition(eye).invert(), focus = height / 2 / Math.tan(fov * Math.PI / 360)
  const p = new Vector3(), n = new Vector3()
  for (const { geometry, move, color } of bodies) {
    const count = geometry.position.length / 3, seen = new Float32Array(count * 3), light = new Float32Array(count)
    for (let v = 0; v < count; v++) {
      p.fromArray(geometry.position, v * 3); n.fromArray(geometry.normal, v * 3)
      move(v, p, n)
      n.normalize()
      light[v] = 0.42 + 0.16 * n.y + 0.75 * Math.max(0, n.dot(SUN)) + 0.3 * Math.max(0, n.dot(FILL))
      p.applyMatrix4(camera)
      seen.set([width / 2 - p.x / p.z * focus, height / 2 + p.y / p.z * focus, -p.z], v * 3)
    }
    const at = (v: number, k: number): number => seen[v * 3 + k] ?? 0
    for (let t = 0; t < geometry.index.length; t += 3) {
      const [a = 0, b = 0, c = 0] = geometry.index.slice(t, t + 3)
      const za = at(a, 2), zb = at(b, 2), zc = at(c, 2)
      if (za < NEAR || zb < NEAR || zc < NEAR) continue
      const ax = at(a, 0), ay = at(a, 1), bx = at(b, 0), by = at(b, 1), cx = at(c, 0), cy = at(c, 1), area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
      if (Math.abs(area) < 1e-6) continue
      const right = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), bottom = Math.min(height - 1, Math.floor(Math.max(ay, by, cy) - 0.5))
      for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)); y <= bottom; y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)); x <= right; x++) {
        const px = x + 0.5 - ax, py = y + 0.5 - ay, wb = (px * (cy - ay) - (cx - ax) * py) / area, wc = ((bx - ax) * py - px * (by - ay)) / area, wa = 1 - wb - wc
        if (wa < 0 || wb < 0 || wc < 0) continue
        const z = 1 / (wa / za + wb / zb + wc / zc), i = y * width + x
        if (z >= (depth[i] ?? 0)) continue
        depth[i] = z
        const ka = wa / za * z, kb = wb / zb * z, kc = wc / zc * z, shade = ka * (light[a] ?? 0) + kb * (light[b] ?? 0) + kc * (light[c] ?? 0)
        let texel: ArrayLike<number> = [0, 0, 0], from = 0
        if ('side' in color) {
          const uv = (k: number): number => { const one = ka * (geometry.uv[a * 2 + k] ?? 0) + kb * (geometry.uv[b * 2 + k] ?? 0) + kc * (geometry.uv[c * 2 + k] ?? 0); return Math.min(color.side - 1, Math.floor((one - Math.floor(one)) * color.side)) }
          texel = color.data; from = (uv(1) * color.side + uv(0)) * 3
        } else texel = color
        for (let k = 0; k < 3; k++) rgb[i * 3 + k] = Math.min(255, 255 * Math.min(1, (texel[from + k] ?? 0) / 255 * shade) ** 0.8)
      }
    }
  }
  return rgb
}

export interface Tile { label: string; rgb: Uint8Array }
export async function sheet(tiles: readonly Tile[], width: number, height: number, columns: number, out: string): Promise<void> {
  const label = 18
  await sharp({ create: { width: columns * (width + 4), height: Math.ceil(tiles.length / columns) * (height + label), channels: 3, background: '#20241c' } }).composite(tiles.flatMap((tile, i) => {
    const left = (i % columns) * (width + 4), top = Math.floor(i / columns) * (height + label)
    return [
      { input: Buffer.from(tile.rgb), raw: { width, height, channels: 3 as const }, left, top: top + label },
      { input: Buffer.from(`<svg width="${width}" height="${label}"><text x="4" y="13" font-size="12" font-family="sans-serif" fill="#fff">${tile.label.replace(/[<&]/g, ' ')}</text></svg>`), left, top },
    ]
  })).jpeg({ quality: 88 }).toFile(out)
}
