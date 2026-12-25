import { countItem, knowsRecipe } from '@amon/shared/game'
import type { Inventory, Recipe } from '@amon/shared/game'
import { ActionCode, ItemId } from '@amon/shared/protocol'
import { useMemo, useState } from 'preact/hooks'
import { ALL_RECIPES, RECIPE_GROUPS, craftCode, groupOf, jobLeftMs, learnCode, materialsFor, maxCraft, plain } from '../game/crafting.ts'
import type { CraftContext, RecipeGroup } from '../game/crafting.ts'
import type { GameSession } from '../game/session.ts'
import type { StashState, StashStore } from '../game/stash.ts'
import type { UiState, UiStore } from '../game/state.ts'
import { TEXTOS } from '../textos.ts'
import { useSelect, useTicker } from './hooks.ts'
import { ItemIcon } from './icons.tsx'

const T = TEXTOS.crafting
const inventoryOf = (ui: UiState): Inventory => ui.inventory
const learnedOf = (stash: StashState): StashState['learned'] => stash.learned
const workbenchOf = (stash: StashState): StashState['workbench'] => stash.workbench
const queueOf = (stash: StashState): StashState['queue'] => stash.queue

/** Lo último que se miró: al volver a abrir el panel sigue ahí. */
let lastPicked: ItemId = ItemId.StoneHatchet

export function Crafting({ store, session }: { store: UiStore; session: GameSession }) {
  const stash = session.stash.store
  const context: CraftContext = {
    inventory: useSelect(store, inventoryOf), learned: useSelect(stash, learnedOf), workbench: useSelect(stash, workbenchOf), queue: useSelect(stash, queueOf),
  }
  const [group, setGroup] = useState<RecipeGroup | null>(null)
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<ItemId>(lastPicked)
  const wanted = plain(search)
  const shown = useMemo(() => ALL_RECIPES.filter(({ item }) =>
    // Buscar mira todo: el nombre alcanza para encontrarlo.
    (wanted === '' ? group === null || groupOf(item) === group : plain(TEXTOS.items[item]).includes(wanted))), [group, wanted])
  const recipe = ALL_RECIPES.find(({ item }) => item === picked)
  return (
    <section class="crafting">
      <header>
        <h2>{T.title}</h2>
        <input type="search" value={search} placeholder={T.search} aria-label={T.search} maxLength={30} onInput={(e) => { setSearch(e.currentTarget.value) }} />
      </header>
      <nav>
        {[null, ...RECIPE_GROUPS].map((of) => (
          <button key={of ?? 'all'} type="button" aria-pressed={wanted === '' && of === group} onClick={() => { setGroup(of); setSearch('') }}>
            {of === null ? T.all : T.groups[of]}
          </button>
        ))}
      </nav>
      <div class="recipes">
        <ul>
          {shown.map(({ item, learnCost }) => {
            const known = knowsRecipe(context.learned, item)
            const can = maxCraft(context.inventory, item)
            return (
              <li key={item}>
                <button type="button" class={known ? '' : 'unknown'} aria-pressed={item === picked} onClick={() => { lastPicked = item; setPicked(item) }}>
                  <ItemIcon item={item} /><span>{TEXTOS.items[item]}</span>
                  {known ? can > 0 && <b>{can}</b> : <b class="price">{learnCost}<ItemIcon item={ItemId.Scrap} /></b>}
                </button>
              </li>
            )
          })}
          {shown.length === 0 && <li class="none">{T.nothing}</li>}
        </ul>
        {recipe && <Detail key={picked} recipe={recipe} context={context} session={session} />}
      </div>
      <Queue stash={stash} session={session} />
    </section>
  )
}

function Detail({ recipe, context, session }: { recipe: Readonly<Recipe>; context: CraftContext; session: GameSession }) {
  const { item, yields, craftMs, workbench, learnCost } = recipe
  const [amount, setAmount] = useState<1 | 5 | 'max'>(1)
  const most = Math.max(maxCraft(context.inventory, item), 1)
  const count = amount === 'max' ? most : amount
  const known = knowsRecipe(context.learned, item)
  const materials = materialsFor(context.inventory, item, count)
  const near = context.workbench >= workbench
  const code = known ? craftCode(context, item, count) : learnCode(context, item)
  return (
    <div class="detail">
      <h3><ItemIcon item={item} />{TEXTOS.items[item]}</h3>
      <p>{TEXTOS.seconds(craftMs * count)}{yields > 1 && ` · ${T.yields(yields * count)}`}</p>
      <p class={workbench > 0 && !near ? 'lacks' : ''}>{workbench > 0 ? T.bench(workbench, near) : T.noBench}</p>
      <table>
        <tbody>
          {materials.map((m) => (
            <tr key={m.item} class={m.missing > 0 ? 'lacks' : ''}>
              <td><ItemIcon item={m.item} /></td><td>{TEXTOS.items[m.item]}{m.missing > 0 && <small>{T.lacks(m.missing)}</small>}</td><td>{T.has(m.have, m.need)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div class="make">
        {known && (
          <div class="amount" role="group" aria-label={T.amount}>
            {([1, 5, 'max'] as const).map((n) => <button key={n} type="button" aria-pressed={n === amount} onClick={() => { setAmount(n) }}>{n === 'max' ? T.max : n}</button>)}
          </div>
        )}
        <button type="button" class="main" disabled={code !== ActionCode.Ok} onClick={() => { if (known) session.craft(item, count); else session.learn(item) }}>
          {known ? T.make(count) : T.learn(learnCost)}
        </button>
        <p class="why" role="status">{whyNot(code, known, recipe, context.inventory, materials.filter((m) => m.missing > 0).map((m) => TEXTOS.items[m.item]))}</p>
      </div>
    </div>
  )
}

function whyNot(code: ActionCode, known: boolean, { workbench }: Readonly<Recipe>, inventory: Inventory, missing: string[]): string {
  if (code === ActionCode.Ok) return known ? '' : T.unknown
  if (code === ActionCode.NeedsWorkbench) return known ? T.needsBench(workbench) : T.learnFar(workbench)
  if (code === ActionCode.NoResources) return known ? T.missing(missing) : T.noScrap(countItem(inventory, ItemId.Scrap))
  return TEXTOS.codes[code]
}

/** Aparte del resto: es lo único que se mueve solo. */
function Queue({ stash, session }: { stash: StashStore; session: GameSession }) {
  const queue = useSelect(stash, queueOf)
  const now = useTicker(250, queue.length > 0)
  return (
    <div class="queue">
      <h3>{T.queue}</h3>
      {queue.length === 0 && <p>{T.empty}</p>}
      <ol>
        {queue.map((job, index) => (
          <li key={index} title={TEXTOS.items[job.item]}>
            <div class="slot"><ItemIcon item={job.item} />{job.count > 1 && <b>{job.count}</b>}</div>
            <span>{TEXTOS.seconds(jobLeftMs(queue, index, stash.value.queueAt, now))}</span>
            <button type="button" aria-label={T.cancel(TEXTOS.items[job.item])} title={T.cancel(TEXTOS.items[job.item])} onClick={() => { session.cancelCraft(index) }}>×</button>
          </li>
        ))}
      </ol>
    </div>
  )
}
