/** Lo que hay que cambiarle al cliente de TypeScript para verlo sin juego, sin tocar sus archivos. */
import type { BunPlugin } from 'bun'
import { readFileSync } from 'node:fs'

export const withoutGame: BunPlugin = {
  name: 'sin-juego',
  setup(build) {
    // La pausa no se exporta, y Preact solo se encuentra desde `client/`.
    build.onLoad({ filter: /client\/src\/ui\/App\.tsx$/ }, ({ path }) => ({ contents: `${readFileSync(path, 'utf8')}\nexport { Pause }\nexport { h, render } from 'preact'\n`, loader: 'tsx' }))
    build.onLoad({ filter: /client\/src\/game\/session\.ts$/ }, () => ({ contents: 'export class GameSession {}', loader: 'js' }))
    // `desktop` se lee una sola vez, al cargar: acá cambia con cada vista.
    build.onLoad({ filter: /client\/src\/net\/desktop\.ts$/ }, () => ({
      contents: 'export let desktop = null\nexport const setDesktop = (next) => { desktop = next }', loader: 'js',
    }))
  },
}
