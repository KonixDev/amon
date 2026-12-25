import { join } from 'node:path'
import { GAME_NAME } from '@amon/shared/config'
import { BrowserWindow, Menu, app, ipcMain, protocol, session } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import type { HostResult, HostStatus } from '../../client/src/net/desktop.ts'
import { parseHostGame } from './bridge.ts'
import { CHANNELS } from './channels.ts'
import { GameHost, hostStatus } from './host.ts'
import { PAGE, SCHEME, isAllowedPermission, isGameUrl, servePage } from './page.ts'
import { hostPaths } from './paths.ts'

const CRASH_LOOP_MS = 30_000

// Notebooks con dos placas: la que rinde.
app.commandLine.appendSwitch('force_high_performance_gpu')
app.enableSandbox()
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
])

const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), '../resources')
const paths = hostPaths(resources, app.getPath('userData'), process.platform)
const host = new GameHost(paths)
let window: BrowserWindow | null = null

function openWindow(): void {
  const created = new BrowserWindow({
    width: 1280, height: 720, minWidth: 800, minHeight: 500, show: false, title: GAME_NAME, backgroundColor: '#0d1518',
    webPreferences: {
      preload: join(app.getAppPath(), 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false, devTools: !app.isPackaged,
    },
  })
  window = created
  created.once('ready-to-show', () => { created.show() })
  created.on('closed', () => { window = null })
  created.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F11' || input.isAutoRepeat) return
    event.preventDefault()
    created.setFullScreen(!created.isFullScreen())
  })
  let lastCrash = -Infinity
  created.webContents.on('render-process-gone', () => {
    const now = performance.now()
    if (now - lastCrash < CRASH_LOOP_MS) app.quit()
    else void created.loadURL(PAGE)
    lastCrash = now
  })
  void created.loadURL(PAGE)
}

/** Contesta solo a la página del juego, en el marco principal de su ventana. */
function handle<T>(channel: string, run: (payload: unknown) => T | Promise<T>): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, payload: unknown) => {
    const frame = event.senderFrame
    if (frame === null || frame !== window?.webContents.mainFrame || !isGameUrl(frame.url)) throw new Error('forbidden')
    return run(payload)
  })
}

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const guard = (event: { url: string; preventDefault(): void }): void => {
    if (!isGameUrl(event.url)) event.preventDefault()
  }
  contents.on('will-navigate', guard)
  contents.on('will-frame-navigate', guard)
  contents.on('will-redirect', guard)
  contents.on('will-attach-webview', (event) => { event.preventDefault() })
})

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => { app.quit() })
  app.on('before-quit', (event) => {
    if (!host.running) return
    event.preventDefault()
    void host.close().then(() => { app.quit() })
  })
  void app.whenReady().then(() => {
    // Sin menú tampoco hay atajos: Ctrl+W (agachado hacia adelante) no puede cerrar la ventana.
    Menu.setApplicationMenu(null)
    protocol.handle(SCHEME, (request) => servePage(paths.client, request))
    session.defaultSession.setPermissionRequestHandler((_contents, permission, done, details) => {
      done(isAllowedPermission(permission, details.requestingUrl))
    })
    session.defaultSession.setPermissionCheckHandler((_contents, permission, origin) => isAllowedPermission(permission, origin))
    handle<HostStatus>(CHANNELS.status, () => hostStatus(paths.data))
    handle<HostResult>(CHANNELS.host, (payload) => {
      const game = parseHostGame(payload)
      return game === null ? { ok: false, error: 'invalid', detail: '' } : host.start(game)
    })
    handle<void>(CHANNELS.stop, () => host.stop())
    openWindow()
  })
} else {
  app.quit()
}
