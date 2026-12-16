/**
 * TikTok - Comment seeding: hằng số và hàm chuẩn hoá dùng chung (main + renderer + lõi engine).
 * Phương án: docs/TIKTOK_COMMENT_SEEDING_PLAN.md. Số đo TikTok web ở mục 3.5 (đợt 0, 11/12/2026).
 */
import { normalizeTiktokCollectSettings, type TiktokCollectSettings } from './tiktokCollect'

export const TIKTOK_PLATFORM = 'tiktok'
export const TIKTOK_COMMENT_SEEDING_ACTION_ID = 'tiktok_comment_seeding'
export const TIKTOK_COMMENT_ACTION_CODE = 'tiktok_comment'
export const TIKTOK_LIKE_ACTION_CODE = 'tiktok_like'
/** Kênh mẫu nội dung riêng của TikTok (anh chốt 11/12/2026, không dùng chung `facebook_comment`). */
export const TIKTOK_COMMENT_CONTENT_CHANNEL = 'tiktok_comment'
/** Setting bật cho khách, cùng dạng `web_post.campaigns` (anh chốt 11/12/2026). */
export const TIKTOK_CAMPAIGNS_SETTING_KEY = 'tiktok.campaigns'
export const TIKTOK_MAX_COMMENTS_SETTING_KEY = 'tiktok.max_comments'
export const TIKTOK_COMMENT_MAX_CHARS_SETTING_KEY = 'tiktok.comment_max_chars'

/** Bộ đếm ô comment trên TikTok web ghi "/2200" (đợt 0, 11/12/2026). */
export const TIKTOK_COMMENT_PLATFORM_MAX_CHARS = 2200

export const TIKTOK_WEB_ORIGIN = 'https://www.tiktok.com'

/** Mã thao tác TikTok dùng để kiểm quyền khi không có thông tin nền tảng. */
export const TIKTOK_ACTION_CODES: readonly string[] = [TIKTOK_COMMENT_ACTION_CODE, TIKTOK_LIKE_ACTION_CODE, 'tiktok_message']

export function isTiktokActionCode(code: string | null | undefined): boolean {
  return TIKTOK_ACTION_CODES.includes(String(code || '').trim())
}

/** Trần mặc định ô "Số video cần comment" khi DB chưa có / đọc hỏng tiktok.max_comments (như facebook.max_comments). */
export const TIKTOK_DEFAULT_MAX_COMMENTS = 20

export interface TiktokLimits {
  /** Trần ô "Số video cần comment trên mỗi tài khoản / từ khoá". */
  maxComments: number
  /** Độ dài comment tối đa (ký tự Unicode) để form hỏi "Sửa giúp / Vẫn lưu" và bộ chạy cắt bớt. */
  commentMaxChars: number
  /** Giá trị tạm khi chưa có tiktok.message_max_chars. */
  messageMaxChars: number
}

export interface TiktokSetting {
  mode: 'all' | 'orgs'
  organizationIds: number[]
}

/** tiktok.campaigns: {"mode": "all"} hoặc {"organizationIds": [...]}; JSON hỏng / thiếu = không tổ chức nào (khớp aka_agent_tiktok_org_enabled). */
export function parseTiktokSetting(raw: unknown): TiktokSetting {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw) } catch { value = null }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { mode: 'orgs', organizationIds: [] }
  const record = value as Record<string, unknown>
  if (record.mode === 'all') return { mode: 'all', organizationIds: [] }
  const ids = Array.isArray(record.organizationIds)
    ? record.organizationIds.map(item => Number(typeof item === 'string' ? item.trim() : item)).filter(item => Number.isSafeInteger(item) && item > 0)
    : []
  return { mode: 'orgs', organizationIds: ids.filter((id, index) => ids.indexOf(id) === index) }
}

export function tiktokCoversOrganization(setting: TiktokSetting, organizationId: number | null | undefined): boolean {
  if (!Number.isSafeInteger(Number(organizationId)) || Number(organizationId) <= 0) return false
  return setting.mode === 'all' || setting.organizationIds.includes(Number(organizationId))
}

export function parseTiktokLimits(maxComments: unknown, commentMaxChars: unknown, messageMaxChars?: unknown): TiktokLimits {
  const toInt = (value: unknown, min: number, max: number, fallback: number) => {
    const num = Number(typeof value === 'string' ? value.trim() : value)
    return Number.isSafeInteger(num) && num >= min && num <= max ? num : fallback
  }
  return {
    maxComments: toInt(maxComments, 1, 500, TIKTOK_DEFAULT_MAX_COMMENTS),
    commentMaxChars: toInt(commentMaxChars, 1, TIKTOK_COMMENT_PLATFORM_MAX_CHARS, TIKTOK_COMMENT_PLATFORM_MAX_CHARS),
    messageMaxChars: toInt(messageMaxChars, 1, Number.MAX_SAFE_INTEGER, 1000)
  }
}

export function isTiktokPlatform(platform: string | null | undefined): boolean {
  return String(platform || '').trim().toLowerCase() === TIKTOK_PLATFORM
}

export function isTiktokCommentSeedingAction(actionId: string | null | undefined): boolean {
  return String(actionId || '').trim() === TIKTOK_COMMENT_SEEDING_ACTION_ID
}

/** Nguồn video ("Comment theo"), mục 2.2 của phương án. */
export type TiktokSeedingSource = 'accounts' | 'keyword_accounts' | 'keyword_videos'
export const TIKTOK_SEEDING_SOURCES: readonly TiktokSeedingSource[] = ['accounts', 'keyword_accounts', 'keyword_videos']

export function normalizeTiktokSeedingSource(value: unknown): TiktokSeedingSource {
  return TIKTOK_SEEDING_SOURCES.includes(value as TiktokSeedingSource) ? value as TiktokSeedingSource : 'accounts'
}

export function tiktokSourceUsesKeywords(source: TiktokSeedingSource): boolean {
  return source !== 'accounts'
}

/** Tên tài khoản TikTok: chữ, số, `_`, `.`; 2–24 ký tự; không kết thúc bằng dấu chấm. */
const USERNAME_BODY = /^[a-z0-9_.]{2,24}$/
const TIKTOK_HOST = /^(?:[a-z0-9-]+\.)*tiktok\.com$/i
const SHORT_LINK_HOST = /^(?:vm|vt)\.tiktok\.com$/i

export type TiktokUsernameRejection = 'empty' | 'short_link' | 'not_tiktok' | 'invalid'

export type TiktokUsernameResult =
  | { ok: true; username: string }
  | { ok: false; reason: TiktokUsernameRejection }

function cleanUsername(raw: string): string | null {
  const value = raw.replace(/^@+/, '').trim().toLowerCase()
  if (!USERNAME_BODY.test(value) || value.endsWith('.')) return null
  return value
}

export function parseTiktokUrl(raw: string): URL | null {
  const text = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`
  try {
    const url = new URL(text)
    return TIKTOK_HOST.test(url.hostname) ? url : null
  } catch {
    return null
  }
}

function looksLikeUrl(raw: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || /^(?:www\.|m\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\//i.test(raw) || /tiktok\.com/i.test(raw)
}

/**
 * Một dòng của danh sách tài khoản (nguồn "Bài mới của danh sách tài khoản") về `@username` chữ thường.
 * Nhận `@shop`, `shop`, link trang tài khoản hoặc link video của tài khoản; link rút gọn vm.tiktok.com không đọc được
 * mà không mở trang nên bị loại kèm lý do.
 */
export function normalizeTiktokUsername(value: unknown): TiktokUsernameResult {
  const raw = String(value ?? '').trim()
  if (!raw) return { ok: false, reason: 'empty' }
  if (looksLikeUrl(raw)) {
    const url = parseTiktokUrl(raw)
    if (!url) return { ok: false, reason: 'not_tiktok' }
    if (SHORT_LINK_HOST.test(url.hostname)) return { ok: false, reason: 'short_link' }
    const match = url.pathname.match(/^\/@([^/]+)/)
    const username = match ? cleanUsername(decodeURIComponent(match[1])) : null
    return username ? { ok: true, username: `@${username}` } : { ok: false, reason: 'invalid' }
  }
  if (/\s/.test(raw)) return { ok: false, reason: 'invalid' }
  const username = cleanUsername(raw)
  return username ? { ok: true, username: `@${username}` } : { ok: false, reason: 'invalid' }
}

export function tiktokProfileUrl(username: string): string {
  return `${TIKTOK_WEB_ORIGIN}/@${String(username).replace(/^@+/, '')}`
}

/** Câu báo khi bấm "Kiểm tra đăng nhập" mà tài khoản còn bị TikTok bắt giải captcha (hai câu TT01 anh duyệt 11/12/2026). */
export function tiktokCaptchaHelpText(accountName: string): string {
  return `❌ ${accountName}: TikTok yêu cầu giải captcha để xác minh tài khoản. Mở trình duyệt của tài khoản, giải captcha trên TikTok rồi bấm Kiểm tra đăng nhập.`
}

export type TiktokPostKind = 'video' | 'photo'

export type TiktokPostRef = { username: string; postId: string; kind: TiktokPostKind }

/** Link video / bài ảnh `/@user/video/<id>` hoặc `/@user/photo/<id>`. */
export function parseTiktokPostUrl(value: unknown): TiktokPostRef | null {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  const url = parseTiktokUrl(raw)
  if (!url) return null
  const match = url.pathname.match(/^\/@([^/]+)\/(video|photo)\/(\d{8,25})(?:\/|$)/)
  if (!match) return null
  const username = cleanUsername(decodeURIComponent(match[1]))
  if (!username) return null
  return { username: `@${username}`, postId: match[3], kind: match[2] as TiktokPostKind }
}

export function tiktokPostUrl(ref: { username: string; postId: string; kind?: TiktokPostKind }): string {
  return `${TIKTOK_WEB_ORIGIN}/@${ref.username.replace(/^@+/, '')}/${ref.kind || 'video'}/${ref.postId}`
}

/** Mã video / comment của TikTok dịch phải 32 bit là thời điểm tạo (giây Unix); sai dạng thì null. */
export function tiktokIdUnixSeconds(id: unknown): number | null {
  const text = String(id ?? '').trim()
  if (!/^\d{8,25}$/.test(text)) return null
  const seconds = Number(BigInt(text) / BigInt(4294967296))
  return seconds > 1_400_000_000 && seconds < 4_000_000_000 ? seconds : null
}

/** Từ khoá tìm kiếm: bỏ khoảng trắng thừa; trống thì null. */
export function normalizeTiktokKeyword(value: unknown): string | null {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, 100) : null
}

/**
 * Nội dung comment trước khi gõ: TikTok web gửi ngay khi nhấn Enter, nên mọi xuống dòng thành một khoảng trắng.
 * Cắt theo số ký tự Unicode (emoji không bị cắt đôi).
 */
export function normalizeTiktokCommentText(value: unknown, maxChars = TIKTOK_COMMENT_PLATFORM_MAX_CHARS): string {
  const text = String(value ?? '').replace(/\r\n?|\n|\u2028|\u2029/g, ' ').replace(/[ \t\u00a0]{2,}/g, ' ').trim()
  const limit = Math.max(1, Math.min(Math.trunc(maxChars) || TIKTOK_COMMENT_PLATFORM_MAX_CHARS, TIKTOK_COMMENT_PLATFORM_MAX_CHARS))
  const chars = Array.from(text)
  return chars.length > limit ? chars.slice(0, limit).join('').trim() : text
}

export function tiktokCommentLength(value: unknown): number {
  return Array.from(String(value ?? '')).length
}

/** Câu hỏi lúc lưu khi một nội dung comment dài hơn trần (mục 2.12); null = không có nội dung nào quá dài. `variants` đã bung spin dài nhất. */
export function tiktokCommentTooLongQuestion(variants: readonly string[], maxChars: number): string | null {
  const index = variants.findIndex(variant => tiktokCommentLength(variant) > maxChars)
  if (index < 0) return null
  return `Nội dung comment thứ ${index + 1} dài ${tiktokCommentLength(variants[index]).toLocaleString('vi-VN')} ký tự, quá giới hạn ${maxChars.toLocaleString('vi-VN')} ký tự của TikTok. Phần thừa sẽ bị cắt khi comment.`
}

// SĐT / email trong phần giới thiệu: src/shared/tiktokCollect.ts (dùng chung với phần lấy data).
export { extractTiktokBioContacts, type TiktokBioContacts } from './tiktokCollect'

/** Cài đặt riêng TikTok của chiến dịch (`extraSettings.tiktokSeeding`), mục 2.2 / 2.5 của phương án. */
export interface TiktokSeedingSettings {
  source: TiktokSeedingSource
  /** Chỉ video đăng trong N ngày; 0 = không giới hạn. */
  maxVideoAgeDays: number
  /** Bỏ video ghim (trang tài khoản). */
  skipPinned: boolean
  /** Nguồn "tìm tài khoản": số tài khoản lấy trên mỗi từ khoá. */
  accountsPerKeyword: number
  /** Nguồn "tìm video": lượt xem tối thiểu. */
  minViews: number
  /** Lấy chủ các video đã comment đẩy vào Nhóm data (mục 2.7). */
  collect: TiktokCollectSettings
}

export const TIKTOK_MAX_VIDEO_AGE_DAYS = 365
export const TIKTOK_MAX_ACCOUNTS_PER_KEYWORD = 50

/** Mặc định "Chỉ video đăng trong … ngày": 7 với nguồn theo tài khoản / tìm tài khoản, 30 với tìm video (anh chốt 11/12). */
export function defaultTiktokMaxVideoAgeDays(source: TiktokSeedingSource): number {
  return source === 'keyword_videos' ? 30 : 7
}

function boundedInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(number)))
}

export function normalizeTiktokSeedingSettings(raw: unknown): TiktokSeedingSettings {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const source = normalizeTiktokSeedingSource(value.source)
  return {
    source,
    maxVideoAgeDays: boundedInteger(value.maxVideoAgeDays, 0, TIKTOK_MAX_VIDEO_AGE_DAYS, defaultTiktokMaxVideoAgeDays(source)),
    skipPinned: value.skipPinned !== false,
    accountsPerKeyword: boundedInteger(value.accountsPerKeyword, 1, TIKTOK_MAX_ACCOUNTS_PER_KEYWORD, 5),
    minViews: boundedInteger(value.minViews, 0, 1_000_000_000_000, 0),
    collect: normalizeTiktokCollectSettings(value.collect)
  }
}

/** Đổi giữa danh sách tài khoản và tìm theo từ khoá thì danh sách đang nhập không còn đúng loại (mục 2.2). */
export function tiktokSourceChangesTargetKind(from: TiktokSeedingSource, to: TiktokSeedingSource): boolean {
  return tiktokSourceUsesKeywords(from) !== tiktokSourceUsesKeywords(to)
}

/** Loại Nhóm data mà mỗi nguồn lấy làm danh sách (mục 2.3): tài khoản hoặc từ khoá (loại mới của V778). */
export const TIKTOK_PERSON_DATA_TYPE = 'tiktok_person' as const
export const TIKTOK_KEYWORD_DATA_TYPE = 'tiktok_search_keyword' as const

export function tiktokGroupDataTypeCode(source: TiktokSeedingSource): typeof TIKTOK_PERSON_DATA_TYPE | typeof TIKTOK_KEYWORD_DATA_TYPE {
  return tiktokSourceUsesKeywords(source) ? TIKTOK_KEYWORD_DATA_TYPE : TIKTOK_PERSON_DATA_TYPE
}

/** Loại chiến dịch TikTok khai báo cả hai loại Nhóm data; form chỉ giữ loại của nguồn đang chọn. Loại chiến dịch khác giữ nguyên. */
export function narrowTiktokActionDataTypes<T extends { id: string; dataTypes?: ReadonlyArray<{ dataTypeCode: string }> }>(
  action: T, source: TiktokSeedingSource
): T {
  if (action.id !== TIKTOK_COMMENT_SEEDING_ACTION_ID || !Array.isArray(action.dataTypes)) return action
  return { ...action, dataTypes: action.dataTypes.filter(item => item.dataTypeCode === tiktokGroupDataTypeCode(source)) }
}

/** DB đã cho chiến dịch TikTok chạy bằng Nhóm data (V778) hay chưa; chưa thì form không hiện lựa chọn này. */
export function tiktokActionTakesDataGroups(action: { dataTypes?: ReadonlyArray<{ dataTypeCode: string; canTarget?: boolean }> }): boolean {
  return (action.dataTypes || []).some(item => item.dataTypeCode === TIKTOK_KEYWORD_DATA_TYPE && item.canTarget !== false)
}

export type TiktokTargetRejection = TiktokUsernameRejection

/** Lý do một dòng tài khoản bị loại (anh duyệt 11/12/2026), dùng ở ô nhập của form và lúc nhập file vào Nhóm data. */
export const TIKTOK_TARGET_REJECTION_TEXT: Record<TiktokTargetRejection, string> = {
  empty: 'dòng trống',
  short_link: 'link rút gọn, hãy dán link trang tài khoản',
  not_tiktok: 'không phải link TikTok',
  invalid: 'không đọc được tài khoản TikTok'
}

export interface TiktokTargetRows {
  /** Dòng data sẽ lưu: tài khoản `@username` hoặc từ khoá (cả `name` lẫn `uid`). */
  rows: Array<{ name: string; uid: string }>
  /** Dòng bị loại (không tính dòng trống, dòng trùng). */
  rejected: Array<{ line: number; text: string; reason: TiktokTargetRejection }>
  /** Số dòng trùng đã bỏ. */
  duplicates: number
}

/** Danh sách data nhập ở form: mỗi dòng một tài khoản (nguồn "theo tài khoản") hoặc một từ khoá; bỏ trùng, giữ thứ tự. */
export function parseTiktokTargetRows(source: TiktokSeedingSource, text: unknown): TiktokTargetRows {
  const result: TiktokTargetRows = { rows: [], rejected: [], duplicates: 0 }
  const seen = new Set<string>()
  const lines = String(text ?? '').split(/\r\n?|\n/)
  lines.forEach((line, index) => {
    const raw = line.trim()
    if (!raw) return
    let value: string | null
    if (tiktokSourceUsesKeywords(source)) {
      value = normalizeTiktokKeyword(raw)
    } else {
      const parsed = normalizeTiktokUsername(raw)
      if (!parsed.ok) {
        if (parsed.reason !== 'empty') result.rejected.push({ line: index + 1, text: raw.slice(0, 200), reason: parsed.reason })
        return
      }
      value = parsed.username
    }
    if (!value) return
    const key = value.toLowerCase()
    if (seen.has(key)) {
      result.duplicates += 1
      return
    }
    seen.add(key)
    result.rows.push({ name: value, uid: value })
  })
  return result
}

/** Dòng data đã lưu → chữ trong ô nhập (mở lại nháp / nhân bản chiến dịch). */
export function formatTiktokTargetRows(rows: ReadonlyArray<{ name?: string | null; uid?: string | null }>): string {
  return rows.map(row => String(row.uid || row.name || '').trim()).filter(Boolean).join('\n')
}
