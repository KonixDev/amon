/** Capa de entidades: guarda qué hay (también antes de tener modelos) y lo dibuja. */
import { BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from 'three'
import type { Object3D, Texture } from 'three'
import { ItemId, PieceKind } from '@amon/shared/protocol'
import type { ImpactKind } from '@amon/shared/protocol'
import { PIECES } from '@amon/shared/game'
import type { EntityHost } from '../api.ts'
import type { GameEntities, PlayerView } from './api.ts'
import { Effects, glowTexture } from './effects.ts'
import { genericPiece, loadEntityModels } from './models.ts'
import type { Models } from './models.ts'
import { PlayerFigure } from './players.ts'
import { ViewModel } from './viewmodel.ts'

interface Placed { piece: PieceKind; x: number; y: number; z: number; yaw: number }
interface Spot { x: number; y: number; z: number }

const AHEAD = new Vector3(0, 0, -1)
const direction = new Vector3()
const turn = new Quaternion()

export class Entities implements GameEntities {
  private host: EntityHost | null = null
  private models: Models | null = null
  private glow: Texture | null = null
  private view: ViewModel | null = null
  private effects: Effects | null = null
  private readonly players = new Map<number, { name: string; view: PlayerView; figure: PlayerFigure | null }>()
  private readonly pieces = new Map<number, { at: Placed; object: Object3D | null }>()
  private readonly bags = new Map<number, { at: Spot; object: Object3D | null }>()
  private readonly projectiles = new Map<number, Object3D>()
  private readonly ghosts = new Map<PieceKind, Object3D>()
  private ghost: (Placed & { ok: boolean }) | null = null
  private readonly good = new MeshBasicMaterial({ color: 0x57d977, transparent: true, opacity: 0.32, depthWrite: false })
  private readonly bad = new MeshBasicMaterial({ color: 0xe8503c, transparent: true, opacity: 0.32, depthWrite: false })
  private readonly goodLine = new LineBasicMaterial({ color: 0x9dffb0 })
  private readonly badLine = new LineBasicMaterial({ color: 0xff9a86 })
  private held: { item: ItemId; visible: boolean } = { item: ItemId.None, visible: false }

  async init(host: EntityHost): Promise<void> {
    const models = await loadEntityModels()
    this.host = host
    this.models = models
    if (models.missing.length > 0) console.warn(`AMON: faltan modelos, van formas simples: ${models.missing.join(', ')}`)
    this.glow = glowTexture()
    this.effects = new Effects(host, this.glow)
    this.view = new ViewModel(models, this.glow)
    this.view.setHeld(this.held.item, this.held.visible)
    host.add(this.view.root)
    for (const piece of Object.values(PieceKind)) {
      const def = PIECES[piece]
      const box = new BoxGeometry(def.hx * 2 + 0.02, def.hy * 2 + 0.02, def.hz * 2 + 0.02).translate(def.centerX, def.centerY, def.centerZ)
      const ghost = new Group()
      ghost.add(new Mesh(box, this.good), new LineSegments(new EdgesGeometry(box), this.goodLine))
      ghost.visible = false
      host.add(ghost)
      this.ghosts.set(piece, ghost)
    }
    for (const id of this.pieces.keys()) this.buildPiece(id)
    for (const id of this.bags.keys()) this.buildBag(id)
  }

  setPlayer(id: number, name: string, view: PlayerView): void {
    let player = this.players.get(id)
    if (!player) {
      player = { name, view, figure: null }
      this.players.set(id, player)
    }
    if (!player.figure && this.models && this.host) {
      player.figure = new PlayerFigure(this.models, name)
      this.host.add(player.figure.root)
    }
    player.view = view
    player.figure?.set(view)
  }

  playerUsed(id: number, shot: boolean): void {
    const player = this.players.get(id)
    if (!player) return
    player.figure?.used()
    if (!shot || player.view.item !== ItemId.Pistol9mm) return
    const { x, y, z, yaw, pitch } = player.view
    const flat = Math.cos(pitch) * 0.85
    this.effects?.muzzle(x - Math.sin(yaw) * flat, y + 1.5 + Math.sin(pitch) * 0.85, z - Math.cos(yaw) * flat)
  }

  removePlayer(id: number): void {
    const figure = this.players.get(id)?.figure
    if (figure) {
      this.host?.remove(figure.root)
      figure.dispose()
    }
    this.players.delete(id)
  }

  setBag(id: number, x: number, y: number, z: number): void {
    this.removeBag(id)
    this.bags.set(id, { at: { x, y, z }, object: null })
    this.buildBag(id)
  }

  private buildBag(id: number): void {
    const bag = this.bags.get(id)
    if (!bag || !this.models || !this.host) return
    bag.object = this.models.bag.clone()
    bag.object.position.set(bag.at.x, bag.at.y, bag.at.z)
    bag.object.rotation.y = id * 2.4
    this.host.add(bag.object)
  }

  removeBag(id: number): void {
    const object = this.bags.get(id)?.object
    if (object) this.host?.remove(object)
    this.bags.delete(id)
  }

  setPiece(id: number, piece: PieceKind, x: number, y: number, z: number, yaw: number): void {
    this.removePiece(id)
    this.pieces.set(id, { at: { piece, x, y, z, yaw }, object: null })
    this.buildPiece(id)
  }

  private buildPiece(id: number): void {
    const placed = this.pieces.get(id)
    if (!placed || !this.models || !this.host) return
    const { at } = placed
    const model = this.models.pieces[at.piece] ??= genericPiece(at.piece)
    const object = model.clone()
    object.position.set(at.x, at.y, at.z)
    object.rotation.y = at.yaw
    // No se mueven: la matriz se calcula una vez.
    object.updateMatrixWorld(true)
    object.traverse((child) => { child.matrixAutoUpdate = false })
    placed.object = object
    this.host.add(object)
  }

  removePiece(id: number): void {
    const object = this.pieces.get(id)?.object
    if (object) this.host?.remove(object)
    this.pieces.delete(id)
  }

  setProjectile(id: number, item: ItemId, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    if (!this.models || !this.host) return
    let object = this.projectiles.get(id)
    if (!object) {
      if (item === ItemId.Pistol9mm || item === ItemId.Ammo9mm) {
        object = new Mesh(new BoxGeometry(0.014, 0.014, 2.6), new MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.75 }))
      } else object = this.models.arrow.clone()
      this.projectiles.set(id, object)
      this.host.add(object)
    }
    object.position.set(x, y, z)
    if (vx !== 0 || vy !== 0 || vz !== 0) object.quaternion.copy(turn.setFromUnitVectors(AHEAD, direction.set(vx, vy, vz).normalize()))
  }

  removeProjectile(id: number): void {
    const object = this.projectiles.get(id)
    if (object) {
      this.host?.remove(object)
      if (object instanceof Mesh && object.material instanceof MeshBasicMaterial) {
        object.geometry.dispose()
        object.material.dispose()
      }
    }
    this.projectiles.delete(id)
  }

  setGhost(ghost: (Placed & { ok: boolean }) | null): void { this.ghost = ghost }

  setHeld(item: ItemId, visible: boolean): void {
    this.held = { item, visible }
    this.view?.setHeld(item, visible)
  }

  setMotion(speed: number, grounded: boolean, aiming: boolean, turnX: number, turnY: number): void {
    this.view?.setMotion(speed, grounded, aiming, turnX, turnY)
  }
  swing(): void { this.view?.swing() }
  shoot(): void { this.view?.shoot() }
  reload(seconds: number): void { this.view?.reload(seconds) }
  impact(kind: ImpactKind, x: number, y: number, z: number): void { this.effects?.impact(kind, x, y, z) }

  clear(): void {
    for (const id of [...this.players.keys()]) this.removePlayer(id)
    for (const id of [...this.pieces.keys()]) this.removePiece(id)
    for (const id of [...this.bags.keys()]) this.removeBag(id)
    for (const id of [...this.projectiles.keys()]) this.removeProjectile(id)
    this.ghost = null
  }

  counts(): { players: number; pieces: number; bags: number; projectiles: number } {
    return { players: this.players.size, pieces: this.pieces.size, bags: this.bags.size, projectiles: this.projectiles.size }
  }

  frame(dtSec: number): void {
    const { host } = this
    if (!host) return
    const eye = host.camera.position
    for (const { figure } of this.players.values()) figure?.update(dtSec, eye.x, eye.y, eye.z)
    for (const [piece, object] of this.ghosts) {
      const { ghost } = this
      object.visible = ghost?.piece === piece
      if (!ghost || ghost.piece !== piece) continue
      object.position.set(ghost.x, ghost.y, ghost.z)
      object.rotation.y = ghost.yaw
      const [fill, line] = object.children
      if (fill instanceof Mesh) fill.material = ghost.ok ? this.good : this.bad
      if (line instanceof LineSegments) line.material = ghost.ok ? this.goodLine : this.badLine
    }
    this.view?.update(dtSec, host.camera)
    this.effects?.update(dtSec)
  }

  dispose(): void {
    this.clear()
    this.effects?.dispose()
    this.glow?.dispose()
    if (this.view) this.host?.remove(this.view.root)
    for (const ghost of this.ghosts.values()) this.host?.remove(ghost)
    this.host = null
    this.models = null
  }
}
