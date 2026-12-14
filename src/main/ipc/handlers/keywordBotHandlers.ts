import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { KEYWORD_BOT_IPC_CALL, KEYWORD_BOT_IPC_STATE, type KeywordBotCallResult, type KeywordBotStates } from '../../../shared/keywordBot'
import { getCurrentUser } from '../../data/currentUser'
import { createDesktopKeywordBot, type DesktopKeywordBot } from '../../services/keywordBot/keywordBotHost'
import type { ProxyRuntimeService } from '../../services/proxyRuntimeService'

const hasFacebookEntitlement = (): boolean => {
  const entitlements = getCurrentUser()?.entitlements
  return entitlements?.facebookCore === true || entitlements?.facebookFanpage === true
}

/** Có gói Facebook hoặc tổ chức bật TikTok (tiktok.campaigns, chốt lúc đăng nhập). DB vẫn quyết kênh nào mở cho nhân viên. */
const canUseKeywordBot = (): boolean => hasFacebookEntitlement() || getCurrentUser()?.tiktokEnabled === true

/**
 * Bot từ khoá (V692): một kênh `keyword-bot:call` nhận `{ action, payload }` cho trang cài đặt, trả `KeywordBotCallResult`, không ném lỗi; bộ chạy
 * báo trạng thái từng tài khoản qua `keyword-bot:state`. `sync()` bật / tắt bộ chạy theo phiên, gói Facebook và cờ TikTok.
 */
export function registerKeywordBotHandlers(mainWindow: BrowserWindow, options: {
  proxyRuntime: Pick<ProxyRuntimeService, 'isAccountSessionPrepared'>
  canStartWork: () => boolean
}): DesktopKeywordBot & { sync(): void } {
  const bot = createDesktopKeywordBot({
    ...options,
    active: canUseKeywordBot,
    onStates: (states: KeywordBotStates) => {
      try {
        if (!mainWindow.isDestroyed()) mainWindow.webContents.send(KEYWORD_BOT_IPC_STATE, states)
      } catch {
        // Cửa sổ có thể đã đóng
      }
    }
  })
  ipcMain.handle(KEYWORD_BOT_IPC_CALL, async (event: IpcMainInvokeEvent, request: unknown): Promise<KeywordBotCallResult> => {
    if (event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
      throw new Error('Yêu cầu không hợp lệ.')
    }
    if (!getCurrentUser()) return { ok: false, code: 'no_session', message: 'Vui lòng đăng nhập lại.' }
    const input = request && typeof request === 'object' && !Array.isArray(request) ? request as Record<string, unknown> : {}
    return bot.call(input.action, input.payload)
  })
  return {
    ...bot,
    sync() {
      if (canUseKeywordBot()) bot.runtime.start()
      else void bot.runtime.stop()
    }
  }
}
