/**
 * Hỏi khách mã an toàn khi trang đăng tin đòi (Alonhadat): bộ chạy gửi ảnh mã lên cửa sổ chính, khách gõ mã ("Gửi tin") hoặc "Để sau".
 * Anh chốt 06/12/2026 (phương án mục 9a câu 6): app hiện ảnh mã để khách gõ, không tự đọc mã. Không có cửa sổ (App Server), cửa sổ đã
 * đóng, khách bấm "Để sau", hết giờ hay lượt bị dừng thì trả null: bộ chạy giữ tin lại và thử lại sau.
 */
import { randomUUID } from 'node:crypto'
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import {
  LISTING_CAPTCHA_ANSWER, LISTING_CAPTCHA_CLOSE_EVENT, LISTING_CAPTCHA_EVENT, LISTING_CAPTCHA_WAIT_MS, type ListingCaptchaPrompt
} from '../../shared/listingPostRun'

interface Pending { resolve(code: string | null): void }

let window: BrowserWindow | null = null
const pending = new Map<string, Pending>()
const MAX_IMAGE_CHARS = 400_000

function usable(win: BrowserWindow | null): win is BrowserWindow {
  return !!win && !win.isDestroyed() && !win.webContents.isDestroyed()
}

/** Đăng ký cửa sổ nhận câu hỏi và kênh trả lời (gọi một lần khi tạo cửa sổ chính). */
export function registerListingCaptchaPrompt(mainWindow: BrowserWindow): void {
  window = mainWindow
  ipcMain.removeHandler(LISTING_CAPTCHA_ANSWER)
  ipcMain.handle(LISTING_CAPTCHA_ANSWER, (event: IpcMainInvokeEvent, requestId: unknown, code: unknown) => {
    if (!usable(window) || event.sender !== window.webContents) return false
    const item = typeof requestId === 'string' ? pending.get(requestId) : undefined
    if (!item) return false
    const text = typeof code === 'string' ? code.trim().slice(0, 20) : ''
    item.resolve(text || null)
    return true
  })
  mainWindow.on('closed', () => {
    for (const item of pending.values()) item.resolve(null)
    if (window === mainWindow) window = null
  })
}

export interface ListingCaptchaRequest extends Omit<ListingCaptchaPrompt, 'requestId' | 'expiresAt'> {}

export function askListingCaptcha(request: ListingCaptchaRequest, signal: AbortSignal, waitMs = LISTING_CAPTCHA_WAIT_MS): Promise<string | null> {
  const win = window
  if (!usable(win) || signal.aborted || !/^data:image\/(png|jpeg);base64,/.test(request.image) || request.image.length > MAX_IMAGE_CHARS) {
    return Promise.resolve(null)
  }
  const requestId = randomUUID()
  return new Promise<string | null>(resolve => {
    let done = false
    const finish = (code: string | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      pending.delete(requestId)
      if (usable(win)) win.webContents.send(LISTING_CAPTCHA_CLOSE_EVENT, requestId)
      resolve(code)
    }
    const onAbort = () => finish(null)
    const timer = setTimeout(() => finish(null), waitMs)
    signal.addEventListener('abort', onAbort, { once: true })
    pending.set(requestId, { resolve: finish })
    const prompt: ListingCaptchaPrompt = { ...request, requestId, expiresAt: Date.now() + waitMs }
    win.webContents.send(LISTING_CAPTCHA_EVENT, prompt)
    // Cửa sổ đang thu nhỏ / ở sau: nháy biểu tượng để khách thấy (không tự đưa cửa sổ lên trước).
    if (!win.isFocused()) win.flashFrame(true)
  })
}
