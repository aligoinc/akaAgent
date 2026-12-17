/**
 * Chiến dịch "TikTok - Tìm kiếm & tương tác" (docs/TIKTOK_SEARCH_CAMPAIGN_PLAN.md). Một data là một từ khoá (nguồn "Tìm theo từ khoá")
 * hoặc một link tài khoản / video (nguồn "Link có sẵn"). Trong chiến dịch: Kiêm comment (video), Kiêm nhắn tin (chủ tài khoản, chủ video),
 * Đưa vào Nhóm data. Anh chốt 17/12/2026: không bắt chọn việc nào (như Tìm kiếm data Facebook: kết quả xem ở tab "Data tìm được" + Excel);
 * bật cả comment lẫn nhắn tin mà một bên hết lượt thì chạy bên còn lượt.
 *
 * Dùng chung cho form (renderer) và bộ chạy (main). Cấu hình lưu ở extraSettings.tiktokSearch; nội dung comment ở extraSettings.commentContent,
 * nội dung tin nhắn ở content + images của chiến dịch (như "TikTok - Nhắn tin").
 */
import { TIKTOK_COMMENT_ACTION_CODE, TIKTOK_LIKE_ACTION_CODE, TIKTOK_MAX_VIDEO_AGE_DAYS, normalizeTiktokKeyword } from './tiktok'
import { normalizeTiktokCollectSettings, tiktokCollectSaveIssue, type TiktokCollectSettings, type TiktokOwnerRecord } from './tiktokCollect'
import { TIKTOK_MESSAGE_ACTION_CODE, parseTiktokMessageTargetRows, type TiktokMessageTargetRejection } from './tiktokMessage'

export const TIKTOK_SEARCH_ACTION_ID = 'tiktok_search'
export const TIKTOK_SEARCH_ACTION_NAME = 'TikTok - Tìm kiếm & tương tác'
/** Tên dòng Lịch sử hành động của data không comment / nhắn được gì (kết quả không gắn thao tác, như "Tìm data" của Facebook). */
export const TIKTOK_SEARCH_RESULT_NAME = 'Tìm kiếm TikTok'

export type TiktokSearchSource = 'links' | 'keywords'

export const TIKTOK_SEARCH_MAX_SUGGESTIONS = 8
export const TIKTOK_SEARCH_MAX_PER_KEYWORD = 50
export const TIKTOK_SEARCH_DESCRIPTION_MAX_CHARS = 1000

export interface TiktokSearchSettings {
  source: TiktokSearchSource
  /** Nguồn từ khoá: tìm tài khoản. */
  findAccounts: boolean
  /** Nguồn từ khoá: tìm video. */
  findVideos: boolean
  /** "Tìm thêm theo gợi ý của TikTok": số từ gợi ý lấy thêm cho mỗi từ khoá; 0 = không tìm thêm. */
  suggestCount: number
  accountsPerKeyword: number
  /** Chỉ áp cho tài khoản tìm được (anh chốt 17/12/2026). */
  minFollowers: number
  videosPerKeyword: number
  minViews: number
  /** Chỉ video đăng trong N ngày; 0 = không giới hạn. */
  maxVideoAgeDays: number
  /** Câu mô tả ở khung "aka gợi ý từ khoá"; cũng là điều kiện của AI lọc kết quả. */
  description: string
  /** "Bỏ kết quả không đúng mô tả (dùng AI)": không có mô tả thì không lọc. */
  aiFilter: boolean
  /** "Caption phải chứa 1 trong các từ khoá" (cách nhau dấu phẩy); '' = không lọc. */
  captionKeywords: string
  comment: boolean
  message: boolean
  collect: TiktokCollectSettings
}

function boundedInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(number)))
}

export function normalizeTiktokSearchSettings(raw: unknown): TiktokSearchSettings {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const source: TiktokSearchSource = value.source === 'keywords' ? 'keywords' : 'links'
  return {
    source,
    findAccounts: value.findAccounts !== false,
    findVideos: value.findVideos !== false,
    suggestCount: boundedInteger(value.suggestCount, 0, TIKTOK_SEARCH_MAX_SUGGESTIONS, 3),
    accountsPerKeyword: boundedInteger(value.accountsPerKeyword, 1, TIKTOK_SEARCH_MAX_PER_KEYWORD, 10),
    minFollowers: boundedInteger(value.minFollowers, 0, 1_000_000_000_000, 0),
    videosPerKeyword: boundedInteger(value.videosPerKeyword, 1, TIKTOK_SEARCH_MAX_PER_KEYWORD, 10),
    minViews: boundedInteger(value.minViews, 0, 1_000_000_000_000, 0),
    maxVideoAgeDays: boundedInteger(value.maxVideoAgeDays, 0, TIKTOK_MAX_VIDEO_AGE_DAYS, 30),
    description: String(value.description ?? '').replace(/\s+/g, ' ').trim().slice(0, TIKTOK_SEARCH_DESCRIPTION_MAX_CHARS),
    aiFilter: value.aiFilter === true,
    captionKeywords: String(value.captionKeywords ?? '').trim().slice(0, 1000),
    comment: value.comment === true,
    message: value.message === true,
    collect: normalizeTiktokCollectSettings(value.collect)
  }
}

export function isTiktokSearchAction(actionId: string | null | undefined): boolean {
  return String(actionId ?? '').trim() === TIKTOK_SEARCH_ACTION_ID
}

/** Có video để làm việc: nguồn link (link video) hoặc nguồn từ khoá có tích "Video". */
export function tiktokSearchHasVideos(settings: Pick<TiktokSearchSettings, 'source' | 'findVideos'>): boolean {
  return settings.source === 'links' || settings.findVideos
}

/** Kiêm comment có hiệu lực (form tự ẩn khi không có video: anh chốt 17/12/2026). */
export function tiktokSearchCommentActive(settings: TiktokSearchSettings): boolean {
  return settings.comment && tiktokSearchHasVideos(settings)
}

export function tiktokSearchMessageActive(settings: TiktokSearchSettings): boolean {
  return settings.message
}

export function tiktokSearchCollectActive(settings: TiktokSearchSettings): boolean {
  return settings.collect.enabled && Object.values(settings.collect.groups).some(Boolean)
}

/** AI lọc có hiệu lực: tích ô và có câu mô tả. */
export function tiktokSearchAiFilterActive(settings: TiktokSearchSettings): boolean {
  return settings.aiFilter && settings.description.length > 0
}

/** Đối tượng nhận tin trong câu "Nhắn tin cho …" (câu anh duyệt 17/12/2026). */
export function tiktokSearchMessageTargetText(settings: TiktokSearchSettings): string {
  if (settings.source === 'links') return 'chủ tài khoản và chủ video trong danh sách'
  const parts = [settings.findAccounts ? 'chủ tài khoản tìm được' : '', settings.findVideos ? 'chủ video tìm được' : ''].filter(Boolean)
  return parts.join(' và ') || 'chủ tài khoản tìm được và chủ video tìm được'
}

export function tiktokSearchCommentLabel(settings: TiktokSearchSettings): string {
  return settings.source === 'links' ? 'Comment vào video trong danh sách' : 'Comment vào video tìm được'
}

/** Lỗi chặn lưu của phần riêng chiến dịch (null = lưu được). Nội dung comment / tin nhắn do form kiểm ở ô tương ứng. */
export function tiktokSearchSaveIssue(settings: TiktokSearchSettings): string | null {
  if (settings.source === 'keywords' && !settings.findAccounts && !settings.findVideos) return 'Chọn ít nhất một loại.'
  const collect = settings.collect.enabled ? tiktokCollectSaveIssue(settings.collect) : null
  if (collect) return collect
  return null
}

/** Chiến dịch chỉ tìm: không comment, không nhắn tin, không đẩy Nhóm data. Kết quả chỉ xem ở tab "Data tìm được". */
export function tiktokSearchOnly(settings: TiktokSearchSettings): boolean {
  return !tiktokSearchCommentActive(settings) && !tiktokSearchMessageActive(settings) && !tiktokSearchCollectActive(settings)
}

/** Số kết quả tối đa ghi vào một dòng lịch sử (data.tiktok.found) của một data. */
export const TIKTOK_SEARCH_FOUND_MAX = 300
const FOUND_TEXT_MAX = 500

/** Một tài khoản / video tìm được (tab "Data tìm được"): thông tin chủ tài khoản + từ khoá đã tìm ra. */
export interface TiktokSearchFoundRecord extends TiktokOwnerRecord {
  kind: 'account' | 'video'
  /** Từ khoá tìm ra kết quả (gồm từ TikTok gợi ý); '' với nguồn link. */
  keyword: string
}

/** Bản gọn để ghi vào lịch sử: cắt chữ dài, bỏ chữ trống. */
export function compactTiktokSearchFound(record: TiktokSearchFoundRecord): Record<string, unknown> {
  const out: Record<string, unknown> = { kind: record.kind, username: record.username }
  const text = (key: keyof TiktokSearchFoundRecord) => {
    const value = String(record[key] ?? '').slice(0, FOUND_TEXT_MAX)
    if (value) out[key] = value
  }
  text('nickname'); text('bio'); text('bioLink'); text('videoUrl'); text('caption'); text('keyword')
  if (record.followers !== null) out.followers = record.followers
  if (record.videoCount !== null) out.videoCount = record.videoCount
  return out
}

/** Đọc data.tiktok.found của một dòng lịch sử. */
export function readTiktokSearchFound(data: unknown): TiktokSearchFoundRecord[] {
  const tiktok = data && typeof data === 'object' ? (data as Record<string, unknown>).tiktok : null
  const list = tiktok && typeof tiktok === 'object' ? (tiktok as Record<string, unknown>).found : null
  if (!Array.isArray(list)) return []
  const text = (value: unknown): string => typeof value === 'string' ? value : ''
  const num = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null
  const out: TiktokSearchFoundRecord[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const username = text(row.username).replace(/^@+/, '').toLowerCase()
    const kind = row.kind === 'video' ? 'video' : row.kind === 'account' ? 'account' : null
    if (!kind || !/^[a-z0-9_.]{2,24}$/.test(username)) continue
    out.push({ kind, username, nickname: text(row.nickname), bio: text(row.bio), bioLink: text(row.bioLink), followers: num(row.followers),
      videoCount: num(row.videoCount), videoUrl: text(row.videoUrl), caption: text(row.caption), commentText: '', keyword: text(row.keyword) })
  }
  return out
}

/**
 * Thao tác gửi lên bước nhận data của engine. Chỉ một việc: bắt buộc như hai chiến dịch TikTok cũ. Cả comment lẫn nhắn tin: không bắt buộc,
 * cần ít nhất một bên còn lượt (requireAny); bên bị chặn thì bộ chạy bỏ qua. Chỉ đẩy Nhóm data: không có thao tác (kết quả ghi
 * TIKTOK_SEARCH_RESULT_NAME). Thả tim luôn không bắt buộc.
 */
export function tiktokSearchClaimActions(settings: TiktokSearchSettings, enablePostLike: boolean): {
  actions: Array<{ code: string; required?: boolean }>
  requireAny?: string[]
} {
  const comment = tiktokSearchCommentActive(settings)
  const message = tiktokSearchMessageActive(settings)
  const both = comment && message
  const actions: Array<{ code: string; required?: boolean }> = []
  if (comment) actions.push(both ? { code: TIKTOK_COMMENT_ACTION_CODE, required: false } : { code: TIKTOK_COMMENT_ACTION_CODE })
  if (message) actions.push(both ? { code: TIKTOK_MESSAGE_ACTION_CODE, required: false } : { code: TIKTOK_MESSAGE_ACTION_CODE })
  if (comment && enablePostLike) actions.push({ code: TIKTOK_LIKE_ACTION_CODE, required: false })
  return both ? { actions, requireAny: [TIKTOK_COMMENT_ACTION_CODE, TIKTOK_MESSAGE_ACTION_CODE] } : { actions }
}

// --- Danh sách data ở form --------------------------------------------------------------------------------------------------------

export type TiktokSearchRowRejection = TiktokMessageTargetRejection

export interface TiktokSearchRows {
  /** Dòng data sẽ lưu: từ khoá, hoặc link tài khoản (`username`) / link video (link đầy đủ). */
  rows: Array<{ name: string; uid: string }>
  rejected: Array<{ line: number; text: string; reason: TiktokSearchRowRejection }>
  duplicates: number
  /** Nguồn link: số tài khoản, số video. */
  accounts: number
  videos: number
}

/** Mỗi dòng một từ khoá, hoặc một link tài khoản / video TikTok; bỏ trùng, giữ thứ tự. */
export function parseTiktokSearchRows(source: TiktokSearchSource, text: unknown): TiktokSearchRows {
  const result: TiktokSearchRows = { rows: [], rejected: [], duplicates: 0, accounts: 0, videos: 0 }
  if (source === 'links') {
    const parsed = parseTiktokMessageTargetRows(text)
    result.duplicates = parsed.duplicates
    result.rejected = parsed.rejected.filter(item => item.reason !== 'empty').map(item => ({ line: item.line, text: item.raw.slice(0, 200), reason: item.reason }))
    for (const row of parsed.rows) {
      result.rows.push({ name: row.name, uid: row.uid })
      if (row.kind === 'video') result.videos += 1
      else result.accounts += 1
    }
    return result
  }
  const seen = new Set<string>()
  String(text ?? '').split(/\r\n?|\n/).forEach(line => {
    const value = normalizeTiktokKeyword(line)
    if (!value) return
    const key = value.toLowerCase()
    if (seen.has(key)) { result.duplicates += 1; return }
    seen.add(key)
    result.rows.push({ name: value, uid: value })
  })
  return result
}

/** Đổi nguồn link ↔ từ khoá thì danh sách đang có không dùng được cho nguồn kia. */
export function tiktokSearchSourceChangesTargetKind(from: TiktokSearchSource, to: TiktokSearchSource): boolean {
  return from !== to
}

/** Gộp từ khoá aka gợi ý vào danh sách: bỏ từ đã có (không phân biệt hoa thường). */
export function mergeTiktokSearchKeywords(existing: string, added: readonly string[]): { text: string; added: number } {
  const lines = String(existing ?? '').split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean)
  const seen = new Set(lines.map(line => (normalizeTiktokKeyword(line) ?? '').toLowerCase()))
  let count = 0
  for (const raw of added) {
    const value = normalizeTiktokKeyword(raw)
    if (!value || seen.has(value.toLowerCase())) continue
    seen.add(value.toLowerCase())
    lines.push(value)
    count += 1
  }
  return { text: lines.join('\n'), added: count }
}
