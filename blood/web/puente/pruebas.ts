/** `window.__amon`: lo que leen las pruebas y las mediciones (docs/CONTRATOS.md §8), sobre `amon_query`. */
import type { PartyDebug } from './host.ts'
import type { Module } from './modulo.ts'

const wait = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })

/** Órdenes que pasan tal cual: el nombre y sus argumentos. */
const COMMANDS = [
  'look', 'select', 'reload', 'interact', 'piece', 'move', 'craft', 'cancelCraft', 'learn', 'open', 'useAction', 'toggle', 'upgrade', 'repair',
  'demolish', 'authorize', 'lock', 'unlock', 'transfer', 'place', 'drop', 'chat', 'respawn', 'rightClick', 'click', 'release',
  'talk', 'trade', 'takeJob', 'finishJob', 'dropJob',
] as const

export function exposeForTests(module: Module, scripted: boolean, partyDebug?: PartyDebug): void {
  const ask = (name: string, ...args: unknown[]): unknown => module.query(name, args) ?? null
  const handle = {
    stats: () => ask('stats'),
    net: () => ask('net'),
    get marks() { return ask('marks') },
    player: () => ask('player'),
    map: () => ask('map'),
    post: () => ask('post'),
    team: () => ask('team'),
    caves: () => ask('caves'),
    events: () => ask('events'),
    photo: () => ask('photo'),
  }
  Object.assign(window, { __amon: handle })
  // Prueba de rendimiento (`/?benchmark=1`): lo que lee `scripts/benchmark.ts`.
  if (new URLSearchParams(location.search).has('benchmark')) {
    Object.assign(handle, {
      bench: () => ask('bench'),
      frames: (run: number) => ask('frames', run),
      show: (leg: number, seconds: number) => { ask('show', leg, seconds) },
      rest: () => ask('rest') === true,
      tally: () => ask('tally'),
    })
    return
  }
  // Vuelo libre (`/?volar=1`): lo que leen `tools/medir`.
  if (new URLSearchParams(location.search).has('volar')) {
    Object.assign(handle, {
      run: () => ask('run'), settled: () => ask('settled') === true, time: (day: number) => { ask('time', day) },
      look: (x: number, y: number, z: number, yaw: number, pitch: number) => { ask('look', x, y, z, yaw, pitch) },
      tally: () => ask('tally'),
      share: (part: number) => { ask('share', part) },
      setting: (id: number, value: number) => { ask('setting', id, value) },
      stand: (...piece: number[]) => { ask('stand', ...piece) },
      person: (...who: number[]) => { ask('person', ...who) },
      bag: (x: number, y: number, z: number) => { ask('bag', x, y, z) },
      fell: (stone: number) => { ask('fell', stone) },
      hold: (item: number, aiming: number, hands = 0, stride = -1) => { ask('hold', item, aiming, hands, stride) },
    })
    return
  }
  if (!scripted) return
  const commands = Object.fromEntries(COMMANDS.map((name) => [name, (...args: unknown[]) => { ask(name, ...args) }]))
  Object.assign(handle, {
    test: {
      ...commands,
      /** Aprieta una combinación de `Button` por un rato; la promesa termina cuando se suelta. */
      press: (buttons: number, ms: number) => {
        ask('press', buttons, ms)
        return wait(ms)
      },
      /** Un clic izquierdo. */
      use: () => {
        ask('click')
        ask('release')
      },
      /** Mantiene apretado el clic izquierdo. */
      hold: async (ms: number) => {
        ask('click')
        await wait(ms)
        ask('release')
      },
      props: (reach: number) => ask('props', reach) ?? [],
      state: () => ask('state'),
      strikes: () => ask('strikes'),
      /** Lo que la cámara se corre por el cuerpo en este cuadro, y las balas mostradas. */
      sway: () => ask('sway'),
      /** Partida en el navegador (`Host.party` + `amon_party`), solo en `?prueba=1`. */
      party: (action: number, args?: unknown) => { ask('party', action, typeof args === 'string' ? args : JSON.stringify(args ?? {})) },
      partyState: () => ask('partyState'),
      partyStats: () => partyDebug?.stats() ?? Promise.resolve(null),
      partySentBytes: () => partyDebug?.sentBytes() ?? 0,
      awakeState: () => partyDebug?.awakeState() ?? 'no',
    },
  })
}
