import { afterEach, expect, test } from 'bun:test'
import { Group } from 'three'
import { ItemId } from '@amon/shared/protocol'
import { Library } from '../src/render/entities/library.ts'
import type { LoadedModel } from '../src/render/entities/library.ts'
import type { Models } from '../src/render/entities/models.ts'
import { PlayerFigure } from '../src/render/entities/players.ts'

const savedDoc = Reflect.get(globalThis, 'document')
afterEach(() => {
  if (savedDoc === undefined) Reflect.deleteProperty(globalThis, 'document')
  else Reflect.set(globalThis, 'document', savedDoc)
})

/** Biblioteca que deja pendiente el modelo pedido hasta que se marque como descargado. */
class DelayedLibrary extends Library {
  loaded = new Set<string>()
  override get(path: string): LoadedModel | null | undefined {
    return this.loaded.has(path) ? { lods: [[], [], []], lock: null } : undefined
  }
}

test('I-451: pasar de A a B mientras baja B y volver a A conserva A en la mano', () => {
  Object.assign(globalThis, {
    document: { createElement: () => ({ width: 0, height: 0, getContext: () => null }) },
  })
  const library = new DelayedLibrary()
  const modelA = new Group()
  modelA.name = 'model-a'
  const models: Models = {
    player: null,
    items: new Map([[ItemId.Pistol9mm, modelA]]),
    farItems: new Map([[ItemId.Pistol9mm, modelA]]),
    library,
    bag: new Group(),
    arrow: new Group(),
    missing: [],
  }
  const figure = new PlayerFigure(models, 'Beto')
  const view = (item: ItemId) => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, flags: 1, item })
  const handCount = (): number => figure['grip'].children.length

  // Tiene A (cargado): aparece en la mano.
  figure.set(view(ItemId.Pistol9mm))
  figure.update(0.016, 0, 1.6, 5)
  expect(handCount()).toBe(1)

  // Pasa a B (Hammer todavía bajando: Library devuelve undefined): limpia la mano mientras espera.
  figure.set(view(ItemId.Hammer))
  figure.update(0.016, 0, 1.6, 5)
  expect(handCount()).toBe(0)

  // Vuelve a A antes de que llegue B: A tiene que volver a dibujarse en la mano.
  figure.set(view(ItemId.Pistol9mm))
  figure.update(0.016, 0, 1.6, 5)
  expect(handCount()).toBe(1)
  figure.dispose()
})
