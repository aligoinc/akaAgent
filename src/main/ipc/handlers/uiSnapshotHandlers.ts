import { app, ipcMain, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import { UI_SNAPSHOT_IPC, type UiSnapshotRequest, type UiSnapshotResponse } from '../../../shared/uiSpeed'
import { getCurrentUser, getCurrentUserCredentials } from '../../data/currentUser'
import { getLocalLoginStore } from '../../services/localLoginService'
import { UiSnapshotStore } from '../../services/uiSnapshotStore'

export function registerUiSnapshotHandlers(window: BrowserWindow): UiSnapshotStore {
  const login = getLocalLoginStore()
  const snapshots = new UiSnapshotStore(join(app.getPath('userData'), 'local-data', 'ui-snapshots'), {
    currentUser: getCurrentUser,
    currentUsername: () => getCurrentUserCredentials()?.username ?? null,
    loginState: () => {
      const { loginOptions, rememberedLogin } = login.snapshot()
      return {
        autoLogin: loginOptions.autoLogin,
        rememberedUsername: loginOptions.rememberLogin && rememberedLogin?.hasCredential ? rememberedLogin.username : null
      }
    }
  })
  ipcMain.handle(UI_SNAPSHOT_IPC, async (event, request: UiSnapshotRequest): Promise<UiSnapshotResponse> => {
    try {
      if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
        return { ok: false, code: 'invalid_request', message: 'Yêu cầu không hợp lệ.' }
      }
      // peek can arrive before AUTH_BOOTSTRAP. Share its local file load only.
      if (request?.action === 'peek') await login.initialize()
      return await snapshots.call(request)
    } catch {
      return { ok: false, code: 'io_error', message: 'Không truy cập được danh sách đã lưu.' }
    }
  })
  return snapshots
}
