import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import {
  AI_ASSISTANT_DESKTOP_IPC, AI_ASSISTANT_DESKTOP_UNAVAILABLE, aiAssistantDesktopMessage, isAiAssistantDesktopRequest,
  type AiAssistantDesktopResult, type AiAssistantDesktopUpload
} from '../../../shared/aiAssistantDesktop'
import { getCurrentUser } from '../../data/currentUser'
import { desktopSession } from '../../data/supabaseClient'
import { AI_ASSISTANT_API_URL, AiAssistantUploadTickets, callAiAssistantApi, uploadAiAssistantAttachment } from '../../services/aiAssistantApi'

const denied = (): AiAssistantDesktopResult => ({ ok: false, status: 401, code: 'access_denied', message: aiAssistantDesktopMessage('access_denied') })
const invalid = (): AiAssistantDesktopResult => ({ ok: false, status: 400, code: 'ai_assistant_invalid_request', message: aiAssistantDesktopMessage('ai_assistant_invalid_request') })

/**
 * Trợ lý aka (docs/AKA_ASSISTANT_DESKTOP_PLAN.md). Hai kênh, trả kết quả thay vì ném lỗi:
 * `ai-assistant:call` chuyển một yêu cầu đã kiểm đường tới API Web; `ai-assistant:upload` PUT tệp lên đường vé vừa cấp.
 * Nhân viên / tổ chức do API lấy từ token phiên; đổi người đăng nhập thì quên các vé tải tệp cũ.
 */
export function registerAiAssistantHandlers(mainWindow: BrowserWindow): void {
  const tickets = new AiAssistantUploadTickets()
  let ticketOwner: number | null = null
  const fromMainWindow = (event: IpcMainInvokeEvent) =>
    event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame
  const currentStaff = (): number | null => {
    const user = getCurrentUser()
    if (!user) return null
    if (ticketOwner !== user.staffId) {
      tickets.clear()
      ticketOwner = user.staffId
    }
    return user.staffId
  }

  ipcMain.handle(AI_ASSISTANT_DESKTOP_IPC.call, async (event, request: unknown): Promise<AiAssistantDesktopResult> => {
    if (!fromMainWindow(event) || currentStaff() === null) return denied()
    if (!isAiAssistantDesktopRequest(request)) return invalid()
    try {
      return await callAiAssistantApi({
        url: AI_ASSISTANT_API_URL, token: signal => desktopSession.token(signal), fetch: (...args) => fetch(...args)
      }, request, tickets)
    } catch (error) {
      console.warn(`[ai-assistant] ${request.method} ${request.path.split('?')[0]} unexpected failure: ${error instanceof Error ? error.name : typeof error}`)
      return { ok: false, status: 0, code: AI_ASSISTANT_DESKTOP_UNAVAILABLE, message: aiAssistantDesktopMessage(AI_ASSISTANT_DESKTOP_UNAVAILABLE) }
    }
  })

  ipcMain.handle(AI_ASSISTANT_DESKTOP_IPC.upload, async (event, upload: unknown): Promise<AiAssistantDesktopResult> => {
    if (!fromMainWindow(event) || currentStaff() === null) return denied()
    if (!upload || typeof upload !== 'object') return invalid()
    return uploadAiAssistantAttachment({ fetch: (...args) => fetch(...args) }, upload as AiAssistantDesktopUpload, tickets)
  })
}
