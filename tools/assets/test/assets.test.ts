import { describe, expect, test } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { CREDITS, creditsMarkdown, matches } from '../src/credits.ts'
import { ICON_SIZE, MAX_ICONS_BYTES, RENDERED_ICONS, SHEET_ICONS } from '../src/icons.ts'
import { MAX_FILE_BYTES, MAX_TOTAL_BYTES, MODELS } from '../src/limits.ts'
import { MANIFEST_PATH, type Manifest, buildManifest, imageSize, listAssets } from '../src/manifest.ts'
import { ASSETS_DIR } from '../src/paths.ts'
import { TERRAIN, TERRAIN_SIZE } from '../src/terrain.ts'

const manifest = (await Bun.file(MANIFEST_PATH).json()) as Manifest
const files = listAssets()

describe('créditos', () => {
  test('cada archivo tiene su fila completa', () => {
    expect(files.filter((path) => !CREDITS.some((credit) => matches(credit.pattern, path)))).toEqual([])
    for (const credit of CREDITS) {
      expect(credit.author).not.toBe('')
      expect(credit.license).toContain('CC0')
    }
  })

  test('ninguna fila sobra y el .md está al día', async () => {
    expect(CREDITS.filter((credit) => !files.some((path) => matches(credit.pattern, path)))).toEqual([])
    const markdown = await Bun.file(join(ASSETS_DIR, 'CREDITOS.md')).text()
    expect(markdown.replaceAll('\r\n', '\n')).toBe(creditsMarkdown())
  })
})

describe('pesos y manifiesto', () => {
  test('respeta los topes de peso', () => {
    const sizes = files.map((path) => statSync(join(ASSETS_DIR, path)).size)
    expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_FILE_BYTES)
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(MAX_TOTAL_BYTES)
  })

  test('el manifiesto coincide con lo que hay en disco', async () => {
    expect(JSON.parse(JSON.stringify(await buildManifest()))).toEqual(manifest)
  })
})

describe('terreno', () => {
  test('las 8 capas existen y miden lo mismo', async () => {
    expect(manifest.terrain.order).toEqual([
      'grass', 'dryGrass', 'dirt', 'forestFloor', 'gravel', 'rock', 'sand', 'snow',
    ])
    for (const name of Object.keys(TERRAIN)) {
      for (const map of ['color', 'normal', 'orm']) {
        const size = await imageSize(join(ASSETS_DIR, 'terrain', `${name}_${map}.webp`))
        expect(size).toEqual({ width: TERRAIN_SIZE, height: TERRAIN_SIZE })
      }
    }
  })
})

test('íconos: están todos, cuadrados, con fondo transparente y livianos', async () => {
  let bytes = 0
  for (const name of [...SHEET_ICONS, ...RENDERED_ICONS]) {
    const path = join(ASSETS_DIR, 'icons', `${name}.webp`)
    expect(await imageSize(path)).toEqual({ width: ICON_SIZE, height: ICON_SIZE })
    const { data } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const alpha = (x: number, y: number): number => data[(y * ICON_SIZE + x) * 4 + 3] ?? 255
    const last = ICON_SIZE - 1
    expect([alpha(0, 0), alpha(last, 0), alpha(0, last), alpha(last, last)].filter((a) => a < 8).length).toBeGreaterThanOrEqual(2)
    bytes += statSync(path).size
  }
  expect(bytes).toBeLessThanOrEqual(MAX_ICONS_BYTES)
})

describe('modelos', () => {
  for (const [path, spec] of Object.entries(MODELS)) {
    test(path, () => {
      const model = manifest.models[path]
      if (!model) throw new Error(`Falta ${path}`)
      expect(model.lods.map((lod) => lod.name)).toEqual(spec.limits.map((_, level) => `LOD${level}`))
      model.lods.forEach((lod, level) => {
        expect(lod.triangles).toBeGreaterThan(0)
        expect(lod.triangles).toBeLessThanOrEqual(spec.limits[level] ?? 0)
      })
      if (spec.maxMaterials) expect(model.materials.length).toBeLessThanOrEqual(spec.maxMaterials)
      if (spec.clips) expect([...model.clips].sort()).toEqual([...spec.clips].sort())
      if (spec.impostor) {
        expect(model.impostor?.views).toBe(8)
        for (const image of [model.impostor?.color, model.impostor?.normal]) {
          expect(existsSync(join(ASSETS_DIR, image ?? '-'))).toBe(true)
        }
      }
    })
  }
})
