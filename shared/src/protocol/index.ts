/** Protocolo binario. La tabla de mensajes está en docs/CONTRATOS.md §5 y el esquema en messages.ts. */
import { MAX_MESSAGE_BYTES } from '../config.ts'
import { Reader, Writer } from './codec.ts'
import type { AnyCodec, Codec, ValueOf } from './codec.ts'
import { CLIENT_MESSAGES, SERVER_MESSAGES } from './messages.ts'

export * from './enums.ts'
export * from './messages.ts'
export type { Vec3 } from './codec.ts'

type Table = Readonly<Record<string, { id: number; codec: AnyCodec }>>
type MessageOf<T> = {
  [K in keyof T]: T[K] extends { codec: infer C } ? { type: K } & ValueOf<C> : never
}[keyof T]

export type ClientMessage = MessageOf<typeof CLIENT_MESSAGES>
export type ServerMessage = MessageOf<typeof SERVER_MESSAGES>

interface Entry { type: string; id: number; codec: Codec<object> }

function channel<M extends { type: PropertyKey }>(table: Table, maxBytes: number) {
  const byName = new Map<PropertyKey, Entry>()
  const byId = new Map<number, Entry>()
  for (const [type, { id, codec }] of Object.entries(table)) {
    const entry: Entry = { type, id, codec: codec as unknown as Codec<object> }
    byName.set(type, entry)
    byId.set(id, entry)
  }
  const writer = new Writer()
  return {
    encode(message: M): Uint8Array<ArrayBuffer> {
      const entry = byName.get(message.type)
      if (!entry) throw new RangeError(`protocolo: mensaje desconocido ${String(message.type)}`)
      writer.reset()
      writer.u8(entry.id)
      entry.codec.write(writer, message)
      return writer.finish()
    },
    /** `null` ante cualquier cosa que no sea exactamente un mensaje válido. Nunca lanza. */
    decode(data: Uint8Array): M | null {
      if (data.length === 0 || data.length > maxBytes) return null
      const reader = new Reader(data)
      const entry = byId.get(reader.u8())
      if (!entry) return null
      const body = entry.codec.read(reader)
      if (reader.failed || reader.remaining !== 0) return null
      return { type: entry.type, ...body } as unknown as M
    },
  }
}

const client = channel<ClientMessage>(CLIENT_MESSAGES, MAX_MESSAGE_BYTES)
const server = channel<ServerMessage>(SERVER_MESSAGES, 1 << 20)

export const encodeClient = client.encode
export const decodeClient = client.decode
export const encodeServer = server.encode
export const decodeServer = server.decode
