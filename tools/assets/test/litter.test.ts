/** La lámina del suelo del bosque: el juego recorta donde la herramienta puso cada cosa. */
import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import sharp from 'sharp'
import { LITTER_FILE, LITTER_SIZE, REGIONS } from '../src/litter.ts'
import { ASSETS_DIR, REPO_DIR } from '../src/paths.ts'

const blood = await Bun.file(join(REPO_DIR, 'blood/nature/ground_sheet.blood')).text()
const all = Object.values(REGIONS).flat()

describe('lámina del suelo del bosque', () => {
  test('los recortes de Blood son los mismos', () => {
    const fixed = { LEAF_MAT: 'leaves', NEEDLE_MAT: 'needles', MOSS_MAT: 'moss', CAP_TOP: 'cap', CAP_GILLS: 'gills', BARK_STRIP: 'bark' } as const
    for (const [name, region] of Object.entries(fixed)) {
      const { x, y, w, h } = REGIONS[region][0]!
      expect(blood).toContain(`const ${name}: Region = Region { x: ${x}.0, y: ${y}.0, w: ${w}.0, h: ${h}.0 }`)
    }
    const step = (list: readonly { x: number; y: number }[], i: number, key: 'x' | 'y'): number => list[i]![key] - list[0]![key]
    const { frond, leaf, sprig } = REGIONS
    expect(blood).toContain(`x: ${step(frond, 1, 'x')}.0 * (k % ${frond.length}).to_f64(), y: ${frond[0]!.y}.0, w: ${frond[0]!.w}.0, h: ${frond[0]!.h}.0`)
    expect(blood).toContain(`x: ${leaf[0]!.x}.0 + ${step(leaf, 1, 'x')}.0 * (k % 4).to_f64(), y: ${leaf[0]!.y}.0 + ${step(leaf, 4, 'y')}.0 * (k % ${leaf.length} / 4).to_f64(), w: ${leaf[0]!.w}.0, h: ${leaf[0]!.h}.0`)
    expect(blood).toContain(`x: ${sprig[0]!.x}.0, y: ${sprig[0]!.y}.0 + ${step(sprig, 1, 'y')}.0 * (k % ${sprig.length}).to_f64(), w: ${sprig[0]!.w}.0, h: ${sprig[0]!.h}.0`)
  })

  test('ninguno se pisa con otro ni se sale, y hay aire entre ellos', () => {
    for (const [i, a] of all.entries()) {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= LITTER_SIZE && a.y + a.h <= LITTER_SIZE).toBe(true)
      for (const b of all.slice(i + 1)) expect(a.x + a.w + 16 <= b.x || b.x + b.w + 16 <= a.x || a.y + a.h + 16 <= b.y || b.y + b.h + 16 <= a.y).toBe(true)
    }
  })

  test('cada recorte tiene algo, y lo de afuera es transparente', async () => {
    const { data, info } = await sharp(join(ASSETS_DIR, LITTER_FILE)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    expect([info.width, info.height]).toEqual([LITTER_SIZE, LITTER_SIZE])
    const inside = new Uint8Array(LITTER_SIZE * LITTER_SIZE)
    for (const r of all) {
      let seen = 0
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { inside[y * LITTER_SIZE + x] = 1; if (data[(y * LITTER_SIZE + x) * 4 + 3]! > 128) seen++ }
      expect(seen / (r.w * r.h)).toBeGreaterThan(0.2)
    }
    let stray = 0
    for (let i = 0; i < inside.length; i++) if (inside[i] === 0 && data[i * 4 + 3]! > 24) stray++
    expect(stray).toBe(0)
  })
})
