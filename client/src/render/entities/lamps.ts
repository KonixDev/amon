/** Luz de lo encendido: pocas luces fijas que se mudan a lo más cercano. Cambiar cuántas hay recompilaría todos los shaders. */
import { AdditiveBlending, PointLight, Sprite, SpriteMaterial } from 'three'
import type { Texture } from 'three'
import { PIECES } from '@amon/shared/game'
import { PieceKind } from '@amon/shared/protocol'
import type { EntityHost, Quality } from '../api.ts'

export interface LampLook {
  /** Dónde está el foco, respecto del origen de la pieza. */
  y: number; z: number
  color: number; power: number; reach: number
  /** Alto de la llama, 0 si no tiene. */
  flame: number
}
export const LAMPS: Readonly<Partial<Record<PieceKind, LampLook>>> = {
  [PieceKind.Campfire]: { y: 0.55, z: 0, color: 0xff8a3c, power: 8, reach: 12, flame: 0.75 },
  [PieceKind.Furnace]: { y: 0.55, z: -PIECES[PieceKind.Furnace].hz - 0.2, color: 0xff7a30, power: 3.5, reach: 7, flame: 0 },
  [PieceKind.Lantern]: { y: 0.2, z: 0, color: 0xffc47a, power: 5, reach: 11, flame: 0.22 },
  [PieceKind.Recycler]: { y: 1.3, z: -PIECES[PieceKind.Recycler].hz - 0.25, color: 0x8dffa0, power: 1.2, reach: 4, flame: 0 },
}
export const LAMP_SLOTS: Readonly<Record<Quality, number>> = { low: 2, medium: 3, high: 4 }
const RANGE = 45
const FADE = 0.12

export interface LitPiece { id: number; piece: PieceKind; x: number; y: number; z: number; yaw: number }
interface Slot { light: PointLight; flame: Sprite; id: number | null; at: LitPiece | null; level: number }

/** Las más cercanas, sin pasar de `count`. */
export function nearestLit(lit: Iterable<LitPiece>, x: number, y: number, z: number, count: number): LitPiece[] {
  const distance = (p: LitPiece): number => Math.hypot(p.x - x, p.y - y, p.z - z)
  return [...lit].filter((p) => LAMPS[p.piece] && distance(p) < RANGE).sort((a, b) => distance(a) - distance(b)).slice(0, count)
}

export class Lamps {
  private readonly slots: Slot[]
  private time = 0

  constructor(private readonly host: EntityHost, glow: Texture) {
    this.slots = Array.from({ length: LAMP_SLOTS[host.quality] }, () => {
      const light = new PointLight(0xffffff, 0, 10, 2)
      const flame = new Sprite(new SpriteMaterial({ map: glow, blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }))
      flame.visible = false
      host.add(light)
      host.add(flame)
      return { light, flame, id: null, at: null, level: 0 }
    })
  }

  update(dt: number, lit: ReadonlyMap<number, LitPiece>): void {
    this.time += dt
    const { x, y, z } = this.host.camera.position
    const wanted = lit.size === 0 ? [] : nearestLit(lit.values(), x, y, z, this.slots.length)
    for (const slot of this.slots) {
      const stays = slot.id !== null && wanted.some((p) => p.id === slot.id)
      if (!stays && slot.level < 0.02) {
        const next = wanted.find((p) => !this.slots.some((other) => other.id === p.id))
        slot.id = next?.id ?? null
        slot.at = next ?? null
      }
      const on = slot.id !== null && wanted.some((p) => p.id === slot.id)
      slot.level += ((on ? 1 : 0) - slot.level) * (1 - Math.exp(-dt / FADE))
      const look = slot.at && LAMPS[slot.at.piece]
      if (!slot.at || !look) {
        slot.light.intensity = 0
        slot.flame.visible = false
        continue
      }
      const { at, light, flame } = slot
      const beat = 1 + (look.flame > 0.3 ? 0.13 : 0.03) * (Math.sin(this.time * 11 + at.id) + Math.sin(this.time * 17.3 + at.id * 2.1))
      light.color.set(look.color)
      light.distance = look.reach
      light.intensity = look.power * slot.level * beat
      light.position.set(at.x + look.z * Math.sin(at.yaw), at.y + look.y, at.z + look.z * Math.cos(at.yaw))
      flame.visible = look.flame > 0 && slot.level > 0.02
      flame.material.color.set(look.color)
      flame.material.opacity = 0.8 * slot.level
      flame.scale.set(look.flame * 0.7, look.flame * beat, 1)
      flame.position.set(at.x, at.y + look.y * 0.75, at.z)
    }
  }

  dispose(): void {
    for (const { light, flame } of this.slots) {
      this.host.remove(light)
      this.host.remove(flame)
      light.dispose()
      flame.material.dispose()
    }
  }
}
