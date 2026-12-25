/** Baja modelos cuando hacen falta, una vez cada uno, y junta los materiales que se llaman igual. */
import { Mesh, MeshStandardMaterial } from 'three'
import type { BufferGeometry, Material, Object3D, Vector3 } from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

export interface Part { name: string; material: MeshStandardMaterial; geometry: BufferGeometry }
export interface LoadedModel { lods: Part[][]; lock: Vector3 | null }

const url = (path: string): string => new URL(path, document.baseURI).href
/** A la vez: que lleguen treinta modelos juntos no puede trabar un cuadro. */
const AT_ONCE = 4

/** Las piezas comparten con las piezas, y las cajas de herramientas con las armas; lo escaneado (`m_…`) tiene su propia resolución. */
function scopeOf(path: string, name: string): string {
  if (path.includes('/build/')) return `build/${name}`
  return name.startsWith('m_') && path.includes('/weapons/') ? `weapons/${name}` : `kit/${name}`
}

function partsOf(root: Object3D): Part[] {
  const parts: Part[] = []
  root.traverse((object) => {
    if (object instanceof Mesh && object.material instanceof MeshStandardMaterial) {
      parts.push({ name: object.material.name, material: object.material, geometry: object.geometry })
    }
  })
  return parts
}

export class Library {
  readonly missing: string[] = []
  private readonly loader = new GLTFLoader()
  private readonly models = new Map<string, Promise<LoadedModel | null>>()
  private readonly ready = new Map<string, LoadedModel | null>()
  private readonly shared = new Map<string, Promise<Material>>()
  private readonly hands = new Map<string, MeshStandardMaterial>()
  private readonly waiting: (() => void)[] = []
  private busy = 0
  private disposed = false

  constructor() {
    this.loader.setMeshoptDecoder(MeshoptDecoder)
    // Sin esto cada archivo bajaría y decodificaría su copia de las mismas texturas.
    this.loader.register((parser) => ({
      name: 'AMON_shared_materials',
      loadMaterial: (index: number): Promise<Material> => {
        const list: unknown = parser.json['materials']
        const def: unknown = Array.isArray(list) ? list[index] : null
        const name = typeof def === 'object' && def !== null && 'name' in def ? String(def.name) : ''
        const key = scopeOf(parser.options.path, name)
        let material = this.shared.get(key)
        if (!material) {
          material = parser.loadMaterial(index).then((made) => {
            made.name = key
            if (this.disposed) release(made)
            return made
          })
          this.shared.set(key, material)
        }
        return material
      },
    }))
  }

  /** `undefined` = todavía bajando (y empieza a bajar si no se había pedido); `null` = no está. */
  get(path: string): LoadedModel | null | undefined {
    const known = this.ready.get(path)
    if (known === undefined) void this.load(path)
    return known
  }

  load(path: string): Promise<LoadedModel | null> {
    let model = this.models.get(path)
    if (!model) {
      model = this.fetch(path)
      this.models.set(path, model)
    }
    return model
  }

  private async fetch(path: string): Promise<LoadedModel | null> {
    if (this.busy >= AT_ONCE) await new Promise<void>((resolve) => { this.waiting.push(resolve) })
    this.busy++
    let model: LoadedModel | null = null
    try {
      const { scene } = await this.loader.loadAsync(url(path))
      const lods = [0, 1, 2].map((i) => scene.getObjectByName(`LOD${i}`)).map((node) => (node ? partsOf(node) : []))
      // La geometría viene en metros: el nodo de los niveles lejanos trae escala 0 y no se usa.
      const [first = []] = lods
      if (first.length === 0) throw new Error('sin LOD0')
      for (const [i, parts] of lods.entries()) if (parts.length === 0) lods[i] = lods[i - 1] ?? first
      model = { lods, lock: scene.getObjectByName('lock')?.position.clone() ?? null }
    } catch {
      this.missing.push(path)
      if (!this.disposed) console.warn(`AMON: falta un modelo, va una forma simple: ${path}`)
    } finally {
      this.busy--
      this.waiting.shift()?.()
    }
    this.ready.set(path, model)
    return model
  }

  /** El mismo material para la mano: compartirlo con un lote haría cambiar de programa en cada cuadro. */
  forHand(material: MeshStandardMaterial): MeshStandardMaterial {
    let own = this.hands.get(material.name)
    if (!own) {
      own = material.clone()
      own.vertexColors = false
      this.hands.set(material.name, own)
    }
    return own
  }

  dispose(): void {
    this.disposed = true
    for (const material of this.shared.values()) void material.then(release, () => {})
    for (const material of this.hands.values()) material.dispose()
    for (const model of this.ready.values()) for (const { geometry } of model?.lods.flat() ?? []) geometry.dispose()
    this.shared.clear()
    this.hands.clear()
    this.ready.clear()
    this.models.clear()
  }
}

/** Suelta un material con sus texturas. */
export function release(material: Material): void {
  if (material instanceof MeshStandardMaterial) {
    for (const map of [material.map, material.normalMap, material.roughnessMap, material.metalnessMap, material.aoMap, material.emissiveMap]) map?.dispose()
  }
  material.dispose()
}
