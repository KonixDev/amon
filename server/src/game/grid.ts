/** Grilla dispersa en el plano: encuentra lo que está cerca sin recorrer todo. */
export class Grid<T> {
  private readonly cells = new Map<number, Map<number, T>>()
  private readonly where = new Map<number, number>()
  private readonly cell: number

  constructor(cell: number) {
    this.cell = cell
  }

  private key(x: number, z: number): number {
    return (Math.floor(z / this.cell) + 32768) * 65536 + Math.floor(x / this.cell) + 32768
  }

  /** Agrega o mueve. */
  place(id: number, value: T, x: number, z: number): void {
    const key = this.key(x, z)
    const before = this.where.get(id)
    if (before === key) return
    if (before !== undefined) this.remove(id)
    let bucket = this.cells.get(key)
    if (!bucket) this.cells.set(key, (bucket = new Map()))
    bucket.set(id, value)
    this.where.set(id, key)
  }

  remove(id: number): void {
    const key = this.where.get(id)
    if (key === undefined) return
    this.where.delete(id)
    const bucket = this.cells.get(key)
    bucket?.delete(id)
    if (bucket?.size === 0) this.cells.delete(key)
  }

  /** Todo lo de las celdas que tocan el rectángulo: puede sobrar, nunca faltar. */
  forEachIn(minX: number, minZ: number, maxX: number, maxZ: number, cb: (value: T) => void): void {
    if (this.where.size === 0) return
    const x0 = Math.floor(minX / this.cell)
    const x1 = Math.floor(maxX / this.cell)
    const z1 = Math.floor(maxZ / this.cell)
    for (let z = Math.floor(minZ / this.cell); z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const bucket = this.cells.get((z + 32768) * 65536 + x + 32768)
        if (bucket) for (const value of bucket.values()) cb(value)
      }
    }
  }

  forEachNear(x: number, z: number, radius: number, cb: (value: T) => void): void {
    this.forEachIn(x - radius, z - radius, x + radius, z + radius, cb)
  }
}
