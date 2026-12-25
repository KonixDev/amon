/** Quién es cada uno: el hash de su clave secreta, y un nombre que se pueda mostrar sin sorpresas. */
import { createHash, timingSafeEqual } from 'node:crypto'
import { MAX_NAME } from '@amon/shared/protocol'

export function identityOf(token: Uint8Array): string {
  return createHash('sha256').update(token).digest('hex')
}

/** Tarda lo mismo acierte o no, y sin importar el largo. */
export function passwordMatches(expected: string, given: string): boolean {
  const digest = (text: string): Buffer => createHash('sha256').update(text).digest()
  return timingSafeEqual(digest(expected), digest(given))
}

/** Una sola línea, sin caracteres invisibles ni de control. */
export function cleanText(text: string): string {
  return text.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim()
}

/** Nombre mostrable, o `null` si no le queda ni una letra ni un número. */
export function cleanName(name: string): string | null {
  const clean = cleanText(name).slice(0, MAX_NAME).trim()
  return /[\p{L}\p{N}]/u.test(clean) ? clean : null
}

/** Si el nombre está en uso, le suma un número: nadie se hace pasar por otro. */
export function uniqueName(name: string, taken: (name: string) => boolean): string {
  let candidate = name
  for (let n = 2; taken(candidate); n++) {
    const suffix = ` ${n}`
    candidate = name.slice(0, MAX_NAME - suffix.length).trimEnd() + suffix
  }
  return candidate
}
