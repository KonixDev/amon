import { DEFAULT_PORT, GAME_NAME } from '@amon/shared/config'
import { render } from 'preact'
import { exposeForTests } from './game/debug.ts'
import { Store, initialState } from './game/state.ts'
import type { Quality } from './render/api.ts'
import { App } from './ui/App.tsx'

document.title = GAME_NAME
const query = new URLSearchParams(location.search)

if (query.has('volar')) {
  // Vuelo libre por el mundo, sin servidor.
  const { startFly } = await import('./render/world/fly.ts')
  await startFly(query)
} else if (query.has('seed') || query.has('size')) {
  await import('./map.ts')
} else {
  const asked = query.get('calidad')
  const quality: Quality = asked === 'low' || asked === 'high' ? asked : 'medium'
  const scripted = query.get('prueba') === '1'
  const root = document.getElementById('app')
  if (!root) throw new Error('falta #app')
  const world = document.createElement('div')
  world.className = 'world-box'
  document.body.prepend(world)
  // En el programa instalado la página es un archivo: el servidor por defecto es el de esta PC.
  const served = location.protocol.startsWith('http') ? `${location.hostname}:${location.port || (location.protocol === 'https:' ? '443' : '80')}` : null
  const store = new Store(initialState())
  const expose = exposeForTests(scripted)
  render(<App store={store} served={served ?? `localhost:${DEFAULT_PORT}`} quality={quality} scripted={scripted} world={world} onSession={expose} />, root)
}
