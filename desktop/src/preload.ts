/** Lo único que la página ve del programa. */
import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopBridge } from '../../client/src/net/desktop.ts'
import { CHANNELS } from './channels.ts'

const bridge: DesktopBridge = {
  status: () => ipcRenderer.invoke(CHANNELS.status),
  host: (game) => ipcRenderer.invoke(CHANNELS.host, game),
  stop: () => ipcRenderer.invoke(CHANNELS.stop),
}
contextBridge.exposeInMainWorld('amonDesktop', bridge)
