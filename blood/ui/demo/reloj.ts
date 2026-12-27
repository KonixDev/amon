/**
 * El reloj de la página, frenado o corriendo, y el cable lento: lo que comparten `golpes.ts` y `tocar.ts`.
 * Se importa con `await import` después de elegir `AMON_CLIENT`, como `tools/e2e/src/lib.ts`.
 */
import { connect, createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import type { Page } from 'playwright'
import { openChrome, submitEntry, waitForGame } from '../../../tools/e2e/src/lib.ts'

export interface Clock { freeze: () => void; step: (ms: number) => void; run: () => void }
export interface Heard { at: number; length: number }

/** La página cuenta el tiempo: se la puede parar y adelantar de a un cuadro. De paso anota cada ruido y cada golpe mandado. */
export async function hook(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const real = performance.now.bind(performance)
    const nextFrame = window.requestAnimationFrame.bind(window)
    let offset = 0, stopped: number | null = null
    let waiting: FrameRequestCallback[] = []
    const now = (): number => stopped ?? real() + offset
    performance.now = now
    window.requestAnimationFrame = (call) => {
      if (stopped !== null) { waiting.push(call); return 0 }
      return nextFrame(() => { if (stopped !== null) waiting.push(call); else call(now()) })
    }
    const flush = (): void => { const list = waiting; waiting = []; for (const call of list) call(now()) }
    const heard: Heard[] = [], sent: number[] = []
    Object.assign(window, { __heard: heard, __sent: sent, __clock: {
      freeze: () => { stopped = now() },
      step: (ms: number) => { stopped = now() + ms; flush() },
      run: () => { offset = now() - real(); stopped = null; const list = waiting; waiting = []; for (const call of list) window.requestAnimationFrame(call) },
    } })
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) { heard.push({ at: now(), length: this.buffer?.length ?? 0 }); start.apply(this, args) }
    const send = WebSocket.prototype.send
    WebSocket.prototype.send = function (data) {
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array()
      if (bytes[0] === 4) sent.push(now())
      send.call(this, data)
    }
  })
}

/** Un Chrome nuevo adentro de la partida. `before` y `after` agregan lo suyo a la página antes o después del reloj. */
export async function enter(name: string, token: number, port: number, { before, after }: { before?: (page: Page) => Promise<void>; after?: (page: Page) => Promise<void> } = {}): Promise<Page> {
  const page = await openChrome(name, `localhost:${port}`, token, { width: 1280, height: 720 })
  await before?.(page)
  await hook(page)
  await after?.(page)
  await join(page, name, port)
  return page
}

/** Entra, o vuelve a entrar después de un corte, con el mismo Chrome. */
export async function join(page: Page, name: string, port: number): Promise<void> {
  await page.goto(`http://localhost:${port}/?prueba=1&calidad=media`)
  await submitEntry(page, name)
  await waitForGame(page, name, 60_000)
  // Un clic de verdad: sin eso el navegador no deja sonar nada.
  await page.mouse.click(640, 200)
}

/** Un cable que tarda: `ms` de ida y `ms` de vuelta entre el navegador y el servidor de `port`. */
export async function slowWire(port: number, ms: number): Promise<number> {
  const wire = createServer((client) => {
    const up = connect(port, '127.0.0.1')
    for (const [from, to] of [[client, up], [up, client]] as const) {
      from.setNoDelay(true)
      from.on('data', (chunk) => { setTimeout(() => { if (!to.destroyed) to.write(chunk) }, ms) })
      from.on('close', () => { setTimeout(() => to.destroy(), ms) })
      from.on('error', () => { to.destroy() })
    }
  })
  await new Promise<void>((done) => { wire.listen(0, '127.0.0.1', done) })
  wire.unref()
  return (wire.address() as AddressInfo).port
}
