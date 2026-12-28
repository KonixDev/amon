/** Lo común de las pruebas con navegador: servidor real, Chrome con perfil propio y comprobaciones. */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import type { BrowserContext, Page } from 'playwright'
import type { WorldSize } from '@amon/shared/config'
import { createStarterInventory } from '@amon/shared/game'
import type { Inventory } from '@amon/shared/game'
import type { AmonHandle, AmonTest } from '../../../client/src/game/debug.ts'
import { identityOf } from '../../../server/src/game/identity.ts'
import type { SavedPlayer, Store } from '../../../server/src/store.ts'
import { WORLDGEN_VERSION } from '../../mundo.ts'
import { SavedGame } from '../../partida.ts'

export type Amon = { __amon: AmonHandle & { test: AmonTest } }
export type State = NonNullable<ReturnType<AmonTest['state']>>
export interface Spot { x: number; y: number; z: number; yaw?: number }

export const ROOT = join(import.meta.dir, '../../..')
export const OUT = join(import.meta.dir, '../salida')
mkdirSync(OUT, { recursive: true })

// ——— Comprobaciones ———

let failed = 0
export const failures = (): number => failed
export function check(name: string, ok: boolean, extra?: unknown): void {
  if (!ok) failed++
  console.log(ok ? '✓' : '✗', name, extra === undefined ? '' : typeof extra === 'string' ? extra : JSON.stringify(extra))
}

/** Espera a que `read` dé algo que cumpla `ok`; al vencer anota la falla con lo último que leyó. */
export async function eventually<T>(name: string, read: () => Promise<T>, ok: (value: T) => boolean, ms = 5000, show: (value: T) => unknown = () => undefined): Promise<T> {
  const limit = Date.now() + ms
  let value = await read()
  while (!ok(value) && Date.now() < limit) {
    await Bun.sleep(50)
    value = await read()
  }
  check(name, ok(value), show(value))
  return value
}

// ——— Servidor ———

export const tokenOf = (n: number): Uint8Array => new Uint8Array(32).fill(n)

/** `AMON_SERVIDOR=<binario>` prueba otro servidor; `AMON_CLIENT=<carpeta>`, otro cliente (lo lee el servidor). */
const SERVER = process.env['AMON_SERVIDOR'] ? [process.env['AMON_SERVIDOR']] : [process.execPath, join(ROOT, 'server/src/main.ts')]

export class TestServer {
  readonly port = 30_000 + Math.floor(Math.random() * 9_999)
  readonly dir = mkdtempSync(join(tmpdir(), 'amon-e2e-'))
  private child: Bun.Subprocess<'pipe', 'pipe', 'inherit'> | null = null

  constructor(readonly seed: number, readonly size: WorldSize) {}

  /** `env` y `dir` alcanzan para otra partida en el mismo puerto. Sin guardias, salvo que la prueba los pida: recorriendo un sitio matarían a los jugadores. */
  async start({ env = {}, seed = this.seed, dir = this.dir }: { env?: Record<string, string>; seed?: number; dir?: string } = {}): Promise<void> {
    const child = Bun.spawn(
      [...SERVER, '--port', String(this.port), '--seed', String(seed), '--size', String(this.size), '--data', dir],
      { env: { ...process.env, AMON_NO_CLIENT: '1', AMON_KIT: 'prueba', AMON_GUARDS: 'false', ...env }, stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' },
    )
    this.child = child
    void (async () => { for await (const chunk of child.stdout) if (process.env['AMON_VER']) process.stdout.write(chunk) })()
    for (let i = 0; i < 200; i++) {
      try {
        await fetch(`http://localhost:${this.port}/info`)
        return
      } catch {
        await Bun.sleep(50)
      }
    }
    throw new Error('el servidor no abrió')
  }

  command(line: string): void {
    this.child?.stdin.write(`${line}\n`)
    void this.child?.stdin.flush()
  }

  /** Devuelve el código de salida (`null` si lo mató la señal). */
  async stop(signal: 'SIGTERM' | 'SIGKILL'): Promise<number | null> {
    const { child } = this
    if (!child) return null
    this.child = null
    child.kill(signal)
    await child.exited
    return child.exitCode
  }

  /** Abre la partida guardada, con el servidor apagado. */
  withStore<T>(use: (store: Store) => T): T {
    const store = new SavedGame(this.dir, { seed: this.seed, size: this.size }, WORLDGEN_VERSION)
    try {
      return use(store)
    } finally {
      store.close()
    }
  }

  /** Jugadores ya conocidos, con el equipo de prueba si no se da otro: se elige dónde están parados. */
  seedPlayers(players: readonly { name: string; at: Spot; hp?: number; inventory?: Inventory }[]): void {
    this.withStore((store) => {
      save(store, players.map(({ name, at, hp = 100, inventory = createStarterInventory('prueba') }, i) => ({
        id: i + 1, identity: identityOf(tokenOf(i + 1)), name, x: at.x, y: at.y, z: at.z, yaw: at.yaw ?? 0, hp, dead: false,
        selected: 0, inventory,
      })), { nextId: 100, worldMs: 0, dayTime: 0.46 })
    })
  }

  /** Mueve a un jugador en la partida guardada: ahorra cruzar la isla a pie después de reaparecer. */
  moveSaved(n: number, at: Spot): void {
    this.withStore((store) => {
      const player = store.findPlayer(identityOf(tokenOf(n)))
      if (!player) throw new Error(`no hay un jugador ${n} guardado`)
      save(store, [{ ...player, ...at }])
    })
  }

  async dispose(): Promise<void> {
    await this.stop('SIGKILL')
    rmSync(this.dir, { recursive: true, force: true })
  }
}

function save(store: Store, players: SavedPlayer[], world = store.loadWorld()): void {
  if (!world) throw new Error('la partida está vacía')
  store.save({ world, players, pieces: [], removedPieces: [], bags: [], removedBags: [], resources: [], removedResources: [] })
}

/** IP de esta PC en la red local, o `null` si no hay red. */
export function lanAddress(): string | null {
  const all = Object.values(networkInterfaces()).flatMap((list) => list ?? [])
  return all.find((a) => a.family === 'IPv4' && !a.internal && /^(192\.168|10|172)\./.test(a.address))?.address ?? null
}

// ——— Navegador ———

const profiles: string[] = []
const contexts: BrowserContext[] = []
export const browserErrors: string[] = []

/** Un Chrome aparte, con su perfil vacío: dos de estos son dos computadoras. */
export async function openChrome(name: string, host: string, tokenNumber: number, viewport = { width: 1280, height: 720 }, extra: readonly string[] = []): Promise<Page> {
  const profile = mkdtempSync(join(tmpdir(), 'amon-perfil-'))
  profiles.push(profile)
  const args = ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required', ...extra]
  if (process.platform === 'darwin') args.push('--use-angle=metal')
  const context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true, viewport, args })
  contexts.push(context)
  const page = context.pages()[0] ?? await context.newPage()
  // Sin esto Chrome no le da el mouse a la primera pestaña de un perfil.
  await page.bringToFront()
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') browserErrors.push(`${name}: ${m.text().slice(0, 300)} ${m.location().url}`) })
  page.on('pageerror', (e) => { browserErrors.push(`${name}: ${e.stack ?? e.message}`) })
  await page.addInitScript(([key, value]) => { localStorage.setItem(key!, value!) }, [`amon.token.${host}`, String(tokenNumber).padStart(2, '0').repeat(32)])
  return page
}

export async function closeAll(): Promise<void> {
  await Promise.all(contexts.splice(0).map((context) => context.close()))
  for (const profile of profiles.splice(0)) rmSync(profile, { recursive: true, force: true })
}

export const shot = (page: Page, name: string): Promise<unknown> => page.screenshot({ path: join(OUT, `${name}.png`) })

/** Llena la entrada y aprieta «Entrar». No espera. */
export async function submitEntry(page: Page, name: string, password?: string): Promise<void> {
  await page.fill('input[name=name]', name)
  if (password !== undefined) await page.fill('input[name=password]', password)
  await page.click('button[type=submit]')
}

export async function waitForGame(page: Page, name: string, ms = 30_000): Promise<void> {
  try {
    await page.waitForFunction(() => {
      const { __amon: amon } = window as unknown as Amon
      const state = amon.test.state()
      return state?.screen === 'game' && state.retry === 0 && amon.net()?.online === true
    }, undefined, { timeout: ms })
  } catch (error) {
    await shot(page, `trabado-${name}`)
    console.log(name, await page.evaluate(() => {
      const { __amon: amon } = window as unknown as Amon
      return JSON.stringify([amon.marks, amon.net(), document.body.innerText])
    }))
    throw error
  }
}

export const stateOf = (page: Page): Promise<State> => page.evaluate(() => {
  const state = (window as unknown as Amon).__amon.test.state()
  if (!state) throw new Error('no está en una partida')
  return state
})
export const netOf = (page: Page) => page.evaluate(() => (window as unknown as Amon).__amon.net()!)
export const marksOf = (page: Page) => page.evaluate(() => (window as unknown as Amon).__amon.marks!)
export const named = (state: State, name: string) => state.players.find((p) => p.name === name)
export const countOf = (state: State, item: number): number => state.inventory.reduce((sum, slot) => sum + (slot.item === item ? slot.count : 0), 0)

export async function select(page: Page, slot: number): Promise<void> {
  await page.evaluate((n) => { (window as unknown as Amon).__amon.test.select(n) }, slot)
  // Lo que tarda en sacarse el arma más lenta.
  await Bun.sleep(650)
}
export const use = (page: Page): Promise<void> => page.evaluate(() => { (window as unknown as Amon).__amon.test.use() })
export const press = (page: Page, buttons: number, ms: number): Promise<void> =>
  page.evaluate(([b, t]) => (window as unknown as Amon).__amon.test.press(b!, t!), [buttons, ms])
export const look = (page: Page, yaw: number, pitch: number): Promise<void> =>
  page.evaluate(([y, p]) => { (window as unknown as Amon).__amon.test.look(y!, p!) }, [yaw, pitch])
/** Abre una caja del mundo: en Blood hay que forzarla (`UseAction` 15) y se abre sola al cumplirse; en TypeScript, al toque. */
export const openCrate = (page: Page, id: number): Promise<void> => page.evaluate((crate) => {
  const test = (window as unknown as Amon).__amon.test as AmonTest & { useAction?: (id: number, action: number) => void }
  if (test.useAction) test.useAction(crate, 15)
  else test.open(crate)
}, id)
/** Mira a un punto desde los ojos. */
export const lookAt = (page: Page, x: number, y: number, z: number): Promise<void> => page.evaluate(([tx, ty, tz]) => {
  const { __amon: amon } = window as unknown as Amon
  const p = amon.player()!
  const dx = tx! - p.x
  const dz = tz! - p.z
  amon.test.look(Math.atan2(-dx, -dz), Math.atan2(ty! - (p.y + 1.65), Math.hypot(dx, dz)))
}, [x, y, z])

/** Camina en línea recta hasta quedar a `near` metros; si algo lo frena, salta de costado. Devuelve a cuánto quedó. */
export const walkTo = (page: Page, x: number, z: number, near: number, ms: number): Promise<number> => page.evaluate(async ([tx, tz, close, limit]) => {
  const { __amon: amon } = window as unknown as Amon
  const until = performance.now() + limit!
  let side = 4
  for (;;) {
    const { x: px, z: pz } = amon.player()!
    const dx = tx! - px
    const dz = tz! - pz
    const distance = Math.hypot(dx, dz)
    if (distance <= close! || performance.now() > until) return distance
    amon.test.look(Math.atan2(-dx, -dz), 0)
    await amon.test.press(distance > close! + 3 ? 1 | 32 : 1, distance > close! + 3 ? 200 : 60)
    const after = amon.player()!
    if (Math.hypot(after.x - px, after.z - pz) < 0.05) {
      await amon.test.press(1 | 16 | side, 500)
      side = side === 4 ? 8 : 4
    }
  }
}, [x, z, near, ms])

/** Cierra todo pase lo que pase y termina el proceso con el resultado. */
export async function scenario(name: string, servers: readonly TestServer[], body: () => Promise<void>): Promise<never> {
  const started = Date.now()
  const quit = async (): Promise<never> => {
    await closeAll()
    for (const server of servers) await server.dispose()
    if (browserErrors.length > 0) console.log('Avisos del navegador:', browserErrors.slice(0, 12))
    console.log(`${name}: ${failed === 0 ? 'TODO BIEN' : `${failed} FALLAS`} en ${Math.round((Date.now() - started) / 1000)} s`)
    process.exit(failed === 0 ? 0 : 1)
  }
  process.on('SIGINT', () => void quit())
  process.on('SIGTERM', () => void quit())
  try {
    await body()
  } catch (error) {
    failed++
    console.error(error)
  }
  return quit()
}
