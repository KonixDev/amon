/** Frontera del dibujo. Fuera de `render/` nadie importa `three`. Ver docs/CONTRATOS.md §8. */
import type { Object3D, PerspectiveCamera, Scene } from 'three'
import type { PropKind, World, WorldParams } from '@amon/shared/worldgen'

export type Quality = 'low' | 'medium' | 'high'

/** Pasos de la carga, en orden. `fraction` va de 0 a 1 sobre el total. */
export type LoadStep = 'world' | 'assets' | 'terrain' | 'shaders' | 'ready'
export type OnProgress = (step: LoadStep, fraction: number) => void

/** Objeto del mundo que todavía está en pie. Se reutiliza entre llamadas: no guardarlo. */
export interface NearProp {
  resourceId: number
  kind: PropKind
  x: number
  y: number
  z: number
  yaw: number
  scale: number
}

/** Lo que el mundo le presta a la capa de entidades para dibujar en la misma escena. */
export interface EntityHost {
  scene: Scene
  camera: PerspectiveCamera
  quality: Quality
  /** Suma niebla con el color del cielo a un material propio. El sol, la sombra y la luz ya le llegan. */
  add(object: Object3D): void
  remove(object: Object3D): void
  ground(x: number, z: number): number | null
}

/** Jugadores, bolsas, piezas, proyectiles, arma en mano y vista previa. Vive en `render/entities/`. */
export interface EntityLayer {
  init(host: EntityHost): Promise<void> | void
  /** Antes de dibujar cada cuadro. */
  frame(dtSec: number): void
  dispose(): void
}

export interface RenderStats {
  quality: Quality
  frames: number
  fps: number
  /** Milisegundos del último cuadro en el hilo principal (sin la espera de la pantalla). */
  frameMs: number
  /** Subida de geometría a la GPU: último cuadro y peor cuadro desde el arranque. Presupuesto: 3 ms. */
  uploadMs: number
  uploadMaxMs: number
  calls: number
  triangles: number
  sectorsReady: number
  sectorsPending: number
  tilesVisible: number
  tilesPending: number
  uploadsQueued: number
  cancelled: number
  props: number
  workers: number
  /** Milisegundos desde `init` hasta cada momento; `null` si todavía no pasó. */
  marks: Record<'world' | 'island' | 'sector' | 'playable', number | null>
}

export interface GameRenderer {
  init(canvas: HTMLCanvasElement, params: WorldParams, quality: Quality, onProgress?: OnProgress): Promise<void>
  /** Se puede llamar antes de `init`: así carga primero lo que rodea al jugador. */
  setCamera(x: number, y: number, z: number, yaw: number, pitch: number, fovDeg: number): void
  setDayTime(t: number): void
  /** Altura del suelo, o `null` si el sector no llegó. */
  ground(x: number, z: number): number | null
  propsNear(minX: number, minZ: number, maxX: number, maxZ: number, cb: (prop: NearProp) => void): void
  /** 0 = agotado: desaparece de todos los niveles, aunque el sector llegue después. */
  setResource(resourceId: number, hp: number): void
  resize(): void
  /** Se asigna antes de `init`; `null` mientras no haya entidades. */
  entities: EntityLayer | null
  /** Fase global ya calculada; `null` hasta que llega. */
  readonly world: World | null
  frame(dtSec: number): void
  stats(): RenderStats
  dispose(): void
}

/** Crea el dibujo sin que el resto del cliente conozca la clase. */
export async function createRenderer(): Promise<GameRenderer> {
  const { WorldRenderer } = await import('./world/renderer.ts')
  return new WorldRenderer()
}
