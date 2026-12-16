import type { CampaignDraftPayload } from '../../../shared/campaignDrafts'

/**
 * Nháp của Tạo nhanh, lưu trên máy (localStorage), không ghi DB (docs/UI_UX_SPEED_PLAN.md mục D).
 * Mỗi nhân viên một nháp; lưu thành công, "Bỏ nháp" hoặc đóng mà không chọn giữ nháp thì xoá.
 */
const PREFIX = 'aka.quickCreate.draft.v1:'
/** Nháp quá lớn (danh sách rất dài) thì không giữ trên máy, tránh làm đầy bộ nhớ của trang. */
const MAX_BYTES = 2_000_000

export interface QuickCreateDraft { savedAt: string; payload: CampaignDraftPayload }

const key = (scope: string) => `${PREFIX}${scope}`

export function readQuickCreateDraft(scope: string | null): QuickCreateDraft | null {
  if (!scope) return null
  try {
    const value = JSON.parse(window.localStorage.getItem(key(scope)) || 'null') as QuickCreateDraft | null
    if (!value || typeof value.savedAt !== 'string' || !value.payload || typeof value.payload !== 'object') return null
    return value
  } catch {
    return null
  }
}

export function writeQuickCreateDraft(scope: string | null, payload: CampaignDraftPayload): string | null {
  if (!scope) return null
  try {
    const savedAt = new Date().toISOString()
    const text = JSON.stringify({ savedAt, payload })
    if (text.length > MAX_BYTES) return null
    window.localStorage.setItem(key(scope), text)
    return savedAt
  } catch {
    return null
  }
}

export function clearQuickCreateDraft(scope: string | null): void {
  if (!scope) return
  try { window.localStorage.removeItem(key(scope)) } catch { /* bộ nhớ trang không dùng được: bỏ qua */ }
}
