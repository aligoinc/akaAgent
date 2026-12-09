import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import {
  LISTING_POST_IPC, isListingPostIpcAction, type ListingAiTurnRequest, type ListingLinkReadRequest, type ListingPostAccess, type ListingPostIpcResult, type ListingSaveRequest,
  type ListingUpdateRequest
} from '../../../shared/listingPost'
import { getCurrentUser } from '../../data/currentUser'
import {
  ListingPostError, deleteListingFormDraft, getListingPost, getListingSiteSpecs, latestListingFormDraft, saveListingFormDraft
} from '../../data/repositories/listingPostRepository'
import { ListingSaveError, findListingHistory, getListingGroup, saveListingPost, updateListingPost } from '../../services/listingPostService'
import { ListingAiError, runListingAiTurn } from '../../services/listingPostAiService'
import { ListingLinkError, readListingLink } from '../../services/listingLinkReader'
import { registerListingCaptchaPrompt } from '../../services/listingCaptchaPrompt'
import { ListingPrecheckError, createDesktopListingPrecheckDeps, runListingPrecheck, type ListingPrecheckDeps } from '../../services/listingPrecheckService'
import type { ListingPrecheckRequest } from '../../../shared/listingPostPrecheck'
import type { ListingHistoryRequest } from '../../../shared/listingPost'
import type { ProxyRuntimeService } from '../../services/proxyRuntimeService'

/** Lượt AI đang chạy của cửa sổ: lượt mới huỷ lượt cũ (khách gửi tiếp khi aka đang đọc). */
let aiTurn: AbortController | null = null
/** Link đang đọc: lượt gửi mới huỷ lượt đọc cũ. */
let linkRead: AbortController | null = null
const MAX_PAYLOAD_CHARS = 40_000_000
/** Kiểm trên trang lúc soạn tin: mỗi trang một lượt, lượt mới (khách vừa sửa địa chỉ) huỷ lượt cũ. */
const precheckRuns = new Map<string, AbortController>()
let precheckDeps: Promise<ListingPrecheckDeps> | null = null

/** Gọi sau khi có ProxyRuntimeService (handlers.ts): bước kiểm trên trang cần áp proxy của tài khoản. */
export function configureListingPrecheck(proxyRuntime: ProxyRuntimeService): void {
  precheckDeps = createDesktopListingPrecheckDeps({ proxyRuntime })
}

function failure(error: unknown, action: string): ListingPostIpcResult {
  if (error instanceof ListingPostError) return { ok: false, code: error.code, message: error.message }
  if (error instanceof ListingSaveError) return { ok: false, code: 'invalid', message: error.message }
  if (error instanceof ListingAiError) return { ok: false, code: 'ai_unavailable', message: error.message }
  if (error instanceof ListingLinkError) return { ok: false, code: 'link_unreadable', message: error.message }
  if (error instanceof ListingPrecheckError) return { ok: false, code: 'invalid', message: error.message }
  if (error instanceof Error && error.name === 'AbortError') return { ok: false, code: 'cancelled', message: 'Đã huỷ.' }
  console.warn(`[listing-post] ${action} thất bại:`, error instanceof Error ? error.message : error)
  return { ok: false, code: 'unavailable', message: error instanceof Error && error.message ? error.message : 'Không thực hiện được. Vui lòng thử lại.' }
}

/**
 * Form Đăng tin BĐS (V738): một kênh, trả `{ok,data}|{ok:false,code,message}` (không ném lỗi). Quyền và dữ liệu do RPC / dịch vụ kiểm;
 * ở đây chặn cửa sổ lạ, lệnh lạ, payload quá lớn.
 */
export function registerListingPostHandlers(mainWindow: BrowserWindow): void {
  registerListingCaptchaPrompt(mainWindow)
  ipcMain.handle(LISTING_POST_IPC, async (event: IpcMainInvokeEvent, action: unknown, payload: unknown): Promise<ListingPostIpcResult> => {
    if (event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
      return { ok: false, code: 'forbidden', message: 'Không có quyền.' }
    }
    if (!isListingPostIpcAction(action)) return { ok: false, code: 'invalid', message: 'Lệnh không hợp lệ.' }
    const body = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload as Record<string, unknown> : {}
    try {
      if (JSON.stringify(body).length > MAX_PAYLOAD_CHARS) return { ok: false, code: 'invalid', message: 'Dữ liệu gửi quá lớn.' }
      const user = getCurrentUser()
      if (!user) return { ok: false, code: 'no_session', message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' }
      switch (action) {
        case 'access': {
          const data: ListingPostAccess = { enabled: user.webPostEnabled === true, autoPost: user.webPostAutoPost === true, limits: user.webPostLimits!, specs: getListingSiteSpecs() }
          return { ok: true, data }
        }
        case 'draft_latest': return { ok: true, data: await latestListingFormDraft() }
        case 'draft_save': return { ok: true, data: await saveListingFormDraft(typeof body.id === 'string' ? body.id : null, (body.data || {}) as Record<string, unknown>) }
        case 'draft_delete':
          await deleteListingFormDraft(String(body.id || ''))
          return { ok: true, data: null }
        case 'get': return { ok: true, data: await getListingPost(Math.floor(Number(body.id))) }
        case 'save': return { ok: true, data: await saveListingPost(body as unknown as ListingSaveRequest) }
        case 'group': return { ok: true, data: await getListingGroup(Math.floor(Number(body.campaignId))) }
        case 'history': return { ok: true, data: await findListingHistory(body as unknown as ListingHistoryRequest) }
        case 'update': return { ok: true, data: await updateListingPost(body as unknown as ListingUpdateRequest) }
        case 'read_link': {
          if (user.webPostEnabled !== true) return { ok: false, code: 'forbidden', message: 'Tính năng này chưa được kích hoạt hoặc đã hết hạn.' }
          linkRead?.abort()
          const controller = new AbortController()
          linkRead = controller
          try {
            return { ok: true, data: await readListingLink(body as unknown as ListingLinkReadRequest, controller.signal) }
          } finally {
            if (linkRead === controller) linkRead = null
          }
        }
        case 'precheck': {
          if (user.webPostEnabled !== true) return { ok: false, code: 'forbidden', message: 'Tính năng này chưa được kích hoạt hoặc đã hết hạn.' }
          if (!precheckDeps) return { ok: false, code: 'unavailable', message: 'Chưa kiểm tra được trên trang.' }
          const siteKey = String(body.site || '')
          precheckRuns.get(siteKey)?.abort()
          const controller = new AbortController()
          precheckRuns.set(siteKey, controller)
          try {
            return { ok: true, data: await runListingPrecheck(body as unknown as ListingPrecheckRequest, controller.signal, await precheckDeps) }
          } finally {
            if (precheckRuns.get(siteKey) === controller) precheckRuns.delete(siteKey)
          }
        }
        case 'ai_turn': {
          aiTurn?.abort()
          const controller = new AbortController()
          aiTurn = controller
          try {
            return { ok: true, data: await runListingAiTurn(body as unknown as ListingAiTurnRequest, controller.signal) }
          } finally {
            if (aiTurn === controller) aiTurn = null
          }
        }
      }
    } catch (error) {
      return failure(error, action)
    }
  })
}
