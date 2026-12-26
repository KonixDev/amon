import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/** El aviso MIT de la Three.js que va adentro del paquete: el minificado no lo conserva entero. */
const threeLicense: Plugin = {
  name: 'amon-licencia-three',
  generateBundle() {
    const library = createRequire(import.meta.url).resolve('three')
    this.emitFile({ type: 'asset', fileName: 'licencias/three-MIT.txt', source: readFileSync(join(library, '../../LICENSE'), 'utf8') })
  },
}

export default defineConfig({
  root: import.meta.dirname,
  // El cliente también se abre desde Electron: rutas relativas.
  base: './',
  // `assets/` va tal cual a la raíz del cliente: manifest.json, terrain/, models/.
  publicDir: process.env['AMON_ASSETS'] ?? '../assets',
  plugins: [threeLicense],
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
  worker: { format: 'es' },
})
