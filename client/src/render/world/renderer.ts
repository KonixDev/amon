import { ACESFilmicToneMapping, Frustum, Group, Matrix4, PCFShadowMap, PerspectiveCamera, SRGBColorSpace, Scene, WebGLRenderer } from 'three'
import { SECTOR_SIZE } from '@amon/shared/config'
import { groundFromHeights, worldFromGlobals } from '@amon/shared/worldgen'
import type { PropKind, Spawn, World, WorldParams } from '@amon/shared/worldgen'
import type { WorldReply, WorldRequest } from '../../workers/messages.ts'
import type { EntityLayer, GameRenderer, NearProp, OnProgress, Quality, RenderStats } from '../api.ts'
import type { SharedUniforms } from './atmosphere.ts'
import { Grass } from './grass.ts'
import { JobQueue, loadFailed } from './jobs.ts'
import type { Job } from './jobs.ts'
import { loadModels } from './models.ts'
import { TileTree, ringLevels, squareDistance } from './rings.ts'
import type { TileNode } from './rings.ts'
import { Sky, createSkyTable } from './sky.ts'
import { TilePool, createTerrainMaterial } from './terrain.ts'
import type { TileMesh } from './terrain.ts'
import { createNoiseTexture, loadManifest, loadTerrainTextures } from './textures.ts'
import { Uploads } from './uploads.ts'
import { Vegetation } from './vegetation.ts'
import { finishesWithin } from './wait.ts'
import { Water } from './water.ts'

const PIXELS: Record<Quality, { scale: number; max: number; texture: number; rings: number }> = {
  low: { scale: 0.75, max: 1, texture: 512, rings: 0.7 },
  medium: { scale: 1, max: 1, texture: 1024, rings: 1 },
  high: { scale: 1, max: 2, texture: 1024, rings: 1 },
}
/** Metros que se camina antes de volver a repasar qué falta cargar. */
const REPLAN_METRES = 3
const REPLAN_SECONDS = 0.4
/** Sectores a esta distancia van antes que cualquier otra cosa: ahí se pisa. */
const URGENT = 80
/** Turno de los impostores en la cola de subidas: después del suelo cercano y del pasto. */
const BLOCK_PRIORITY = 400

/** Lo que se espera a que los shaders se terminen solos antes de exigirlos. */
const SHADERS_MS = 800

type Node = TileNode<TileMesh>
type Marks = RenderStats['marks']

export class WorldRenderer implements GameRenderer {
  entities: EntityLayer | null = null
  world: World | null = null
  /** Lugares de aparición que calculó el Worker. */
  spawns: Spawn[] = []
  private renderer!: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(75, 1, 0.2, 12_000)
  private readonly terrain = new Group()
  private quality: Quality = 'medium'
  private canvas!: HTMLCanvasElement
  private workers: Worker[] = []
  private jobs!: JobQueue<WorldRequest>
  private readonly uploads = new Uploads()
  private tree!: TileTree<TileMesh>
  private pool!: TilePool
  private sky!: Sky
  private water!: Water
  private vegetation!: Vegetation
  private grass: Grass | null = null
  private shared!: SharedUniforms
  private readonly nodes = new Map<string, Node>()
  private readonly tilesQueued = new Set<string>()
  private readonly recycled: ArrayBuffer[] = []
  private visible: Node[] = []
  private yaw = 0
  private placed = false
  private planX = Infinity
  private planZ = Infinity
  private planYaw = 0
  private sincePlan = 0
  private replan = true
  private started = 0
  private marks: Marks = { world: null, island: null, sector: null, playable: null }
  private frames = 0
  private fps = 0
  private fpsTime = 0
  private fpsFrames = 0
  private frameMs = 0
  private calls = 0
  private triangles = 0
  private missingTiles = 0
  private missingSectors = 0
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly near: NearProp = { resourceId: 0, kind: 0, x: 0, y: 0, z: 0, yaw: 0, scale: 1 }
  /** Agotados que avisó el servidor antes de que hubiera vegetación. */
  private readonly early = new Map<number, number>()
  private day = 0.5
  private disposed = false

  async init(canvas: HTMLCanvasElement, params: WorldParams, quality: Quality, onProgress: OnProgress = () => {}): Promise<void> {
    this.started = performance.now()
    this.canvas = canvas
    this.quality = quality
    const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false })
    this.renderer = renderer
    renderer.outputColorSpace = SRGBColorSpace
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap
    renderer.info.autoReset = false
    const gl = renderer.getContext() as WebGL2RenderingContext
    this.shared = { skyTable: { value: createSkyTable() }, noise: { value: createNoiseTexture(Math.min(renderer.capabilities.getMaxAnisotropy(), 8)) }, time: { value: 0 } }
    this.sky = new Sky(this.scene, quality, this.shared)
    this.sky.setDay(this.day)
    this.sky.finishTable()
    this.water = new Water(this.scene, this.shared)
    this.scene.add(this.terrain)
    this.vegetation = new Vegetation(gl, params.size, quality, this.shared, this.sky.lights.map((l) => l.shadow.camera))
    for (const [id, hp] of this.early) this.vegetation.setResource(id, hp)
    this.early.clear()
    this.scene.add(this.vegetation.group)
    this.tree = new TileTree<TileMesh>(params.size, ringLevels(PIXELS[quality].rings), (mesh) => this.pool.release(mesh))
    this.resize()

    onProgress('world', 0.02)
    const assets = this.loadAssets(gl, quality)
    await this.startWorkers(params)
    onProgress('world', 0.25)
    const world = this.world!
    this.water.setWorld(world)
    if (!this.placed) {
      const spawn = this.spawns[0]
      if (spawn) this.setCamera(spawn.x, spawn.y + 1.65, spawn.z, spawn.yaw, 0, this.camera.fov)
    }
    // La cola ya trabaja mientras bajan las texturas.
    this.plan()
    await assets
    onProgress('assets', 0.55)
    await this.until(() => {
      this.pump(12)
      if (this.marks.island === null && this.tree.roots.every((r) => r.mesh !== null)) this.mark('island')
      if (this.marks.sector === null && this.ownSectorReady()) this.mark('sector')
      onProgress('terrain', 0.55 + 0.3 * this.tree.roots.filter((r) => r.mesh !== null).length / this.tree.roots.length)
      const ready = this.marks.island !== null && this.marks.sector !== null && this.nearReady()
      // Lo que ya llegó todavía puede estar subiendo o esperando el próximo repaso.
      const idle = this.uploads.size === 0 && !this.replan
      if (loadFailed(ready, idle, this.jobs.stuck)) throw new Error('los Workers no pudieron armar el terreno')
      return ready
    })
    onProgress('shaders', 0.88)
    await this.entities?.init({
      scene: this.scene, camera: this.camera, quality,
      add: (object) => { this.scene.add(object) },
      remove: (object) => { this.scene.remove(object) },
      ground: (x, z) => this.ground(x, z),
    })
    await this.warmUp()
    this.mark('playable')
    onProgress('ready', 1)
  }

  private mark(name: keyof Marks): void { this.marks[name] = performance.now() - this.started }

  /** Espera cuadro a cuadro sin trabar la página (con la pestaña escondida sigue igual). */
  private async until(done: () => boolean): Promise<void> {
    while (!this.disposed && !done()) await new Promise((resolve) => setTimeout(resolve, 4))
  }

  private async loadAssets(gl: WebGL2RenderingContext, quality: Quality): Promise<void> {
    const anisotropy = Math.min(this.renderer.capabilities.getMaxAnisotropy(), quality === 'low' ? 2 : 8)
    const manifest = await loadManifest()
    const [textures, { models }] = await Promise.all([
      loadTerrainTextures(manifest, PIXELS[quality].texture, anisotropy),
      loadModels(),
      this.vegetation.loadImpostors(manifest, anisotropy),
    ])
    if (this.disposed) return
    this.renderer.initTexture(textures.color)
    this.renderer.initTexture(textures.detail)
    this.pool = new TilePool(gl, this.terrain, createTerrainMaterial(textures, this.shared, this.vegetation.far))
    this.pool.reserve(180)
    this.vegetation.setModels(models)
    for (const model of models) {
      for (const part of model.lods.flat()) {
        for (const map of [part.material.map, part.material.normalMap, part.material.roughnessMap]) if (map) this.renderer.initTexture(map)
      }
    }
    this.grass = new Grass(gl, quality, this.shared, textures.average)
    this.scene.add(this.grass.group)
    // Los Workers no esperan a las imágenes: lo que ya entregaron se encola ahora.
    for (const steps of this.vegetation.pendingBlockSteps()) this.uploads.add(BLOCK_PRIORITY, steps)
  }

  private async startWorkers(params: WorldParams): Promise<void> {
    const count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2))
    this.workers = Array.from({ length: count }, () =>
      new Worker(new URL('../../workers/world.worker.ts', import.meta.url), { type: 'module' }))
    this.jobs = new JobQueue<WorldRequest>(this.workers.map((w) => ({
      post: (message: WorldRequest, transfer: Transferable[]) => { w.postMessage(message, transfer) },
    })))
    const first = this.workers[0]!
    await new Promise<void>((resolve, reject) => {
      this.workers.forEach((worker, index) => {
        worker.onerror = (event) => {
          const reason = event.message || 'no se pudo iniciar un Worker'
          if (!this.world) {
            reject(new Error(reason))
            return
          }
          // Un error sin atrapar deja al Worker en un estado desconocido: siguen los demás.
          console.error(`Worker ${index} del mundo caído: ${reason}`)
          worker.terminate()
          this.jobs.retire(index)
          this.replan = true
        }
        worker.onmessage = (event: MessageEvent<WorldReply>) => {
          const m = event.data
          if (m.type !== 'created') {
            this.receive(m)
            return
          }
          this.world = worldFromGlobals(params, m.globals)
          this.spawns = m.spawns
          // Se calcula una vez y se clona: los demás no repiten la fase global.
          for (const other of this.workers) if (other !== first) other.postMessage({ type: 'globals', params, globals: m.globals } satisfies WorldRequest)
          this.mark('world')
          resolve()
        }
      })
      first.postMessage({ type: 'create', params } satisfies WorldRequest)
    })
  }

  private receive(m: Exclude<WorldReply, { type: 'created' }>): void {
    if (this.disposed) return
    if (m.type === 'failed') {
      // Queda libre: el próximo repaso lo vuelve a pedir, hasta el tope de intentos de la cola.
      console.error(`Falló un trabajo del mundo (${this.jobs.fail(m.id) ?? m.id}): ${m.reason}`)
      this.replan = true
      return
    }
    const key = this.jobs.finish(m.id)
    if (key === null) return
    switch (m.type) {
      case 'tile': {
        const node = this.nodes.get(key)
        this.nodes.delete(key)
        if (!node) return
        this.tilesQueued.add(key)
        const size = this.tree.levels[node.level]!.size
        let tile: TileMesh | null = null
        let rest: (() => void)[] = []
        const priority = squareDistance(node.x, node.z, size, this.camera.position.x, this.camera.position.z) - (node.level === 0 ? 1e6 : 0)
        this.uploads.add(priority, [
          () => {
            tile = this.pool.take()
            rest = this.pool.uploadSteps(tile, m.buffer, node.x, node.z, size, m.min, m.max)
            rest.shift()!()
          },
          () => { rest.shift()!() },
          () => { rest.shift()!() },
          () => { rest.shift()!() },
          () => {
            rest.shift()!()
            this.tree.attach(node, tile!)
            this.tilesQueued.delete(key)
            if (this.recycled.length < 16) this.recycled.push(m.buffer)
            this.replan = true
          },
        ])
        return
      }
      case 'sector': {
        const [sx, sz] = key.slice(1).split(',').map(Number) as [number, number]
        let minY = Infinity
        let maxY = -Infinity
        for (const h of m.heights) {
          if (h < minY) minY = h
          if (h > maxY) maxY = h
        }
        // Las alturas quedan disponibles ya: `ground` no espera a la GPU.
        this.vegetation.addSector({ sx, sz, heights: m.heights, props: m.props, matrices: m.matrices, minY, maxY })
        const steps = this.vegetation.blockSteps(sx, sz)
        if (steps.length > 0) this.uploads.add(BLOCK_PRIORITY, steps)
        return
      }
      case 'grass': {
        const [sx, sz] = key.slice(1).split(',').map(Number) as [number, number]
        const id = this.vegetation.key(sx, sz)
        const steps = this.grass?.steps(id, sx, sz, this.world!.params.size, m.cells) ?? []
        if (steps.length > 0) this.uploads.add(20, steps)
        return
      }
      case 'depth':
        this.depthReady = true
        this.uploads.add(5000, [() => { this.water.setDepth(m.data, m.side) }])
    }
  }

  /** Repasa anillos, sectores y pasto; la cola se rehace entera, así lo que quedó lejos se cancela solo. */
  private plan(): void {
    const world = this.world
    if (!world) return
    const { x, z } = this.camera.position
    this.planX = x
    this.planZ = z
    this.planYaw = this.yaw
    this.sincePlan = 0
    this.replan = false
    const { size } = world.params
    const half = size / 2
    const lookX = -Math.sin(this.yaw)
    const lookZ = -Math.cos(this.yaw)
    /** De cerca a lejos, con lo que está delante de la cámara primero. */
    const priority = (px: number, pz: number, side: number): number => {
      const d = squareDistance(px, pz, side, x, z)
      const dx = px + side / 2 - x
      const dz = pz + side / 2 - z
      const facing = (dx * lookX + dz * lookZ) / Math.max(Math.hypot(dx, dz), 1)
      return d < URGENT ? d - 500 : d * (1.5 - 0.5 * facing)
    }
    const jobs: Job<WorldRequest>[] = []
    const { visible, missing } = this.tree.update(x, z)
    for (const node of this.visible) if (node.mesh) node.mesh.mesh.visible = false
    this.visible = visible
    for (const node of visible) node.mesh!.mesh.visible = true
    this.nodes.clear()
    this.missingTiles = 0
    for (const node of missing) {
      const level = this.tree.levels[node.level]!
      const key = `t${node.level},${node.x},${node.z}`
      this.missingTiles++
      if (this.tilesQueued.has(key)) continue
      this.nodes.set(key, node)
      jobs.push({
        key, priority: priority(node.x, node.z, level.size) - (node.level === 0 ? 1e6 : 0),
        make: (id) => {
          const buffer = this.recycled.pop() ?? null
          return { message: { type: 'tile', id, x: node.x, z: node.z, step: level.step, buffer }, transfer: buffer ? [buffer] : [] }
        },
      })
    }

    const reach = this.vegetation.far
    const perSide = size / SECTOR_SIZE
    const range = (v: number): [number, number] => [
      Math.max(Math.floor((v - reach + half) / SECTOR_SIZE), 0), Math.min(Math.floor((v + reach + half) / SECTOR_SIZE), perSide - 1),
    ]
    const [x0, x1] = range(x)
    const [z0, z1] = range(z)
    this.missingSectors = 0
    for (let sz = z0; sz <= z1; sz++) {
      for (let sx = x0; sx <= x1; sx++) {
        const px = sx * SECTOR_SIZE - half
        const pz = sz * SECTOR_SIZE - half
        if (squareDistance(px, pz, SECTOR_SIZE, x, z) > reach || this.vegetation.sectors.has(this.vegetation.key(sx, sz))) continue
        this.missingSectors++
        // Un poco antes que la malla del mismo lugar: sin alturas no se camina.
        jobs.push({
          key: `s${sx},${sz}`, priority: priority(px, pz, SECTOR_SIZE) - 1,
          make: (id) => ({ message: { type: 'sector', id, sx, sz }, transfer: [] }),
        })
      }
    }
    for (const [, s] of this.vegetation.sectors) {
      if (squareDistance(s.sx * SECTOR_SIZE - half, s.sz * SECTOR_SIZE - half, SECTOR_SIZE, x, z) > reach + 160) {
        this.vegetation.removeSector(s.sx, s.sz)
      }
    }

    const grass = this.grass
    if (grass) {
      const wanted = new Set<number>()
      const g = grass.reach + 12
      for (let sz = Math.max(Math.floor((z - g + half) / SECTOR_SIZE), 0); sz <= Math.min(Math.floor((z + g + half) / SECTOR_SIZE), perSide - 1); sz++) {
        for (let sx = Math.max(Math.floor((x - g + half) / SECTOR_SIZE), 0); sx <= Math.min(Math.floor((x + g + half) / SECTOR_SIZE), perSide - 1); sx++) {
          const id = this.vegetation.key(sx, sz)
          wanted.add(id)
          if (grass.has(id)) continue
          jobs.push({
            key: `g${sx},${sz}`, priority: squareDistance(sx * SECTOR_SIZE - half, sz * SECTOR_SIZE - half, SECTOR_SIZE, x, z) + 30,
            make: (jobId) => ({ message: { type: 'grass', id: jobId, sx, sz, perMetre: grass.perMetre }, transfer: [] }),
          })
        }
      }
      for (const id of [...grass.keys()]) if (!wanted.has(id)) grass.remove(id)
    }
    if (!this.depthReady) {
      jobs.push({
        key: 'depth', priority: 700,
        make: (id) => ({ message: { type: 'depth', id, step: 8 }, transfer: [] }),
      })
    }
    this.jobs.replace(jobs)
  }
  private depthReady = false

  /** Trabajo de cada cuadro fuera del dibujo: pedir, recibir y subir dentro del presupuesto. */
  private pump(budgetMs?: number): void {
    const { x, z } = this.camera.position
    if (this.replan || Math.hypot(x - this.planX, z - this.planZ) > REPLAN_METRES || Math.abs(this.yaw - this.planYaw) > 0.5 || this.sincePlan > REPLAN_SECONDS) this.plan()
    if (this.pool) this.uploads.run(budgetMs)
  }

  private ownSectorReady(): boolean { return this.ground(this.camera.position.x, this.camera.position.z) !== null }

  /** Suelo a 1 m alrededor, ya en la GPU. */
  private nearReady(): boolean {
    if (this.replan) return false
    const { x, z } = this.camera.position
    return this.visible.some((n) => this.tree.levels[n.level]!.step === 1 && squareDistance(n.x, n.z, 64, x, z) === 0)
  }

  /** Compila todo lo que se va a usar (también las sombras) antes de dar el control. */
  private async warmUp(): Promise<void> {
    this.camera.updateMatrixWorld()
    this.sky.update(this.camera, this.yaw)
    this.vegetation.update(this.camera)
    // Three.js solo pregunta si ya están, y Chrome a veces no los termina nunca si nadie le pide el resultado.
    if (!await finishesWithin(this.renderer.compileAsync(this.scene, this.camera), SHADERS_MS)) this.finishShaders()
    if (this.disposed) return
    for (let i = 0; i < 4; i++) {
      this.draw()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    this.renderer.getContext().finish()
    this.uploads.resetPeak()
  }

  /** Pide el resultado de cada programa: obliga a terminarlo, y la espera de `compileAsync` también se cierra. */
  private finishShaders(): void {
    const gl = this.renderer.getContext()
    for (const { program } of this.renderer.info.programs ?? []) gl.getProgramParameter(program as WebGLProgram, gl.LINK_STATUS)
  }

  setCamera(x: number, y: number, z: number, yaw: number, pitch: number, fovDeg: number): void {
    this.placed = true
    this.yaw = yaw
    this.camera.position.set(x, y, z)
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ')
    if (this.camera.fov !== fovDeg) {
      this.camera.fov = fovDeg
      this.camera.updateProjectionMatrix()
    }
    this.camera.updateMatrixWorld()
  }

  setDayTime(t: number): void {
    this.day = t
    this.sky?.setDay(t)
  }

  ground(x: number, z: number): number | null {
    if (!this.world) return null
    const half = this.world.params.size / 2
    const gx = x + half
    const gz = z + half
    const sx = Math.floor(gx / SECTOR_SIZE)
    const sz = Math.floor(gz / SECTOR_SIZE)
    const perSide = this.world.params.size / SECTOR_SIZE
    if (!(sx >= 0 && sz >= 0 && sx < perSide && sz < perSide)) return null
    const sector = this.vegetation.sectors.get(sz * perSide + sx)
    return sector ? groundFromHeights(sector.heights, gx - sx * SECTOR_SIZE, gz - sz * SECTOR_SIZE) : null
  }

  propsNear(minX: number, minZ: number, maxX: number, maxZ: number, cb: (prop: NearProp) => void): void {
    if (!this.world) return
    const half = this.world.params.size / 2
    const perSide = this.world.params.size / SECTOR_SIZE
    const { near } = this
    const index = (v: number): number => Math.min(Math.max(Math.floor((v + half) / SECTOR_SIZE), 0), perSide - 1)
    for (let sz = index(minZ); sz <= index(maxZ); sz++) {
      for (let sx = index(minX); sx <= index(maxX); sx++) {
        const sector = this.vegetation.sectors.get(sz * perSide + sx)
        if (!sector) continue
        const { props } = sector
        const base = (sz * perSide + sx) * 1024
        for (let i = 0; i < props.count; i++) {
          const x = props.x[i]!
          const z = props.z[i]!
          if (x < minX || x > maxX || z < minZ || z > maxZ || this.vegetation.isGone(base + i)) continue
          near.resourceId = base + i
          near.kind = props.kind[i] as PropKind
          near.x = x
          near.y = props.y[i]!
          near.z = z
          near.yaw = props.yaw[i]!
          near.scale = props.scale[i]!
          cb(near)
        }
      }
    }
  }

  setResource(resourceId: number, hp: number): void {
    if (this.vegetation) this.vegetation.setResource(resourceId, hp)
    else this.early.set(resourceId, hp)
  }

  resize(): void {
    if (!this.renderer) return
    const { scale, max } = PIXELS[this.quality]
    const width = this.canvas.clientWidth || window.innerWidth
    const height = this.canvas.clientHeight || window.innerHeight
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, max) * scale)
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  frame(dtSec: number): void {
    const begin = performance.now()
    this.shared.time.value += dtSec
    this.sincePlan += dtSec
    this.pump()
    this.entities?.frame(dtSec)
    this.sky.update(this.camera, this.yaw)
    this.water.update(this.sky, this.camera.position.x, this.camera.position.z)
    this.vegetation.update(this.camera)
    this.draw()
    this.frames++
    this.fpsFrames++
    this.fpsTime += dtSec
    if (this.fpsTime >= 0.5) {
      this.fps = this.fpsFrames / this.fpsTime
      this.fpsFrames = 0
      this.fpsTime = 0
    }
    this.frameMs = performance.now() - begin
  }

  private draw(): void {
    this.matrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.matrix)
    this.grass?.update(this.frustum, this.camera.position.x, this.camera.position.z)
    this.renderer.toneMappingExposure = this.sky.exposure
    this.renderer.info.reset()
    this.renderer.render(this.scene, this.camera)
    this.calls = this.renderer.info.render.calls
    this.triangles = this.renderer.info.render.triangles
  }

  /** Vuelve a contar el peor cuadro de subida desde ahora. */
  resetPeaks(): void { this.uploads.resetPeak() }

  stats(): RenderStats {
    return {
      quality: this.quality, frames: this.frames, fps: this.fps, frameMs: this.frameMs,
      uploadMs: this.uploads.lastMs, uploadMaxMs: this.uploads.peakMs,
      calls: this.calls, triangles: this.triangles,
      sectorsReady: this.vegetation?.sectors.size ?? 0, sectorsPending: this.missingSectors,
      tilesVisible: this.visible.length, tilesPending: this.missingTiles,
      uploadsQueued: this.uploads.size, cancelled: this.jobs?.cancelled ?? 0,
      props: this.vegetation?.props ?? 0, workers: this.workers.length, marks: { ...this.marks },
    }
  }

  dispose(): void {
    this.disposed = true
    for (const worker of this.workers) worker.terminate()
    this.entities?.dispose()
    this.vegetation?.dispose()
    this.grass?.dispose()
    this.water?.dispose()
    this.sky?.dispose()
    this.renderer?.dispose()
  }
}
