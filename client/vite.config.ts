import { defineConfig } from 'vite'

export default defineConfig({
  root: import.meta.dirname,
  // El cliente también se abre desde Electron: rutas relativas.
  base: './',
  // `assets/` va tal cual a la raíz del cliente: manifest.json, terrain/, models/.
  publicDir: process.env['AMON_ASSETS'] ?? '../assets',
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
  worker: { format: 'es' },
})
