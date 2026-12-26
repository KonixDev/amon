/**
 * Sin navegador: dibuja cada vista de `estados.ts` con el cliente de TypeScript y con Blood, y compara elemento por
 * elemento (etiqueta, atributos, estilos, textos y valores). Sale con error si alguna difiere.
 *
 *   bun blood/ui/demo/estructura.ts [vista…]
 */
import { join } from 'node:path'
import { wasm } from '../../scripts/build.ts'
import { NOW, VIEWS } from './estados.ts'
import type { Step } from './estados.ts'
import { FakeElement, FakeField, describe, dispatch, find, installFakeDom } from './minidom.ts'
import { NewDemo } from './nueva.ts'
import { withoutGame } from './reemplazos.ts'

const FILE = join(import.meta.dir, '../../dist/demo-estructura.wasm')
await wasm('amon.ui.demo.main', FILE, true)
installFakeDom()
performance.now = () => NOW
Bun.plugin(withoutGame)
const { showOld } = await import('./vieja.ts')
const module = new WebAssembly.Module(await Bun.file(FILE).arrayBuffer())

function act(root: FakeElement, step: Step): void {
  const target = find(root, 'click' in step ? step.click : step.type)
  if (!target) throw new Error(`no está ${JSON.stringify(step)}`)
  if (target instanceof FakeField && 'type' in step) target.value = step.text
  dispatch(target, 'click' in step ? 'click' : 'input')
}

const wanted = process.argv.slice(2)
let bad = 0
for (const [name, state] of Object.entries(VIEWS)) {
  if (wanted.length > 0 && !wanted.includes(name)) continue
  const before = new FakeElement('div')
  showOld(state, before as unknown as Element)
  await Bun.sleep(300)
  for (const step of state.steps) {
    act(before, step)
    await Bun.sleep(30)
  }
  const now = new FakeElement('div')
  const demo = new NewDemo(new WebAssembly.Instance(module, {}), now as unknown as HTMLElement)
  demo.show(state)
  for (const step of state.steps) {
    act(now, step)
    demo.answers(state)
  }
  const [a, b] = [describe(before), describe(now)]
  const at = a.findIndex((line, i) => line !== b[i])
  const same = at === -1 && a.length === b.length
  if (!same) bad++
  console.log(`${same ? 'igual   ' : 'DISTINTA'} ${name}: ${a.length} renglones`)
  if (!same) {
    const from = Math.max((at === -1 ? Math.min(a.length, b.length) : at) - 2, 0)
    console.log(['  actual:', ...a.slice(from, from + 6), '  Blood:', ...b.slice(from, from + 6)].join('\n'))
  }
}
console.log(bad === 0 ? 'todas iguales' : `${bad} distintas`)
process.exit(bad === 0 ? 0 : 1)
