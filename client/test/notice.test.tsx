import { afterEach, describe, expect, test } from 'bun:test'
import { ActionCode, ItemId, PieceKind, Tier } from '@amon/shared/protocol'
import type { BuildPiece } from '@amon/shared/protocol'
import { render } from 'preact'
import type { ComponentChildren } from 'preact'
import { GameSession } from '../src/game/session.ts'
import { Store, initialState } from '../src/game/state.ts'
import type { UiState } from '../src/game/state.ts'
import { TEXTOS } from '../src/textos.ts'
import { CodePad } from '../src/ui/CodePad.tsx'
import { Death } from '../src/ui/Death.tsx'
import { HammerMenu, LockMenu, PlanMenu } from '../src/ui/HammerMenu.tsx'
import { Hud } from '../src/ui/Hud.tsx'
import { Workspace } from '../src/ui/Workspace.tsx'

/** DOM mínimo en memoria para montar Preact en tests sin agregar dependencias. */
class FakeNode {
  parentNode: FakeNode | null = null
  childNodes: FakeNode[] = []
  nodeType: number
  tagName: string
  data = ''
  style: Record<string, string> = {}
  attrs = new Map<string, string>()

  constructor(nodeType: number, tagName: string, data = '') {
    this.nodeType = nodeType
    this.tagName = tagName
    this.data = data
  }

  get firstChild(): FakeNode | null { return this.childNodes[0] ?? null }
  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null
    const i = this.parentNode.childNodes.indexOf(this)
    return i >= 0 ? (this.parentNode.childNodes[i + 1] ?? null) : null
  }
  get textContent(): string {
    if (this.nodeType === 3) return this.data
    return this.childNodes.map((c) => c.textContent).join('')
  }
  set textContent(value: string) {
    if (this.nodeType === 3) this.data = value
    else this.childNodes = value ? [new FakeNode(3, '#text', value)] : []
  }

  appendChild(child: FakeNode): FakeNode { return this.insertBefore(child, null) }
  insertBefore(child: FakeNode, ref: FakeNode | null): FakeNode {
    if (child.parentNode) child.parentNode.removeChild(child)
    child.parentNode = this
    const idx = ref ? this.childNodes.indexOf(ref) : -1
    if (idx >= 0) this.childNodes.splice(idx, 0, child)
    else this.childNodes.push(child)
    return child
  }
  removeChild(child: FakeNode): FakeNode {
    const idx = this.childNodes.indexOf(child)
    if (idx >= 0) this.childNodes.splice(idx, 1)
    child.parentNode = null
    return child
  }
  remove(): void { this.parentNode?.removeChild(this) }
  setAttribute(name: string, value: string): void { this.attrs.set(name, String(value)) }
  removeAttribute(name: string): void { this.attrs.delete(name) }
  addEventListener(): void {}
  removeEventListener(): void {}
  focus(): void {}
}

function installFakeDom(): FakeNode {
  const root = new FakeNode(1, 'DIV')
  const doc = {
    pointerLockElement: null,
    createElement: (tag: string) => new FakeNode(1, tag.toUpperCase()),
    createElementNS: (_ns: string, tag: string) => new FakeNode(1, tag.toUpperCase()),
    createTextNode: (text: string) => new FakeNode(3, '#text', String(text)),
  }
  Object.assign(globalThis, {
    document: doc,
    window: { addEventListener: () => {}, removeEventListener: () => {} },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  })
  return root
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0
  let count = 0
  let at = 0
  while ((at = haystack.indexOf(needle, at)) !== -1) {
    count++
    at += needle.length
  }
  return count
}

const wall: BuildPiece = {
  id: 10, piece: PieceKind.Wall, tier: Tier.Wood, pos: { x: 0, y: 0, z: -3 }, yaw: 0, hp: 100, owner: 1, state: 0,
}

function makeFixture(patch: Partial<UiState>) {
  const root = installFakeDom()
  const store = new Store<UiState>({
    ...initialState(),
    screen: 'game',
    notice: { key: 1, until: performance.now() + 5000, code: ActionCode.TooFast, text: TEXTOS.hammer.damagedRecently },
    ...patch,
  })
  const session = new GameSession({
    url: 'ws://localhost:1/ws',
    credentials: { name: 'Ana', password: '', token: new Uint8Array(32) },
    quality: 'low',
    scripted: true,
    container: {} as HTMLElement,
  }, store, () => {})
  return { root, store, session }
}

const mounted: FakeNode[] = []
function mount(root: FakeNode, vnode: ComponentChildren): void {
  mounted.push(root)
  render(vnode, root as unknown as Element)
}

afterEach(() => {
  while (mounted.length > 0) render(null, mounted.pop() as unknown as Element)
})

describe('visibilidad de avisos del servidor según panel', () => {
  test('con el menú del martillo abierto se muestra el aviso del servidor una vez', () => {
    const { root, store, session } = makeFixture({ panel: 'hammer', menuPiece: wall })
    mount(root, (
      <>
        <Hud ui={store.value} session={session} />
        <HammerMenu piece={wall} store={store} session={session} />
      </>
    ))
    expect(countOccurrences(root.textContent, TEXTOS.hammer.damagedRecently)).toBe(1)
  })

  test('con el chat abierto vuelve a mostrarse Center y el aviso una vez', () => {
    const { root, store, session } = makeFixture({ panel: 'chat' })
    mount(root, <Hud ui={store.value} session={session} />)
    expect(countOccurrences(root.textContent, TEXTOS.hammer.damagedRecently)).toBe(1)
  })

  test('en el inventario el aviso aparece una sola vez y no se duplica', () => {
    const { root, store, session } = makeFixture({ panel: 'inventory' })
    mount(root, (
      <>
        <Hud ui={store.value} session={session} />
        <Workspace store={store} session={session} />
      </>
    ))
    expect(countOccurrences(root.textContent, TEXTOS.hammer.damagedRecently)).toBe(1)
  })

  test('sin panel abierto el aviso aparece una vez en Center', () => {
    const { root, store, session } = makeFixture({ panel: 'none' })
    mount(root, <Hud ui={store.value} session={session} />)
    expect(countOccurrences(root.textContent, TEXTOS.hammer.damagedRecently)).toBe(1)
  })

  test('con cerradura, código o plano abiertos el aviso se lee una vez', () => {
    for (const panel of ['lock', 'code', 'plan'] as const) {
      const { root, store, session } = makeFixture({
        panel,
        menuPiece: wall,
        code: { pieceId: wall.id, mode: 'enter' },
      })
      mount(root, (
        <>
          <Hud ui={store.value} session={session} />
          {panel === 'lock' && <LockMenu piece={wall} store={store} session={session} />}
          {panel === 'code' && <CodePad pad={{ pieceId: wall.id, mode: 'enter' }} store={store} session={session} />}
          {panel === 'plan' && <PlanMenu store={store} session={session} />}
        </>
      ))
      expect(countOccurrences(root.textContent, TEXTOS.hammer.damagedRecently)).toBe(1)
    }
  })

  test('muerto también muestra el aviso una vez (ej. bolsa enfriándose)', () => {
    const death = { killer: 'Beto', item: ItemId.Pistol9mm, distance: 12, self: false }
    const { root, store, session } = makeFixture({
      panel: 'none',
      death,
      notice: { key: 2, until: performance.now() + 5000, code: ActionCode.TooFast, text: TEXTOS.death.bedCooling },
    })
    mount(root, (
      <>
        <Hud ui={store.value} session={session} />
        <Death death={death} store={store} session={session} />
      </>
    ))
    expect(countOccurrences(root.textContent, TEXTOS.death.bedCooling)).toBe(1)
  })
})
