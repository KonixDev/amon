/** Identidad por servidor: 32 bytes al azar guardados en esta PC. Nunca se le manda a otro servidor. */

const KEY = 'amon.token.'

export type TokenStore = Pick<Storage, 'getItem' | 'setItem'>

export function tokenFor(host: string, store: TokenStore | null): Uint8Array<ArrayBuffer> {
  const saved = read(store, KEY + host)
  if (saved !== null && /^[0-9a-f]{64}$/.test(saved)) {
    return Uint8Array.from({ length: 32 }, (_, i) => Number.parseInt(saved.slice(i * 2, i * 2 + 2), 16))
  }
  const token = crypto.getRandomValues(new Uint8Array(32))
  try {
    store?.setItem(KEY + host, Array.from(token, (b) => b.toString(16).padStart(2, '0')).join(''))
  } catch {
    // Sin lugar o en modo privado: la identidad dura lo que dure la página.
  }
  return token
}

export function read(store: TokenStore | null, key: string): string | null {
  try {
    return store?.getItem(key) ?? null
  } catch {
    return null
  }
}

export function browserStore(): TokenStore | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}
