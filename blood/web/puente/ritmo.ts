/** Cuándo se pide cada cuadro: al ritmo del monitor, o uno detrás del otro para medir. */

/** Cuadros que pueden estar en la placa a la vez: con uno solo descansaría entre uno y otro, y con más se acumulan. */
const MOST_AHEAD = 2

export class Pace {
  /** Sin esperar al monitor. Se puede cambiar en cualquier momento. */
  free = false
  private readonly fences: WebGLSync[] = []
  private readonly channel = new MessageChannel()

  constructor(private readonly context: () => WebGL2RenderingContext | null) {}

  /** Llama a `frame` hasta que devuelva `false`. */
  start(frame: (now: number) => boolean): void {
    // `setTimeout` espera 4 ms entre llamadas; un mensaje a uno mismo, nada.
    this.channel.port1.onmessage = () => {
      if (this.free && this.full()) this.channel.port2.postMessage(0)
      else step(performance.now())
    }
    const step = (now: number): void => {
      if (!frame(now)) return
      if (!this.free) {
        requestAnimationFrame(step)
        return
      }
      this.mark()
      this.channel.port2.postMessage(0)
    }
    requestAnimationFrame(step)
  }

  private mark(): void {
    const gl = this.context()
    const fence = gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (!gl || !fence) return
    this.fences.push(fence)
    // Sin esto la placa puede no enterarse de que hay algo para hacer.
    gl.flush()
  }

  /** ¿La placa ya tiene todos los que puede tener? */
  private full(): boolean {
    const gl = this.context()
    if (!gl) return false
    while (this.fences[0]) {
      const state = gl.clientWaitSync(this.fences[0], 0, 0)
      // Con el contexto perdido no va a avisar nunca: se la suelta igual.
      if (state === gl.TIMEOUT_EXPIRED) break
      gl.deleteSync(this.fences.shift() ?? null)
    }
    return this.fences.length >= MOST_AHEAD
  }
}
