import { useEffect, useState } from 'preact/hooks'
import type { UiState, UiStore } from '../game/state.ts'

export function useUi(store: UiStore): UiState {
  const [value, setValue] = useState(store.value)
  useEffect(() => {
    setValue(store.value)
    return store.subscribe(() => { setValue(store.value) })
  }, [store])
  return value
}
