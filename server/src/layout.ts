import { dirname, join, resolve } from 'node:path'

/** Lo pone `server/build.ts` al compilar; desde el código no existe. */
declare const AMON_COMPILED: boolean | undefined
export const COMPILED = typeof AMON_COMPILED !== 'undefined' && AMON_COMPILED

export interface Layout {
  dataDir: string
  clientDir: string
  /** Raíz del repo para construir el cliente, o `null` si ya viene hecho. */
  sourceRoot: string | null
}

/** Compilado, todo está al lado del ejecutable; desde el código, en el repo. `AMON_CLIENT` manda sobre los dos. */
export function layoutOf(compiled: boolean, execPath: string, root: string, client: string | undefined): Layout {
  const base = compiled ? dirname(execPath) : root
  return {
    dataDir: join(base, 'data'),
    clientDir: client ? resolve(client) : join(base, compiled ? 'client' : 'client/dist'),
    sourceRoot: compiled || client ? null : root,
  }
}
