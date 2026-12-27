import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { ASSETS_DIR } from '../src/paths.ts'
import { TILTS, isWrong, readSite, seenFromBehind } from '../src/site-check.ts'
import type { SiteMesh } from '../src/site-check.ts'
import { SITE_MODELS } from '../src/sites.ts'

/** Un cubo de 4 m apoyado en el piso; `inside` = con las caras para adentro. */
function cube(inside: boolean, double = false): SiteMesh {
  const corners: number[] = []
  for (const axis of [0, 1, 2]) {
    for (const way of [-1, 1]) {
      const at = (a: number, b: number): number[] => {
        const p = [0, 0, 0]
        p[axis] = way * 2
        p[(axis + 1) % 3] = a * way * 2
        p[(axis + 2) % 3] = b * 2
        return [p[0]!, p[1]! + 2, p[2]!]
      }
      const square = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)]
      for (const i of inside ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) corners.push(...square[i]!)
    }
  }
  const count = corners.length / 9
  return { corners: Float32Array.from(corners), double: new Uint8Array(count).fill(double ? 1 : 0), part: new Uint16Array(count), parts: ['cubo'] }
}

describe('sitios vistos de afuera', () => {
  test('el medidor distingue un cubo de uno dado vuelta', () => {
    for (const tilt of TILTS) {
      expect(seenFromBehind(cube(false), tilt).share).toBe(0)
      // No llega a 1: junto a las aristas, la cara del fondo está a menos de lo que se perdona por chapa.
      expect(seenFromBehind(cube(true), tilt).share).toBeGreaterThan(0.9)
      expect(seenFromBehind(cube(true, true), tilt).share).toBe(0)
    }
  })

  for (const name of SITE_MODELS) {
    test(`${name}: ninguna pared ni montón al revés, de cerca y de lejos`, async () => {
      const wrong: string[] = []
      for (const level of [0, 1] as const) {
        const mesh = await readSite(join(ASSETS_DIR, 'models', 'sites', `${name}.glb`), level)
        expect(mesh.part.length).toBeGreaterThan(1000)
        for (const tilt of TILTS) {
          for (const [part, area, share] of seenFromBehind(mesh, tilt, 8, 0.4).parts) {
            if (isWrong(area, share)) wrong.push(`nivel ${level}, a ${tilt} rad: ${part}, ${area.toFixed(1)} m², ${(share * 100).toFixed(0)} %`)
          }
        }
      }
      expect(wrong).toEqual([])
    }, 60_000)
  }
})
