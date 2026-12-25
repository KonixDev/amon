import { beforeEach, expect, test } from 'bun:test'
import { PerspectiveCamera } from 'three'
import { createWorld, generateSector } from '@amon/shared/worldgen'
import { createSkyTable } from '../src/render/world/sky.ts'
import { createNoiseTexture } from '../src/render/world/textures.ts'
import { Vegetation } from '../src/render/world/vegetation.ts'

const SIZE = 2048
const world = createWorld({ seed: 7, size: SIZE })
const shared = { skyTable: { value: createSkyTable() }, noise: { value: createNoiseTexture(1) }, time: { value: 0 } }

/** Lo justo de WebGL para los buffers propios. Anota si alguien escribe en uno borrado. */
class FakeGl {
  readonly ARRAY_BUFFER = 1
  readonly STATIC_DRAW = 2
  readonly FLOAT = 3
  readonly deleted = new Set<object>()
  private bound: object | null = null
  usedDeleted = 0
  createBuffer(): object { return {} }
  bindBuffer(_target: number, buffer: object | null): void { this.bound = buffer }
  bufferData(): void { if (this.bound && this.deleted.has(this.bound)) this.usedDeleted++ }
  bufferSubData(): void { this.bufferData() }
  deleteBuffer(buffer: object): void { this.deleted.add(buffer) }
}

let gl: FakeGl
let vegetation: Vegetation
beforeEach(() => {
  gl = new FakeGl()
  vegetation = new Vegetation(gl as unknown as WebGL2RenderingContext, SIZE, 'medium', shared, [])
})

function add(sx: number, sz: number): void {
  const { heights, props } = generateSector(world, sx, sz)
  vegetation.addSector({ sx, sz, heights, props, matrices: new Float32Array(props.count * 16), minY: 0, maxY: 60 })
}
/** Dos bloques enteros (16–19 × 16–17) y un sector suelto de un tercero. */
function addArea(): void {
  for (let sz = 16; sz < 18; sz++) for (let sx = 16; sx < 20; sx++) add(sx, sz)
  add(20, 16)
}

test('los sectores que llegan antes que los impostores tienen su bloque cuando los impostores llegan', async () => {
  addArea()
  expect(vegetation.blockSteps(17, 17)).toEqual([])
  expect(vegetation.pendingBlockSteps()).toEqual([])
  expect(vegetation.group.children.length).toBe(0)

  await vegetation.loadImpostors(null, 1)
  const pending = vegetation.pendingBlockSteps()
  expect(pending.length).toBe(2)
  // Ni otra pasada ni un aviso tardío del mismo sector lo duplican, aunque los pasos sigan en cola.
  expect(vegetation.pendingBlockSteps()).toEqual([])
  expect(vegetation.blockSteps(16, 16)).toEqual([])
  for (const step of pending.flat()) step()
  expect(vegetation.group.children.length).toBe(2)
  expect(vegetation.pendingBlockSteps()).toEqual([])
})

test('quitar un sector con la subida en cola no deja una malla huérfana ni usa buffers borrados', async () => {
  await vegetation.loadImpostors(null, 1)
  addArea()
  const [first, second] = vegetation.pendingBlockSteps() as [(() => void)[], (() => void)[]]
  // Uno se quita antes de empezar; el otro, entre los dos pasos.
  vegetation.removeSector(16, 16)
  second[0]!()
  vegetation.removeSector(19, 17)
  for (const step of [...first, second[1]!]) step()
  expect(gl.deleted.size).toBe(4)
  expect(gl.usedDeleted).toBe(0)
  expect(vegetation.group.children.length).toBe(0)

  // Si el sector vuelve, el bloque se arma de nuevo; los pasos viejos no lo pisan.
  add(16, 16)
  const again = vegetation.blockSteps(16, 16)
  for (const step of first) step()
  expect(vegetation.group.children.length).toBe(0)
  for (const step of again) step()
  expect(vegetation.group.children.length).toBe(1)
})

test('un bloque que llega tarde se ve aunque la cámara esté quieta', async () => {
  await vegetation.loadImpostors(null, 1)
  // Desde el aire, 400 m al sur de un bloque con árboles, mirando hacia él (-z).
  let block = { sx: 0, sz: 0, count: -1 }
  for (let sz = 10; sz < 20; sz += 2) for (let sx = 10; sx < 20; sx += 2) {
    const { count } = generateSector(world, sx, sz).props
    if (count > block.count) block = { sx, sz, count }
  }
  const camera = new PerspectiveCamera(75, 1, 0.2, 12_000)
  camera.position.set((block.sx + 1) * 64 - SIZE / 2, 60, (block.sz + 1) * 64 - SIZE / 2 + 400)
  camera.updateMatrixWorld()
  for (let k = 0; k < 4; k++) add(block.sx + (k & 1), block.sz + (k >> 1))
  vegetation.update(camera)
  const steps = vegetation.blockSteps(block.sx, block.sz)
  expect(steps.length).toBe(2)
  vegetation.update(camera)
  for (const step of steps) step()
  vegetation.update(camera)
  expect(vegetation.group.children.map((mesh) => mesh.visible)).toEqual([true])
})
