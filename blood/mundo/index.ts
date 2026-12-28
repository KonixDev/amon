/**
 * El mundo del juego para las herramientas de TypeScript: las mismas funciones que `shared/src/worldgen/index.ts`, pero
 * contestadas por el código de Blood (`blood/worldgen`) compilado a `.wasm`, y además los biomas y los sitios reservados.
 *
 * Compila al importarlo si las fuentes cambiaron (unos segundos); si no, usa el `.wasm` guardado en la carpeta temporal.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { WORLD_SIZES } from '../../shared/src/config.ts'
import { PROP_KINDS as FIRST_PROPS, SITE_KINDS as FIRST_SITES } from '../../shared/src/worldgen/types.ts'
import type {
  BucketIndex, PropArrays, SectorData, Site as SharedSite, Spawn, TileData, World as SharedWorld, WorldGlobals as SharedGlobals, WorldParams,
} from '../../shared/src/worldgen/types.ts'

export { MATERIALS } from '../../shared/src/worldgen/types.ts'
export type { BucketIndex, PropArrays, SectorData, Spawn, Terrain, TileData, WorldParams } from '../../shared/src/worldgen/types.ts'

/** Los once de siempre y, desde la versión 3 del mundo, peñascos y lo que dejó la gente. */
export const PROP_KINDS = [...FIRST_PROPS, 'Boulder', 'Crag', 'Slab', 'Barrel', 'Junk', 'Car', 'Van', 'Pole', 'Boat', 'CliffBlocks', 'CliffBeds', 'CliffSlate', 'CliffAlcove', 'CliffPillar', 'FallenBlock', 'Rubble', 'SeaArch'] as const
export type PropKindName = (typeof PROP_KINDS)[number]
export const PropKind = Object.fromEntries(PROP_KINDS.map((name, i) => [name, i])) as Record<PropKindName, number>

/** Por número: los seis monumentos, los que van sin edificio (cuevas y puesto) y los parajes. */
export const SITE_KINDS = [
  ...FIRST_SITES, 'SmallCave', 'LargeCave', 'TradingPost',
  'Shipwreck', 'FishingCove', 'PlaneCrash', 'Watchtower', 'Homestead', 'Chapel', 'Checkpoint', 'RadioMast', 'Sawmill',
] as const
export type SiteKind = (typeof SITE_KINDS)[number]
export interface Site extends Omit<SharedSite, 'kind'> { kind: SiteKind }
export type ReservedSite = Site

/** El orden de los pesos. */
export const BIOMES = ['templado', 'arido', 'tundra', 'nieve'] as const
export type Biome = (typeof BIOMES)[number]
export type BiomeWeights = [temperate: number, arid: number, tundra: number, snow: number]

export interface WorldGlobals extends SharedGlobals {
  /** n × n × 4: los pesos de cada bioma en la grilla gruesa. Suman 255. */
  biome: Uint8Array
  /** n × n × 4: cuánto hay de lomas, escalones, cañadas y médanos. */
  lay: Uint8Array
}
export interface World extends SharedWorld { globals: WorldGlobals }

// ───────────────────────────── el .wasm ─────────────────────────────

const BLOOD = join(import.meta.dir, '..')

/** Lo que entra en la copia que se compila; `golden` va porque lo nombra el `package.blood` de `worldgen`. */
function readSources(): [path: string, content: Uint8Array<ArrayBuffer>][] {
  const glob = new Bun.Glob('{config,worldgen,mundo}/*.blood')
  const paths = Array.from(glob.scanSync(BLOOD), (path) => path.replaceAll('\\', '/')).filter((path) => !path.endsWith('_tests.blood')).sort()
  return [...paths, 'golden/golden.blood', 'golden/package.blood', 'scripts/blood.sh', 'scripts/wasm-ld.sh'].map((path) => [path, new Uint8Array(readFileSync(join(BLOOD, path)))])
}

function compiled(): Uint8Array<ArrayBuffer> {
  const sources = readSources()
  const key = new Bun.CryptoHasher('sha256')
  for (const [path, content] of sources) key.update(`${path} ${content.length}\n`).update(content)
  const cache = join(tmpdir(), 'amon-mundo')
  const saved = join(cache, `${key.digest('hex').slice(0, 32)}.wasm`)
  if (existsSync(saved)) return new Uint8Array(readFileSync(saved))

  // Cada proceso compila en su carpeta y recién terminado lo pone en su lugar, de una: dos a la vez no se pisan.
  mkdirSync(cache, { recursive: true })
  const copy = mkdtempSync(join(cache, 'copia-'))
  try {
    for (const [path, content] of sources) {
      mkdirSync(dirname(join(copy, path)), { recursive: true })
      writeFileSync(join(copy, path), content, { mode: path.endsWith('.sh') ? 0o755 : 0o644 })
    }
    writeFileSync(join(copy, 'workspace.blood'), 'Workspace { members: ["config", "worldgen", "golden", "mundo"] }\n')
    const env = { ...process.env }
    delete env['AISLADO']
    delete env['BLOOD_DB']
    const out = join(copy, 'mundo.wasm')
    const { exitCode, stdout, stderr } = Bun.spawnSync(
      [join(copy, 'scripts/blood.sh'), 'build', 'amon.mundo.main', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '-o', out],
      { cwd: copy, env },
    )
    if (exitCode !== 0) throw new Error(`No compiló el mundo de Blood\n${stdout.toString()}${stderr.toString()}`)
    renameSync(out, saved)
    return new Uint8Array(readFileSync(saved))
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
}

interface Exports {
  memory: WebAssembly.Memory
  __wasm_call_ctors?(): void
  blood_alloc(bytes: number, align: number): number
  blood_free(pointer: number, bytes: number): void
  amon_mundo_worldgen_version(): number
  amon_mundo_protocol_version(): number
  amon_mundo_prop_kinds(): number
  amon_mundo_new(seed: number, size: number): bigint
  amon_mundo_globals(world: bigint): void
  amon_mundo_height(world: bigint, x: number, z: number): number
  amon_mundo_water(world: bigint, x: number, z: number): number
  amon_mundo_forest(world: bigint, x: number, z: number, h: number): number
  amon_mundo_biome(world: bigint, x: number, z: number): void
  amon_mundo_sites(world: bigint, reserved: number): void
  amon_mundo_spawn(world: bigint, n: number): void
  amon_mundo_sector(world: bigint, sx: number, sz: number): void
  amon_mundo_tile(world: bigint, x0: number, z0: number, step: number): void
  amon_mundo_ground(heights: number, count: number, lx: number, lz: number): number
  /** Los dos números del sector y después puntero y cantidad de cada arreglo. */
  amon_mundo_hash(sx: number, sz: number, ...arrays: number[]): number
}

let answer = new Uint8Array(0)
const { instance } = await WebAssembly.instantiate(compiled(), {
  env: { mundo_bytes: (pointer: number, size: number): void => { answer = new Uint8Array(blood.memory.buffer).slice(pointer >>> 0, (pointer >>> 0) + (size >>> 0)) } },
})
const blood = instance.exports as unknown as Exports
blood.__wasm_call_ctors?.()

/** Las de `blood/config`: lo que tiene que decir un cliente de prueba al saludar. */
export const WORLDGEN_VERSION = blood.amon_mundo_worldgen_version()
export const PROTOCOL_VERSION = blood.amon_mundo_protocol_version()
if (blood.amon_mundo_prop_kinds() !== PROP_KINDS.length) throw new Error('blood/worldgen tiene otros PROP_KINDS que blood/mundo/index.ts: hay que decirlos ahí')

/** Lee lo último que contestó el módulo. Los arreglos vienen con su cantidad adelante. */
class Reader {
  private readonly view = new DataView(answer.buffer)
  private readonly bytes = answer
  private at = 0
  private take(size: number): number {
    const from = this.at
    this.at += size
    if (this.at > this.bytes.length) throw new RangeError('la respuesta de Blood está cortada')
    return from
  }
  u32(): number { return this.view.getUint32(this.take(4), true) }
  f64(): number { return this.view.getFloat64(this.take(8), true) }
  u8s(): Uint8Array<ArrayBuffer> {
    const count = this.u32()
    const from = this.take(count)
    return this.bytes.slice(from, from + count)
  }
  private words(): ArrayBuffer {
    const count = this.u32()
    const from = this.take(count * 4)
    return this.bytes.slice(from, from + count * 4).buffer
  }
  f32s(): Float32Array<ArrayBuffer> { return new Float32Array(this.words()) }
  u32s(): Uint32Array<ArrayBuffer> { return new Uint32Array(this.words()) }
  index(): BucketIndex { return { start: this.u32s(), items: this.u32s() } }
  get done(): boolean { return this.at === this.bytes.length }
  end(): void { if (!this.done) throw new RangeError('sobran bytes en la respuesta de Blood') }
}

/** Presta los arreglos al módulo mientras corre `use`, que recibe puntero y cantidad de cada uno. */
function lend<T>(arrays: readonly (Uint8Array | Float32Array)[], use: (...where: number[]) => T): T {
  const lent = arrays.map((data) => ({ data, pointer: data.byteLength === 0 ? 0 : blood.blood_alloc(data.byteLength, 16) >>> 0 }))
  if (lent.some(({ data, pointer }) => pointer === 0 && data.byteLength > 0)) throw new Error('sin memoria')
  // Recién acá: pedir memoria puede moverla.
  const memory = new Uint8Array(blood.memory.buffer)
  for (const { data, pointer } of lent) memory.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), pointer)
  const result = use(...lent.flatMap(({ data, pointer }) => [pointer, data.length]))
  for (const { data, pointer } of lent) if (pointer !== 0) blood.blood_free(pointer, data.byteLength)
  return result
}

// ───────────────────────────── las preguntas ─────────────────────────────

/** El número de cada mundo en el módulo. No se sueltan: una herramienta hace pocos. */
const handles = new WeakMap<SharedWorld, bigint>()
function handleOf(world: SharedWorld): bigint {
  const handle = handles.get(world)
  if (handle === undefined) throw new Error('ese mundo no lo hizo blood/mundo')
  return handle
}

export function createWorld({ seed, size }: WorldParams): World {
  if (seed >>> 0 !== seed) throw new RangeError('seed tiene que ser uint32')
  if (!WORLD_SIZES.includes(size)) throw new RangeError('tamaño de mundo desconocido')
  const handle = blood.amon_mundo_new(seed, size)
  blood.amon_mundo_globals(handle)
  // El orden de `globals_to_bytes`; las propiedades se evalúan de arriba abajo.
  const r = new Reader()
  const globals: WorldGlobals = {
    n: r.u32(), height: r.f32s(), coast: r.f32s(), cliff: r.f32s(), rough: r.f32s(), perm: r.u8s(), moisture: r.f32s(), biome: r.u8s(), lay: r.u8s(),
    rivers: r.f32s(), riverIndex: r.index(), roads: r.f32s(), roadIndex: r.index(), sites: r.f32s(), siteIndex: r.index(), spawns: r.f32s(),
  }
  r.end()
  const world: World = { params: { seed, size }, globals }
  handles.set(world, handle)
  return world
}

/** Altura del terreno en metros. Negativa bajo el mar. */
export const heightAt = (world: SharedWorld, x: number, z: number): number => blood.amon_mundo_height(handleOf(world), x, z)

/** Superficie del agua en ese punto: 0 en el mar, el nivel del río en su cauce, `null` en seco. */
export function waterLevelAt(world: SharedWorld, x: number, z: number): number | null {
  const level = blood.amon_mundo_water(handleOf(world), x, z)
  return Number.isNaN(level) ? null : level
}

/** Bosque 0–1 en un punto; `h` es su altura. */
export const forestAt = (world: SharedWorld, x: number, z: number, h: number): number => blood.amon_mundo_forest(handleOf(world), x, z, h)

/** Cuánto hay de cada bioma en un punto, en el orden de `BIOMES`. Suman 1. */
export function biomeAt(world: SharedWorld, x: number, z: number): BiomeWeights {
  blood.amon_mundo_biome(handleOf(world), x, z)
  const r = new Reader()
  return [r.f64(), r.f64(), r.f64(), r.f64()]
}

function readSites(world: SharedWorld, reserved: boolean): Site[] {
  blood.amon_mundo_sites(handleOf(world), Number(reserved))
  const r = new Reader()
  const out: Site[] = []
  while (!r.done) {
    const number = r.f64()
    const kind = SITE_KINDS[number]
    if (kind === undefined) throw new Error(`tipo de sitio inesperado: ${number}`)
    out.push({ kind, x: r.f64(), y: r.f64(), z: r.f64(), radius: r.f64() })
  }
  return out
}
/** Los que tienen edificio: primero los monumentos y al final los parajes. */
export const sitesOf = (world: SharedWorld): Site[] => readSites(world, false)
/** Los lugares guardados para lo que viene: cuevas y puestos. */
export const reservedSitesOf = (world: SharedWorld): ReservedSite[] => readSites(world, true)

/** Lugar de aparición número `n`. */
export function findSpawn(world: SharedWorld, n: number): Spawn {
  blood.amon_mundo_spawn(handleOf(world), n)
  const r = new Reader()
  return { x: r.f64(), y: r.f64(), z: r.f64(), yaw: r.f64() }
}

export function generateSector(world: SharedWorld, sx: number, sz: number): SectorData {
  blood.amon_mundo_sector(handleOf(world), sx, sz)
  const r = new Reader()
  const heights = r.f32s()
  const materials = r.u8s()
  const kind = r.u8s()
  const props: PropArrays = { kind, x: r.f32s(), y: r.f32s(), z: r.f32s(), yaw: r.f32s(), scale: r.f32s(), count: kind.length }
  r.end()
  return { sx, sz, heights, materials, props }
}

/** Relieve con menos detalle: 65 × 65 vértices cada `step` metros desde (x0, z0). */
export function generateTile(world: SharedWorld, x0: number, z0: number, step: number): TileData {
  blood.amon_mundo_tile(handleOf(world), x0, z0, step)
  const r = new Reader()
  const tile = { heights: r.f32s(), materials: r.u8s() }
  r.end()
  return tile
}

/** Altura sobre los triángulos de un sector ya generado. */
export const groundFromHeights = (heights: Float32Array, lx: number, lz: number): number =>
  lend([heights], (pointer, count) => blood.amon_mundo_ground(pointer!, count!, lx, lz))

/** FNV-1a de 32 bits sobre todos los bytes del sector. */
export const hashSector = ({ sx, sz, heights, materials, props: p }: SectorData): number =>
  lend([heights, materials, p.kind, p.x, p.y, p.z, p.yaw, p.scale], (...where) => blood.amon_mundo_hash(sx, sz, ...where) >>> 0)
