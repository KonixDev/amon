/**
 * Escribe el formato que lee `blood/golden/golden.blood`: una línea por caso, `funcion entrada… = salida…`.
 * El nombre es el de la función en Blood y las entradas van en el orden de su firma. En las que cambian lo
 * que reciben (`mut`), la salida es primero lo que devuelven y después cómo quedó cada `mut`, en orden.
 */

const bits = new DataView(new ArrayBuffer(8))
const encoder = new TextEncoder()

/** f64 exacto, bit a bit. */
export function f(v: number): string {
  bits.setFloat64(0, v)
  return `x${bits.getBigUint64(0).toString(16).padStart(16, '0')}`
}
/**
 * f64 que pasó por `sin`, `cos`, `tan` o `hypot`: la última cifra depende de la biblioteca matemática. Se
 * guarda redondeado a f32, y 0 si es más chico que 1e-9 (el resto de una resta que tendría que dar 0).
 */
export function near(v: number): string { return f(Math.abs(v) < 1e-9 ? 0 : Math.fround(v)) }
export function n(v: number): string {
  if (!Number.isSafeInteger(v)) throw new Error(`no es entero: ${v}`)
  return String(v)
}
export const b = (v: boolean): string => (v ? '1' : '0')
const hex = (v: Uint8Array): string => Array.from(v, (x) => x.toString(16).padStart(2, '0')).join('')
export const bytes = (v: Uint8Array): string => `b${hex(v)}`
/** Un sustituto suelto no existe en Blood (`str` es UTF-8): acá es un error del generador. */
export function s(v: string): string {
  if (/\p{Surrogate}/u.test(v)) throw new Error('texto con un sustituto suelto')
  return `s${hex(encoder.encode(v))}`
}
export const none = '-'
/** Cantidad y después cada elemento. */
export function list<T>(items: readonly T[], write: (item: T) => string): string {
  return [n(items.length), ...items.map(write)].join(' ')
}
export function option<T>(v: T | null | undefined, write: (v: T) => string): string {
  return v === null || v === undefined ? none : write(v)
}

/** Azar de semilla fija (mulberry32): los casos salen iguales en cualquier máquina. */
export class Rand {
  constructor(private state: number) {}
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0
    let t = Math.imul(this.state ^ (this.state >>> 15), this.state | 1)
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  between(min: number, max: number): number { return min + this.next() * (max - min) }
  /** Entero entre `min` y `max`, los dos incluidos. */
  int(min: number, max: number): number { return min + Math.floor(this.next() * (max - min + 1)) }
  chance(p: number): boolean { return this.next() < p }
  pick<T>(from: readonly T[]): T {
    if (from.length === 0) throw new Error('lista vacía')
    return from[Math.floor(this.next() * from.length)] as T
  }
}

/** Tope de cada archivo guardado. */
const MAX_BYTES = 1_500_000

export class Cases {
  private readonly lines: string[] = []
  private readonly seen = new Set<string>()
  readonly counts = new Map<string, number>()
  constructor(readonly module: string, notes: readonly string[] = [], source = 'el código de shared/') {
    this.lines.push(`# Generado por blood/golden/gen/${module}.ts con ${source}: no se edita a mano.`)
    for (const note of notes) this.lines.push(`# ${note}`)
  }
  /** Una entrada repetida no suma nada: se escribe una sola vez. */
  add(name: string, input: readonly string[], output: readonly string[]): void {
    const line = [name, ...input, '=', ...output].join(' ')
    if (this.seen.has(line)) return
    this.seen.add(line)
    this.lines.push(line)
    this.counts.set(name, (this.counts.get(name) ?? 0) + 1)
  }
  text(): string {
    const text = `${this.lines.join('\n')}\n`
    if (text.length >= MAX_BYTES) throw new Error(`${this.module}: ${text.length} bytes, pasa el tope de ${MAX_BYTES}`)
    return text
  }
}
