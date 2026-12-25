import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Box3, Group, PerspectiveCamera, Texture, Vector3 } from 'three'
import type { Object3D } from 'three'
import { PIECES } from '@amon/shared/game'
import { ItemId, PieceKind } from '@amon/shared/protocol'
import { gltfIO } from '../../tools/assets/src/glb.ts'
import { genericPiece } from '../src/render/entities/models.ts'
import type { Models } from '../src/render/entities/models.ts'
import { PISTOL_SIGHTS, SIGHTS, ViewModel } from '../src/render/entities/viewmodel.ts'
import { ICONS } from '../src/ui/icons.tsx'

const ASSETS = join(import.meta.dir, '../../assets')
const FOV_AIM = 52

async function vertices(path: string): Promise<Vector3[]> {
  const doc = await (await gltfIO()).read(join(ASSETS, path))
  const out: Vector3[] = []
  for (const mesh of doc.getRoot().listMeshes()) {
    if (mesh.getName() !== 'LOD0') continue
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION')
      for (let i = 0; position && i < position.getCount(); i++) out.push(new Vector3().fromArray(position.getElement(i, [])))
    }
  }
  return out
}
/** El centro de lo más alto de una franja de la pistola: ahí están el alza y el guion. */
function crest(points: readonly Vector3[], from: number, to: number): Vector3 {
  const slice = points.filter((p) => p.z >= from && p.z <= to)
  const top = Math.max(...slice.map((p) => p.y))
  const xs = slice.filter((p) => p.y > top - 0.001).map((p) => p.x)
  return new Vector3((Math.min(...xs) + Math.max(...xs)) / 2, top, (from + to) / 2)
}

function aimed(item: ItemId, markers: readonly Vector3[], width: number, height: number, seconds = 1.5): Vector3[] {
  const camera = new PerspectiveCamera(FOV_AIM, width / height, 0.2, 100)
  camera.position.set(120, 14, -340)
  camera.rotation.set(-0.31, 2.2, 0, 'YXZ')
  camera.updateMatrixWorld()
  const model = new Group()
  const probes = markers.map((at) => {
    const probe: Object3D = new Group()
    probe.position.copy(at)
    model.add(probe)
    return probe
  })
  const models: Models = {
    player: null, items: new Map([[item, model]]), farItems: new Map(), library: null, bag: new Group(), arrow: new Group(), missing: [],
  }
  const view = new ViewModel(models, new Texture())
  // `setHeld` clona el modelo: las sondas se buscan por orden adentro del clon.
  view.setHeld(item, true)
  for (let t = 0; t < seconds; t += 1 / 60) {
    view.setMotion(0, true, true, 0, 0)
    view.update(1 / 60, camera)
  }
  view.root.updateMatrixWorld(true)
  const found: Object3D[] = []
  view.root.traverse((o) => { if (probes.some((p) => p.position.equals(o.position)) && o.children.length === 0) found.push(o) })
  return markers.map((at) => {
    const probe = found.find((o) => o.position.equals(at))
    if (!probe) throw new Error('falta la sonda')
    const p = probe.getWorldPosition(new Vector3()).project(camera)
    return new Vector3(p.x * width / 2, p.y * height / 2, p.z)
  })
}

describe('pistola apuntada', () => {
  test('PISTOL_SIGHTS es donde están el alza y el guion en pistol.glb', async () => {
    const points = await vertices('models/weapons/pistol.glb')
    const { rear, front } = PISTOL_SIGHTS
    expect(crest(points, -0.017, -0.007).distanceTo(new Vector3(...rear))).toBeLessThan(0.003)
    expect(crest(points, -0.184, -0.179).distanceTo(new Vector3(...front))).toBeLessThan(0.001)
    // Nada del arma asoma por encima de la línea de tiro.
    expect(Math.max(...points.map((p) => p.y))).toBeLessThanOrEqual(rear[1] + 0.0005)
  })

  for (const [width, height] of [[1366, 768], [1440, 900], [2560, 1080]] as const) {
    test(`alza y guion a menos de 2 px del centro en ${width}×${height}`, async () => {
      const points = await vertices('models/weapons/pistol.glb')
      const markers = [crest(points, -0.017, -0.007), crest(points, -0.184, -0.179)]
      // En varios momentos: la respiración tampoco la saca del centro.
      for (const seconds of [0.8, 1.5, 3, 5]) {
        for (const { x, y } of aimed(ItemId.Pistol9mm, markers, width, height, seconds)) expect(Math.hypot(x, y)).toBeLessThan(2 * height / 768)
      }
    })
  }
})

describe('armas de la etapa 2 apuntadas', () => {
  const FILES = [
    [ItemId.PipePistol, 'pipe_pistol'], [ItemId.Shotgun, 'shotgun'], [ItemId.Smg, 'smg'], [ItemId.BoltRifle, 'bolt_rifle'], [ItemId.Crossbow, 'crossbow'],
  ] as const
  for (const [item, file] of FILES) {
    test(`${file}: la mira está en la malla y queda en el centro`, async () => {
      const points = await vertices(`models/weapons/${file}.glb`)
      const { rear, front } = SIGHTS[item]
      for (const [x, y, z] of [rear, front]) {
        // Algún vértice de la malla está ahí: la mira puede ser un aro o dos orejas alrededor del punto.
        expect(Math.min(...points.map((p) => Math.hypot(p.x - x, p.y - y, p.z - z)))).toBeLessThan(0.02)
      }
      const markers = [new Vector3(...rear), new Vector3(...front)]
      for (const { x, y } of aimed(item, markers, 1440, 900)) expect(Math.hypot(x, y)).toBeLessThan(2.4)
    })
  }
})

test('los íconos nombrados están en assets/', () => {
  for (const icon of Object.values(ICONS)) expect(existsSync(join(ASSETS, icon))).toBe(true)
  // Los de la etapa 1 no pueden volver al genérico.
  for (let item = 1; item <= ItemId.Cloth; item++) expect(ICONS[item as ItemId]).toBeDefined()
})

test('todo objeto y toda pieza se dibujan, con modelo o con el genérico', () => {
  const models: Models = { player: null, items: new Map(), farItems: new Map(), library: null, bag: new Group(), arrow: new Group(), missing: [] }
  const view = new ViewModel(models, new Texture())
  const camera = new PerspectiveCamera()
  for (const item of Object.values(ItemId)) {
    view.setHeld(item, true)
    view.update(1 / 60, camera)
    expect(view.root.visible).toBe(item !== ItemId.None)
  }
  for (const piece of Object.values(PieceKind)) {
    const { hx, hy, hz } = PIECES[piece]
    const size = new Box3().setFromObject(genericPiece(piece)).getSize(new Vector3())
    expect(size.distanceTo(new Vector3(hx * 2, hy * 2, hz * 2))).toBeLessThan(0.01)
  }
})
