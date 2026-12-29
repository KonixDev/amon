/**
 * Página + presentación real (`blood/signal/`) + repetidor para los bots nativos en `medir.ts`:
 * cada bot que entra por `/ws` se le pasa a `/bots.html`, que lo mete a la sala por WebRTC como si fuera un amigo.
 */
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import type { ServerWebSocket } from 'bun'
import { DEFAULT_ICE, MAX_HOST_MESSAGE_BYTES, Rooms, isValidRoom, signalInfo } from '../../signal/rooms.ts'
import type { Line } from '../../signal/rooms.ts'
import { resolveClientFile } from '../../signal/serve.ts'

type Data = { kind: 'signal'; room: string; line: Line } | { kind: 'bot'; id: number } | { kind: 'page' }

export function serve(dir: string, port = 0) {
  const clientReal = realpathSync(dir)
  const rooms = new Rooms()
  const bots = new Map<number, ServerWebSocket<Data>>()
  const infoBody = JSON.stringify(signalInfo(null, DEFAULT_ICE))
  let page: ServerWebSocket<Data> | null = null
  let last = 0
  let botsScript: Promise<string> | null = null
  const loadBotsScript = (): Promise<string> => {
    if (!botsScript) {
      botsScript = Bun.build({ entrypoints: [join(import.meta.dir, 'bots.ts')], target: 'browser', format: 'esm' })
        .then((built) => {
          if (!built.success || !built.outputs[0]) throw new Error('no se pudo armar bots.js')
          return built.outputs[0].text()
        })
    }
    return botsScript
  }
  const sweepTimer = setInterval(() => { rooms.sweep() }, 5_000)
  sweepTimer.unref()

  const tell = (kind: number, id: number, data: Uint8Array = new Uint8Array(0)): void => {
    const out = new Uint8Array(5 + data.length)
    out[0] = kind
    new DataView(out.buffer).setUint32(1, id, true)
    out.set(data, 5)
    page?.send(out)
  }

  const server = Bun.serve<Data>({
    port,
    idleTimeout: 60,
    async fetch(request, srv) {
      const { pathname } = new URL(request.url)
      if (pathname === '/signal/info') {
        return new Response(infoBody, {
          headers: { 'content-type': 'application/json;charset=utf-8', 'access-control-allow-origin': '*' },
        })
      }
      if (pathname.startsWith('/signal/')) {
        const room = pathname.slice('/signal/'.length)
        if (!isValidRoom(room)) return new Response('', { status: 404 })
        const data: Data = { kind: 'signal', room, line: { send: () => {}, close: () => {} } }
        return srv.upgrade(request, { data }) ? undefined : new Response('', { status: 400 })
      }
      if (pathname === '/ws') {
        return srv.upgrade(request, { data: { kind: 'bot', id: ++last } }) ? undefined : new Response('', { status: 400 })
      }
      if (pathname === '/repetidor') {
        return srv.upgrade(request, { data: { kind: 'page' } }) ? undefined : new Response('', { status: 400 })
      }
      if (pathname === '/vacia') return new Response('<title>otra</title>otra pestaña', { headers: { 'content-type': 'text/html' } })
      if (pathname === '/bots.html') return new Response('<script type="module" src="bots.js"></script>', { headers: { 'content-type': 'text/html' } })
      if (pathname === '/bots.js') {
        return new Response(await loadBotsScript(), { headers: { 'content-type': 'text/javascript;charset=utf-8', 'cache-control': 'no-store' } })
      }
      const filePath = resolveClientFile(clientReal, pathname)
      return filePath ? new Response(Bun.file(filePath)) : new Response('', { status: 404 })
    },
    websocket: {
      maxPayloadLength: MAX_HOST_MESSAGE_BYTES,
      open(ws) {
        if (ws.data.kind === 'signal') {
          const current = ws
          ws.data.line.send = (text) => { current.send(text) }
          ws.data.line.close = (code, reason) => { current.close(code, reason) }
        } else if (ws.data.kind === 'page') {
          page = ws
        } else {
          bots.set(ws.data.id, ws)
          tell(0, ws.data.id)
        }
      },
      message(ws, message) {
        if (ws.data.kind === 'signal') {
          if (typeof message === 'string') rooms.heard(ws.data.room, ws.data.line, message)
        } else if (typeof message === 'string') {
          return
        } else if (ws.data.kind === 'bot') {
          tell(1, ws.data.id, message)
        } else {
          const id = new DataView(message.buffer, message.byteOffset).getUint32(1, true)
          if (message[0] === 1) bots.get(id)?.send(message.subarray(5))
          else bots.get(id)?.close()
        }
      },
      close(ws) {
        if (ws.data.kind === 'signal') rooms.left(ws.data.room, ws.data.line)
        else if (ws.data.kind === 'bot') { bots.delete(ws.data.id); tell(2, ws.data.id) }
      },
    },
  })

  return {
    port: server.port ?? port,
    async stop(closeActive = true) {
      clearInterval(sweepTimer)
      await server.stop(closeActive)
    },
  }
}
