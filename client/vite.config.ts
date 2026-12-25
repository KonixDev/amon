import { defineConfig } from 'vite'

export default defineConfig({
  root: import.meta.dirname,
  // El cliente también se abre desde Electron: rutas relativas.
  base: './',
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
  worker: { format: 'es' },
})
