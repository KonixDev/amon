/**
 * Página + presentación + un repetidor para los bots nativos: cada bot que entra por `/ws` se le pasa a la página
 * `/bots.html`, que lo mete a la sala por WebRTC como si fuera un amigo.
 */
import { join } from 'node:path'
import type { ServerWebSocket } from 'bun'
import { Rooms } from '../../signal/rooms.ts'

type Data = { kind: 'signal'; room: string; role: { id: number } } | { kind: 'bot'; id: number } | { kind: 'page' }
export function serve(dir: string, port = 0) {
  const rooms = new Rooms()
  const bots = new Map<number, ServerWebSocket<Data>>()
  let page: ServerWebSocket<Data> | null = null
  let last = 0
  const tell = (kind: number, id: number, data: Uint8Array = new Uint8Array(0)): void => {
    const out = new Uint8Array(5 + data.length)
    out[0] = kind
    new DataView(out.buffer).setUint32(1, id, true)
    out.set(data, 5)
    page?.send(out)
  }
  return Bun.serve<Data>({
    port, idleTimeout: 60,
    async fetch(request, server) {
      const { pathname } = new URL(request.url)
      const signal = /^\/signal\/(\w+)$/.exec(pathname)
      const data: Data | null = signal ? { kind: 'signal', room: signal[1]!, role: { id: 0 } } : pathname === '/ws' ? { kind: 'bot', id: ++last } : pathname === '/repetidor' ? { kind: 'page' } : null
      if (data) return server.upgrade(request, { data }) ? undefined : new Response('', { status: 400 })
      if (pathname === '/info') return Response.json({ game: 'AMON', name: 'x', version: '0.1.0', protocol: 17, worldgen: 4, players: 0, maxPlayers: 20, seed: Number(process.env['SEMILLA'] ?? 7), size: Number(process.env['METROS'] ?? 2048), step: { avgMs: 0, p95Ms: 0, maxMs: 0, skipped: 0 } })
      if (pathname === '/vacia') return new Response('<title>otra</title>otra pestaña', { headers: { 'content-type': 'text/html' } })
      if (pathname === '/bots.html') return new Response('<script type="module" src="bots.js"></script>', { headers: { 'content-type': 'text/html' } })
      const file = Bun.file(join(dir, pathname === '/' ? 'index.html' : pathname))
      return await file.exists() ? new Response(file) : new Response('', { status: 404 })
    },
    websocket: {
      open(ws) {
        if (ws.data.kind === 'page') page = ws
        else if (ws.data.kind === 'bot') { bots.set(ws.data.id, ws); tell(0, ws.data.id) }
      },
      message(ws, message) {
        if (ws.data.kind === 'signal') { if (typeof message === 'string') rooms.heard(ws.data.room, ws, ws.data.role, message) }
        else if (typeof message === 'string') return
        else if (ws.data.kind === 'bot') tell(1, ws.data.id, message)
        else {
          const id = new DataView(message.buffer, message.byteOffset).getUint32(1, true)
          if (message[0] === 1) bots.get(id)?.send(message.subarray(5))
          else bots.get(id)?.close()
        }
      },
      close(ws) {
        if (ws.data.kind === 'signal') rooms.left(ws.data.room, ws, ws.data.role)
        else if (ws.data.kind === 'bot') { bots.delete(ws.data.id); tell(2, ws.data.id) }
      },
    },
  })
}
