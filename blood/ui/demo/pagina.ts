/** `?vista=hud` muestra esa vista hecha en Blood; con `&actual=1`, la del cliente de TypeScript. Sin nada, la lista. */
import { BOX_VIEWS } from './cajas-estados.ts'
import { NOW, VIEWS } from './estados.ts'
import type { Step } from './estados.ts'
import { NewDemo } from './nueva.ts'
import { ROOM_VIEWS } from './salas-estados.ts'
import { showOld } from './vieja.ts'

const wait = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })

function act(step: Step): void {
  const target = document.querySelector<HTMLElement>('click' in step ? step.click : step.type)
  if (!target) throw new Error(`no está ${JSON.stringify(step)}`)
  if ('click' in step) target.click()
  else if (target instanceof HTMLInputElement) {
    target.value = step.text
    target.dispatchEvent(new InputEvent('input', { bubbles: true }))
  }
}

async function start(): Promise<void> {
  const root = document.getElementById('app')
  if (!root) throw new Error('falta #app')
  const query = new URLSearchParams(location.search)
  const state = VIEWS[query.get('vista') ?? ''] ?? ROOM_VIEWS[query.get('vista') ?? ''] ?? BOX_VIEWS[query.get('vista') ?? '']
  if (!state) {
    root.append(...Object.keys(VIEWS).map((name) => {
      const line = document.createElement('p')
      for (const [text, extra] of [[name, ''], ['(actual)', '&actual=1']] as const) {
        const link = Object.assign(document.createElement('a'), { textContent: text, href: `?vista=${name}${extra}` })
        link.style.cssText = 'color:#e6c27c;margin:0 1em'
        line.append(link)
      }
      return line
    }))
    return
  }
  // El reloj quieto: las dos páginas muestran el mismo instante.
  performance.now = () => NOW
  let demo: NewDemo | null = null
  if (query.has('actual')) showOld(state, root)
  else {
    const { instance } = await WebAssembly.instantiate(await (await fetch('demo.wasm')).arrayBuffer(), {})
    demo = new NewDemo(instance, root)
    demo.show({ ...state, page: { width: innerWidth, height: innerHeight } })
    demo.show(state)
    // Para las capturas: cambiar una casilla sin servidor.
    Object.assign(window, { demo })
  }
  // Preact dibuja y busca el servidor con pausa.
  await wait(400)
  for (const step of state.steps) {
    act(step)
    await wait(100)
    demo?.answers(state)
  }
  document.body.dataset['ready'] = 'yes'
}

start().catch((error: unknown) => {
  console.error(error)
  document.body.dataset['ready'] = 'error'
})
