/**
 * Delante del servidor real, contesta la etapa 2 con las funciones compartidas y suma lo que allá todavía no tiene reglas:
 * las cerraduras (docs/CONTRATOS.md §11). Se borra cuando las tenga: `fabricar.ts` no usa nada que no esté en el contrato.
 */
import {
  EXPLOSIVES, MACHINE_STEP_MS, PLACES, addAll, applyTransfer, cancel, createContainer, enqueue, learn, moveItem, recipeOf, stepCraft, stepOven,
  stepRecycler, takeFromSlot, workbenchLevelOf,
} from '@amon/shared/game'
import type { CraftQueue, Inventory } from '@amon/shared/game'
import {
  ActionCode, ActionKind, ItemId, PieceKind, PieceState, PlayerFlag, Tier, UseAction, decodeClient, decodeServer, encodeServer,
} from '@amon/shared/protocol'
import type { BuildPiece, ClientMessage, ServerMessage } from '@amon/shared/protocol'

const STEP_MS = 250
const FIRST_ID = 900_000

class Player {
  own: Inventory | null = null
  selected = 0
  learned: readonly ItemId[] = []
  queue: CraftQueue = []
  dead = false
  readonly pieces = new Map<number, { piece: BuildPiece; slots: Inventory | null; onMs: number; code?: string; known?: boolean }>()
  opened: number | null = null
  private nextId = FIRST_ID
  constructor(readonly send: (message: ServerMessage) => void) {}

  /** `true` si lo contestó acá y no tiene que llegar al servidor. */
  handle(m: ClientMessage): boolean {
    if (!this.own) return false
    if (m.type === 'Build' && !Object.values(PLACES).includes(m.piece)) return false
    const kind = ActionKind[m.type as keyof typeof ActionKind] as ActionKind | undefined
    if (kind === undefined || (kind < ActionKind.Craft && m.type !== 'Build' && m.type !== 'MoveItem')) {
      if (m.type === 'SelectSlot') this.selected = m.slot
      return false
    }
    const code = this.act(m, this.own)
    this.send({ type: 'ActionResult', action: kind, code })
    return true
  }

  private act(m: ClientMessage, own: Inventory): ActionCode {
    const { Ok, Invalid, NoSpace } = ActionCode
    switch (m.type) {
      case 'MoveItem': return this.keep(moveItem(own, m.from, m.to, m.count))
      case 'DropItem': return this.keep(takeFromSlot(own, m.slot, m.count))
      case 'Craft': {
        const result = enqueue(this.queue, own, this.learned, m.item, m.count, this.bench())
        if (result.code !== Ok) return result.code
        this.queue = result.queue
        this.sendQueue()
        return this.keep(result.inventory)
      }
      case 'CancelCraft': {
        const result = cancel(this.queue, m.index)
        if (!result) return Invalid
        this.queue = result.queue
        this.sendQueue()
        return this.keep(addAll(own, result.refund).inventory)
      }
      case 'Learn': {
        const result = learn(this.learned, own, m.item, this.bench())
        if (result.code !== Ok) return result.code
        this.learned = result.learned
        this.send({ type: 'Blueprints', items: [...this.learned] })
        return this.keep(result.inventory)
      }
      case 'Build': {
        const paid = takeFromSlot(own, this.selected, 1)
        if (!paid || EXPLOSIVES[m.piece]) return Invalid
        const piece: BuildPiece = { id: this.nextId++, piece: m.piece, tier: Tier.Wood, pos: m.pos, yaw: m.yaw, hp: 100, owner: 1, state: 0 }
        this.pieces.set(piece.id, { piece, slots: createContainer(m.piece), onMs: 0 })
        this.send({ type: 'BuildAdd', pieces: [piece] })
        if (m.piece === PieceKind.SleepingBag) this.sendBeds(0)
        return this.keep(paid)
      }
      case 'Transfer': {
        const open = this.opened === null ? undefined : this.pieces.get(this.opened)
        const result = open?.slots && applyTransfer(own, open.slots, open.piece.piece, m)
        if (!open || !result) return Invalid
        open.slots = result.container
        this.sendContainer(open.piece.id)
        return this.keep(result.own)
      }
      case 'CloseContainer':
        this.opened = null
        this.send({ type: 'ContainerClosed' })
        return Ok
      case 'Use': {
        const target = this.pieces.get(m.pieceId)
        if (!target) return Invalid
        if (m.action === UseAction.Open) {
          if (!target.slots) return Invalid
          if ((target.piece.state & PieceState.Locked) !== 0 && !target.known) return ActionCode.Locked
          this.opened = m.pieceId
          this.sendContainer(m.pieceId)
          return Ok
        }
        if (m.action === UseAction.Toggle) {
          this.turn(m.pieceId, (target.piece.state & PieceState.On) === 0)
          return Ok
        }
        if (m.action === UseAction.AddLock) {
          this.setState(target, target.piece.state | PieceState.HasLock)
          return this.keep(takeFromSlot(own, this.selected, 1))
        }
        if (m.action === UseAction.SetCode) {
          // Quien lo pone queda recordado; acá no, para poder probar las dos pantallas con uno solo.
          target.code = m.code
          this.setState(target, target.piece.state | PieceState.Locked)
          return Ok
        }
        if (m.action === UseAction.EnterCode) {
          if (m.code !== target.code) return ActionCode.WrongCode
          target.known = true
          return Ok
        }
        if (m.action !== UseAction.PickUp) return Invalid
        const item = Object.values(ItemId).find((id) => PLACES[id] === target.piece.piece)
        if (item === undefined) return Invalid
        if (target.slots?.some((slot) => slot.item !== ItemId.None)) return ActionCode.NotEmpty
        const back = addAll(own, [{ item, count: 1 }])
        if (back.rest.length > 0) return NoSpace
        this.pieces.delete(m.pieceId)
        this.send({ type: 'BuildRemove', id: m.pieceId })
        return this.keep(back.inventory)
      }
      case 'RespawnAt':
        this.dead = false
        this.sendBeds(120_000)
        return Ok
      default: return Invalid
    }
  }

  private keep(next: Inventory | null): ActionCode {
    if (!next) return ActionCode.Invalid
    this.own = next
    this.send({ type: 'Inventory', slots: next.slice(), selected: this.selected })
    return ActionCode.Ok
  }
  private bench(): number { return Math.max(0, ...Array.from(this.pieces.values(), ({ piece }) => workbenchLevelOf(piece.piece))) }
  private turn(id: number, on: boolean): void {
    const target = this.pieces.get(id)
    if (!target) return
    target.onMs = 0
    this.setState(target, on ? target.piece.state | PieceState.On : target.piece.state & ~PieceState.On)
    this.sendContainer(id)
  }
  private setState(target: { piece: BuildPiece }, state: number): void {
    target.piece = { ...target.piece, state }
    const { id, hp, tier } = target.piece
    this.send({ type: 'BuildUpdate', id, hp, tier, state })
  }
  private sendContainer(id: number): void {
    const open = this.pieces.get(id)
    if (this.opened !== id || !open?.slots) return
    this.send({ type: 'Container', pieceId: id, piece: open.piece.piece, on: (open.piece.state & PieceState.On) !== 0, slots: open.slots.slice() })
  }
  private sendQueue(): void {
    this.send({ type: 'CraftQueue', jobs: this.queue.map((job) => ({ ...job, totalMs: recipeOf(job.item)?.craftMs ?? 0 })) })
  }
  sendBeds(readyInMs: number): void {
    const beds = [...this.pieces.values()].filter(({ piece }) => piece.piece === PieceKind.SleepingBag)
    this.send({ type: 'Beds', beds: beds.map(({ piece }) => ({ pieceId: piece.id, pos: piece.pos, readyInMs })) })
  }

  step(second: boolean): void {
    if (!this.own) return
    const { queue, made } = stepCraft(this.queue, STEP_MS)
    const changed = made.length > 0
    this.queue = queue
    if (changed) {
      this.sendQueue()
      this.keep(addAll(this.own, made).inventory)
    }
    if (!second) return
    for (const [id, open] of this.pieces) {
      if (!open.slots || (open.piece.state & PieceState.On) === 0) continue
      open.onMs += MACHINE_STEP_MS
      const result = open.piece.piece === PieceKind.Recycler ? stepRecycler(open.slots, true, open.onMs) : stepOven(open.piece.piece, open.slots, true, open.onMs)
      open.slots = result.slots
      if (result.on) this.sendContainer(id)
      else this.turn(id, false)
    }
  }
}

/** Reenvía todo a `port` y contesta lo que falta. Sirve también la página. */
export function fakeStage2(port: number) {
  let last: Player | null = null
  const server = Bun.serve<{ up: WebSocket; player: Player | null; timer: Timer | null }>({
    port: 0,
    async fetch(request, s) {
      if (request.headers.get('upgrade')) {
        const up = new WebSocket(`ws://localhost:${port}/ws`)
        up.binaryType = 'arraybuffer'
        return s.upgrade(request, { data: { up, player: null, timer: null } }) ? undefined : new Response('', { status: 400 })
      }
      const { pathname, search } = new URL(request.url)
      return fetch(`http://localhost:${port}${pathname}${search}`)
    },
    websocket: {
      open(ws) {
        const player = new Player((message) => { ws.send(encodeServer(message)) })
        last = ws.data.player = player
        let steps = 0
        ws.data.timer = setInterval(() => { player.step(++steps % (1000 / STEP_MS) === 0) }, STEP_MS)
        ws.data.up.onclose = () => { ws.close() }
        ws.data.up.onmessage = (event) => {
          const data = new Uint8Array(event.data as ArrayBuffer)
          const message = decodeServer(data)
          if (message?.type === 'Inventory') {
            // Desde el primero, el inventario es el de acá.
            if (player.own) return
            player.own = message.slots
            player.selected = message.selected
          }
          if (message?.type === 'Snapshot' && player.dead) {
            ws.send(encodeServer({ ...message, self: { ...message.self, hp: 0, flags: message.self.flags | PlayerFlag.Dead } }))
          } else ws.send(data)
        }
      },
      message(ws, raw) {
        const data = new Uint8Array(raw as Buffer)
        const { up, player } = ws.data
        const message = decodeClient(data)
        if (message && player?.handle(message)) return
        if (up.readyState === WebSocket.CONNECTING) up.addEventListener('open', () => { up.send(data) })
        else up.send(data)
      },
      close(ws) {
        if (ws.data.timer) clearInterval(ws.data.timer)
        ws.data.up.close()
      },
    },
  })
  return {
    port: server.port,
    /** Hace como que lo mataron: allá sigue vivo. */
    kill(): void {
      if (!last) return
      last.dead = true
      last.send({ type: 'Death', killerId: 7, killerName: 'Beto', item: ItemId.BoltRifle, distance: 84 })
      last.sendBeds(0)
    },
    stop: () => server.stop(true),
  }
}
