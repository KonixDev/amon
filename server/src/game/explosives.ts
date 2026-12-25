/** Explosivos colocados: mecha con la hora del mundo, explosión por daño precalculado y cadenas en cola. */
import {
  EXPLOSIVES, PIECE_REACH, PIECES, distanceToPiece, explosionPieceDamage, explosionPlayerDamage,
} from '@amon/shared/game'
import { ImpactKind, ItemId, PieceKind } from '@amon/shared/protocol'
import { createRay, createRayHit, eyeHeight, playerHeight, raycastWorld, resetHit, setRayBetween } from '@amon/shared/sim'
import type { SavedPiece } from '../store.ts'
import { hurtDirect } from './combat.ts'
import type { Core } from './core.ts'
import type { Player } from './entities.ts'

/** Margen al llegar a la cara donde está apoyado o pegado algo para que esa misma cara no tape a quien la ve. */
const BLAST_FACE_MARGIN = 0.08
/** Profundidad máxima detrás del plano golpeado: menos que media puerta (0,08 m) para bloquear la cara interior. */
const BLAST_DEPTH_MARGIN = 0.025
const ray = createRay()
const hit = createRayHit()

function explosiveItem(piece: PieceKind): ItemId {
  return piece === PieceKind.HomemadeBomb ? ItemId.HomemadeBomb : ItemId.ExplosiveCharge
}

/** Línea de vista libre hasta un punto sobre una cara o superficie, rechazando el otro lado incluso de una puerta (0,08 m). */
export function blastClear(
  core: Core, fromX: number, fromY: number, fromZ: number, to: { x: number; y: number; z: number },
): boolean {
  const dist = Math.hypot(to.x - fromX, to.y - fromY, to.z - fromZ)
  if (dist <= 1e-4) return true
  resetHit(hit)
  setRayBetween(ray, fromX, fromY, fromZ, to.x, to.y, to.z)
  if (!raycastWorld(core.terrain, ray, hit)) return true
  if (hit.distance < dist - BLAST_FACE_MARGIN) return false
  const depth = -((to.x - hit.x) * hit.nx + (to.y - hit.y) * hit.ny + (to.z - hit.z) * hit.nz)
  return depth <= BLAST_DEPTH_MARGIN
}

function seesExplosion(core: Core, player: Player, pos: { x: number; y: number; z: number }): boolean {
  const { state } = player
  const chestY = state.y + playerHeight(state) * 0.5
  const eyesY = state.y + eyeHeight(state)
  return blastClear(core, state.x, chestY, state.z, pos) || blastClear(core, state.x, eyesY, state.z, pos)
}

/** Explota una lista de explosivos y cualquier cadena que disparen, siempre con cola (sin recursión). */
export function detonate(core: Core, initial: readonly SavedPiece[]): void {
  const queue: SavedPiece[] = []
  const queued = new Set<number>()
  const enqueue = (bomb: SavedPiece): void => {
    if (queued.has(bomb.id) || !core.pieces.has(bomb.id)) return
    queued.add(bomb.id)
    queue.push(bomb)
  }
  for (const bomb of initial) enqueue(bomb)

  while (queue.length > 0) {
    const bomb = queue.shift()!
    if (!core.pieces.has(bomb.id)) continue
    const def = EXPLOSIVES[bomb.piece]
    if (!def) continue
    const pos = { x: bomb.pos.x, y: bomb.pos.y, z: bomb.pos.z }
    const attachedTo = bomb.extra.attachedTo ?? 0
    const item = explosiveItem(bomb.piece)

    // Sacar el explosivo antes de calcular rayos y daños para que no tape ni se pegue a sí mismo.
    core.removePieces([bomb.id])
    core.broadcastNear(pos.x, pos.z, { type: 'ImpactFx', kind: ImpactKind.Explosion, pos })

    // 1. Precalcular todo el daño a piezas y jugadores antes de sacar nada.
    const pieceHits: { piece: SavedPiece; damage: number }[] = []
    core.pieceGrid.forEachNear(pos.x, pos.z, def.radius + PIECE_REACH, (other) => {
      if (PIECES[other.piece].group === 'world') return
      const touched = attachedTo !== 0 && other.id === attachedTo
      const dist = distanceToPiece(other, pos.x, pos.y, pos.z)
      const damage = explosionPieceDamage(bomb.piece, other.piece, dist, touched)
      if (damage > 0) pieceHits.push({ piece: other, damage })
    })

    const playerHits: { victim: Player; damage: number; distance: number }[] = []
    for (const victim of core.players.values()) {
      if (victim.dead) continue
      if (!core.rules.pvp && victim.id !== bomb.owner) continue
      const { state } = victim
      const cy = Math.max(state.y, Math.min(state.y + playerHeight(state), pos.y))
      const distance = Math.hypot(state.x - pos.x, cy - pos.y, state.z - pos.z)
      if (distance > def.radius) continue
      if (!seesExplosion(core, victim, pos)) continue
      const damage = explosionPlayerDamage(bomb.piece, distance)
      if (damage > 0) playerHits.push({ victim, damage, distance })
    }

    // 2. Aplicar daño a piezas y encolar explosivos que se rompen o pierden apoyo.
    const brokenNonExplosives: number[] = []
    for (const { piece, damage } of pieceHits) {
      piece.hp = Math.max(0, piece.hp - damage)
      piece.extra = { ...piece.extra, damagedAt: core.worldMs }
      if (piece.hp === 0) {
        if (EXPLOSIVES[piece.piece]) enqueue(piece)
        else brokenNonExplosives.push(piece.id)
      } else {
        core.updatePiece(piece)
      }
    }
    if (brokenNonExplosives.length > 0) {
      for (const fallen of core.removePieces(brokenNonExplosives)) enqueue(fallen)
    }

    // 3. Aplicar daño a jugadores.
    const killer = core.players.get(bomb.owner)
    const killerId = killer?.id ?? 0
    const killerName = killer?.name ?? ''
    for (const { victim, damage, distance } of playerHits) {
      hurtDirect(core, victim, damage, pos, killerId, killerName, item, distance)
    }
  }
}

/** Revisa mechas vencidas en cada paso. */
export function stepExplosives(core: Core): void {
  if (core.explosives.size === 0) return
  const due: SavedPiece[] = []
  for (const bomb of core.explosives) {
    if (core.worldMs >= (bomb.extra.detonateAt ?? 0)) due.push(bomb)
  }
  if (due.length > 0) detonate(core, due)
}
