import { describe, expect, test } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ItemId } from '@amon/shared/protocol'
import sharp from 'sharp'
import { CREDITS, creditsMarkdown, matches } from '../src/credits.ts'
import { ICON_SIZE, MAX_ICONS_BYTES, RENDERED_ICONS, SHEET_NAMES } from '../src/icons.ts'
import { isLook, looksOf } from '../src/items.ts'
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
      // Las tipografías son OFL, el cuerpo del jugador MIT y las dos pantallas del menú, propias: también se pueden usar.
      expect(['CC0', 'SIL OFL', 'MIT', 'Propia del proyecto'].filter((known) => credit.license.includes(known))).not.toEqual([])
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
  test('las 8 capas del mundo y la de canto rodado existen y miden lo mismo', async () => {
    expect(manifest.terrain.order).toEqual([
      'grass', 'dryGrass', 'dirt', 'forestFloor', 'gravel', 'rock', 'sand', 'snow', 'pebbles',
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
  for (const name of [...SHEET_NAMES, ...RENDERED_ICONS]) {
    const path = join(ASSETS_DIR, 'icons', `${name}.webp`)
    expect(await imageSize(path)).toEqual({ width: ICON_SIZE, height: ICON_SIZE })
    const { data } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const alpha = (x: number, y: number): number => data[(y * ICON_SIZE + x) * 4 + 3] ?? 255
    const last = ICON_SIZE - 1
    expect([alpha(0, 0), alpha(last, 0), alpha(0, last), alpha(last, last)].filter((a) => a < 8).length).toBeGreaterThanOrEqual(2)
    bytes += statSync(path).size
  }
  expect(bytes).toBeLessThanOrEqual(MAX_ICONS_BYTES)
  expect(files.filter((path) => path.startsWith('icons/')).length).toBe(SHEET_NAMES.length + RENDERED_ICONS.length)
})

test('cada objeto del juego tiene su ícono', () => {
  const special: Readonly<Record<string, string>> = { Ammo9mm: 'ammo', Pistol9mm: 'pistol', StonePickaxe: 'pickaxe', BoltRifle: 'rifle' }
  const icons = Object.keys(ItemId).filter((name) => name !== 'None').map((name) =>
    `icons/${special[name] ?? name.replace(/(?<=[a-z])(?=[A-Z\d])/g, '_').toLowerCase()}.webp`)
  expect(files.filter((path) => path.startsWith('icons/'))).toEqual(icons.sort())
})

describe('etapa 2', () => {
  const items = Object.entries(MODELS).filter(([, spec]) => spec.script)

  test('los materiales de cada receta son los del archivo', () => {
    for (const [path] of items) {
      const name = path.replace(/^.*\/|\.glb$/g, '')
      expect([name, ...(manifest.models[path]?.materials ?? []).filter(isLook).sort()]).toEqual([name, ...looksOf(name)])
    }
  })

  test('el dibujo de cada colocable entra en su caja de choque', () => {
    const colliders = items.flatMap(([path, spec]) => (spec.collider ? [{ path, ...spec.collider }] : []))
    expect(colliders.length).toBe(14)
    for (const { path, hx, hy, hz, center } of colliders) {
      const box = manifest.models[path]?.box
      if (!box) throw new Error(`Falta ${path}`)
      const [x0 = 0, y0 = 0, z0 = 0] = box.min, [x1 = 0, y1 = 0, z1 = 0] = box.max
      // Apoyado en el piso, con el origen en el centro de la base.
      expect([path, Math.abs(y0) < 0.01, center.y === hy, center.x, center.z]).toEqual([path, true, true, 0, 0])
      // A los costados puede asomar un herraje; arriba, las herramientas de la mesa o una tapa abierta.
      expect([path, Math.max(-x0 - hx, x1 - hx, -z0 - hz, z1 - hz) < 0.12]).toEqual([path, true])
      expect([path, y1 - 2 * hy > -0.1, y1 - 2 * hy < 0.55]).toEqual([path, true, true])
    }
  })

  test('lo nuevo pesa menos de 20 MB', () => {
    expect(items.reduce((sum, [path]) => sum + (manifest.models[path]?.bytes ?? 0), 0)).toBeLessThan(20 * 1024 * 1024)
  })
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
