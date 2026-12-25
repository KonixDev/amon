import { useEffect, useState } from 'preact/hooks'
import type { Store, UiState, UiStore } from '../game/state.ts'

export function useUi(store: UiStore): UiState {
  const [value, setValue] = useState(store.value)
  useEffect(() => {
    setValue(store.value)
    return store.subscribe(() => { setValue(store.value) })
  }, [store])
  return value
}

/** Una parte del estado: se dibuja de nuevo solo si esa parte cambió. `pick` no puede depender de las props. */
export function useSelect<T extends object, R>(store: Store<T>, pick: (value: T) => R): R {
  const [value, setValue] = useState<R>(() => pick(store.value))
  useEffect(() => {
    const read = (): void => { setValue(() => pick(store.value)) }
    read()
    return store.subscribe(read)
  }, [store])
  return value
}

/** Vuelve a dibujar cada `ms` mientras `active`: para lo que cuenta para atrás. */
export function useTicker(ms: number, active: boolean): number {
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    if (!active) return
    setNow(performance.now())
    const timer = setInterval(() => { setNow(performance.now()) }, ms)
    return () => { clearInterval(timer) }
  }, [ms, active])
  return now
}
