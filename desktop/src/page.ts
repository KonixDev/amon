/** La página del juego: sale siempre de los archivos instalados, por un esquema propio, y no puede ir a otro lado. */
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { staticPath } from '../../server/src/http.ts'

export const SCHEME = 'amon'
export const PAGE = `${SCHEME}://app/index.html`

/** Red: solo pedir `/info` y abrir el WebSocket del servidor que elige la persona. Código, solo el instalado. */
export const CSP = [
  "default-src 'none'",
  // El descompresor de los modelos es WebAssembly.
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self'",
  "connect-src 'self' blob: http: ws:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webp': 'image/webp', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg',
}

/** `true` solo para la página del juego: ni otro sitio, ni archivos, ni otro host del mismo esquema. */
export function isGameUrl(text: string): boolean {
  try {
    const url = new URL(text)
    return url.protocol === `${SCHEME}:` && url.host === 'app'
  } catch {
    return false
  }
}

const PERMISSIONS: readonly string[] = ['pointerLock', 'fullscreen']
/** Chromium pide permiso para hablar con la red local: es justo lo que hace falta para «Conectar por IP». */
const NETWORK: readonly string[] = ['local-network-access', 'local-network', 'loopback-network']
export const isAllowedPermission = (permission: string, url: string): boolean =>
  isGameUrl(url) && (PERMISSIONS.includes(permission) || NETWORK.includes(permission))

export async function servePage(root: string, request: { url: string; method: string }): Promise<Response> {
  const path = isGameUrl(request.url) && request.method === 'GET' ? staticPath(root, new URL(request.url).pathname) : null
  if (path === null) return new Response(null, { status: 404 })
  try {
    return new Response(new Uint8Array(await readFile(path)), {
      headers: {
        'content-type': TYPES[extname(path)] ?? 'application/octet-stream',
        'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache',
      },
    })
  } catch {
    return new Response(null, { status: 404 })
  }
}
