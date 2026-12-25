import { join } from 'node:path'
import type { HostPaths } from './host.ts'

/** `resources` es la de Electron ya instalado, o la de `scripts/stage.ts` en desarrollo: por dentro son iguales. */
export function hostPaths(resources: string, userData: string, platform: NodeJS.Platform): HostPaths {
  return {
    server: join(resources, 'server', platform === 'win32' ? 'amon-server.exe' : 'amon-server'),
    client: join(resources, 'client'),
    // Fuera de la carpeta instalada: actualizar o desinstalar no toca la partida.
    data: join(userData, 'partida'),
  }
}
