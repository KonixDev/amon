/** Todos los textos visibles del cliente. */
import type { SiteKind } from '@amon/shared/worldgen'

export const TEXTOS = {
  seed: 'Semilla',
  size: 'Tamaño',
  draw: 'Dibujar',
  random: 'Otra al azar',
  drawing: 'Generando el mapa…',
  badSeed: 'La semilla tiene que ser un número entre 0 y 4294967295.',
  failed: 'No se pudo generar el mapa.',
  spawn: 'Aparición',
  km: (metres: number): string => `${Math.round(metres / 1024)} × ${Math.round(metres / 1024)} km`,
  ready: (ms: number, land: number): string => `Mundo generado en ${Math.round(ms)} ms. ${Math.round(land * 100)} % es tierra.`,
  fly: {
    loading: { world: 'Generando el mundo…', assets: 'Cargando recursos…', terrain: 'Armando el terreno…', shaders: 'Preparando la luz…', ready: 'Listo' },
    help: 'WASD para moverte · Shift rápido · Espacio y C para subir y bajar · clic para mirar · [ y ] cambian la hora',
    failed: 'No se pudo abrir el mundo. Puede que esta PC o este navegador no tenga WebGL 2.',
    hud: (s: {
      fps: number; frameMs: number; uploadMs: number; uploadMaxMs: number; calls: number; triangles: number
      sectorsReady: number; sectorsPending: number
    }, at: { x: number; y: number; z: number }, day: number): string =>
      `${s.fps.toFixed(0)} fps · ${s.frameMs.toFixed(1)} ms · subida ${s.uploadMs.toFixed(1)}/${s.uploadMaxMs.toFixed(1)} ms\n` +
      `${s.calls} dibujos · ${(s.triangles / 1e6).toFixed(2)} M triángulos · ${s.sectorsReady} sectores (${s.sectorsPending})\n` +
      `${at.x.toFixed(0)}, ${at.y.toFixed(0)}, ${at.z.toFixed(0)} · hora ${day.toFixed(2)}`,
  },
  sites: {
    Lighthouse: 'Faro',
    FuelStop: 'Estación de servicio',
    RailStation: 'Estación de tren',
    MeatPlant: 'Frigorífico',
    Quarry: 'Cantera',
    RadarBase: 'Base de radar',
  } satisfies Record<SiteKind, string>,
}
