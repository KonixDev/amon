/**
 * El programa de verdad, en esta máquina: `bun run desktop:prueba [--empaquetado]`.
 * `--empaquetado` usa el mismo armado que el instalador (asar, fusibles, carpeta de recursos).
 * Tres escenarios a la vez, cada uno con su perfil y sus puertos; menos de un minuto.
 * Abre ventanas: necesita pantalla y placa de video, así que no corre en CI. Capturas en `desktop/dist/prueba/`.
 */
import { Database } from 'bun:sqlite'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { GAME_NAME } from '@amon/shared/config'
import electron from 'electron'
import { Platform, build } from 'electron-builder'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import type { AmonHandle, AmonTest } from '../../client/src/game/debug.ts'
import type { DesktopBridge } from '../../client/src/net/desktop.ts'
import { TEXTOS } from '../../client/src/textos.ts'
import { hostTarget } from '../../server/build.ts'
import { lanAddresses } from '../../server/src/network.ts'
import { INSTALLER_DIR, PACKAGING } from './packaging.ts'
import { ROOT, STAGE, stage } from './stage.ts'

type Amon = { __amon: AmonHandle & { test: AmonTest }; amonDesktop: DesktopBridge }
type Info = { name: string; players: number }
const { values } = parseArgs({ options: { empaquetado: { type: 'boolean', default: false } } })
let command = [electron as unknown as string, join(STAGE, 'app')]
const OUT = join(ROOT, 'desktop/dist/prueba')
const BASE_PORT = 30_000 + Math.floor(Math.random() * 9_900)
const LIMIT_MS = 80_000
const lan = lanAddresses(networkInterfaces())[0] ?? '127.0.0.1'
mkdirSync(OUT, { recursive: true })

let failed = 0
function check(name: string, ok: boolean, extra: unknown = ''): void {
  if (!ok) failed++
  console.log(ok ? '✓' : '✗', name, extra)
}
async function until(ok: () => boolean | Promise<boolean>, ms = 10_000): Promise<boolean> {
  for (const limit = Date.now() + ms; Date.now() < limit; await Bun.sleep(100)) if (await ok()) return true
  return false
}
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const info = (port: number): Promise<Info | null> =>
  fetch(`http://127.0.0.1:${port}/info`).then((r) => r.json() as Promise<Info>).catch(() => null)

/** El programa con un perfil propio: se puede cerrar y volver a abrir sobre la misma partida. */
class Program {
  readonly user = mkdtempSync(join(tmpdir(), 'amon-escritorio-'))
  readonly problems: string[] = []
  pid = 0
  private browser: Browser | null = null
  constructor(readonly name: string, readonly debugPort: number) {}

  async open(): Promise<Page> {
    const log = Bun.file(join(OUT, `${this.name}.log`))
    this.pid = Bun.spawn([...command, `--user-data-dir=${this.user}`, `--remote-debugging-port=${this.debugPort}`], { stdout: 'ignore', stderr: log }).pid
    const base = `http://127.0.0.1:${this.debugPort}`
    if (!(await until(() => fetch(`${base}/json/version`).then(() => true, () => false)))) throw new Error('el programa no abrió')
    const browser = await chromium.connectOverCDP(base)
    this.browser = browser
    const found = (): Page | undefined => browser.contexts()[0]?.pages().find((p) => p.url().startsWith('amon://'))
    await until(() => found() !== undefined)
    const page = found()
    if (!page) throw new Error('no está la página del juego')
    page.setDefaultTimeout(8000)
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') this.problems.push(m.text().slice(0, 300)) })
    page.on('pageerror', (e) => { this.problems.push(e.message) })
    await page.goto('amon://app/index.html?prueba=1')
    return page
  }

  /** Lo mismo que cerrar la ventana. */
  async quit(): Promise<void> {
    const { browser } = this
    this.browser = null
    await browser?.newBrowserCDPSession().then((s) => s.send('Browser.close')).catch(() => undefined)
    await browser?.close().catch(() => undefined)
  }

  /** El servidor incluido que corre sobre esta partida. */
  async servers(): Promise<number[]> {
    const list = await Bun.$`ps -axo pid=,command=`.text()
    return list.split('\n').filter((line) => line.includes('amon-server') && line.includes(this.user)).map((line) => Number.parseInt(line, 10))
  }

  saved(): string[] {
    const db = new Database(join(this.user, 'partida/world.sqlite'), { readonly: true })
    try {
      return db.query<{ name: string }, []>('SELECT name FROM players').all().map((row) => row.name)
    } finally {
      db.close()
    }
  }

  async dispose(): Promise<void> {
    await this.quit()
    if (this.pid && alive(this.pid)) process.kill(this.pid, 'SIGKILL')
    for (const pid of await this.servers()) process.kill(pid, 'SIGKILL')
    rmSync(this.user, { recursive: true, force: true })
  }
}

const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(OUT, `${name}.png`) })
const inGame = (page: Page): Promise<unknown> => page.waitForFunction(() => {
  const { __amon: amon } = window as unknown as Amon
  return amon.test.state()?.screen === 'game' && amon.net()?.online === true
}, undefined, { timeout: 25_000 })

/** Lo que la página no puede hacer. */
async function containment(app: Program, port: number): Promise<void> {
  const page = await app.open()
  check('la página no ve Node ni Electron', await page.evaluate(() => ['require', 'process', 'module', 'Buffer'].every((k) => !(k in window))))
  check('el puente tiene solo lo suyo', (await page.evaluate(() => Object.keys((window as unknown as Amon).amonDesktop).sort().join())) === 'host,status,stop')
  const bad = await page.evaluate(() => (window as unknown as Amon).amonDesktop.host({ port: 'x', path: '../..' } as never))
  check('un pedido inválido no levanta nada', !bad.ok && bad.error === 'invalid' && (await app.servers()).length === 0)
  // Con un temporizador: lo que evalúa el depurador se saltea la CSP.
  check('no se ejecuta código armado al vuelo', await page.evaluate(() => new Promise<boolean>((resolve) => {
    setTimeout(() => {
      try {
        resolve(new Function('return false')() as boolean)
      } catch {
        resolve(true)
      }
    })
  })))
  check('no carga código de un servidor', await page.evaluate((p) => new Promise<boolean>((resolve) => {
    const script = document.createElement('script')
    script.src = `http://127.0.0.1:${p}/x.js`
    script.onerror = () => { resolve(true) }
    script.onload = () => { resolve(false) }
    document.head.append(script)
  }), port))
  check('no abre otras ventanas', await page.evaluate(() => window.open('https://example.com') === null))
  await page.evaluate(() => { location.href = 'https://example.com/' })
  await Bun.sleep(700)
  check('no navega afuera', (await page.evaluate(() => location.href)).startsWith('amon://app/'))
  await app.quit()
  check('sin partida, salir no deja nada', await until(() => !alive(app.pid)))
}

async function fillHost(page: Page, port: number): Promise<void> {
  await page.click(`text=${TEXTOS.host.title}`)
  await page.fill('input[name=name]', 'Ana')
  await page.waitForSelector('.share')
  await page.fill('input[name=port]', String(port))
}

async function hosting(app: Program, port: number, busyPort: number): Promise<void> {
  const closed = async (what: string): Promise<void> => {
    check(`${what}: había un servidor`, (await app.servers()).length === 1)
    if (what === 'kill -9') process.kill(app.pid, 'SIGKILL')
    else await app.quit()
    check(`${what}: no queda ningún proceso`, await until(async () => !alive(app.pid) && (await app.servers()).length === 0))
    check(`${what}: el puerto queda libre`, (await info(port)) === null)
    check(`${what}: la partida quedó guardada, con una sola Ana`, app.saved().join() === 'Ana', app.saved())
  }
  const busy = createServer().listen(busyPort, '0.0.0.0')
  try {
    let page = await app.open()
    await fillHost(page, busyPort)
    await page.selectOption('select[name=size]', '2048')
    await page.click('button[type=submit]')
    await page.waitForSelector('[role=alert]')
    check('puerto ocupado: lo dice', (await page.innerText('[role=alert]')).includes(TEXTOS.host.errors.port(String(busyPort))))
    await shot(page, '2-puerto-ocupado')
    await page.fill('input[name=port]', String(port))
    await page.click('button[type=submit]')
    await inGame(page)
    check('crear partida: entra', (await info(port))?.players === 1, await info(port))
    check('contesta por la IP de la red, con la página', (await fetch(`http://${lan}:${port}/`)).ok, lan)
    await Bun.sleep(1000)
    await shot(page, '3-en-la-partida')
    await closed('salir')

    page = await app.open()
    await fillHost(page, port)
    check('ofrece seguir la partida', await page.textContent('button[type=submit]') === TEXTOS.host.resume)
    await shot(page, '4-seguir-la-partida')
    await page.click('button[type=submit]')
    await inGame(page)
    await closed('kill -9')

    // Como lo ve la gente: sin `?prueba=1` arranca en pausa, con la dirección para pasar.
    page = await app.open()
    await page.goto('amon://app/index.html')
    await fillHost(page, port)
    await page.click('button[type=submit]')
    await page.waitForSelector('.pause', { timeout: 25_000 })
    check('la pausa muestra la dirección', (await page.innerText('.pause')).includes(`${lan}:${port}`))
    await shot(page, '5-pausa')
    await page.click(`text=${TEXTOS.host.close}`)
    await page.waitForSelector('.entry-box')
    check('guardar y cerrar la partida: vuelve a la entrada sin servidor', await until(async () => (await app.servers()).length === 0) && alive(app.pid))
    await app.quit()
  } finally {
    busy.close()
  }
}

async function joining(app: Program, port: number): Promise<void> {
  const data = mkdtempSync(join(tmpdir(), 'amon-otro-'))
  const file = join(STAGE, 'resources/server', process.platform === 'win32' ? 'amon-server.exe' : 'amon-server')
  const server = Bun.spawn([file, '--port', String(port), '--size', '2048', '--data', data, '--name', 'Otro servidor'], {
    stdin: 'pipe', stdout: 'ignore', stderr: 'inherit', env: { ...process.env, AMON_CLIENT: join(STAGE, 'resources/client') },
  })
  try {
    const page = await app.open()
    check('el otro servidor abre', await until(async () => (await info(port)) !== null))
    await page.fill('input[name=name]', 'Beto')
    await page.fill('input[name=server]', `${lan}:${port}`)
    check('muestra los datos del servidor', await until(async () => (await page.innerText('main')).includes('Otro servidor')))
    await shot(page, '1-conectar-por-ip')
    await page.click('button[type=submit]')
    await inGame(page)
    check('conectar por IP: entra', (await info(port))?.players === 1)
    check('conectar por IP: sin servidor propio', (await app.servers()).length === 0)
    await app.quit()
    check('al salir, el otro servidor sigue', await until(async () => (await info(port))?.players === 0))
  } finally {
    void server.stdin.write('stop\n')
    void server.stdin.end()
    await server.exited
    rmSync(data, { recursive: true, force: true })
  }
}

await stage(hostTarget())
if (values.empaquetado) {
  const platform = Platform.current()
  await build({ targets: platform.createTarget('dir'), publish: 'never', projectDir: ROOT, config: PACKAGING })
  const arm = process.arch === 'arm64'
  command = [join(INSTALLER_DIR, platform === Platform.MAC ? `mac${arm ? '-arm64' : ''}/${GAME_NAME}.app/Contents/MacOS/${GAME_NAME}` : `linux${arm ? '-arm64' : ''}-unpacked/amon`)]
}
const started = Date.now()
// Algo que se cuelga es una falla, no una espera.
setTimeout(() => {
  console.log(`✗ no terminó en ${LIMIT_MS / 1000} s`)
  process.exit(1)
}, LIMIT_MS)
await Promise.all(([
  ['encierro', (app) => containment(app, BASE_PORT)],
  ['crear', (app) => hosting(app, BASE_PORT + 1, BASE_PORT + 2)],
  ['conectar', (app) => joining(app, BASE_PORT + 3)],
] as [string, (app: Program) => Promise<void>][]).map(async ([name, run], i) => {
  const app = new Program(name, BASE_PORT + 10 + i)
  try {
    await run(app)
  } catch (error) {
    failed++
    console.error(`✗ ${name}:`, error, readFileSync(join(OUT, `${name}.log`), 'utf8').slice(-1500))
  } finally {
    await app.dispose()
    if (app.problems.length > 0) console.log(`Avisos de la página (${name}):`, [...new Set(app.problems)].slice(0, 8))
  }
}))
console.log(`${failed === 0 ? 'TODO BIEN' : `${failed} FALLAS`} en ${Math.round((Date.now() - started) / 1000)} s`)
process.exit(failed === 0 ? 0 : 1)
