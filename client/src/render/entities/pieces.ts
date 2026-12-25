/** Piezas, colocables y cosas del mundo, en lotes por material: poner, cambiar o sacar una toca solo sus renglones. */
import { BufferGeometry, Color, DataTexture, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace, Vector3 } from 'three'
import type { Material, Texture } from 'three'
import { EXPLOSIVES, PIECES } from '@amon/shared/game'
import { PieceKind, PieceState } from '@amon/shared/protocol'
import type { Tier } from '@amon/shared/protocol'
import type { EntityHost } from '../api.ts'
import { Batch, joined, plain } from './batch.ts'
import { HIDDEN, LOCK_MODEL, chooseLod, piecePath } from './catalog.ts'
import { LAMPS, Lamps } from './lamps.ts'
import type { LitPiece } from './lamps.ts'
import { Library } from './library.ts'
import type { LoadedModel, Part } from './library.ts'
import { genericPiece } from './models.ts'

/** Lo liso que se enciende: color de la luz cuando la pieza (o la cerradura) está prendida. */
const GLOWS: Readonly<Record<string, number>> = {
  m_Lantern_01_glass: 0xffc987, embers: 0xff5a1c, glass: 0xffe2b0, light: 0xff3524, go: 0x4dff7a, screen: 0x86ffa0,
}
const DOOR_SECONDS = 0.28
/** Metros que se mueve el ojo antes de volver a elegir el detalle de todo. */
const REPLAN = 0.6

type When = 'always' | 'off' | 'on'
interface Layer { batch: Batch; when: When; /** Geometría en el lote, por nivel de detalle; `null` = no tiene. */ ids: (number | null)[] }
interface Figure { layers: Layer[]; lock: Vector3 | null }
interface Copy { figure: Figure; ids: number[] }
export interface PlacedPiece { id: number; piece: PieceKind; tier: Tier; x: number; y: number; z: number; yaw: number; state: number }
interface Placed {
  at: PlacedPiece
  path: string
  body: Copy | null
  locks: Copy[]
  lod: number
  /** Giro de la hoja, de 0 (cerrada) a 1. */
  open: number
}

const matrix = new Matrix4()
const local = new Matrix4()
const white = new Color(1, 1, 1)

const isOn = (state: number): boolean => (state & PieceState.On) !== 0
const wantsOpen = (p: PlacedPiece): number => (p.piece === PieceKind.Door && (p.state & PieceState.Open) !== 0 ? 1 : 0)

/** Dónde van las cerraduras: en la puerta, una por cara en su nodo `lock`; en cajas y armarios, al frente. */
export function lockPlaces(piece: PieceKind, node: Vector3 | null): { x: number; y: number; z: number; back: boolean }[] {
  if (piece === PieceKind.Door) {
    const { x, y, z } = node ?? { x: 0.985, y: 1.02, z: -0.036 }
    return [{ x, y, z, back: false }, { x, y, z: -z, back: true }]
  }
  const { hy, hz } = PIECES[piece]
  // El armario tiene estantes abiertos arriba: va en la puerta de abajo.
  return [{ x: 0, y: piece === PieceKind.ToolCupboard ? hy * 0.62 : hy * 1.2, z: -hz, back: false }]
}

export class PieceField {
  private readonly pieces = new Map<number, Placed>()
  private readonly batches = new Map<string, Batch>()
  private readonly figures = new Map<string, Figure>()
  private readonly lit = new Map<number, LitPiece>()
  private readonly moving = new Set<Placed>()
  /** Las que esperan su archivo. */
  private readonly pending = new Set<Placed>()
  private readonly lamps: Lamps
  private readonly seen = new Vector3(Infinity, 0, 0)
  private readonly warm: { batch: Batch; id: number }[] = []
  private disposed = false

  constructor(private readonly host: EntityHost, private readonly library: Library, glow: Texture) {
    this.lamps = new Lamps(host, glow)
    this.warmUp()
  }

  get size(): number { return this.pieces.size }

  set(next: PlacedPiece): void {
    const old = this.pieces.get(next.id)
    const path = piecePath(next.piece, next.tier)
    const same = old && old.path === path && old.at.piece === next.piece
    if (old && !same) this.drop(old)
    const placed: Placed = same ? old : { at: next, path, body: null, locks: [], lod: HIDDEN, open: wantsOpen(next) }
    const before = placed.at
    // Lo que cambia de nivel conserva cómo estaba la hoja.
    if (old && !same) placed.open = old.open
    placed.at = { ...next }
    this.pieces.set(next.id, placed)
    if (isOn(next.state) && LAMPS[next.piece]) this.lit.set(next.id, placed.at)
    else this.lit.delete(next.id)
    if (placed.open !== wantsOpen(next)) this.moving.add(placed)
    if (!placed.body) {
      this.pending.add(placed)
      return
    }
    if (((before.state ^ next.state) & PieceState.HasLock) !== 0) this.pending.add(placed)
    this.place(placed)
    this.refresh(placed)
  }

  remove(id: number): void {
    const placed = this.pieces.get(id)
    if (!placed) return
    this.drop(placed)
    this.pieces.delete(id)
    this.lit.delete(id)
  }

  clear(): void { for (const id of [...this.pieces.keys()]) this.remove(id) }

  frame(dt: number): void {
    // Los que se dibujaron al calentar ya cumplieron.
    for (const { batch, id } of this.warm) batch.remove(id)
    this.warm.length = 0
    this.build()
    for (const placed of this.moving) {
      const goal = wantsOpen(placed.at)
      const step = dt / DOOR_SECONDS
      placed.open = goal > placed.open ? Math.min(placed.open + step, goal) : Math.max(placed.open - step, goal)
      this.place(placed)
      if (placed.open === goal) this.moving.delete(placed)
    }
    const eye = this.host.camera.position
    if (eye.distanceTo(this.seen) > REPLAN) {
      this.seen.copy(eye)
      for (const placed of this.pieces.values()) if (placed.body) this.refresh(placed)
    }
    this.lamps.update(dt, this.lit)
  }

  /** Cuántas piezas hay y con qué detalle: para medir y para las pruebas. */
  levels(): number[] {
    const count = [0, 0, 0, 0]
    for (const { body, lod } of this.pieces.values()) if (body) count[lod] = (count[lod] ?? 0) + 1
    return count
  }
  copies(): number { return [...this.batches.values()].reduce((sum, b) => sum + b.instances, 0) }

  /** Pone lo que ya bajó. Arma como mucho un modelo nuevo por cuadro; las copias cuestan casi nada. */
  private build(): void {
    let made = 0
    for (const placed of this.pending) {
      const { at } = placed
      const locked = (at.state & PieceState.HasLock) !== 0
      const wanted = placed.body ? [] : [placed.path]
      if (locked) wanted.push(LOCK_MODEL)
      let ready = true
      for (const path of wanted) {
        if (this.figures.has(path)) continue
        const model = this.library.get(path)
        if (model === undefined) ready = false
        else if (made > 0) ready = false
        else {
          made++
          this.figures.set(path, this.figure(model ?? fallback(path === LOCK_MODEL ? null : at.piece)))
        }
      }
      const figure = this.figures.get(placed.path)
      if (figure && !placed.body) placed.body = this.copy(figure)
      const lock = this.figures.get(LOCK_MODEL)
      if (!locked) this.unlock(placed)
      else if (lock && figure && placed.locks.length === 0) placed.locks = lockPlaces(at.piece, figure.lock).map(() => this.copy(lock))
      if (ready) this.pending.delete(placed)
      if (!placed.body) continue
      this.place(placed)
      placed.lod = -1
      this.refresh(placed)
    }
  }

  private copy(figure: Figure): Copy {
    return { figure, ids: figure.layers.map(({ batch, ids }) => batch.add(ids.find((id) => id !== null) ?? 0, matrix)) }
  }

  private erase({ figure, ids }: Copy): void {
    for (const [i, { batch }] of figure.layers.entries()) batch.remove(ids[i] ?? 0)
  }

  private unlock(placed: Placed): void {
    for (const copy of placed.locks) this.erase(copy)
    placed.locks = []
  }

  private drop(placed: Placed): void {
    if (placed.body) this.erase(placed.body)
    this.unlock(placed)
    placed.body = null
    this.pending.delete(placed)
    this.moving.delete(placed)
  }

  private move({ figure, ids }: Copy, to: Matrix4): void {
    for (const [i, { batch }] of figure.layers.entries()) batch.move(ids[i] ?? 0, to)
  }

  private place(placed: Placed): void {
    const { at, body, locks, open } = placed
    if (!body) return
    const eased = open * open * (3 - 2 * open)
    matrix.makeRotationY(at.yaw - eased * Math.PI / 2).setPosition(at.x, at.y, at.z)
    // El dorso de un explosivo es +z y `pos` está en la cara tocada: el cuerpo va del lado de afuera.
    if (EXPLOSIVES[at.piece]) matrix.multiply(local.makeTranslation(0, 0, -PIECES[at.piece].hz))
    this.move(body, matrix)
    if (locks.length === 0) return
    const base = matrix.clone()
    for (const [i, spot] of lockPlaces(at.piece, body.figure.lock).entries()) {
      const copy = locks[i]
      if (copy) this.move(copy, matrix.copy(base).multiply(local.makeRotationY(spot.back ? Math.PI : 0).setPosition(spot.x, spot.y, spot.z)))
    }
  }

  private refresh(placed: Placed): void {
    const { at, body, locks } = placed
    if (!body) return
    const { hx, hy, hz, centerY } = PIECES[at.piece]
    const distance = Math.hypot(at.x - this.seen.x, at.y + centerY - this.seen.y, at.z - this.seen.z)
    placed.lod = chooseLod(distance, Math.hypot(hx, hy, hz), this.host.quality, placed.lod)
    this.show(body, placed.lod, isOn(at.state))
    const lockLod = Math.max(chooseLod(distance, 0.15, this.host.quality), 1)
    for (const copy of locks) this.show(copy, lockLod, (at.state & PieceState.Locked) !== 0)
  }

  private show({ figure, ids }: Copy, lod: number, on: boolean): void {
    for (const [i, { batch, when, ids: geometries }] of figure.layers.entries()) {
      const hidden = lod >= HIDDEN || (when === 'on' && !on) || (when === 'off' && on)
      batch.show(ids[i] ?? 0, hidden ? null : geometries[lod] ?? null)
    }
  }

  private batch(key: string, material: Material | null): Batch {
    let batch = this.batches.get(key)
    if (!batch) {
      batch = new Batch(material, (mesh) => { this.host.add(mesh) })
      this.batches.set(key, batch)
    }
    return batch
  }

  private flat(): Batch {
    return this.batches.get('flat') ?? this.batch('flat', new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }))
  }
  /** Lo encendido no depende de la luz que recibe. */
  private bright(): Batch {
    return this.batches.get('bright') ?? this.batch('bright', new MeshBasicMaterial({ vertexColors: true, color: new Color(2.2, 2.2, 2.2) }))
  }

  /** Pasa un modelo a los lotes: por material, una geometría para cada nivel de detalle. */
  private figure(model: LoadedModel): Figure {
    const layers: Layer[] = []
    const whole: BufferGeometry[] = []
    const byKey = new Map<string, { batch: () => Batch; when: When; lods: BufferGeometry[][] }>()
    const add = (key: string, batch: () => Batch, when: When, lod: number, geometry: BufferGeometry): void => {
      let entry = byKey.get(key)
      if (!entry) {
        entry = { batch, when, lods: [[], [], []] }
        byKey.set(key, entry)
      }
      entry.lods[lod]?.push(geometry)
    }
    for (const [lod, parts] of model.lods.entries()) {
      const all: BufferGeometry[] = []
      for (const { name, material, geometry } of parts) {
        const glow = GLOWS[name.slice(name.lastIndexOf('/') + 1)]
        const body = plain(geometry, material.map ? null : material.color)
        all.push(body)
        if (material.map) {
          material.vertexColors = true
          add(name, () => this.batch(name, material), 'always', lod, body)
        } else if (glow === undefined) add('flat', () => this.flat(), 'always', lod, body)
        else {
          add('flat off', () => this.flat(), 'off', lod, body)
          add('bright', () => this.bright(), 'on', lod, plain(geometry, new Color(glow)))
        }
      }
      whole.push(joined(all, true))
    }
    for (const { batch, when, lods } of byKey.values()) {
      const to = batch()
      layers.push({ batch: to, when, ids: lods.map((list) => (list.length > 0 ? to.geometry(joined(list)) : null)) })
    }
    // La sombra no necesita el detalle de cerca.
    const shadow = this.batch('shadow', null)
    const [near = null, far = null] = whole.slice(1).map((g) => shadow.geometry(g))
    layers.push({ batch: shadow, when: 'always', ids: [near, near, far] })
    return { layers, lock: model.lock }
  }

  /** Compila en la carga los programas de los lotes, así el primer modelo que llega no traba el cuadro. */
  private warmUp(): void {
    const dot = (color: number, srgb: boolean): Texture => {
      const map = new DataTexture(new Uint8Array([color, color, srgb ? color : 255, 255]), 1, 1)
      if (srgb) map.colorSpace = SRGBColorSpace
      map.needsUpdate = true
      return map
    }
    const orm = dot(128, false)
    const textured = new MeshStandardMaterial({ map: dot(128, true), normalMap: dot(128, false), roughnessMap: orm, metalnessMap: orm, aoMap: orm, vertexColors: true })
    const speck = plain(new BufferGeometry().setFromPoints([new Vector3(), new Vector3(0, 0.001, 0), new Vector3(0.001, 0, 0)]), white)
    const shadow = this.batch('shadow', null)
    for (const batch of [this.batch('warm', textured), this.flat(), this.bright(), shadow]) {
      const geometry = batch.geometry(batch === shadow ? joined([speck], true) : speck)
      this.warm.push({ batch, id: batch.add(geometry, matrix.makeTranslation(0, -500, 0)) })
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.clear()
    this.lamps.dispose()
    for (const { mesh } of this.batches.values()) if (mesh) this.host.remove(mesh)
    for (const batch of this.batches.values()) batch.dispose()
    // Los de los archivos son de la biblioteca; los propios se sueltan acá.
    for (const key of ['flat', 'bright', 'warm']) {
      const material = this.batches.get(key)?.material ?? null
      if (material instanceof MeshStandardMaterial) for (const map of [material.map, material.normalMap, material.roughnessMap]) map?.dispose()
      material?.dispose()
    }
    this.batches.clear()
    this.figures.clear()
  }
}

/** Sin archivo: las formas de choque de la pieza, o un bloque chico si es la cerradura. */
function fallback(piece: PieceKind | null): LoadedModel {
  const root = genericPiece(piece ?? PieceKind.HomemadeBomb)
  const parts: Part[] = []
  root.updateMatrixWorld(true)
  root.traverse((object) => {
    if (!(object instanceof Mesh) || !(object.material instanceof MeshStandardMaterial)) return
    parts.push({ name: 'simple', material: object.material, geometry: object.geometry.clone().applyMatrix4(object.matrixWorld) })
  })
  return { lods: [parts, parts, parts], lock: null }
}
