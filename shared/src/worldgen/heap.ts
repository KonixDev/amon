/** Montículo binario de enteros con prioridad numérica. Empates: gana el índice menor. */
export class MinHeap {
  private keys: Float64Array
  private values: Int32Array
  size = 0

  constructor(capacity: number) {
    this.keys = new Float64Array(capacity)
    this.values = new Int32Array(capacity)
  }

  clear(): void {
    this.size = 0
  }

  push(key: number, value: number): void {
    if (this.size === this.keys.length) this.grow()
    const { keys, values } = this
    let i = this.size++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (keys[p] < key || (keys[p] === key && values[p] <= value)) break
      keys[i] = keys[p]
      values[i] = values[p]
      i = p
    }
    keys[i] = key
    values[i] = value
  }

  /** Saca y devuelve el de menor prioridad. No llamar con size 0. */
  pop(): number {
    const { keys, values } = this
    const top = values[0]
    const size = --this.size
    const key = keys[size]
    const value = values[size]
    let i = 0
    for (;;) {
      let c = 2 * i + 1
      if (c >= size) break
      const r = c + 1
      if (r < size && (keys[r] < keys[c] || (keys[r] === keys[c] && values[r] < values[c]))) c = r
      if (key < keys[c] || (key === keys[c] && value <= values[c])) break
      keys[i] = keys[c]
      values[i] = values[c]
      i = c
    }
    keys[i] = key
    values[i] = value
    return top
  }

  private grow(): void {
    const keys = new Float64Array(this.keys.length * 2)
    const values = new Int32Array(this.values.length * 2)
    keys.set(this.keys)
    values.set(this.values)
    this.keys = keys
    this.values = values
  }
}
