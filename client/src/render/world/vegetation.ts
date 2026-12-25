import {
  BufferAttribute, DataArrayTexture, DoubleSide, DynamicDrawUsage, Frustum, GLBufferAttribute, Group, InstancedBufferAttribute,
  InstancedBufferGeometry, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshDepthMaterial, MeshStandardMaterial,
  RGBADepthPacking, SRGBColorSpace, Sphere,
} from 'three'
import type { Camera, Material, PerspectiveCamera } from 'three'
import { PROP_KINDS } from '@amon/shared/worldgen'
import type { PropArrays } from '@amon/shared/worldgen'
import { SECTOR_SIZE } from '@amon/shared/config'
import type { Quality } from '../api.ts'
import { patch, withSky } from './atmosphere.ts'
import type { SharedUniforms } from './atmosphere.ts'
import { FOLIAGE_NORMAL, MODEL_PATHS } from './models.ts'
import type { ModelPart, PropModel } from './models.ts'
import { loadPixels } from './textures.ts'
import type { ImpostorInfo, Manifest } from './textures.ts'
import { setBuffer, sphereVisible } from './terrain.ts'

export interface Sector {
  sx: number
  sz: number
  heights: Float32Array
  props: PropArrays
  matrices: Float32Array
  minY: number
  maxY: number
}

/** Entrada y salida de cada nivel, en metros: dos niveles conviven en la franja y se reparten los píxeles. */
interface Band { in0: number; in1: number; out0: number; out1: number }
const bands = (k: number): Band[] => [
  { in0: -2, in1: -1, out0: 36 * k, out1: 40 * k },
  { in0: 36 * k, in1: 40 * k, out0: 102 * k, out1: 110 * k },
  { in0: 102 * k, in1: 110 * k, out0: 204 * k, out1: 220 * k },
]
const DISTANCE: Record<Quality, { near: number; far: number }> = {
  low: { near: 0.6, far: 600 }, medium: { near: 1, far: 900 }, high: { near: 1.15, far: 1000 },
}

const FADE_PARS = /* glsl */`
varying float vNear;
uniform vec4 fadeBand;
// Trama por píxel: lo que un nivel deja, lo pone el siguiente.
void fadeClip() {
  float grid = fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( 0.06711056, 0.00583715 ) ) ) );
  if ( grid > smoothstep( fadeBand.x, fadeBand.y, vNear ) && fadeBand.y > 0.0 ) discard;
  if ( grid < smoothstep( fadeBand.z, fadeBand.w, vNear ) ) discard;
}`

const WIND = /* glsl */`
#ifdef HAS_SWAY
  {
    vec3 root = instanceMatrix[ 3 ].xyz;
    float gust = texture2D( noiseMap, root.xz * 0.0045 + vec2( time * 0.035, time * 0.012 ) ).r;
    float lean = ( gust * 0.55 + 0.12 + 0.1 * sin( time * 1.3 + root.x * 0.21 + root.z * 0.17 ) ) * sway.r * sway.r;
    float flutter = sin( time * 4.1 + sway.g * 19.0 + position.y * 1.7 ) * sway.r * 0.035 * ( 0.4 + gust );
    vec3 push = vec3( lean * 0.62, - lean * 0.06, lean * 0.3 ) + vec3( flutter, flutter * 0.6, - flutter );
    mat3 turn = mat3( instanceMatrix );
    transformed += transpose( turn ) * push / dot( turn[ 1 ], turn[ 1 ] );
  }
#endif`

interface Layer {
  kind: number
  lod: number
  meshes: InstancedMesh[]
  /** Sombra: qué cascadas usan esta lista. */
  shadow: boolean
  count: number
  matrices: Float32Array
}

/** Objeto cuyo identificador sale de sector e índice. */
const RESOURCE_BITS = 10

export class Vegetation {
  readonly group = new Group()
  readonly sectors = new Map<number, Sector>()
  readonly far: number
  private readonly gone = new Set<number>()
  private readonly bands: Band[]
  private readonly layers: Layer[] = []
  /** layers[kind * 5 + lod]; 3 y 4 son las listas de sombra cercana y lejana. */
  private readonly blocks = new Map<number, ImpostorBlock>()
  private impostorMaterial: MeshStandardMaterial | null = null
  private impostorSize: Float32Array = new Float32Array(PROP_KINDS.length * 4)
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly sphere = new Sphere()
  private readonly last = new Matrix4()
  private dirty = true
  private readonly perSide: number
  props = 0

  constructor(
    private readonly gl: WebGL2RenderingContext, private readonly worldSize: number, quality: Quality,
    private readonly shared: SharedUniforms, private readonly shadowCameras: Camera[],
  ) {
    this.bands = bands(DISTANCE[quality].near)
    this.far = DISTANCE[quality].far
    this.perSide = worldSize / SECTOR_SIZE
  }

  /** Arma las mallas instanciadas. Cada una arranca con una copia bajo tierra para que se compile todo antes de jugar. */
  setModels(models: PropModel[]): void {
    const prepared = new Map<Material, { main: MeshStandardMaterial[]; depth: MeshDepthMaterial }>()
    const prepare = (part: ModelPart, tree: boolean): { main: MeshStandardMaterial[]; depth: MeshDepthMaterial } => {
      const known = prepared.get(part.material)
      if (known) return known
      const main = this.bands.map((band, lod) => this.mainMaterial(part, tree, band, lod))
      const made = { main, depth: this.depthMaterial(part, tree) }
      prepared.set(part.material, made)
      return made
    }
    models.forEach((model, kind) => {
      for (let slot = 0; slot < 5; slot++) {
        const shadow = slot > 2
        const lod = shadow ? slot - 2 : slot
        const capacity = 256
        const matrices = new Float32Array(capacity * 16)
        const layer: Layer = { kind, lod, meshes: [], shadow, count: 1, matrices }
        for (const part of model.lods[lod]!) {
          const { main, depth } = prepare(part, model.tree)
          const mesh = new InstancedMesh(part.geometry, main[lod], capacity)
          mesh.frustumCulled = false
          mesh.matrixAutoUpdate = false
          mesh.instanceMatrix.setUsage(DynamicDrawUsage)
          mesh.receiveShadow = !shadow
          mesh.castShadow = shadow
          mesh.setMatrixAt(0, this.matrix.makeTranslation(0, -900, 0))
          mesh.count = 1
          if (shadow) this.shadowOnly(mesh, layer, slot === 3, depth)
          layer.meshes.push(mesh)
          this.group.add(mesh)
        }
        this.layers.push(layer)
      }
    })
    this.dirty = true
  }

  /** Malla que existe solo para la sombra: en la pasada normal dibuja cero copias. */
  private shadowOnly(mesh: InstancedMesh, layer: Layer, near: boolean, depth: MeshDepthMaterial): void {
    mesh.customDepthMaterial = depth
    mesh.onBeforeRender = () => { mesh.count = 0 }
    mesh.onAfterRender = () => { mesh.count = layer.count }
    mesh.onBeforeShadow = (_r, _s, _c, shadowCamera) => {
      const cascade = this.shadowCameras.indexOf(shadowCamera)
      mesh.count = near === cascade < 2 ? layer.count : 0
    }
    mesh.onAfterShadow = () => { mesh.count = layer.count }
  }

  private mainMaterial(part: ModelPart, tree: boolean, band: Band, lod: number): MeshStandardMaterial {
    const material = part.material.clone()
    const fade = { value: [band.in0, band.in1, band.out0, band.out1] }
    // Sin mapa de entorno un metal se ve negro.
    material.metalness = Math.min(material.metalness, 0.25)
    material.aoMapIntensity = 0.65
    if (part.foliage) {
      material.shadowSide = DoubleSide
      material.alphaToCoverage = true
      material.alphaTest = 0.5
      material.roughness = 1
      material.color.multiplyScalar(0.8)
    }
    withSky(material, this.shared, `amon-prop-${tree}-${part.foliage}-${lod}`, (shader) => {
      Object.assign(shader.uniforms, { time: this.shared.time, noiseMap: this.shared.noise, fadeBand: fade })
      let v = patch(shader.vertexShader, '#include <common>', `#include <common>
        ${tree ? '#define HAS_SWAY\nattribute vec4 sway; varying float vAo;' : ''}
        uniform float time; uniform sampler2D noiseMap; varying float vNear;`)
      v = patch(v, '#include <begin_vertex>', `#include <begin_vertex>
        vNear = distance( cameraPosition.xz, instanceMatrix[ 3 ].xz );
        ${tree ? 'vAo = sway.b;' : ''}
        ${WIND}`)
      shader.vertexShader = v
      let f = patch(shader.fragmentShader, '#include <common>', `#include <common>\n${FADE_PARS}\n${tree ? 'varying float vAo;' : ''}`)
      f = patch(f, '#include <map_fragment>', part.foliage && part.material.map
        // Mapa un nivel más fino y alfa más exigente de lejos: las agujas no se empastan en una mancha.
        ? `fadeClip();
           vec4 leaf = texture2D( map, vMapUv, - 1.2 );
           diffuseColor *= leaf;
           diffuseColor.a *= mix( 1.0, 0.86, smoothstep( 8.0, 60.0, vNear ) );`
        : 'fadeClip();\n#include <map_fragment>')
      if (part.foliage) {
        f = patch(f, '#include <normal_fragment_begin>', FOLIAGE_NORMAL)
        // La luz atraviesa las agujas: contra el sol la copa no queda negra.
        f = patch(f, '#include <lights_fragment_end>', `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += directionalLights[ 0 ].color * cascadeShadow * diffuseColor.rgb * vec3( 0.9, 1.0, 0.5 )
            * ( 0.02 + 0.07 * pow( max( dot( - geometryViewDir, directionalLights[ 0 ].direction ), 0.0 ), 3.0 ) );
          #endif`)
      }
      if (tree) f = patch(f, '#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= 0.5 + 0.5 * vAo; reflectedLight.directDiffuse *= 0.5 + 0.5 * vAo;' +
        // Con normales infladas el brillo rasante blanquea la copa a contraluz.
        (part.foliage ? ' reflectedLight.directSpecular *= 0.08; reflectedLight.indirectSpecular *= 0.3;' : ''))
      shader.fragmentShader = f
    })
    return material
  }

  private depthMaterial(part: ModelPart, tree: boolean): MeshDepthMaterial {
    const material = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { time: this.shared.time, noiseMap: this.shared.noise })
      let v = patch(shader.vertexShader, '#include <common>', `#include <common>
        ${tree ? '#define HAS_SWAY\nattribute vec4 sway;' : ''} uniform float time; uniform sampler2D noiseMap;`)
      v = patch(v, '#include <begin_vertex>', `#include <begin_vertex>\n${WIND}`)
      shader.vertexShader = v
    }
    material.customProgramCacheKey = () => `amon-prop-depth-${tree}`
    material.map = part.material.map
    material.alphaTest = part.material.alphaTest
    return material
  }

  async loadImpostors(manifest: Manifest | null, anisotropy: number): Promise<void> {
    const width = 1024
    const height = 256
    const kinds = PROP_KINDS.map((name) => manifest?.models[MODEL_PATHS[name]]?.impostor ?? null)
    const layers = PROP_KINDS.length
    const color = new Uint8Array(width * height * 4 * layers)
    const normal = new Uint8Array(width * height * 4 * layers)
    await Promise.all(PROP_KINDS.map(async (name, k) => {
      if (!MODEL_PATHS[name].includes('/trees/')) return
      const info: ImpostorInfo = kinds[k] ?? {
        color: '', normal: '', views: 8, bottom: 0,
        width: name === 'Bush' ? 2 : 5.4, height: name === 'PineC' ? 16.5 : name === 'PineA' ? 15 : name === 'Bush' ? 1.8 : 10.8,
      }
      this.impostorSize.set([info.width, info.height, info.bottom, 1], k * 4)
      const [c, n] = kinds[k]
        ? await Promise.all([loadPixels(info.color, width, height), loadPixels(info.normal, width, height)])
        : [null, null]
      const base = width * height * 4 * k
      if (c) color.set(c, base)
      if (n) normal.set(n, base)
      if (!c || !n) drawFallbackImpostor(name === 'Bush', color.subarray(base), normal.subarray(base), width, height, !c, !n)
      if (c) bleed(color.subarray(base, base + width * height * 4))
    }))
    const make = (data: Uint8Array<ArrayBuffer>, srgb: boolean): DataArrayTexture => {
      const t = new DataArrayTexture(data, width, height, layers)
      t.minFilter = LinearMipmapLinearFilter
      t.magFilter = LinearFilter
      t.generateMipmaps = true
      t.anisotropy = Math.min(anisotropy, 4)
      if (srgb) t.colorSpace = SRGBColorSpace
      t.needsUpdate = true
      return t
    }
    this.impostorMaterial = this.createImpostorMaterial(make(color, true), make(normal, false))
    this.dirty = true
  }

  private createImpostorMaterial(color: DataArrayTexture, normal: DataArrayTexture): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ roughness: 1, metalness: 0 })
    const start = this.bands[2]!
    withSky(material, this.shared, 'amon-impostor', (shader) => {
      Object.assign(shader.uniforms, {
        impostorColor: { value: color }, impostorNormal: { value: normal }, impostorSize: { value: this.impostorSize },
        fadeBand: { value: [start.out0, start.out1, 1e6, 2e6] }, treesEnd: { value: this.far },
      })
      let v = patch(shader.vertexShader, '#include <common>', `#include <common>
        attribute vec4 place; attribute vec2 kindYaw;
        uniform float treesEnd; uniform vec4 impostorSize[ ${PROP_KINDS.length} ];
        varying vec3 vCard; varying float vNear; varying mat3 vFacing;`)
      v = patch(v, '#include <beginnormal_vertex>', `
        vec4 cardSize = impostorSize[ int( kindYaw.x ) ];
        vec2 toEye = cameraPosition.xz - place.xz;
        vNear = length( toEye );
        toEye /= max( vNear, 0.001 );
        vec3 cardRight = vec3( toEye.y, 0.0, - toEye.x );
        vFacing = mat3( viewMatrix ) * mat3( cardRight, vec3( 0.0, 1.0, 0.0 ), vec3( toEye.x, 0.0, toEye.y ) );
        float turn = floor( ( atan( toEye.x, toEye.y ) - kindYaw.y ) / 0.78539816 + 0.5 );
        turn = mod( turn, 8.0 );
        vCard = vec3( ( turn + position.x + 0.5 ) / 8.0, 1.0 - position.y, kindYaw.x );
        vec3 objectNormal = vec3( toEye.x, 0.35, toEye.y );`)
      v = patch(v, '#include <begin_vertex>', `
        vec3 transformed = place.xyz + ( cardRight * position.x * cardSize.x + vec3( 0.0, position.y * cardSize.y + cardSize.z, 0.0 ) ) 
          // En el borde se achican hasta el piso, cada árbol a su tiempo.
          * place.w * ( 1.0 - smoothstep( 0.72, 0.98, vNear / treesEnd + 0.16 * fract( place.x * 0.37 + place.z * 0.73 ) ) );`)
      shader.vertexShader = v
      let f = patch(shader.fragmentShader, '#include <common>', `#include <common>
        precision highp sampler2DArray;
        ${FADE_PARS}
        uniform sampler2DArray impostorColor; uniform sampler2DArray impostorNormal;
        varying vec3 vCard; varying mat3 vFacing;`)
      f = patch(f, '#include <map_fragment>', `
        fadeClip();
        vec4 card = texture( impostorColor, vCard );
        // De lejos los mapas chicos pierden alfa: el umbral baja con la distancia para que el bosque no se ralee.
        if ( card.a < mix( 0.5, 0.3, smoothstep( 220.0, 800.0, vNear ) ) ) discard;
        diffuseColor.rgb = card.rgb * vec3( 0.78, 0.98, 1.02 );`)
      f = patch(f, '#include <normal_fragment_maps>', `
        normal = normalize( vFacing * ( texture( impostorNormal, vCard ).xyz * 2.0 - 1.0 ) );`)
      f = patch(f, '#include <aomap_fragment>', 'reflectedLight.directSpecular *= 0.08; reflectedLight.indirectSpecular *= 0.3;')
      shader.fragmentShader = f
    })
    return material
  }

  // — Sectores —

  key(sx: number, sz: number): number { return sz * this.perSide + sx }

  addSector(sector: Sector): void {
    this.sectors.set(this.key(sector.sx, sector.sz), sector)
    this.props += sector.props.count
    this.dirty = true
  }

  /** Pasos de subida del bloque de 128 m al que pertenece el sector, si ya están sus cuatro sectores. */
  blockSteps(sx: number, sz: number): (() => void)[] {
    if (!this.impostorMaterial) return []
    const bx = sx >> 1
    const bz = sz >> 1
    const key = this.key(bx, bz)
    if (this.blocks.has(key)) return []
    const four: Sector[] = []
    for (let k = 0; k < 4; k++) {
      const s = this.sectors.get(this.key(bx * 2 + (k & 1), bz * 2 + (k >> 1)))
      if (!s) return []
      four.push(s)
    }
    const block = new ImpostorBlock(this.gl, this.impostorMaterial, this.impostorSize, this.perSide)
    this.blocks.set(key, block)
    // Si un sector se suelta con los pasos en cola, el bloque ya se borró: no hay nada que subir.
    const alive = (): boolean => this.blocks.get(key) === block
    return [
      () => { if (alive()) block.fill(four, this.gone) },
      () => {
        if (!alive()) return
        block.upload()
        this.group.add(block.mesh)
        // Nace escondido: con la cámara quieta nadie más pediría el repaso que lo muestra.
        this.dirty = true
      },
    ]
  }

  /** Bloques que quedaron esperando: sus sectores llegaron antes que las imágenes de los impostores. */
  pendingBlockSteps(): (() => void)[][] {
    return [...this.sectors.values()].map((s) => this.blockSteps(s.sx, s.sz)).filter((steps) => steps.length > 0)
  }

  removeSector(sx: number, sz: number): void {
    const key = this.key(sx, sz)
    const sector = this.sectors.get(key)
    if (!sector) return
    this.sectors.delete(key)
    this.props -= sector.props.count
    const blockKey = this.key(sx >> 1, sz >> 1)
    const block = this.blocks.get(blockKey)
    if (block) {
      block.dispose()
      this.group.remove(block.mesh)
      this.blocks.delete(blockKey)
    }
    this.dirty = true
  }

  setResource(id: number, hp: number): void {
    const was = this.gone.has(id)
    if ((hp === 0) === was) return
    if (hp === 0) this.gone.add(id)
    else this.gone.delete(id)
    const sector = id >>> RESOURCE_BITS
    const sx = sector % this.perSide
    const sz = Math.floor(sector / this.perSide)
    this.blocks.get(this.key(sx >> 1, sz >> 1))?.setGone(id, hp === 0)
    this.dirty = true
  }

  isGone(id: number): boolean { return this.gone.has(id) }

  // — Cuadro —

  update(camera: PerspectiveCamera): void {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    if (!this.dirty && close(this.matrix, this.last)) return
    this.last.copy(this.matrix)
    this.dirty = false
    this.frustum.setFromProjectionMatrix(this.matrix)
    const { x: cx, z: cz } = camera.position
    for (const block of this.blocks.values()) block.cull(this.frustum, this.sphere, cx, cz, this.bands[2]!.out0, this.far)
    if (this.layers.length === 0) return
    for (const layer of this.layers) layer.count = 0
    const half = this.worldSize / 2
    const reach = this.bands[2]!.out1
    const x0 = Math.max(Math.floor((cx - reach + half) / SECTOR_SIZE), 0)
    const x1 = Math.min(Math.floor((cx + reach + half) / SECTOR_SIZE), this.perSide - 1)
    const z0 = Math.max(Math.floor((cz - reach + half) / SECTOR_SIZE), 0)
    const z1 = Math.min(Math.floor((cz + reach + half) / SECTOR_SIZE), this.perSide - 1)
    for (let sz = z0; sz <= z1; sz++) {
      for (let sx = x0; sx <= x1; sx++) {
        const sector = this.sectors.get(this.key(sx, sz))
        if (sector) this.collect(sector, cx, cz, half)
      }
    }
    for (const layer of this.layers) {
      for (const mesh of layer.meshes) {
        mesh.count = layer.count
        if (layer.count === 0) continue
        if (mesh.instanceMatrix.array.length !== layer.matrices.length) mesh.instanceMatrix = this.grow(layer)
        else (mesh.instanceMatrix.array as Float32Array).set(layer.matrices.subarray(0, layer.count * 16))
        mesh.instanceMatrix.clearUpdateRanges()
        mesh.instanceMatrix.addUpdateRange(0, layer.count * 16)
        mesh.instanceMatrix.needsUpdate = true
      }
    }
  }

  private grow(layer: Layer): InstancedBufferAttribute {
    const next = new InstancedBufferAttribute(layer.matrices.slice(), 16)
    next.setUsage(DynamicDrawUsage)
    return next
  }

  private collect(sector: Sector, cx: number, cz: number, half: number): void {
    const { props, matrices } = sector
    const mx = (sector.sx + 0.5) * SECTOR_SIZE - half
    const mz = (sector.sz + 0.5) * SECTOR_SIZE - half
    const height = sector.maxY - sector.minY + 20
    const seen = sphereVisible(this.frustum, this.sphere, mx, sector.minY + height / 2, mz, Math.hypot(46, height / 2))
    const base = this.key(sector.sx, sector.sz) << RESOURCE_BITS >>> 0
    const [b0, b1, b2] = this.bands as [Band, Band, Band]
    for (let i = 0; i < props.count; i++) {
      const dx = props.x[i]! - cx
      const dz = props.z[i]! - cz
      const d = Math.sqrt(dx * dx + dz * dz)
      if (d > b2.out1) continue
      if (this.gone.size > 0 && this.gone.has(base + i)) continue
      const k = props.kind[i]! * 5
      if (seen) {
        if (d < b0.out1) this.push(k, matrices, i)
        if (d > b1.in0 && d < b1.out1) this.push(k + 1, matrices, i)
        if (d > b2.in0) this.push(k + 2, matrices, i)
      }
      // Lo que queda atrás también da sombra.
      if (d < 85) this.push(k + 3, matrices, i)
      if (this.shadowCameras.length > 2 && d < 215 && props.kind[i] !== 4) this.push(k + 4, matrices, i)
    }
  }

  private push(slot: number, from: Float32Array, i: number): void {
    const layer = this.layers[slot]!
    if (layer.count * 16 === layer.matrices.length) {
      const bigger = new Float32Array(layer.matrices.length * 2)
      bigger.set(layer.matrices)
      layer.matrices = bigger
    }
    const o = layer.count * 16
    const s = i * 16
    for (let k = 0; k < 16; k++) layer.matrices[o + k] = from[s + k]!
    layer.count++
  }

  dispose(): void {
    for (const block of this.blocks.values()) block.dispose()
    for (const layer of this.layers) for (const mesh of layer.meshes) mesh.dispose()
  }
}

const close = (a: Matrix4, b: Matrix4): boolean => {
  for (let i = 0; i < 16; i++) if (Math.abs(a.elements[i]! - b.elements[i]!) > (i > 11 ? 0.05 : 0.0008)) return false
  return true
}

/** Color de la copa en los píxeles vacíos: sin esto los bordes salen negros al achicar. */
function bleed(data: Uint8Array): void {
  let r = 0, g = 0, b = 0, n = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 200) continue
    r += data[i]!
    g += data[i + 1]!
    b += data[i + 2]!
    n++
  }
  if (n === 0) return
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! > 8) continue
    data[i] = r / n
    data[i + 1] = g / n
    data[i + 2] = b / n
  }
}

function drawFallbackImpostor(bush: boolean, color: Uint8Array, normal: Uint8Array, width: number, height: number, c: boolean, n: boolean): void {
  const view = width / 8
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = ((x % view) + 0.5) / view * 2 - 1
      const v = 1 - (y + 0.5) / height
      const tier = 1 - ((v * 4.5) % 1) * 0.35
      const reach = bush ? Math.sqrt(Math.max(1 - (v * 1.6 - 0.6) ** 2, 0)) : v < 0.12 ? 0.05 : (1 - v) * 0.95 * tier
      const o = (y * width + x) * 4
      if (c) color.set([48 + v * 14, 64 + v * 16, 44, Math.abs(u) < reach ? 255 : 0], o)
      if (n) normal.set([128 + u * 90, 160, 210, 255], o)
    }
  }
}

/** Buffer propio con un dato por copia. */
export class InstancedBuffer extends GLBufferAttribute {
  readonly isInstancedBufferAttribute = true
  readonly meshPerAttribute = 1
}

/** Imágenes planas de 2 × 2 sectores en un solo dibujo. */
class ImpostorBlock {
  readonly mesh: Mesh<InstancedBufferGeometry, MeshStandardMaterial>
  private readonly buffers: [WebGLBuffer, WebGLBuffer]
  private place = new Float32Array(0)
  private kindYaw = new Float32Array(0)
  private readonly slots = new Map<number, { slot: number; scale: number }>()
  private count = 0
  private minY = 0
  private maxY = 0
  private x = 0
  private z = 0

  constructor(private readonly gl: WebGL2RenderingContext, material: MeshStandardMaterial, private readonly sizes: Float32Array, private readonly perSide: number) {
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', QUAD)
    geometry.setAttribute('normal', QUAD_NORMAL)
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    this.buffers = [gl.createBuffer(), gl.createBuffer()]
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = false
    this.mesh.visible = false
  }

  fill(sectors: Sector[], gone: ReadonlySet<number>): void {
    let total = 0
    for (const s of sectors) for (let i = 0; i < s.props.count; i++) if (this.sizes[s.props.kind[i]! * 4 + 3]) total++
    this.place = new Float32Array(total * 4)
    this.kindYaw = new Float32Array(total * 2)
    this.minY = Infinity
    this.maxY = -Infinity
    for (const s of sectors) {
      this.minY = Math.min(this.minY, s.minY)
      this.maxY = Math.max(this.maxY, s.maxY + 20)
      const base = (s.sz * this.perSide + s.sx) * 1024
      const { props } = s
      for (let i = 0; i < props.count; i++) {
        const kind = props.kind[i]!
        if (!this.sizes[kind * 4 + 3]) continue
        const scale = props.scale[i]!
        const slot = this.count++
        this.place.set([props.x[i]!, props.y[i]!, props.z[i]!, gone.has(base + i) ? 0 : scale], slot * 4)
        this.kindYaw.set([kind, props.yaw[i]!], slot * 2)
        this.slots.set(base + i, { slot, scale })
      }
    }
    const first = sectors[0]!
    this.x = (first.sx + 1) * SECTOR_SIZE - (this.perSide * SECTOR_SIZE) / 2
    this.z = (first.sz + 1) * SECTOR_SIZE - (this.perSide * SECTOR_SIZE) / 2
  }

  upload(): void {
    const { gl } = this
    const { geometry } = this.mesh
    ;[this.place, this.kindYaw].forEach((data, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[i]!)
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
      const size = i === 0 ? 4 : 2
      setBuffer(geometry, i === 0 ? 'place' : 'kindYaw', new InstancedBuffer(this.buffers[i]!, gl.FLOAT, size, 4, this.count))
    })
    gl.bindBuffer(gl.ARRAY_BUFFER, null)
    geometry.instanceCount = this.count
  }

  setGone(id: number, gone: boolean): void {
    const entry = this.slots.get(id)
    if (!entry) return
    const { gl } = this
    const at = entry.slot * 4 + 3
    this.place[at] = gone ? 0 : entry.scale
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[0])
    gl.bufferSubData(gl.ARRAY_BUFFER, at * 4, this.place, at, 1)
    gl.bindBuffer(gl.ARRAY_BUFFER, null)
  }

  cull(frustum: Frustum, sphere: Sphere, cx: number, cz: number, near: number, far: number): void {
    const d = Math.hypot(this.x - cx, this.z - cz)
    this.mesh.visible = this.count > 0 && this.mesh.geometry.instanceCount > 0 && d + 91 > near && d - 91 < far &&
      sphereVisible(frustum, sphere, this.x, (this.minY + this.maxY) / 2, this.z, Math.hypot(91, (this.maxY - this.minY) / 2))
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    for (const b of this.buffers) this.gl.deleteBuffer(b)
  }
}

const QUAD = new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3)
const QUAD_NORMAL = new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3)
