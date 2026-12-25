/** Cómo empaqueta electron-builder lo que dejó `stage.ts`. */
import { join } from 'node:path'
import { GAME_NAME } from '@amon/shared/config'
import type { Configuration } from 'electron-builder'
import desktop from '../package.json' with { type: 'json' }
import { ROOT, STAGE } from './stage.ts'

export const INSTALLER_DIR = join(ROOT, 'desktop/dist/installer')

export const PACKAGING: Configuration = {
  appId: 'ar.amon.game',
  productName: GAME_NAME,
  electronVersion: desktop.devDependencies.electron,
  directories: { app: join(STAGE, 'app'), output: INSTALLER_DIR, buildResources: join(ROOT, 'desktop') },
  files: ['main.cjs', 'preload.cjs', 'package.json'],
  extraResources: [{ from: join(STAGE, 'resources'), to: '.' }],
  asar: true,
  // Sin archivo de actualizaciones: todavía no hay dónde publicarlas.
  publish: null,
  npmRebuild: false,
  electronLanguages: ['es', 'es-419', 'en-US'],
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
    // En Mac con ARM, cambiar el ejecutable rompe su firma local y no abre.
    resetAdHocDarwinSignature: true,
  },
  // Solo para `bun run desktop:prueba --empaquetado`: a la gente no se le da un programa de Mac.
  mac: { identity: null, icon: join(ROOT, 'desktop/icon.png') },
  win: { icon: join(ROOT, 'desktop/icon.png'), requestedExecutionLevel: 'asInvoker' },
  nsis: {
    artifactName: `${GAME_NAME}-Instalador-\${version}.\${ext}`,
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    shortcutName: GAME_NAME,
    // Español en todo el asistente, también en un Windows en otro idioma.
    installerLanguages: ['es_ES'],
    language: '3082',
    // La partida es de la persona: desinstalar no la borra.
    deleteAppDataOnUninstall: false,
    differentialPackage: false,
  },
}
