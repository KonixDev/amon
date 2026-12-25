/** «Crear partida»: el `amon-server` incluido como proceso hijo. No sabe nada de Electron. */
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { GAME_NAME } from '@amon/shared/config'
import type { HostError, HostGame, HostResult, HostStatus } from '../../client/src/net/desktop.ts'
import { EXIT_PORT_BUSY, defaultConfig, mergeConfig } from '../../server/src/config.ts'
import type { ServerConfig } from '../../server/src/config.ts'
import { lanAddresses } from '../../server/src/network.ts'

const OPEN_LIMIT_MS = 30_000
const SAVE_LIMIT_MS = 15_000
const POLL_MS = 100

export interface HostPaths {
  /** El servidor compilado. */
  server: string
  /** El cliente construido: también lo sirve a los navegadores de la red. */
  client: string
  /** Carpeta de la partida. */
  data: string
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })
const failure = (error: HostError, detail = ''): HostResult => ({ ok: false, error, detail })

/** Se prueba también en la vuelta local: un programa que escucha solo ahí no choca con `0.0.0.0`, pero nos taparía. */
export async function isPortFree(port: number): Promise<boolean> {
  for (const host of ['0.0.0.0', '127.0.0.1']) {
    const free = await new Promise<boolean>((resolve) => {
      const probe = createServer()
      probe.once('error', () => { resolve(false) })
      probe.listen({ port, host, exclusive: true }, () => { probe.close(() => { resolve(true) }) })
    })
    if (!free) return false
  }
  return true
}

/** `server.json` de la partida guardada, o `null` si todavía no hay o no se entiende (ahí el error lo da el servidor). */
function readSaved(data: string): ServerConfig | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(data, 'server.json'), 'utf8').replace(/^\uFEFF/, ''))
    if (typeof parsed !== 'object' || parsed === null || !('seed' in parsed)) return null
    return mergeConfig(defaultConfig(0), { ...parsed }, (key) => key)
  } catch {
    return null
  }
}

export function hostStatus(data: string): HostStatus {
  const saved = readSaved(data)
  const { name, port, password, size } = saved ?? defaultConfig(0)
  return { game: { name, port, password, size }, saved: saved !== null, addresses: lanAddresses(networkInterfaces()) }
}

/** Deja `server.json` con lo pedido. Semilla y tamaño de un mundo empezado no se tocan, ni lo que haya cambiado la persona a mano. */
export function writeGame(data: string, game: HostGame): void {
  const file = join(data, 'server.json')
  const saved = readSaved(data)
  if (saved === null && existsSync(file)) return
  const base = saved ?? { ...defaultConfig(crypto.getRandomValues(new Uint32Array(1))[0]!), size: game.size }
  const { name, port, password } = game
  mkdirSync(data, { recursive: true })
  writeFileSync(`${file}.tmp`, `${JSON.stringify({ ...base, name, port, password }, null, 2)}\n`)
  renameSync(`${file}.tmp`, file)
}

/** La última línea del registro: si el servidor no abrió, es el motivo. */
function lastLine(file: string): string {
  try {
    return readFileSync(file, 'utf8').trim().split('\n').at(-1)?.slice(0, 300) ?? ''
  } catch {
    return ''
  }
}

async function answers(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/info`, { signal: AbortSignal.timeout(1000) })
    const info: unknown = await response.json()
    return typeof info === 'object' && info !== null && 'game' in info && info.game === GAME_NAME
  } catch {
    return false
  }
}

export class GameHost {
  private child: ChildProcess | null = null
  private exited: Promise<void> = Promise.resolve()
  private closed = false
  /** Un pedido a la vez: dos clics no levantan dos servidores sobre la misma partida. */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly paths: HostPaths) {}

  get running(): boolean { return this.child !== null }

  start(game: HostGame): Promise<HostResult> {
    const next = this.queue.then(() => this.open(game))
    this.queue = next.catch(() => undefined)
    return next
  }

  private async open(game: HostGame): Promise<HostResult> {
    await this.stop()
    if (!(await isPortFree(game.port))) return failure('port')
    if (this.closed) return failure('failed')
    const log = join(this.paths.data, 'server.log')
    try {
      writeGame(this.paths.data, game)
      this.launch(log)
    } catch (error) {
      return failure('failed', error instanceof Error ? error.message : String(error))
    }
    const { child } = this
    const limit = Date.now() + OPEN_LIMIT_MS
    while (this.child === child && child !== null) {
      if (await answers(game.port)) return this.child === child ? { ok: true } : failure('failed', lastLine(log))
      if (Date.now() > limit) {
        await this.stop()
        return failure('timeout')
      }
      await sleep(POLL_MS)
    }
    return child?.exitCode === EXIT_PORT_BUSY ? failure('port') : failure('failed', lastLine(log))
  }

  private launch(log: string): void {
    // Sin las `AMON_*` de afuera: la partida es la de `server.json`.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('AMON_')))
    // El registro va directo a un archivo: si este programa muere, el servidor guarda igual sin una tubería rota.
    const out = openSync(log, 'w')
    const child = spawn(this.paths.server, ['--data', this.paths.data], {
      env: { ...env, AMON_CHILD: '1', AMON_CLIENT: this.paths.client }, stdio: ['pipe', out, out], windowsHide: true,
    })
    closeSync(out)
    this.child = child
    // Escribirle a un servidor que justo murió no es un error nuestro.
    child.stdin?.on('error', () => undefined)
    this.exited = new Promise((resolve) => {
      const done = (): void => {
        if (this.child === child) this.child = null
        resolve()
      }
      child.once('exit', done)
      child.once('error', done)
    })
  }

  /** Pide guardar y cerrar. En Windows una señal mata sin guardar: por eso va por la entrada del proceso. */
  async stop(): Promise<void> {
    const { child, exited } = this
    if (child === null) return
    child.stdin?.end('stop\n')
    const timer = setTimeout(() => { child.kill('SIGKILL') }, SAVE_LIMIT_MS)
    await exited
    clearTimeout(timer)
  }

  /** Para salir del programa: después de esto no se levanta nada más. */
  close(): Promise<void> {
    this.closed = true
    return this.stop()
  }
}
