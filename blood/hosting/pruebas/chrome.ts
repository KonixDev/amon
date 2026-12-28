/** Un Chrome con ventana manejado por CDP a secas: Playwright finge el foco y con él ninguna pestaña queda oculta de verdad. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = process.env['CHROME'] ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
type Answer = { id?: number; result?: unknown; error?: { message: string } }

export class RealChrome {
  private last = 0
  private readonly pending = new Map<number, (answer: Answer) => void>()
  private constructor(private readonly child: Bun.Subprocess, private readonly dir: string, private readonly socket: WebSocket) {
    socket.onmessage = ({ data }: MessageEvent<string>) => {
      const answer = JSON.parse(data) as Answer
      if (answer.id !== undefined) this.pending.get(answer.id)?.(answer)
    }
  }
  static async open(extra: string[] = []): Promise<RealChrome> {
    const dir = mkdtempSync(join(tmpdir(), 'amon-real-'))
    const child = Bun.spawn([CHROME, `--user-data-dir=${dir}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--window-size=900,600', ...extra, 'about:blank'], { stdout: 'ignore', stderr: 'ignore' })
    for (let i = 0; i < 100; i++) {
      await Bun.sleep(100)
      try {
        const [port, path] = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n')
        const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`)
        await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
        return new RealChrome(child, dir, socket)
      } catch { /* todavía no abrió */ }
    }
    child.kill()
    throw new Error('Chrome no abrió')
  }
  async call<T>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    const id = ++this.last
    const answer = await new Promise<Answer>((resolve) => { this.pending.set(id, resolve); this.socket.send(JSON.stringify({ id, method, params, sessionId })) })
    this.pending.delete(id)
    if (answer.error) throw new Error(`${method}: ${answer.error.message}`)
    return answer.result as T
  }
  /** Pestaña nueva, que queda adelante. */
  async tab(url: string): Promise<RealTab> {
    const { targetId } = await this.call<{ targetId: string }>('Target.createTarget', { url })
    const { sessionId } = await this.call<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true })
    return new RealTab(this, targetId, sessionId)
  }
  async close(): Promise<void> {
    await this.call('Browser.close').catch(() => {})
    await this.child.exited
    rmSync(this.dir, { recursive: true, force: true })
  }
}
export class RealTab {
  constructor(private readonly chrome: RealChrome, private readonly target: string, private readonly session: string) {}
  front(): Promise<unknown> { return this.chrome.call('Target.activateTarget', { targetId: this.target }) }
  async minimize(): Promise<void> {
    const { windowId } = await this.chrome.call<{ windowId: number }>('Browser.getWindowForTarget', { targetId: this.target })
    await this.chrome.call('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } })
  }
  /** Un clic de verdad: el navegador lo cuenta como de la persona. */
  async click(x: number, y: number): Promise<void> {
    for (const type of ['mousePressed', 'mouseReleased']) await this.chrome.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, this.session)
  }
  async run<T>(expression: string): Promise<T> {
    const { result, exceptionDetails } = await this.chrome.call<{ result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, this.session)
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  async until(expression: string, ms = 60_000): Promise<void> {
    for (const limit = Date.now() + ms; Date.now() < limit; await Bun.sleep(100)) if (await this.run<boolean>(`Boolean(${expression})`).catch(() => false)) return
    throw new Error(`venció esperando ${expression}`)
  }
}
