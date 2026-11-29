// Dấu "tài khoản đang ở danh tính Page" của engine v2 Facebook (phương án mục 7.6): ghi trên máy trước khi workflow đổi sang Page, xoá
// khi đã đổi về. App tắt giữa chừng thì lượt kế tiếp của tài khoản đổi về trước khi nhận data, không chạy dưới danh tính sai.
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

export interface FacebookIdentityMarker {
  campaignId: number
  workflowId: number
  originalIdentityName: string
  /** V663: danh tính ban đầu là Page hay trang cá nhân; null khi không biết (code block trước V663, dấu ghi bởi bản app cũ). */
  originalIdentityIsPage?: boolean | null
  /** Số lượt mở mà việc chuyển về theo dấu này đã hỏng (FB07). Đủ FACEBOOK_IDENTITY_MARKER_MAX_FAILURES thì bỏ dấu. */
  restoreFailures?: number
}

/**
 * Dấu được giữ lại sau lượt chuyển về hỏng để lượt kế thử lại (29/11/2026). Hỏng đủ số lượt này thì bỏ dấu, để một dấu không còn chuyển
 * về được (khách đổi tên trang cá nhân, bỏ quyền…) không khoá tài khoản mãi ở FB07: sau đó tài khoản chạy tiếp như trước khi có dấu.
 */
export const FACEBOOK_IDENTITY_MARKER_MAX_FAILURES = 2

const written = new Map<number, string>()

function file(accountId: number): string {
  return path.join(app.getPath('userData'), 'local-data', 'engine-facebook-identity', `${accountId}.json`)
}

export function writeFacebookIdentityMarker(accountId: number, marker: FacebookIdentityMarker): void {
  if (!marker.originalIdentityName) return
  const text = JSON.stringify(marker)
  if (written.get(accountId) === text) return
  try {
    fs.mkdirSync(path.dirname(file(accountId)), { recursive: true })
    fs.writeFileSync(file(accountId), text, 'utf8')
    written.set(accountId, text)
  } catch (error) {
    console.warn('[CampaignEngine] Không ghi được dấu danh tính Page:', error)
  }
}

export function readFacebookIdentityMarker(accountId: number): FacebookIdentityMarker | null {
  try {
    const raw = JSON.parse(fs.readFileSync(file(accountId), 'utf8')) as Partial<FacebookIdentityMarker>
    const campaignId = Number(raw.campaignId), workflowId = Number(raw.workflowId)
    const originalIdentityName = String(raw.originalIdentityName ?? '').trim()
    if (!Number.isSafeInteger(campaignId) || !Number.isSafeInteger(workflowId) || !originalIdentityName) return null
    const originalIdentityIsPage = typeof raw.originalIdentityIsPage === 'boolean' ? raw.originalIdentityIsPage : null
    const restoreFailures = Number.isSafeInteger(raw.restoreFailures) && Number(raw.restoreFailures) > 0 ? Number(raw.restoreFailures) : 0
    return { campaignId, workflowId, originalIdentityName, originalIdentityIsPage, ...(restoreFailures ? { restoreFailures } : {}) }
  } catch {
    return null
  }
}

export function clearFacebookIdentityMarker(accountId: number): void {
  written.delete(accountId)
  try { fs.rmSync(file(accountId), { force: true }) } catch { /* không có thì thôi */ }
}

/** Lượt mở vừa không chuyển về được theo dấu (FB07): giữ dấu cho lượt kế thử lại, hỏng đủ số lượt thì bỏ dấu. Trả true khi dấu còn giữ. */
export function recordFacebookIdentityRestoreFailure(accountId: number, marker: FacebookIdentityMarker): boolean {
  const restoreFailures = (marker.restoreFailures ?? 0) + 1
  if (restoreFailures >= FACEBOOK_IDENTITY_MARKER_MAX_FAILURES) {
    clearFacebookIdentityMarker(accountId)
    return false
  }
  writeFacebookIdentityMarker(accountId, { ...marker, restoreFailures })
  return true
}
