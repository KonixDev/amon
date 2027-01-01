/**
 * Reemplazos de C-1739: baja los originales elegidos y los convierte con `packExterno` al slot del juego.
 *
 * Los slots conservan el nombre, la caja de choque y los topes de triángulos existentes, así que el mundo generado y
 * sus hashes no cambian. Las variantes y las armas nuevas van en una fase aparte (`docs/REEMPLAZOS.md`).
 */
import { join } from 'node:path'
import { ELEGIDOS, OBJAVERSE_GLBS, type Elegido } from './elegidos.ts'
import { type Box, packExterno } from './externo.ts'
import { CACHE_DIR, ASSETS_DIR } from './paths.ts'
import { download, modelGltf } from './polyhaven.ts'
import { ACANTILADOS, ACANTILADOS_BASE, ACANTILADOS_VARIANTES, ARBOLES, ARBOLES_BASE, VARIANTES } from './variantes.ts'
import { writeCliffBoxes } from './cliffs.ts'
import { WILD } from './wild.ts'

export interface Slot {
  /** Archivo final dentro de assets/. */
  target: string
  /** Caja final del modelo: la del choque actual, con lo enterrado incluido. */
  box: Box
  limits: readonly number[]
  /** De qué eje del origen sale cada eje del juego. */
  map?: readonly [string, string, string]
  textureSize?: number
  quality?: number
  bulge?: number
  core?: number
}

const wildLimits = (name: keyof typeof WILD): readonly number[] => WILD[name]!.limits
const ROCK_LIMITS = [16000, 3500, 700] as const
const ARM_LIMITS = [25000, 5000, 1000] as const
/** Corre la caja sin cambiarle el tamaño: alinea el mango con la palma de `holds.ts`. */
const moved = (box: Box, dx: number, dy: number, dz: number): Box => ({
  min: [box.min[0] + dx, box.min[1] + dy, box.min[2] + dz],
  max: [box.max[0] + dx, box.max[1] + dy, box.max[2] + dz],
})

export const REEMPLAZOS: Readonly<Record<string, Slot>> = {
  // Lo suelto del campo: mismas medidas que `tools/assets/test/assets.test.ts` y `blender/wild.py`.
  car: { target: 'models/wild/car.glb', box: { min: [-0.917, -0.112, -2.144], max: [0.936, 1.463, 2.137] }, limits: wildLimits('car'), textureSize: 512, quality: 76 },
  van: { target: 'models/wild/van.glb', box: { min: [-1.105, -0.077, -2.602], max: [1.045, 2.123, 2.593] }, limits: wildLimits('van'), map: ['z', 'y', 'x'], textureSize: 512, quality: 76 },
  boat: { target: 'models/wild/boat.glb', box: { min: [-0.739, -0.206, -1.933], max: [0.741, 0.79, 1.856] }, limits: wildLimits('boat'), textureSize: 512, quality: 76 },
  barrel: { target: 'models/wild/barrel.glb', box: { min: [-0.32, -0.06, -0.32], max: [0.316, 0.9, 0.32] }, limits: wildLimits('barrel'), textureSize: 512, quality: 76 },
  junk: { target: 'models/wild/junk.glb', box: { min: [-0.95, -0.35, -0.95], max: [0.948, 0.9, 0.95] }, limits: wildLimits('junk'), textureSize: 512, quality: 76 },
  pole: { target: 'models/wild/pole.glb', box: { min: [-1.01, -0.8, -1.06], max: [1.093, 8.502, 0.58] }, limits: wildLimits('pole'), map: ['y', 'z', 'x'], textureSize: 512, quality: 76 },
  boulder: { target: 'models/wild/boulder.glb', box: { min: [-2.993, -0.626, -2.991], max: [2.996, 4.198, 3.003] }, limits: wildLimits('boulder'), textureSize: 1024, quality: 74, bulge: 0.85, core: 0.82 },
  crag: { target: 'models/wild/crag.glb', box: { min: [-2.607, -0.712, -2.604], max: [2.608, 7.984, 2.585] }, limits: wildLimits('crag'), textureSize: 1024, quality: 74, bulge: 0.72 },
  slab: { target: 'models/wild/slab.glb', box: { min: [-3.405, -0.511, -3.402], max: [3.403, 1.002, 3.405] }, limits: wildLimits('slab'), textureSize: 1024, quality: 74, bulge: 0.72 },
  // Piedras: mismas cajas que `rocks.py`.
  rock_small: { target: 'models/rocks/rock_small.glb', box: { min: [-0.56, -0.14, -0.506], max: [0.564, 0.42, 0.506] }, limits: ROCK_LIMITS, textureSize: 1024, quality: 74 },
  rock_medium: { target: 'models/rocks/rock_medium.glb', box: { min: [-1.14, -0.201, -0.96], max: [1.141, 1.1, 0.958] }, limits: ROCK_LIMITS, textureSize: 1024, quality: 74 },
  rock_large: { target: 'models/rocks/rock_large.glb', box: { min: [-1.89, -0.35, -1.647], max: [1.873, 2.62, 1.66] }, limits: ROCK_LIMITS, textureSize: 1024, quality: 74 },
  // Herramientas: mango en Y, filo o punta hacia -Z, origen en la empuñadura.
  hammer: { target: 'models/weapons/hammer.glb', box: moved({ min: [-0.017, -0.058, -0.053], max: [0.012, 0.302, 0.066] }, 0.006, 0, -0.009), limits: ARM_LIMITS, map: ['z', 'x', 'y'], textureSize: 512, quality: 78 },
  metal_hatchet: { target: 'models/weapons/metal_hatchet.glb', box: moved({ min: [-0.023, -0.116, -0.113], max: [0.024, 0.465, 0.033] }, 0.005, 0, 0.04), limits: ARM_LIMITS, map: ['z', 'x', 'y'], textureSize: 512, quality: 78 },
  stone_pickaxe: { target: 'models/weapons/stone_pickaxe.glb', box: { min: [-0.032, -0.132, -0.221], max: [0.032, 0.431, 0.117] }, limits: ARM_LIMITS, map: ['z', 'y', 'x'], textureSize: 512, quality: 78 },
  torch: { target: 'models/weapons/torch.glb', box: { min: [-0.05, -0.161, -0.057], max: [0.049, 0.461, 0.045] }, limits: ARM_LIMITS, map: ['z', 'x', 'y'], textureSize: 512, quality: 78 },
  spear: { target: 'models/weapons/spear.glb', box: { min: [-0.021, -0.04, -1.23], max: [0.021, 0.037, 0.721] }, limits: ARM_LIMITS, map: ['x', 'y', 'z'], textureSize: 512, quality: 78 },
  // Explosivos colocables: reemplazan el modelo manteniendo caja, origen y choque.
  homemade_bomb: { target: 'models/props/homemade_bomb.glb', box: { min: [-0.144, 0, -0.1], max: [0.144, 0.218, 0.089] }, limits: [3000, 1000, 300], textureSize: 512, quality: 78 },
  explosive_charge: { target: 'models/props/explosive_charge.glb', box: { min: [-0.171, 0, -0.072], max: [0.171, 0.257, 0.072] }, limits: [3000, 1000, 300], textureSize: 512, quality: 78 },
  machete: { target: 'models/weapons/machete.glb', box: { min: [-0.022, -0.084, -0.052], max: [0.022, 0.671, 0.009] }, limits: ARM_LIMITS, map: ['x', 'z', 'y'], textureSize: 512, quality: 78 },
}

/** La ficha del slot se llama igual que el `reemplazo` del catálogo. */
export function slotOf(entry: Elegido): Slot | undefined {
  return entry.reemplazo ? REEMPLAZOS[entry.reemplazo] : undefined
}

async function sourceOf(entry: Elegido): Promise<string> {
  if (entry.fuente.tipo === 'polyhaven') return modelGltf(entry.fuente.id, '1k')
  if (entry.fuente.tipo === 'objaverse') {
    return download(`${OBJAVERSE_GLBS}${entry.fuente.ruta}`, join(CACHE_DIR, 'objaverse', `${entry.fuente.uid}.glb`))
  }
  throw new Error(`Bloqueado: ${entry.id}`)
}

export async function buildReemplazos(): Promise<void> {
  const only = process.env.AMON_REEMPLAZOS?.split(',')
  const entries = ELEGIDOS.filter((entry) => entry.reemplazo && (!only || only.includes(entry.reemplazo)))
  // De a tres: simplificar mallas grandes y comprimir texturas no ahoga la máquina.
  const queue = [...entries]
  const work = async (): Promise<void> => {
    for (let entry = queue.shift(); entry; entry = queue.shift()) {
      const slot = slotOf(entry)
      if (!slot || !entry.reemplazo) continue
      const source = await sourceOf(entry)
      await packExterno(source, join(ASSETS_DIR, slot.target), {
        box: slot.box,
        limits: slot.limits,
        textureSize: slot.textureSize ?? 512,
        quality: slot.quality ?? 78,
        ...(slot.map ? { map: slot.map } : {}),
        ...(slot.bulge !== undefined ? { bulge: slot.bulge } : {}),
        ...(slot.core !== undefined ? { core: slot.core } : {}),
      })
      console.log(`reemplazo ${entry.reemplazo}: ${entry.titulo} (${entry.autor}) → ${slot.target}`)
    }
  }
  await Promise.all([work(), work(), work()])
}

/** Variantes visuales: mismo slot base (misma caja, ejes y topes) en otro archivo. */
export async function buildVariantes(): Promise<void> {
  const only = process.env.AMON_VARIANTES?.split(',')
  const jobs = [
    ...VARIANTES.map((variant) => ({ variant, slot: REEMPLAZOS[variant.slot], kind: 'variante' })),
    ...ARBOLES.map((variant) => ({ variant, slot: ARBOLES_BASE[variant.slot], kind: 'árbol' })),
  ].filter(({ variant }) => !only || only.some((key) => key === variant.slot || key === variant.target))
  const queue = [...jobs]
  const work = async (): Promise<void> => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const { variant, slot, kind } = job
      const entry = ELEGIDOS.find((one) => one.id === variant.id)
      if (!entry || !slot) throw new Error(`Variante desconocida: ${variant.id} (${variant.slot})`)
      const source = await sourceOf(entry)
      const tuning: Partial<Slot> = slot
      const map = variant.map ?? tuning.map
      const bulge = variant.bulge ?? tuning.bulge
      const core = variant.core ?? tuning.core
      await packExterno(source, join(ASSETS_DIR, variant.target), {
        box: slot.box,
        limits: slot.limits,
        textureSize: variant.textureSize ?? tuning.textureSize ?? 512,
        quality: variant.quality ?? tuning.quality ?? 78,
        ...(map ? { map } : {}),
        ...(bulge !== undefined ? { bulge } : {}),
        ...(core !== undefined ? { core } : {}),
        ...(variant.cutout ? { cutout: true } : {}),
        ...(variant.sway ? { sway: true } : {}),
        ...(variant.renameMaterials ? { renameMaterials: true } : {}),
      })
      console.log(`${kind} ${variant.slot}: ${entry.titulo} (${entry.autor}) → ${variant.target}`)
    }
  }
  await Promise.all([work(), work(), work()])
}

/** Acantilados: reemplaza los 8 modelos base, regenera las cajas de choque y suma las 2 variantes. */
export async function buildAcantilados(): Promise<void> {
  const only = process.env.AMON_ACANTILADOS?.split(',')
  const pack = async (variant: (typeof ACANTILADOS)[number], kind: string): Promise<void> => {
    const entry = ELEGIDOS.find((one) => one.id === variant.id)
    const slot = ACANTILADOS_BASE[variant.slot]
    if (!entry || !slot) throw new Error(`Acantilado desconocido: ${variant.id} (${variant.slot})`)
    const source = await sourceOf(entry)
    await packExterno(source, join(ASSETS_DIR, variant.target), {
      box: slot.box,
      limits: slot.limits,
      textureSize: variant.textureSize ?? 512,
      quality: variant.quality ?? 70,
      ...(variant.map ? { map: variant.map } : {}),
      ...(variant.bulge !== undefined ? { bulge: variant.bulge } : {}),
      ...(variant.thickness !== undefined ? { thickness: variant.thickness } : {}),
    })
    console.log(`${kind} ${variant.slot}: ${entry.titulo} (${entry.autor}) → ${variant.target}`)
  }
  const primaries = ACANTILADOS.filter((v) => !only || only.includes(v.slot) || only.includes(v.target))
  for (const variant of primaries) await pack(variant, 'acantilado')
  await writeCliffBoxes(join(ASSETS_DIR, 'models/wild'))
  const extras = ACANTILADOS_VARIANTES.filter((v) => !only || only.includes(v.slot) || only.includes(v.target))
  for (const variant of extras) await pack(variant, 'acantilado variante')
}
