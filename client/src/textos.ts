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
  sites: {
    Lighthouse: 'Faro',
    FuelStop: 'Estación de servicio',
    RailStation: 'Estación de tren',
    MeatPlant: 'Frigorífico',
    Quarry: 'Cantera',
    RadarBase: 'Base de radar',
  } satisfies Record<SiteKind, string>,
}
