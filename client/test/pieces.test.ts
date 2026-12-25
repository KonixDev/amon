import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { BoxGeometry, Matrix4, MeshStandardMaterial, PerspectiveCamera, PointLight, Texture, Vector3 } from 'three'
import type { BatchedMesh, Object3D } from 'three'
import { PIECES } from '@amon/shared/game'
import { ItemId, PieceKind, PieceState, Tier } from '@amon/shared/protocol'
import type { EntityHost } from '../src/render/api.ts'
import { Batch, joined, plain } from '../src/render/entities/batch.ts'
import { HIDDEN, LOD_METRES, chooseLod, itemPath, piecePath } from '../src/render/entities/catalog.ts'
import { LAMP_SLOTS, nearestLit } from '../src/render/entities/lamps.ts'
import { Library } from '../src/render/entities/library.ts'
import type { LoadedModel } from '../src/render/entities/library.ts'
import { PieceField } from '../src/render/entities/pieces.ts'

const ASSETS = join(import.meta.dir, '../../assets')

describe('qué archivo le toca a cada cosa', () => {
  test('toda pieza en todo nivel tiene su modelo', () => {
    for (const piece of Object.values(PieceKind)) {
      for (const tier of Object.values(Tier)) expect([piecePath(piece, tier), existsSync(join(ASSETS, piecePath(piece, tier)))]).toEqual([piecePath(piece, tier), true])
    }
    expect(piecePath(PieceKind.FoundationTri, Tier.Stone)).toBe('models/build/foundation_tri_stone.glb')
    expect(piecePath(PieceKind.Door, Tier.Metal)).toBe('models/build/door_metal.glb')
    expect(piecePath(PieceKind.Workbench2, Tier.Wood)).toBe('models/props/workbench_2.glb')
  })

  test('lo que va en la mano también, y los recursos no tienen', () => {
    const none: ItemId[] = []
    for (const item of Object.values(ItemId)) {
      const path = itemPath(item)
      if (path === null) none.push(item)
      else expect([path, existsSync(join(ASSETS, path))]).toEqual([path, true])
    }
    expect(none).toEqual(expect.arrayContaining([ItemId.None, ItemId.Syringe, ItemId.Medkit, ItemId.Scrap, ItemId.Metal, ItemId.Charcoal]))
    for (let item = ItemId.Hammer; item <= ItemId.BoltRifle; item++) expect(none).not.toContain(item as ItemId)
  })
})

describe('nivel de detalle', () => {
  test('de cerca a lejos, y lo chico desaparece antes', () => {
    const [near, far] = LOD_METRES.medium
    expect([near - 1, near + 1, far + 1, 200].map((d) => chooseLod(d, 2, 'medium'))).toEqual([0, 1, 2, 2])
    expect(chooseLod(200, 0.2, 'medium')).toBe(HIDDEN)
    expect(chooseLod(384, Math.hypot(1.5, 1.5, 0.1), 'medium')).toBe(2)
  })
  test('parado en el límite no va y viene', () => {
    const [near] = LOD_METRES.medium
    expect(chooseLod(near * 1.05, 2, 'medium', 0)).toBe(0)
    expect(chooseLod(near * 1.2, 2, 'medium', 0)).toBe(1)
    expect(chooseLod(near * 1.05, 2, 'medium', 1)).toBe(1)
    expect(chooseLod(near * 0.99, 2, 'medium', 1)).toBe(0)
  })
})

describe('lotes', () => {
  const box = (size: number): ReturnType<typeof plain> => plain(new BoxGeometry(size, size, size))
  test('alta, cambio y baja reusan el lugar', () => {
    const batch = new Batch(new MeshStandardMaterial(), () => {})
    const [small, big] = [batch.geometry(box(1)), batch.geometry(box(2))]
    const ids = Array.from({ length: 100 }, (_, i) => batch.add(small, new Matrix4().makeTranslation(i, 0, 0)))
    expect(batch.instances).toBe(100)
    expect(batch.mesh?.getMatrixAt(ids[99] ?? -1, new Matrix4()).elements[12]).toBe(99)
    batch.show(ids[5] ?? -1, big)
    expect(batch.mesh?.getGeometryIdAt(ids[5] ?? -1)).toBe(big)
    batch.show(ids[5] ?? -1, null)
    expect(batch.mesh?.getVisibleAt(ids[5] ?? -1)).toBe(false)
    batch.remove(ids[5] ?? -1)
    expect(batch.add(big, new Matrix4())).toBe(ids[5] ?? -1)
    for (const id of ids) batch.remove(id)
    expect(batch.instances).toBe(0)
    expect(batch.mesh?.visible).toBe(false)
  })
  test('crece cuando no entra otra geometría, sin perder las que estaban', () => {
    const batch = new Batch(new MeshStandardMaterial(), () => {})
    const first = batch.geometry(box(1))
    const id = batch.add(first, new Matrix4())
    const heavy = joined(Array.from({ length: 300 }, () => box(1)))
    for (let i = 0; i < 4; i++) batch.geometry(heavy)
    expect(batch.mesh?.getGeometryIdAt(id)).toBe(first)
    expect(batch.mesh?.getGeometryRangeAt(first)?.indexCount).toBe(36)
  })
})

/** Biblioteca sin red: cada modelo es una caja, y «llega» cuando se la deja pasar. */
class FakeLibrary extends Library {
  arrived = new Set<string>()
  all = true
  override get(path: string): LoadedModel | null | undefined {
    if (!this.all && !this.arrived.has(path)) return undefined
    if (path.includes('missing')) return null
    const texture = new MeshStandardMaterial({ map: new Texture() })
    texture.name = `kit/${path.includes('build') ? 'planks' : 'rust'}`
    const embers = new MeshStandardMaterial()
    embers.name = 'kit/embers'
    const parts = [texture, embers].map((material) => ({ name: material.name, material, geometry: new BoxGeometry(1, 1, 1) }))
    return { lods: [parts, parts, parts], lock: new Vector3(1, 1, 0) }
  }
}
function field(): { host: EntityHost; field: PieceField; library: FakeLibrary; objects: Set<Object3D>; copies(): number } {
  const objects = new Set<Object3D>()
  const host: EntityHost = {
    scene: null as never, camera: new PerspectiveCamera(), quality: 'medium', ground: () => 0,
    add: (o) => { objects.add(o) }, remove: (o) => { objects.delete(o) },
  }
  const library = new FakeLibrary()
  const made = new PieceField(host, library, new Texture())
  made.frame(0.016)
  return { host, field: made, library, objects, copies: () => made.copies() }
}
const at = (id: number, piece: PieceKind, tier: Tier = Tier.Wood, state = 0): Parameters<PieceField['set']>[0] =>
  ({ id, piece, tier, x: 0, y: 0, z: 0, yaw: 0, state })
const run = (f: PieceField, seconds: number): void => { for (let t = 0; t < seconds; t += 1 / 60) f.frame(1 / 60) }

describe('piezas', () => {
  test('poner, mejorar, encender y sacar no deja copias colgadas', () => {
    const { field: f, copies } = field()
    expect(copies()).toBe(0)
    f.set(at(1, PieceKind.Wall, Tier.Twig))
    f.set(at(2, PieceKind.Furnace))
    run(f, 0.1)
    const two = copies()
    expect(two).toBeGreaterThan(0)
    expect(f.levels()).toEqual([2, 0, 0, 0])
    f.set(at(1, PieceKind.Wall, Tier.Metal))
    f.set(at(2, PieceKind.Furnace, Tier.Wood, PieceState.On))
    run(f, 0.1)
    expect(copies()).toBe(two)
    f.remove(1)
    f.remove(2)
    expect(copies()).toBe(0)
    expect(f.size).toBe(0)
  })

  test('la cerradura aparece en las dos caras de la puerta y se va con ella', () => {
    const { field: f, copies } = field()
    f.set(at(1, PieceKind.Door))
    run(f, 0.1)
    const bare = copies()
    f.set(at(1, PieceKind.Door, Tier.Wood, PieceState.HasLock))
    run(f, 0.1)
    expect(copies()).toBeGreaterThan(bare)
    f.set(at(1, PieceKind.Door, Tier.Wood, PieceState.HasLock | PieceState.Locked | PieceState.Open))
    run(f, 0.5)
    f.set(at(1, PieceKind.Door))
    run(f, 0.5)
    expect(copies()).toBe(bare)
    f.clear()
    expect(copies()).toBe(0)
  })

  test('la hoja gira 90° hacia +z, sin saltar', () => {
    const { field: f, objects } = field()
    const tip = new Matrix4()
    f.set(at(1, PieceKind.Door))
    run(f, 0.1)
    const mesh = [...objects].find((o): o is BatchedMesh => 'isBatchedMesh' in o && o.visible)
    const end = (): Vector3 => new Vector3(1, 0, 0).applyMatrix4(mesh?.getMatrixAt(0, tip) ?? tip)
    expect(end().x).toBeCloseTo(1)
    f.set(at(1, PieceKind.Door, Tier.Wood, PieceState.Open))
    f.frame(1 / 60)
    expect(end().z).toBeLessThan(0.3)
    run(f, 0.5)
    expect(end().z).toBeCloseTo(1)
    expect(end().x).toBeCloseTo(0)
  })

  test('sacada antes de que llegue su modelo, no aparece después', () => {
    const { field: f, library, copies } = field()
    library.all = false
    f.set(at(1, PieceKind.Roof, Tier.Stone))
    f.frame(0.016)
    expect(copies()).toBe(0)
    f.remove(1)
    library.all = true
    run(f, 0.1)
    expect(copies()).toBe(0)
  })

  test('soltar todo no deja nada en la escena', () => {
    const { field: f, objects } = field()
    for (const [i, piece] of Object.values(PieceKind).entries()) f.set(at(i + 1, piece, Tier.Stone, PieceState.On))
    run(f, 1)
    expect(f.size).toBe(Object.values(PieceKind).length)
    f.dispose()
    expect([...objects]).toEqual([])
  })
})

test('se prenden solo las luces más cercanas, y siempre hay la misma cantidad', () => {
  const lit = Array.from({ length: 9 }, (_, i) => ({ id: i, piece: PieceKind.Campfire, x: i * 4, y: 0, z: 0, yaw: 0 }))
  expect(nearestLit(lit, 0, 0, 0, LAMP_SLOTS.medium).map((p) => p.id)).toEqual([0, 1, 2])
  expect(nearestLit([{ id: 1, piece: PieceKind.SmallBox, x: 0, y: 0, z: 0, yaw: 0 }], 0, 0, 0, 3)).toEqual([])
  const { field: f, objects } = field()
  const lights = (): number => [...objects].filter((o) => o instanceof PointLight).length
  expect(lights()).toBe(LAMP_SLOTS.medium)
  for (const p of lit) f.set({ ...p, tier: Tier.Wood, state: PieceState.On })
  run(f, 1)
  expect(lights()).toBe(LAMP_SLOTS.medium)
  expect([...objects].filter((o) => o instanceof PointLight && o.intensity > 1)).toHaveLength(LAMP_SLOTS.medium)
  expect(PIECES[PieceKind.Campfire].group).toBe('placeable')
})
