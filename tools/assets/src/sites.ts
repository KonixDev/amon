import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { rawDir, runBlender } from './blender.ts'
import { type PackOptions, packModel } from './glb.ts'
import { ASSETS_DIR, REPO_DIR, ensureDir } from './paths.ts'
import { modelGltf, textureMap } from './polyhaven.ts'

/**
 * Los edificios de los sitios: cada `blender/sites/<sitio>.py` deja el modelo crudo y `blood/sites/<sitio>.blood`; acá se
 * comprime. Sin texturas adentro: el juego las pone por el nombre del material (`site-textures.ts`).
 *
 *   bun tools/assets/src/sites.ts fuel_stop …       `--empaquetar` = sin volver a correr Blender
 */
export const SITE_MODELS = [
  'lighthouse', 'fuel_stop', 'rail_station', 'meat_plant', 'quarry', 'radar_base', 'trading_post',
  // Parajes.
  'shipwreck', 'fishing_cove', 'plane_crash', 'watchtower', 'homestead', 'chapel', 'checkpoint', 'radio_mast', 'sawmill',
] as const

/** Sitios con materiales propios, además de los compartidos: qué lado llevan sus texturas, cuáles tienen transparencia y a cuánto se redondean. */
const OWN_TEXTURES: Readonly<Record<string, PackOptions>> = {
  radar_base: {
    textureSize: { radar_ground: 1024, radar_rock: 1024, radar_fence: 512, radar_tuft: 64 }, blended: ['radar_fence'],
    // El pasto son 2300 matas: sin redondear a medio milímetro, el archivo pasa el tope de 9 MB.
    steps: { position: 2048, uv: 2048, normal: 511 },
  },
}

/** Originales que lee el script de un sitio desde la carpeta temporal: se bajan antes de correr Blender. */
const SOURCES: Readonly<Record<string, () => Promise<unknown>>> = {
  // Las piedras de los montones y del piso, y el pasto seco del suelo.
  radar_base: () => Promise.all([modelGltf('rock_moss_set_01', '2k'), textureMap('sparse_grass', 'Diffuse', '2k'), textureMap('sparse_grass', 'nor_gl', '2k')]),
}

export async function buildSite(name: string, blender = true): Promise<void> {
  const raw = ensureDir(rawDir('sites'))
  if (blender) {
    await SOURCES[name]?.()
    await runBlender(`sites/${name}.py`, [raw, join(REPO_DIR, 'blood', 'sites')])
  }
  const target = join(ASSETS_DIR, 'models', 'sites', `${name}.glb`)
  await packModel(join(raw, `${name}.glb`), target, { keepNames: true, ...OWN_TEXTURES[name] })
  console.log(`sitio ${name}: ${(statSync(target).size / 1024).toFixed(0)} KB`)
}

if (import.meta.main) {
  const names = process.argv.slice(2).filter((name) => !name.startsWith('--'))
  for (const name of names.length > 0 ? names : SITE_MODELS) {
    if (!existsSync(join(import.meta.dir, '../blender/sites', `${name}.py`))) { console.log(`sitio ${name}: todavía sin script`); continue }
    await buildSite(name, !process.argv.includes('--empaquetar'))
  }
}
