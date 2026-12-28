/** Página sin juego: cada bot del repetidor entra a la sala por su propio WebRTC. */
import { joinRoom } from '../../web/puente/salas.ts'
import type { Plug } from '../../web/puente/salas.ts'

const base = `ws://${location.host}`
const room = new URLSearchParams(location.search).get('sala')
const plugs = new Map<number, Plug>()
const relay = new WebSocket(`${base}/repetidor`)
relay.binaryType = 'arraybuffer'
const tell = (kind: number, id: number, data = new Uint8Array(0)): void => {
  const out = new Uint8Array(5 + data.length)
  out[0] = kind
  new DataView(out.buffer).setUint32(1, id, true)
  out.set(data, 5)
  relay.send(out)
}
relay.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
  const kind = new Uint8Array(data)[0]
  const id = new DataView(data).getUint32(1, true)
  if (kind === 0) {
    const early: Uint8Array<ArrayBuffer>[] = []
    let open = false
    const plug = joinRoom(`${base}/signal/${room}`, {
      open: () => { open = true; for (const one of early.splice(0)) plug.send(one) },
      message: (bytes) => { tell(1, id, new Uint8Array(bytes)) },
      closed: () => { plugs.delete(id); tell(2, id) },
    })
    plugs.set(id, { send: (bytes) => { if (open) return plug.send(bytes); early.push(bytes); return true }, close: () => { plug.close() } })
  } else if (kind === 1) plugs.get(id)?.send(new Uint8Array(data.slice(5)))
  else { plugs.get(id)?.close(); plugs.delete(id) }
}
relay.onopen = () => { document.title = 'lista' }
