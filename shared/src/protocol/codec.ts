/** Piezas del esquema binario: cada campo sabe escribirse y leerse. Little-endian. */

export class Writer {
  private bytes = new Uint8Array(256)
  private view = new DataView(this.bytes.buffer)
  private at = 0

  /** Reserva `size` bytes y devuelve dónde empiezan. */
  private take(size: number): number {
    const start = this.at
    this.at += size
    if (this.at > this.bytes.length) {
      const bigger = new Uint8Array(Math.max(this.bytes.length * 2, this.at))
      bigger.set(this.bytes)
      this.bytes = bigger
      this.view = new DataView(bigger.buffer)
    }
    return start
  }

  reset(): void { this.at = 0 }
  u8(v: number): void { const o = this.take(1); this.view.setUint8(o, v) }
  u16(v: number): void { const o = this.take(2); this.view.setUint16(o, v, true) }
  i16(v: number): void { const o = this.take(2); this.view.setInt16(o, v, true) }
  u32(v: number): void { const o = this.take(4); this.view.setUint32(o, v, true) }
  i32(v: number): void { const o = this.take(4); this.view.setInt32(o, v, true) }
  f32(v: number): void { const o = this.take(4); this.view.setFloat32(o, v, true) }
  f64(v: number): void { const o = this.take(8); this.view.setFloat64(o, v, true) }
  raw(v: Uint8Array): void { const o = this.take(v.length); this.bytes.set(v, o) }
  finish(): Uint8Array<ArrayBuffer> { return this.bytes.slice(0, this.at) }
}

/**
 * Nunca lee fuera del buffer ni lanza: ante cualquier problema marca `failed`
 * y devuelve ceros. Quien decodifica mira `failed` al final.
 */
export class Reader {
  failed = false
  private at = 0
  private readonly bytes: Uint8Array
  private readonly view: DataView

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  get remaining(): number { return this.bytes.length - this.at }

  fail(): void { this.failed = true }

  private take(size: number): number {
    if (this.failed || size > this.remaining) {
      this.failed = true
      return -1
    }
    const start = this.at
    this.at += size
    return start
  }

  private finite(v: number): number {
    if (Number.isFinite(v)) return v
    this.failed = true
    return 0
  }

  u8(): number { const o = this.take(1); return o < 0 ? 0 : this.view.getUint8(o) }
  u16(): number { const o = this.take(2); return o < 0 ? 0 : this.view.getUint16(o, true) }
  i16(): number { const o = this.take(2); return o < 0 ? 0 : this.view.getInt16(o, true) }
  u32(): number { const o = this.take(4); return o < 0 ? 0 : this.view.getUint32(o, true) }
  i32(): number { const o = this.take(4); return o < 0 ? 0 : this.view.getInt32(o, true) }
  f32(): number { const o = this.take(4); return o < 0 ? 0 : this.finite(this.view.getFloat32(o, true)) }
  f64(): number { const o = this.take(8); return o < 0 ? 0 : this.finite(this.view.getFloat64(o, true)) }
  raw(size: number): Uint8Array<ArrayBuffer> {
    const o = this.take(size)
    if (o < 0) return new Uint8Array(0)
    // Copia explícita: `slice` de un `Buffer` es una vista sobre el mensaje recibido.
    const copy = new Uint8Array(size)
    copy.set(this.bytes.subarray(o, o + size))
    return copy
  }
}

export interface Codec<T> {
  /** Lanza `RangeError` si el valor no entra en el campo: es un error nuestro, no del otro lado. */
  write(w: Writer, value: T): void
  read(r: Reader): T
}
/** Cualquier códec, sin saber de qué tipo es su valor. */
export interface AnyCodec {
  write(w: Writer, value: never): void
  read(r: Reader): unknown
}
export type ValueOf<C> = C extends { read(r: Reader): infer T } ? T : never
export type Fields = Readonly<Record<string, AnyCodec>>
export type Struct<F> = { -readonly [K in keyof F]: ValueOf<F[K]> }

function check(ok: boolean, what: string): void {
  if (!ok) throw new RangeError(`protocolo: ${what}`)
}

function integer(min: number, max: number, write: (w: Writer, v: number) => void, read: (r: Reader) => number): Codec<number> {
  return {
    write(w, v) {
      check(Number.isInteger(v) && v >= min && v <= max, `entero fuera de rango: ${v}`)
      write(w, v)
    },
    read,
  }
}

export const u8 = integer(0, 0xff, (w, v) => w.u8(v), (r) => r.u8())
export const u16 = integer(0, 0xffff, (w, v) => w.u16(v), (r) => r.u16())
export const u32 = integer(0, 0xffffffff, (w, v) => w.u32(v), (r) => r.u32())

export const f32: Codec<number> = {
  write(w, v) {
    check(Number.isFinite(Math.fround(v)), 'número no finito')
    w.f32(v)
  },
  read: (r) => r.f32(),
}
export const f64: Codec<number> = {
  write(w, v) {
    check(Number.isFinite(v), 'número no finito')
    w.f64(v)
  },
  read: (r) => r.f64(),
}

export const bool: Codec<boolean> = {
  write: (w, v) => w.u8(v ? 1 : 0),
  read(r) {
    const v = r.u8()
    if (v > 1) r.fail()
    return v === 1
  },
}

/** Entero de 8 bits con solo los bits de `mask`. */
export function bits8(mask: number): Codec<number> {
  return limited(u8, (v) => (v & ~mask) === 0)
}

export function limited(base: Codec<number>, valid: (v: number) => boolean): Codec<number> {
  return {
    write(w, v) {
      check(valid(v), `valor no permitido: ${v}`)
      base.write(w, v)
    },
    read(r) {
      const v = base.read(r)
      if (!valid(v)) r.fail()
      return v
    },
  }
}

/** Uno de los números de `values`. */
export function oneOf<const T extends number>(base: Codec<number>, values: readonly T[]): Codec<T> {
  return {
    write(w, v) {
      check(values.includes(v), `enumerado desconocido: ${v}`)
      base.write(w, v)
    },
    read(r) {
      const v = base.read(r)
      const known = values.find((k) => k === v)
      if (known !== undefined) return known
      r.fail()
      return values[0]!
    },
  }
}

export function enum8<T extends number>(values: Readonly<Record<string, T>>): Codec<T> {
  return oneOf(u8, Object.values(values))
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/** Texto de hasta `max` unidades UTF-16 (`.length`). Viaja como u16 de bytes + UTF-8. */
export function str(max: number): Codec<string> {
  return {
    write(w, v) {
      check(v.length <= max, `texto de más de ${max}`)
      const bytes = encoder.encode(v)
      w.u16(bytes.length)
      w.raw(bytes)
    },
    read(r) {
      const size = r.u16()
      if (size > max * 3) r.fail()
      const bytes = r.raw(size)
      if (r.failed) return ''
      try {
        const text = decoder.decode(bytes)
        if (text.length <= max) return text
      } catch {
        // UTF-8 inválido: mismo destino que un texto demasiado largo.
      }
      r.fail()
      return ''
    },
  }
}

export function bytes(size: number): Codec<Uint8Array> {
  return {
    write(w, v) {
      check(v.length === size, `se esperaban ${size} bytes`)
      w.raw(v)
    },
    read: (r) => r.raw(size),
  }
}

export function struct<const F extends Fields>(fields: F): Codec<Struct<F>> {
  const entries = Object.entries(fields) as unknown as [keyof F & string, Codec<unknown>][]
  return {
    write(w, value) {
      for (const [key, codec] of entries) codec.write(w, value[key])
    },
    read(r) {
      const out: Partial<Record<keyof F, unknown>> = {}
      for (const [key, codec] of entries) out[key] = codec.read(r)
      return out as Struct<F>
    },
  }
}

export function list<T>(item: Codec<T>, max: number): Codec<T[]> {
  return {
    write(w, v) {
      check(v.length <= max, `lista de más de ${max}`)
      w.u16(v.length)
      for (const entry of v) item.write(w, entry)
    },
    read(r) {
      const count = r.u16()
      if (count > max) r.fail()
      const out: T[] = []
      for (let i = 0; i < count && !r.failed; i++) out.push(item.read(r))
      return out
    },
  }
}

/** Lista de largo fijo: no viaja la cantidad. */
export function tuple<T>(item: Codec<T>, count: number): Codec<T[]> {
  return {
    write(w, v) {
      check(v.length === count, `se esperaban ${count} elementos`)
      for (const entry of v) item.write(w, entry)
    },
    read(r) {
      const out: T[] = []
      for (let i = 0; i < count && !r.failed; i++) out.push(item.read(r))
      return out
    },
  }
}

export interface Vec3 { x: number; y: number; z: number }
export const vec3: Codec<Vec3> = struct({ x: f32, y: f32, z: f32 })

/** Dirección unitaria: tolera el redondeo a f32 y nada más. */
export const unit3: Codec<Vec3> = {
  write(w, v) {
    check(isUnit(v), 'la dirección no es unitaria')
    vec3.write(w, v)
  },
  read(r) {
    const v = vec3.read(r)
    if (!isUnit(v)) r.fail()
    return v
  },
}
function isUnit(v: Vec3): boolean {
  return Math.abs(v.x * v.x + v.y * v.y + v.z * v.z - 1) < 0.001
}

/** Metros que viajan como i32 en centímetros. */
export const centimetres: Codec<number> = {
  write(w, v) {
    const cm = Math.round(v * 100)
    check(cm >= -0x80000000 && cm <= 0x7fffffff, 'posición fuera de rango')
    w.i32(cm)
  },
  read: (r) => r.i32() / 100,
}

const TAU = Math.PI * 2
/** Ángulo en radianes que viaja como u16 (una vuelta = 65536). Se lee en [0, 2π). */
export const yaw16: Codec<number> = {
  write(w, v) {
    check(Number.isFinite(v), 'ángulo no finito')
    w.u16(Math.round((v / TAU) * 65536) & 0xffff)
  },
  read: (r) => (r.u16() / 65536) * TAU,
}
/** Inclinación en radianes, de -π/2 a π/2, que viaja como i16. */
export const pitch16: Codec<number> = {
  write(w, v) {
    check(Math.abs(v) <= Math.PI / 2 + 1e-6, 'inclinación fuera de rango')
    w.i16(Math.max(-32767, Math.min(32767, Math.round((v / (Math.PI / 2)) * 32767))))
  },
  read(r) {
    const v = r.i16()
    if (v === -32768) r.fail()
    return (v / 32767) * (Math.PI / 2)
  },
}
