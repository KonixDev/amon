/** Teclado y mouse → intención. No sabe de red ni de dibujo. */
import { Button } from '@amon/shared/protocol'

const MOVE_KEYS: Readonly<Record<string, number>> = {
  KeyW: Button.Forward, ArrowUp: Button.Forward, KeyS: Button.Back, ArrowDown: Button.Back,
  KeyA: Button.Left, ArrowLeft: Button.Left, KeyD: Button.Right, ArrowRight: Button.Right,
  Space: Button.Jump, ShiftLeft: Button.Run, ShiftRight: Button.Run,
  ControlLeft: Button.Crouch, ControlRight: Button.Crouch, KeyC: Button.Crouch,
}
const MAX_PITCH = 1.55
const SENSITIVITY = 0.0022
/** Un trackpad manda decenas de eventos por gesto: como mucho un cambio cada tanto. */
const WHEEL_MS = 80

export type Action =
  | { type: 'slot'; slot: number } | { type: 'wheel'; by: 1 | -1 }
  | { type: 'reload' | 'interact' | 'interactEnd' | 'rotate' | 'piece' | 'chat' | 'inventory' | 'escape' }

export interface ControlEvents {
  action(action: Action): void
  /** Cambió si el mouse está tomado. */
  locked(locked: boolean): void
}

export class Controls {
  yaw = 0
  pitch = 0
  /** Botón izquierdo apretado. */
  using = false
  /** E apretada: manteniéndola se levanta lo que se mira. */
  interacting = false
  /** Con un panel abierto el juego no recibe teclas, salvo las que cierran. */
  private paused = false
  /** Multiplicador de sensibilidad: apuntando se mueve más despacio. */
  zoom = 1
  private readonly held = new Set<string>()
  private aiming = false
  private clicks = 0
  private forced = 0
  private forcedUntil = 0
  private wheelAt = -Infinity
  private abort = new AbortController()

  constructor(private readonly events: ControlEvents) {}

  /** Se puede repetir con otro lienzo: suelta lo que escuchaba antes. */
  attach(canvas: HTMLElement): void {
    this.abort.abort()
    this.abort = new AbortController()
    const { signal } = this.abort
    const locked = (): boolean => document.pointerLockElement === canvas
    window.addEventListener('keydown', (e) => { this.keyDown(e) }, { signal })
    window.addEventListener('keyup', (e) => { this.keyUp(e.code) }, { signal })
    window.addEventListener('blur', () => { this.release() }, { signal })
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release() }, { signal })
    document.addEventListener('pointerlockchange', () => {
      this.release()
      this.events.locked(locked())
    }, { signal })
    document.addEventListener('mousemove', (e) => {
      if (locked()) this.turn(e.movementX, e.movementY)
    }, { signal })
    canvas.addEventListener('mousedown', (e) => {
      if (!locked()) {
        lock(canvas)
        return
      }
      if (e.button === 0) this.click()
      if (e.button === 2) this.aiming = true
    }, { signal })
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.using = false
      if (e.button === 2) this.aiming = false
    }, { signal })
    canvas.addEventListener('contextmenu', (e) => { e.preventDefault() }, { signal })
    window.addEventListener('wheel', (e) => {
      if (locked()) this.wheel(e.deltaY, performance.now())
    }, { signal, passive: true })
  }

  detach(): void {
    this.abort.abort()
    this.release()
    if (document.pointerLockElement) document.exitPointerLock()
  }

  keyDown(e: Pick<KeyboardEvent, 'code' | 'repeat' | 'target' | 'preventDefault'>): void {
    if (e.code === 'Escape' && !e.repeat) {
      this.events.action({ type: 'escape' })
      return
    }
    // Lo que se escribe en un campo es texto, no una orden.
    if (typeof HTMLElement !== 'undefined' && e.target instanceof HTMLElement && e.target.closest('input, textarea')) return
    if (e.code === 'Tab') {
      e.preventDefault()
      if (!e.repeat) this.events.action({ type: 'inventory' })
      return
    }
    if (this.paused) return
    if (MOVE_KEYS[e.code] !== undefined) {
      e.preventDefault()
      this.held.add(e.code)
      return
    }
    if (e.repeat) return
    const digit = /^(?:Digit|Numpad)([1-6])$/.exec(e.code)
    const action: Action | null = digit ? { type: 'slot', slot: Number(digit[1]) - 1 } : keyAction(e.code)
    if (!action) return
    e.preventDefault()
    if (action.type === 'interact') this.interacting = true
    this.events.action(action)
  }

  keyUp(code: string): void {
    this.held.delete(code)
    if (code !== 'KeyE' || !this.interacting) return
    this.interacting = false
    this.events.action({ type: 'interactEnd' })
  }

  wheel(deltaY: number, now: number): void {
    if (deltaY === 0 || now - this.wheelAt < WHEEL_MS) return
    this.wheelAt = now
    this.events.action({ type: 'wheel', by: deltaY > 0 ? 1 : -1 })
  }

  get isPaused(): boolean { return this.paused }

  pause(paused: boolean): void {
    this.paused = paused
    if (paused) this.release()
  }

  /** Suelta todo: al perder el foco no queda nadie caminando solo. */
  release(): void {
    this.held.clear()
    this.using = false
    this.interacting = false
    this.aiming = false
    this.clicks = 0
  }

  turn(dx: number, dy: number): void {
    // Chrome a veces informa un salto enorme al tomar el mouse.
    if (Math.abs(dx) > 600 || Math.abs(dy) > 600) return
    this.look(this.yaw - dx * SENSITIVITY * this.zoom, this.pitch - dy * SENSITIVITY * this.zoom)
  }

  look(yaw: number, pitch: number): void {
    const turn = Math.PI * 2
    this.yaw = yaw - Math.round(yaw / turn) * turn
    this.pitch = Math.min(Math.max(pitch, -MAX_PITCH), MAX_PITCH)
  }

  click(): void {
    this.using = true
    this.clicks = Math.min(this.clicks + 1, 2)
  }

  /** `true` una vez por clic. */
  takeClick(): boolean {
    if (this.clicks === 0) return false
    this.clicks--
    return true
  }

  /** Botones apretados desde un script, por un rato. */
  force(buttons: number, until: number): void {
    this.forced = buttons
    this.forcedUntil = until
  }

  buttons(now: number): number {
    let mask = now < this.forcedUntil ? this.forced : 0
    for (const code of this.held) mask |= MOVE_KEYS[code]
    if (this.aiming) mask |= Button.Aim
    return mask
  }
}

function keyAction(code: string): Action | null {
  switch (code) {
    case 'KeyR': return { type: 'reload' }
    case 'KeyE': return { type: 'interact' }
    case 'KeyG': return { type: 'rotate' }
    case 'KeyQ': return { type: 'piece' }
    case 'KeyT': case 'Enter': case 'NumpadEnter': return { type: 'chat' }
    default: return null
  }
}

/** Chrome rechaza el pedido si recién se soltó: no es un error. */
export function lock(canvas: HTMLElement): void {
  try {
    const result: unknown = canvas.requestPointerLock()
    if (result instanceof Promise) result.catch(() => {})
  } catch {
    // Sin permiso para tomar el mouse: se vuelve a intentar con el próximo clic.
  }
}
