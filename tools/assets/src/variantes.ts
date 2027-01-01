/**
 * Variantes visuales (C-1739): originales elegidos por el cliente que se suman como otro dibujo del mismo objeto del mundo
 * (`VARIANTS` en `blood/nature/trees.blood`). Comparten choque, caja y topes con el modelo de siempre.
 */
import { join } from 'node:path'
import { ELEGIDOS, OBJAVERSE_GLBS, type Elegido } from './elegidos.ts'
import { type Box, packExterno } from './externo.ts'
import { ASSETS_DIR, CACHE_DIR } from './paths.ts'
import { download, modelGltf } from './polyhaven.ts'

export interface Variante {
  /** `id` del catálogo `elegidos.ts`. */
  id: string
  /** El objeto del que es otro dibujo: un `PropKind`, en minúscula. */
  base: string
  /** Archivo final dentro de `assets/`. */
  target: string
  /** La caja de su base, con lo enterrado incluido. */
  box: Box
  limits: readonly number[]
  textureSize: number
  quality: number
}

/** Las mismas que dibuja el juego: una prueba compara las dos listas. */
export const VARIANTES: readonly Variante[] = [
  { id: '112533f65f3d4848ae14d18ed59f0db2', base: 'rock_small', target: 'models/rocks/variants/rock_small_2.glb', box: { min: [-0.56, -0.14, -0.506], max: [0.564, 0.42, 0.506] }, limits: [16000, 3500, 700], textureSize: 1024, quality: 74 },
]

/** La ficha de una variante en el catálogo: autor, licencia y de dónde se baja. */
export function originalOf(variant: Variante): Elegido {
  const entry = ELEGIDOS.find((one) => one.id === variant.id)
  if (!entry) throw new Error(`Variante sin original: ${variant.target}`)
  return entry
}

async function sourceOf({ id, fuente }: Elegido): Promise<string> {
  if (fuente.tipo === 'polyhaven') return modelGltf(fuente.id, '1k')
  if (fuente.tipo === 'objaverse') return download(`${OBJAVERSE_GLBS}${fuente.ruta}`, join(CACHE_DIR, 'objaverse', `${fuente.uid}.glb`))
  throw new Error(`Bloqueado: ${id}`)
}

export async function buildVariantes(): Promise<void> {
  for (const variant of VARIANTES) {
    const { target, box, limits, textureSize, quality } = variant
    await packExterno(await sourceOf(originalOf(variant)), join(ASSETS_DIR, target), { box, limits, textureSize, quality })
  }
}
