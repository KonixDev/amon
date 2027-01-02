import { describe, expect, test } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ItemId } from '@amon/shared/protocol'
import sharp from 'sharp'
import { CREDITS, creditsMarkdown, matches } from '../src/credits.ts'
import { BLOQUEADOS, ELEGIDOS } from '../src/elegidos.ts'
import { TILTS, readSite, seenFromBehind } from '../src/site-check.ts'
import { cliffVariantsSource } from '../src/cliffs.ts'
import { ballsSource, stonesSource } from '../src/stones.ts'
import { ARBOLES, STONE_SCALES, VARIANTES, type VariantBox, measureCliffs, measureStones, originalOf, variantBoxesSource } from '../src/variantes.ts'
import { HERRAMIENTAS, originalDe } from '../src/herramientas.ts'
import { SHARED } from '../src/sketchfab.ts'
import { GARMENTS } from '../src/clothes.ts'
import { ARM_ICONS, BLOOD_ICONS, ICON_SIZE, MAX_ICONS_BYTES, RENDERED_ICONS, SHEET_NAMES } from '../src/icons.ts'
import { CC_BY, ORIGINS } from '../src/firstperson/origins.ts'
import { gltfIO } from '../src/glb.ts'
import { GUARD_RANKS } from '../src/guards.ts'
import { FOOD, isLook, looksOf } from '../src/items.ts'
import { MAX_FILE_BYTES, MAX_TOTAL_BYTES, MODELS } from '../src/limits.ts'
import { MANIFEST_PATH, type Manifest, buildManifest, imageSize, listAssets } from '../src/manifest.ts'
import { ASSETS_DIR, REPO_DIR } from '../src/paths.ts'
import { PEOPLE, SKIN_PARTS } from '../src/player.ts'
import { TERRAIN, TERRAIN_SIZE } from '../src/terrain.ts'
import { WILD } from '../src/wild.ts'
import { sourceOf } from '../src/worldarms.ts'
import { WORLD_ARMS, WORLD_DIR } from '../src/worldarms-list.ts'

const manifest = (await Bun.file(MANIFEST_PATH).json()) as Manifest
const files = listAssets()

/** Materiales de cada nivel de detalle: `ruta#LOD1`. */
const lodMaterials = new Map<string, string[]>()
for (const [path, spec] of Object.entries(MODELS)) {
  if (spec.script !== 'security.py') continue
  for (const node of (await (await gltfIO()).read(join(ASSETS_DIR, path))).getRoot().listNodes()) {
    lodMaterials.set(`${path}#${node.getName()}`, (node.getMesh()?.listPrimitives() ?? []).map((p) => p.getMaterial()?.getName() ?? ''))
  }
}

describe('créditos', () => {
  test('cada archivo tiene su fila completa', () => {
    expect(files.filter((path) => !CREDITS.some((credit) => matches(credit.pattern, path)))).toEqual([])
    for (const credit of CREDITS) {
      expect(credit.author).not.toBe('')
      // Las tipografías son OFL y los modelos o imágenes con atribución, CC BY 4.0: también se pueden usar.
      expect(['CC0', 'SIL OFL', CC_BY].filter((known) => credit.license.includes(known))).not.toEqual([])
    }
  })

  test('lo que pide nombrar al autor lleva título, enlace y cambios, y está en los créditos del juego', async () => {
    const shown = await Bun.file(join(REPO_DIR, 'blood/ui/textos.blood')).text()
    const own = CREDITS.filter((credit) => credit.license.includes('CC BY') && credit.author === 'AMON')
    expect(own.length).toBeGreaterThan(0)
    for (const credit of own) {
      expect([credit.pattern, credit.license]).toEqual([credit.pattern, CC_BY])
      expect(credit.pattern.startsWith('ui/')).toBe(true)
    }
    const named = CREDITS.filter((credit) => credit.license.includes('CC BY') && credit.author !== 'AMON')
    expect(named.map((credit) => credit.pattern).sort()).toEqual([
      ...files.filter((path) => /^models\/(firstperson|weapons\/world)\//.test(path) || /^models\/weapons\/(bandage|medkit|syringe)\.glb$/.test(path)),
      ...VARIANTES.filter((variant) => originalOf(variant).licencia === 'CC BY 4.0').map((variant) => variant.target),
      ...ARBOLES.map(({ target }) => target.replace('.glb', '*')),
      ...HERRAMIENTAS.flatMap(({ target }) => [target, target.replace(/^.*\/(.*)\.glb$/, 'icons/$1.webp')]),
      ...ARM_ICONS.filter((name) => name !== 'bow').flatMap((name) => [`icons/${name}.webp`, `ui/engravings/${name}.webp`]),
    ].sort())
    for (const credit of named) {
      expect([credit.pattern, credit.license]).toEqual([credit.pattern, CC_BY])
      expect(credit.origin).toMatch(/^«[^»]+» https:\/\/sketchfab\.com\/(?:3d-)?models\/\S+/)
      expect([credit.pattern, credit.changes.length > 60]).toEqual([credit.pattern, true])
    }
    expect(shown).toContain('creativecommons.org/licenses/by/4.0')
    for (const page of ['bumstrum', 'Lyndschoko', 'MadeByYeshe', 'Moony_State', 'ccransh', 'Tactical_Beard']) expect(shown).toContain(`sketchfab.com/${page}`)
    for (const { title, author } of [...Object.values(ORIGINS), ...Object.values(SHARED)]) expect([title, shown.includes(title), shown.includes(author)]).toEqual([title, true, true])
    for (const { titulo, autor, licencia } of [...[...VARIANTES, ...ARBOLES].map(originalOf), ...HERRAMIENTAS.map(originalDe)]) {
      if (licencia === 'CC BY 4.0') expect([titulo, shown.includes(titulo), shown.includes(autor)]).toEqual([titulo, true, true])
    }
  })

  test('ninguna fila sobra y el .md está al día', async () => {
    expect(CREDITS.filter((credit) => !files.some((path) => matches(credit.pattern, path)))).toEqual([])
    const markdown = await Bun.file(join(ASSETS_DIR, 'CREDITOS.md')).text()
    expect(markdown.replaceAll('\r\n', '\n')).toBe(creditsMarkdown())
  })
})

describe('catálogo C-1739', () => {
  test('los que no se pueden bajar dicen por qué', () => {
    expect(ELEGIDOS.length).toBe(85)
    expect(BLOQUEADOS.length).toBe(18)
    for (const { titulo, fuente } of BLOQUEADOS) expect([titulo, fuente.tipo === 'bloqueado' && fuente.motivo.length > 10]).toEqual([titulo, true])
  })
})

describe('herramientas y explosivos C-1739', () => {
  /** Los puntos del nivel más cercano, de todos sus materiales. */
  const points = async (target: string): Promise<number[][]> => {
    const node = (await (await gltfIO()).read(join(ASSETS_DIR, target))).getRoot().listNodes().find((one) => one.getName() === 'LOD0')
    return (node?.getMesh()?.listPrimitives() ?? []).flatMap((primitive) => {
      const position = primitive.getAttribute('POSITION')
      return Array.from({ length: position?.getCount() ?? 0 }, (_, i) => position?.getElement(i, []) ?? [])
    })
  }
  const span = (all: readonly number[][], k: number): [number, number] => [Math.min(...all.map((p) => p[k]!)), Math.max(...all.map((p) => p[k]!))]

  test('el mango pasa por la mano y la cabeza queda arriba y adelante', async () => {
    for (const { target, make } of HERRAMIENTAS.filter((one) => one.make.grip)) {
      const all = await points(target), axis = make.grip?.axis === 'z' ? 2 : 1
      // La medida es la que dice, y la mano, a la distancia que dice del extremo.
      const [low, high] = span(all, axis)
      expect([target, Math.abs(high - low - make.size.meters) < 0.002, Math.abs((axis === 1 ? -low : high) - make.grip!.at) < 0.002]).toEqual([target, true, true])
      // En la empuñadura: un mango de 2 a 6 cm, con la mano en el medio.
      const held = all.filter((p) => Math.abs(p[axis]!) < 0.06)
      for (const k of [0, 1, 2]) {
        if (k === axis || held.length === 0) continue
        const [a, b] = span(held, k)
        expect([target, k, Math.abs(a + b) < 0.016, b - a < 0.06]).toEqual([target, k, true, true])
      }
    }
    // El filo, la cara y la punta van hacia -Z y por arriba de la mano; si se dan vuelta, esto cae.
    for (const [name, ahead, height] of [['metal_hatchet', 0.12, 0.2], ['hammer', 0.08, 0.14], ['metal_pickaxe', 0.2, 0.2]] as const) {
      const front = (await points(`models/weapons/${name}.glb`)).reduce((best, p) => (p[2]! < best[2]! ? p : best))
      expect([name, front[2]! < -ahead, front[1]! > height]).toEqual([name, true, true])
    }
  })

  test('en una pared los explosivos la tocan: el dorso está en la cara de atrás de su caja', () => {
    for (const name of ['homemade_bomb', 'explosive_charge']) {
      const { box, collider } = manifest.models[`models/props/${name}.glb`] ?? {}
      expect([name, Math.abs((box?.max[2] ?? 0) - (collider?.hz ?? 1)) < 0.002]).toEqual([name, true])
    }
  })

  test('la mecha alumbra pegada a la pantalla de cada explosivo', async () => {
    const source = await Bun.file(join(REPO_DIR, 'blood/entities/pieces.blood')).text()
    for (const [name, constant] of [['homemade_bomb', 'BOMB_FUSE'], ['explosive_charge', 'CHARGE_FUSE']] as const) {
      const target = `models/props/${name}.glb`
      const [x = NaN, y = NaN, z = NaN] = new RegExp(`${constant}: .*x: ([-\\d.]+), y: ([-\\d.]+), z: ([-\\d.]+)`).exec(source)?.slice(1).map(Number) ?? []
      const { min = [], max = [] } = manifest.models[target]?.box ?? {}
      // Adentro del contorno, y a lo sumo dos centímetros por delante de lo que más sobresale.
      expect([name, x > min[0]! && x < max[0]!, y > min[1]! && y < max[1]!, z < min[2]!, min[2]! - z < 0.02]).toEqual([name, true, true, true, true])
      // Y con el modelo justo detrás: no flota al lado de él.
      const near = (await points(target)).filter((p) => Math.hypot(p[0]! - x, p[1]! - y) < 0.02).map((p) => p[2]! - z)
      expect([name, Math.min(...near) > 0, Math.min(...near) < 0.025]).toEqual([name, true, true])
    }
  })

  test('la llama sale de la cabeza de la antorcha', async () => {
    const at = Number(/TORCH_HEAD: f64 = ([\d.]+)/.exec(await Bun.file(join(REPO_DIR, 'blood/entities/lamps.blood')).text())?.[1])
    const [, top] = span(await points('models/weapons/torch.glb'), 1)
    expect([at < top, top - at < 0.06]).toEqual([true, true])
  })
})

describe('variantes visuales C-1739', () => {
  /** Puntos repartidos por la superficie del nivel más cercano, sin lo que queda bajo tierra. */
  const surface = async (target: string): Promise<number[][]> => {
    const root = (await (await gltfIO()).read(join(ASSETS_DIR, target))).getRoot()
    const mesh = root.listNodes().find((node) => node.getName() === 'LOD0')?.getMesh()?.listPrimitives()[0]
    const [position, index] = [mesh?.getAttribute('POSITION')?.getArray(), mesh?.getIndices()?.getArray()]
    if (!position || !index) throw new Error(`${target}: no encuentro LOD0`)
    const points: number[][] = []
    for (let t = 0; t < index.length; t += 3) {
      const [a = [], b = [], c = []] = [0, 1, 2].map((k) => [0, 1, 2].map((n) => position[index[t + k]! * 3 + n]!))
      const steps = Math.ceil(Math.max(Math.hypot(...a.map((v, k) => v - b[k]!)), Math.hypot(...a.map((v, k) => v - c[k]!)), Math.hypot(...b.map((v, k) => v - c[k]!))) / 0.1)
      for (let i = 0; i <= steps; i++) for (let j = 0; i + j <= steps; j++) points.push(a.map((v, k) => v + (b[k]! - v) * i / steps + (c[k]! - v) * j / steps))
    }
    return points.filter(([, y = 0]) => y > 0.05)
  }

  test('las que no tienen choque propio entran en el de su base, que no se estira ni sobra', async () => {
    // Radio y alto del cilindro de `blood/sim/props.blood`.
    const cylinders: Readonly<Record<string, readonly [radius: number, height: number]>> = { barrel: [0.32, 0.9], rock_small: [0.5, 0.42] }
    for (const { base, target, boxes } of VARIANTES) {
      if (boxes || base in STONE_SCALES || base.startsWith('cliff_')) continue
      const [radius, height] = cylinders[base]!
      const points = await surface(target)
      const wide = Math.max(...points.map(([x = 0, , z = 0]) => Math.hypot(x, z)))
      const top = Math.max(...points.map(([, y = 0]) => y))
      expect([target, Math.abs(wide - radius) < 0.13, Math.abs(top - height) < 0.06]).toEqual([target, true, true])
    }
  })

  test('las cajas de las demás siguen a la malla: ni huecos que se atraviesan ni paredes invisibles', async () => {
    for (const { target, boxes } of VARIANTES) {
      if (!boxes) continue
      const points = await surface(target)
      const away = ([x = 0, y = 0, z = 0]: number[], [bx, floor, bz, hx, tall, hz]: VariantBox): number =>
        Math.hypot(Math.max(Math.abs(x - bx) - hx, 0), Math.max(floor - y, y - floor - tall, 0), Math.max(Math.abs(z - bz) - hz, 0))
      // Lo que asoma son espejos, ramas, el timón: poco.
      const loose = points.filter((p) => Math.min(...boxes.map((box) => away(p, box))) > 0.12).length / points.length
      expect([target, 'suelto', loose < 0.04 ? 'poco' : loose]).toEqual([target, 'suelto', 'poco'])
      for (const box of boxes) {
        // Cada lado de cada caja tiene malla cerca.
        const mine = points.filter((p) => away(p, box) < 0.12)
        for (const [axis, low, high] of [[0, box[0] - box[3], box[0] + box[3]], [1, -Infinity, box[1] + box[4]], [2, box[2] - box[5], box[2] + box[5]]] as const) {
          const along = mine.map((p) => p[axis]!)
          expect([target, box, axis, high - Math.max(...along) < 0.15, low === -Infinity || Math.min(...along) - low < 0.15]).toEqual([target, box, axis, true, true])
        }
      }
    }
  })

  test('el choque de cada piedra sale de su malla, la sigue de cerca y entra en el lugar que le deja el mundo', async () => {
    // Las zonas del punto marcado tardan: a esas las mira `blood/nature/mark_tests.blood`, aro por aro.
    const all = await measureStones(false)
    const upToZones = (source: string): string => source.replaceAll('\r\n', '\n').split('Dónde entra entero')[0]!
    const written = await Bun.file(join(REPO_DIR, 'blood/sim/variant_rocks.blood')).text()
    expect((await Bun.file(join(REPO_DIR, 'blood/nature/variant_balls.blood')).text()).replaceAll('\r\n', '\n')).toBe(ballsSource(all))
    expect(upToZones(written)).toBe(upToZones(stonesSource(all.map((one) => ({ ...one, fit: { ...one.fit, zone: [0, 0, 0] as const } })))))
    // `reach_of` de `blood/worldgen/roadside.blood`: lo que se pone después queda más lejos que eso.
    const reach: Readonly<Record<string, number>> = { boulder: 3.1, crag: 2.8, slab: 3.5, rock_large: 1.8, rock_medium: 1.1 }
    for (const { kind, target, fit } of all) {
      const wide = Math.max(...fit.rounds.map(([x, , z, radius]) => Math.hypot(x, z) + radius))
      expect([target, 'se atraviesa', fit.bare < 0.16 ? 'poco' : fit.bare, 'frena de más', fit.ghost < 0.26 ? 'poco' : fit.ghost]).toEqual([target, 'se atraviesa', 'poco', 'frena de más', 'poco'])
      expect([target, wide < reach[kind.toLowerCase()]! + 0.1 ? 'entra' : wide]).toEqual([target, 'entra'])
    }
  }, 30_000)

  test('el choque de cada acantilado sale de su malla y la sigue: ni se atraviesa ni frena de más', async () => {
    const written = await Bun.file(join(REPO_DIR, 'blood/sim/variant_cliffs.blood')).text()
    expect(written.replaceAll('\r\n', '\n')).toBe(cliffVariantsSource(await measureCliffs()))
  }, 30_000)

  test('las piedras no tienen caras al revés ni quedan huecas: de ningún lado se les ve el reverso', async () => {
    for (const { target, make } of VARIANTES) {
      if (!make.bake?.stone) continue
      const mesh = await readSite(join(ASSETS_DIR, target), 0)
      for (const tilt of TILTS) expect([target, tilt, seenFromBehind(mesh, tilt, 12, 0.05, 0.08).share < 0.01]).toEqual([target, tilt, true])
    }
  }, 30_000)

  test('el choque que lee el juego es el de esta lista', async () => {
    expect((await Bun.file(join(REPO_DIR, 'blood/sim/variant_boxes.blood')).text()).replaceAll('\r\n', '\n')).toBe(variantBoxesSource())
  })

  test('en el mismo orden que el juego: el número de dibujo elige las cajas', async () => {
    const trees = await Bun.file(join(REPO_DIR, 'blood/nature/trees.blood')).text()
    expect([...trees.matchAll(/Variant \{ base: [\w.]+, path: "([^"]+)" \}/g)].map(([, path]) => path)).toEqual([...VARIANTES, ...ARBOLES].map(({ target }) => target))
  })

  test('son las mismas que dibuja el juego, y no queda ninguna suelta en `assets/`', async () => {
    const trees = await Bun.file(join(REPO_DIR, 'blood/nature/trees.blood')).text()
    const drawn = [...trees.matchAll(/Variant \{ base: amon\.worldgen\.PropKind\.(\w+), path: "([^"]+)" \}/g)].map(([, base, path]) => `${base?.toLowerCase()} ${path}`)
    expect(drawn.length).toBeGreaterThan(0)
    expect(drawn.sort()).toEqual([...VARIANTES, ...ARBOLES].map((variant) => `${variant.base} ${variant.target}`).sort())
    expect(files.filter((path) => path.includes('/variants/')).sort()).toEqual(VARIANTES.map((variant) => variant.target).sort())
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
  test('las 8 capas del mundo, la de canto rodado y las de los biomas existen y miden lo mismo', async () => {
    expect(manifest.terrain.order).toEqual([
      'grass', 'dryGrass', 'dirt', 'forestFloor', 'gravel', 'rock', 'sand', 'snow', 'pebbles', 'heath', 'desert',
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
  for (const name of [...SHEET_NAMES, ...RENDERED_ICONS, ...BLOOD_ICONS]) {
    const path = join(ASSETS_DIR, 'icons', `${name}.webp`)
    expect(await imageSize(path)).toEqual({ width: ICON_SIZE, height: ICON_SIZE })
    const { data } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const alpha = (x: number, y: number): number => data[(y * ICON_SIZE + x) * 4 + 3] ?? 255
    const last = ICON_SIZE - 1
    expect([alpha(0, 0), alpha(last, 0), alpha(0, last), alpha(last, last)].filter((a) => a < 8).length).toBeGreaterThanOrEqual(2)
    bytes += statSync(path).size
  }
  expect(bytes).toBeLessThanOrEqual(MAX_ICONS_BYTES)
  expect(files.filter((path) => path.startsWith('icons/')).length).toBe(SHEET_NAMES.length + RENDERED_ICONS.length + BLOOD_ICONS.length)
})

test('cada objeto del juego tiene su ícono', () => {
  const special: Readonly<Record<string, string>> = { Ammo9mm: 'ammo', Pistol9mm: 'pistol', StonePickaxe: 'pickaxe', BoltRifle: 'rifle' }
  // Los de Blood no están en el `ItemId` de TypeScript, que quedó congelado en 47.
  const blood = ['green_card', 'blue_card', 'red_card', 'fuse', 'assault_rifle', 'iodine', 'signal', 'double_barrel', 'sten_mk5', 'hunting_rifle', 'sg553', 'fuel_can', 'parcel'].map((name) => `icons/${name}.webp`)
  const icons = Object.keys(ItemId).filter((name) => name !== 'None').map((name) =>
    `icons/${special[name] ?? name.replace(/(?<=[a-z])(?=[A-Z\d])/g, '_').toLowerCase()}.webp`).concat(blood, BLOOD_ICONS.map((name) => `icons/${name}.webp`))
  // Los de la etapa 3 existen solo en Blood (`blood/ui/icons.blood`).
  icons.push(...[...FOOD, ...GARMENTS].map((name) => `icons/${name}.webp`))
  expect(files.filter((path) => path.startsWith('icons/'))).toEqual(icons.sort())
})

describe('objetos armados por código', () => {
  const items = Object.entries(MODELS).filter(([, spec]) => spec.script)

  test('los materiales de cada receta son los del archivo', () => {
    for (const [path] of items) {
      const name = path.replace(/^.*\/|\.glb$/g, '')
      expect([name, ...(manifest.models[path]?.materials ?? []).filter(isLook).sort()]).toEqual([name, ...looksOf(name)])
    }
  })

  test('el dibujo de cada colocable entra en su caja de choque', () => {
    const colliders = Object.entries(MODELS).flatMap(([path, spec]) => (spec.collider && (!spec.script || spec.script === 'placeables.py') ? [{ path, ...spec.collider }] : []))
    expect(colliders.length).toBe(18)
    for (const { path, hx, hy, hz, center } of colliders) {
      const box = manifest.models[path]?.box
      if (!box) throw new Error(`Falta ${path}`)
      const [x0 = 0, y0 = 0, z0 = 0] = box.min, [x1 = 0, y1 = 0, z1 = 0] = box.max
      // Apoyado en el piso, con el origen en el centro de la base.
      expect([path, Math.abs(y0) < 0.01, center.y === hy, center.x, center.z]).toEqual([path, true, true, 0, 0])
      // A los costados puede asomar un herraje; arriba, las herramientas de la mesa.
      expect([path, Math.max(-x0 - hx, x1 - hx, -z0 - hz, z1 - hz) < 0.12]).toEqual([path, true])
      expect([path, y1 - 2 * hy > -0.1, y1 - 2 * hy < 0.55]).toEqual([path, true, true])
    }
  })

  test('lo de las salas no se sale de la caja que conoce el servidor', () => {
    const secured = items.flatMap(([path, spec]) => (spec.collider && spec.script === 'security.py' ? [{ path, ...spec.collider }] : []))
    expect(secured.length).toBe(16)
    for (const { path, hx, hy, hz, center } of secured) {
      const box = manifest.models[path]?.box
      if (!box) throw new Error(`Falta ${path}`)
      const [x0 = 0, y0 = 0, z0 = 0] = box.min, [x1 = 0, y1 = 0, z1 = 0] = box.max
      expect([path, y0 > -0.001 && y0 < 0.011]).toEqual([path, true])
      // En metros: la bisagra y los tornillos de la puerta asoman uno.
      const out = Math.max(center.x - hx - x0, x1 - center.x - hx, z1 - hz, -hz - z0, y1 - 2 * hy)
      expect([path, out < 0.012]).toEqual([path, true])
    }
  })

  test('las luces y lo que cambia de estado siguen en todos los niveles', () => {
    for (const [path, spec] of items) {
      if (spec.script !== 'security.py') continue
      const kind = /card_reader|fuse_box|timed_switch|beacon/.test(path) ? ['go', 'stop'] : path.includes('exit_button') ? ['go'] : []
      const moving = path.includes('fuse_box') ? ['on_cap', 'on_ceramic'] : path.includes('timed_switch') ? ['off_bar', 'off_knob', 'on_bar', 'on_knob'] : []
      for (const lod of manifest.models[path]?.lods ?? []) {
        const names = lodMaterials.get(`${path}#${lod.name}`) ?? []
        expect([path, lod.name, ...[...kind, ...moving].filter((name) => !names.includes(name))]).toEqual([path, lod.name])
      }
    }
  })

  test('lo armado por código pesa menos de 30 MB', () => {
    expect(items.reduce((sum, [path]) => sum + (manifest.models[path]?.bytes ?? 0), 0)).toBeLessThan(30 * 1024 * 1024)
  })
})

describe('cajas con tapa', () => {
  type Point = readonly [number, number, number]
  /** Altura a la que un rayo que baja en (x, z) toca la malla, o nada. */
  const under = (triangles: readonly (readonly [Point, Point, Point])[], x: number, z: number): number => {
    let top = -Infinity
    for (const [a, b, c] of triangles) {
      const area = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])
      if (Math.abs(area) < 1e-12) continue
      const u = ((b[0] - x) * (c[2] - z) - (c[0] - x) * (b[2] - z)) / area, v = ((c[0] - x) * (a[2] - z) - (a[0] - x) * (c[2] - z)) / area
      if (u >= 0 && v >= 0 && u + v <= 1) top = Math.max(top, a[1] * u + b[1] * v + c[1] * (1 - u - v))
    }
    return top
  }
  for (const [path, { collider }] of Object.entries(MODELS).filter(([, spec]) => spec.lid)) {
    test(path, async () => {
      if (!collider) throw new Error(`${path} sin caja de choque`)
      const nodes = (await (await gltfIO()).read(join(ASSETS_DIR, path))).getRoot().listNodes()
      const node = (name: string): (typeof nodes)[number] => nodes.find((one) => one.getName() === name) ?? (() => { throw new Error(`${path} sin ${name}`) })()
      const mesh = (name: string): [Point, Point, Point][] => (node(name).getMesh()?.listPrimitives() ?? []).flatMap((primitive) => {
        const index = [...(primitive.getIndices()?.getArray() ?? [])], position = primitive.getAttribute('POSITION')
        const at = (i: number): Point => { const [x = 0, y = 0, z = 0] = position?.getElement(index[i] ?? 0, []) ?? []; return [x, y, z] }
        return Array.from({ length: index.length / 3 }, (_, i): [Point, Point, Point] => [at(i * 3), at(i * 3 + 1), at(i * 3 + 2)])
      })
      const [hx = 0, hy = 0, hz = 0] = node('hinge').getTranslation()
      expect(node('hinge').getMesh()).toBeNull()
      // Atrás, contra el dorso, y más arriba que el candado de código, que va en el cajón y mide 18,5 cm.
      expect([hx, hz > collider.hz * 0.85, hz <= collider.hz]).toEqual([0, true, true])
      if (/small_box|large_box/.test(path)) expect(hy).toBeGreaterThan(collider.hy * 1.2 + 0.0925)
      for (const level of [0, 1, 2]) {
        const body = mesh(`LOD${level}`), lid = mesh(`LID${level}`)
        for (const name of [`LOD${level}`, `LID${level}`]) {
          expect([node(name).getTranslation(), node(name).getRotation(), node(name).getScale()]).toEqual([[0, 0, 0], [0, 0, 0, 1], level > 0 ? [0, 0, 0] : [1, 1, 1]])
        }
        // Sin tapa se ve el fondo; con tapa, no.
        for (const [x, z] of [[0.03, 0.05], [collider.hx * 0.6, 0.02], [-collider.hx * 0.6, -0.02]] as const) {
          expect([level, under(body, x, z) < hy * 0.55, under(lid, x, z) > hy]).toEqual([level, true, true])
        }
        // La junta: el cajón no pasa de la bisagra más que un herraje, y la tapa no baja más que un gancho.
        const heights = (triangles: [Point, Point, Point][]): number[] => triangles.flatMap((triangle) => triangle.map(([, y]) => y))
        expect([level, Math.max(...heights(body)) < hy + 0.035, Math.min(...heights(lid)) > hy - 0.1]).toEqual([level, true, true])
      }
    })
  }
})

test('ropa: cada prenda con sus dos niveles, sobre el esqueleto del jugador', async () => {
  const io = await gltfIO()
  const [clothes, player] = await Promise.all(['clothes', 'player'].map((name) => io.read(join(ASSETS_DIR, `models/player/${name}.glb`))))
  const bones = new Set(player?.getRoot().listNodes().map((node) => node.getName()))
  const nodes = clothes?.getRoot().listNodes().filter((node) => node.getMesh()) ?? []
  expect(nodes.map((node) => node.getName()).sort()).toEqual(GARMENTS.flatMap((name) => {
    // Los sombreros le van a cualquiera; lo demás, uno por cuerpo.
    const cuts = name.endsWith('_hat') ? [name] : [`${name}_m`, `${name}_f`]
    return cuts.flatMap((cut) => [`${cut}_0`, `${cut}_1`])
  }).sort())
  for (const node of nodes) {
    const triangles = node.getMesh()?.listPrimitives().reduce((sum, p) => sum + (p.getIndices()?.getCount() ?? 0) / 3, 0) ?? 0
    expect(triangles).toBeLessThanOrEqual(node.getName().endsWith('_0') ? 7000 : 1000)
    expect(node.getSkin()?.listJoints().filter((joint) => !bones.has(joint.getName()))).toEqual([])
    // Sin textura se vería blanca.
    const bare = node.getMesh()?.listPrimitives().filter((p) => !p.getMaterial()?.getBaseColorTexture()).length
    expect([node.getName(), bare]).toEqual([node.getName(), 0])
  }
})

test('personas y guardias: mismo esqueleto, y la piel de cada uno en una sola textura', async () => {
  const io = await gltfIO()
  const read = async (path: string) => (await io.read(join(ASSETS_DIR, path))).getRoot()
  const bones = (root: Awaited<ReturnType<typeof read>>) => root.listSkins()[0]?.listJoints().map((joint) => joint.getName())
  const first = await read('models/player/player.glb')
  for (const path of [...PEOPLE.map((name) => `models/player/${name}.glb`), ...Object.values(GUARD_RANKS)]) {
    const root = await read(path)
    expect([path, bones(root)]).toEqual([path, bones(first)])
    const skin = root.listMaterials().filter((material) => (SKIN_PARTS as readonly string[]).includes(material.getName()) && !path.includes('guard'))
    // Cada copia de más serían 12 MB de memoria de video.
    if (!path.includes('guard')) expect([path, new Set(skin.map((material) => material.getBaseColorTexture())).size]).toEqual([path, 1])
    expect([path, root.listMaterials().filter((material) => !material.getBaseColorTexture()).map((material) => material.getName())]).toEqual([path, []])
  }
})

describe('lo suelto del campo', () => {
  // Ancho, alto y largo del choque, que está fijado en el juego, y lo que cada uno se puede salir (un espejo, un cable).
  const sizes: Readonly<Record<string, readonly [width: number, height: number, length: number, slack: number]>> = {
    boulder: [6, 4.2, 6, 0.05], crag: [5.2, 8, 5.2, 0.05], slab: [6.8, 1, 6.8, 0.05], barrel: [0.64, 0.9, 0.64, 0.02], junk: [1.9, 0.9, 1.9, 0.02],
    car: [1.8, 1.45, 4.3, 0.1], van: [2.1, 2.1, 5.2, 0.1], boat: [1.5, 0.8, 3.8, 0.06],
    // `cliff_size` de `blood/worldgen/cliffs.blood`; sus cajas de choque las controla `blood/sim/cliffs_tests.blood`.
    cliff_blocks: [8.4, 4.8, 4.2, 0.1], cliff_beds: [7.6, 5.2, 4, 0.1], cliff_slate: [7.6, 5, 4, 0.1], cliff_alcove: [5.4, 5.4, 4.6, 0.1],
    cliff_pillar: [3.8, 7.2, 3.4, 0.1], fallen_block: [3.6, 1.9, 2.7, 0.06], rubble: [5.4, 1.25, 3.8, 0.06], sea_arch: [13, 8.6, 5.2, 0.1],
  }
  const boxOf = (name: string): readonly number[] => {
    const box = manifest.models[`models/wild/${name}.glb`]?.box
    if (!box) throw new Error(`Falta ${name}`)
    return [...box.min, ...box.max]
  }

  test('cada modelo mide lo que choca y entra en el suelo', () => {
    expect([...Object.keys(sizes), 'pole'].sort()).toEqual(Object.keys(WILD).sort())
    for (const [name, [width, height, length, slack]] of Object.entries(sizes)) {
      const [x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0] = boxOf(name)
      expect([name, Math.abs(x1 - x0 - width) <= slack * 2, Math.abs(y1 - height) <= slack, Math.abs(z1 - z0 - length) <= slack]).toEqual([name, true, true, true])
      // Origen en el centro de la base, con algo enterrado.
      expect([name, Math.abs(x0 + x1) / 2 < 0.05, Math.abs(z0 + z1) / 2 < 0.05, y0 < -0.05]).toEqual([name, true, true, true])
    }
  })

  test('el poste: 8,5 m sobre el suelo, 0,8 enterrados y la cruceta a lo ancho', () => {
    const [x0 = 0, y0 = 0, , x1 = 0, y1 = 0] = boxOf('pole')
    expect([Math.abs(y1 - 8.5) < 0.02, Math.abs(y0 + 0.8) < 0.02, x1 - x0 > 2]).toEqual([true, true, true])
  })

  test('ninguno pasa de 1,3 MB', () => {
    for (const name of Object.keys(WILD)) expect([name, (manifest.models[`models/wild/${name}.glb`]?.bytes ?? 0) <= 1_300_000]).toEqual([name, true])
  })
})

/** De lejos hay menos tarjetas y más grandes: con la ramita de cerca estirada, una hoja medía 29 cm y la copa parecía pintada. */
test('árboles de hoja ancha: los niveles lejanos llevan la rama entera, no la ramita estirada', async () => {
  for (const [name, foliage] of [['birch', 'leaves_birch'], ['broadleaf', 'leaves_broad'], ['bush', 'leaves_bush'], ['acacia', 'leaves_acacia']] as const) {
    const root = (await (await gltfIO()).read(join(ASSETS_DIR, `models/trees/${name}.glb`))).getRoot()
    for (const node of root.listNodes().filter((node) => /^LOD[0-2]$/.test(node.getName()))) {
      const uv = node.getMesh()?.listPrimitives().find((p) => p.getMaterial()?.getName() === foliage)?.getAttribute('TEXCOORD_0')
      if (!uv) throw new Error(`${name} ${node.getName()} no tiene hojas`)
      // Las ramas enteras ocupan la franja de arriba de la lámina (`TILES` en `trees.py`).
      const rows = Array.from({ length: uv.getCount() }, (_, i) => uv.getElement(i, [0, 0])[1]!)
      if (node.getName() === 'LOD0') expect(Math.min(...rows)).toBeGreaterThan(0.37)
      else expect(Math.max(...rows)).toBeLessThan(0.38)
    }
  }
})

test.each(Object.keys(WORLD_ARMS))('%s: la de afuera sale de la misma que se ve en la mano propia', async (name) => {
  const made = await (await gltfIO()).read(join(ASSETS_DIR, WORLD_DIR, `${name}.glb`))
  // Si falla: `bun tools/assets/src/build.ts world armicons`.
  expect(made.getRoot().listScenes()[0]?.getExtras()['source']).toBe(await sourceOf(join(ASSETS_DIR, 'models/firstperson', `${name}.glb`)))
})

describe('modelos', () => {
  for (const [path, spec] of Object.entries(MODELS)) {
    test(path, () => {
      const model = manifest.models[path]
      if (!model) throw new Error(`Falta ${path}`)
      const loose = model.lods.filter((lod) => lod.name.startsWith('part_'))
      if (spec.looseLimit === undefined) expect(loose).toEqual([])
      else {
        expect(loose.length).toBeGreaterThan(1)
        expect(model.clips).toContain('reload')
        expect(model.clips.filter((clip) => clip !== 'reload' && clip !== 'reload_empty')).toEqual([])
        expect(loose.reduce((sum, { triangles }) => sum + triangles, 0)).toBeLessThanOrEqual(spec.looseLimit * 1.02)
      }
      // La silueta de las hojas, solo para la sombra (`trim.ts`): no es un nivel, pero tampoco puede crecer sin que se note.
      const shade = model.lods.filter((lod) => lod.name === 'SHADE1')
      expect(shade.length).toBe(path.startsWith('models/trees/') && model.materials.some((name) => /^(needles|leaves)_/.test(name)) ? 1 : 0)
      for (const lod of shade) expect(lod.triangles).toBeLessThanOrEqual(9000)
      expect(model.lods.filter((lod) => !loose.includes(lod) && !shade.includes(lod)).map((lod) => lod.name)).toEqual((spec.lid ? ['LID', 'LOD'] : ['LOD']).flatMap((part) => spec.limits.map((_, level) => `${part}${level}`)))
      for (const lod of model.lods) expect(lod.triangles).toBeGreaterThan(0)
      spec.limits.forEach((limit, level) => {
        const parts = model.lods.filter((lod) => !shade.includes(lod) && lod.name.endsWith(String(level)))
        expect(parts.reduce((sum, lod) => sum + lod.triangles, 0)).toBeLessThanOrEqual(limit)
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
