/** Configuración: `server.json` en la carpeta de la partida; encima, variables `AMON_*`; encima, banderas. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DEFAULT_PORT, DEFAULT_WORLD_SIZE, GAME_NAME, WORLD_SIZES,
} from '@amon/shared/config'
import type { WorldSize } from '@amon/shared/config'
import { KIT_NAMES } from '@amon/shared/game'
import type { KitName } from '@amon/shared/game'
import { MAX_PASSWORD, MAX_SNAPSHOT_PLAYERS } from '@amon/shared/protocol'

export interface ServerConfig {
  name: string
  host: string
  port: number
  maxPlayers: number
  seed: number
  size: WorldSize
  /** Vacía = entra cualquiera. */
  password: string
  pvp: boolean
  /** Por cuánto se multiplica lo que se junta. */
  gatherRate: number
  /** Lo que dura un día entero, en minutos. */
  dayLength: number
  /** Equipo con el que se entra: `prueba` trae armas y materiales, para herramientas y tests. */
  kit: KitName
  /** Lo construido se mantiene con materiales o se desgasta. Se guarda; las reglas llegan con el armario. */
  upkeep: boolean
  /** Pobladores simulados. Se guarda, pero recién funciona en la etapa 3. */
  bots: number
  /** Identidades (se ven en la consola cuando alguien entra). */
  admins: string[]
}

type Values = Readonly<Record<string, unknown>>

/** Mensaje para la persona que levanta el servidor. */
export class ConfigError extends Error {
  constructor(message: string, readonly exitCode = 1) { super(message) }
}
/** Código de salida con el puerto ocupado: el programa de escritorio lo distingue de cualquier otra falla. */
export const EXIT_PORT_BUSY = 3

export function defaultConfig(seed: number): ServerConfig {
  return {
    name: `Servidor de ${GAME_NAME}`, host: '0.0.0.0', port: DEFAULT_PORT, maxPlayers: 50, seed,
    size: DEFAULT_WORLD_SIZE, password: '', pvp: true, gatherRate: 1, dayLength: 60, kit: 'normal', upkeep: true,
    bots: 0, admins: [],
  }
}

function number(value: unknown, label: string, min: number, max: number, whole: boolean): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof n !== 'number' || !(n >= min && n <= max) || (whole && !Number.isInteger(n))) {
    throw new ConfigError(`${label} tiene que ser un ${whole ? 'entero' : 'número'} entre ${min} y ${max}`)
  }
  return n
}

function flag(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new ConfigError(`${label} tiene que ser true o false`)
  return value
}

function text(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== 'string' || value.length < min || value.length > max) {
    throw new ConfigError(`${label} tiene que ser un texto de ${min} a ${max} letras`)
  }
  return value
}

/** Pisa `base` con lo que traiga `values`. `label` dice de dónde viene cada valor, para el error. */
export function mergeConfig(base: ServerConfig, values: Values, label: (key: string) => string): ServerConfig {
  const out = { ...base }
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue
    const where = label(key)
    switch (key) {
      case 'name': out.name = text(value, where, 1, 64); break
      case 'host': out.host = text(value, where, 1, 255); break
      case 'port': out.port = number(value, where, 0, 65535, true); break
      case 'maxPlayers': out.maxPlayers = number(value, where, 1, MAX_SNAPSHOT_PLAYERS, true); break
      case 'seed': out.seed = number(value, where, 0, 0xffffffff, true); break
      case 'size': {
        const size = WORLD_SIZES.find((s) => s === Number(value))
        if (size === undefined) throw new ConfigError(`${where} tiene que ser ${WORLD_SIZES.join(', ')}`)
        out.size = size
        break
      }
      case 'password': out.password = text(value, where, 0, MAX_PASSWORD); break
      case 'pvp': out.pvp = flag(value, where); break
      case 'upkeep': out.upkeep = flag(value, where); break
      case 'gatherRate': out.gatherRate = number(value, where, 0.1, 100, false); break
      case 'dayLength': out.dayLength = number(value, where, 1, 1440, false); break
      case 'kit': {
        const kit = KIT_NAMES.find((name) => name === value)
        if (kit === undefined) throw new ConfigError(`${where} tiene que ser ${KIT_NAMES.join(' o ')}`)
        out.kit = kit
        break
      }
      case 'bots': out.bots = number(value, where, 0, 100, true); break
      case 'admins':
        if (!Array.isArray(value) || !value.every((v) => typeof v === 'string' && /^[0-9a-f]{16,64}$/.test(v))) {
          throw new ConfigError(`${where} tiene que ser una lista de identidades (16 a 64 cifras hexadecimales)`)
        }
        out.admins = [...value as string[]]
        break
      default: console.warn(`No conozco ${where}: lo ignoro.`)
    }
  }
  return out
}

const ENV_KEYS = {
  name: 'AMON_NAME', port: 'AMON_PORT', maxPlayers: 'AMON_MAX_PLAYERS', seed: 'AMON_SEED', size: 'AMON_SIZE',
  kit: 'AMON_KIT',
} as const

/** Variables de entorno sobre `base`. Las vacías no cuentan. */
export function readConfig(env: Readonly<Record<string, string | undefined>>, base = defaultConfig(1)): ServerConfig {
  const values: Record<string, unknown> = {}
  for (const [key, name] of Object.entries(ENV_KEYS)) values[key] = env[name] || undefined
  return mergeConfig(base, values, (key) => ENV_KEYS[key as keyof typeof ENV_KEYS])
}

const FLAGS: Readonly<Record<string, string>> = {
  '--port': 'port', '--name': 'name', '--seed': 'seed', '--size': 'size', '--day-length': 'dayLength', '--data': 'data',
  '--kit': 'kit',
}

/** `--bandera valor` o `--bandera=valor`. */
export function parseFlags(args: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (let i = 0; i < args.length; i++) {
    const [flag, ...rest] = args[i].split('=')
    const key = FLAGS[flag]
    if (key === undefined) throw new ConfigError(`No conozco ${flag}. Hay: ${Object.keys(FLAGS).join(' ')}`)
    const value = rest.length > 0 ? rest.join('=') : args[++i]
    if (value === undefined) throw new ConfigError(`Falta el valor de ${flag}`)
    out[key] = value
  }
  return out
}

export interface LoadedConfig {
  config: ServerConfig
  dir: string
  file: string
}

/** Lee `server.json`; si no está, lo crea con lo que se pidió por bandera o variable y el resto por defecto. */
export function loadConfig(
  args: readonly string[], env: Readonly<Record<string, string | undefined>>, defaultDir: string,
): LoadedConfig {
  const { data, ...flags } = parseFlags(args)
  const dir = data ?? (env['AMON_DATA'] || defaultDir)
  const file = join(dir, 'server.json')
  const exists = existsSync(file)
  let base = defaultConfig(crypto.getRandomValues(new Uint32Array(1))[0])
  if (exists) {
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    } catch {
      throw new ConfigError(`${file} no es un JSON válido. Corregilo o borralo para que se cree de nuevo.`)
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new ConfigError(`${file} tiene que ser un objeto`)
    }
    if (!('seed' in parsed)) throw new ConfigError(`A ${file} le falta «seed»`)
    base = mergeConfig(base, parsed as Values, (key) => `«${key}» de server.json`)
  }
  const flagOf = (key: string): string => Object.keys(FLAGS).find((f) => FLAGS[f] === key) ?? key
  const config = mergeConfig(readConfig(env, base), flags, flagOf)
  if (!exists) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`)
  }
  return { config, dir, file }
}
