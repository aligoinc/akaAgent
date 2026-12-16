import { ipcMain, BrowserWindow } from 'electron'
import { IPC_EVENTS } from '../../../shared/types'
import { UPDATE_STARTUP_CONTINUE_IPC } from '../../../shared/uiSpeed'
import type { StartupUpdateGate } from '../../services/startupUpdateGate'
import { checkForUpdate, downloadAndInstall, getLocalVersion } from '../../services/updater'

export function registerUpdateHandlers(mainWindow: BrowserWindow, gate: StartupUpdateGate): void {
  ipcMain.handle(IPC_EVENTS.APP_GET_VERSION, async () => {
    return getLocalVersion()
  })

  ipcMain.handle(IPC_EVENTS.UPDATE_CHECK, async (_event, isStartupCheck?: boolean) => {
    if (isStartupCheck !== true) return checkForUpdate(false)
    if (!gate.beginCheck()) return checkForUpdate(true)
    let promptOnStartup = false
    try {
      const result = await checkForUpdate(true)
      promptOnStartup = result.promptOnStartup === true
      return result
    } finally {
      gate.finishCheck(promptOnStartup)
    }
  })

  ipcMain.handle(UPDATE_STARTUP_CONTINUE_IPC, async () => {
    gate.open()
  })

  ipcMain.handle(IPC_EVENTS.UPDATE_DOWNLOAD_INSTALL, async () => {
    return downloadAndInstall(mainWindow)
  })
}
