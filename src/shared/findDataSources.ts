// Nguồn của data tìm được (Facebook "Tìm kiếm data trong group" / "Tìm kiếm data bằng search"), V755 (10/12/2026, anh chốt).
// Mỗi bài / comment đã ra data lưu một lần (nội dung đầy đủ); mỗi data trỏ tới các bài đó. Một data ra từ nhiều bài thì giữ đủ:
// cột "Nguồn bài" hiện bài mới nhất + "N nguồn khác", bảng "Nguồn data" liệt kê mọi nguồn. Mã ai_log chỉ lưu trong DB, không hiện.
// File này dùng chung Desktop (src/shared/findDataSources.ts, chép nguyên văn) và API / Web: sửa ở đây trước rồi chép lại.

export const FIND_DATA_SOURCES_RPC = 'aka_agent_find_data_sources'
export const FIND_DATA_SOURCES_CONTROL_RPC = 'aka_agent_control_find_data_sources'

export type FindDataSourceKind = 'post' | 'comment' | 'group' | 'group_admin'
export type FindDataSourceContainerKind = 'group' | 'profile' | 'page' | 'unknown'
export type FindDataValueKind = 'phone' | 'uid' | 'zalo_group' | 'post_link' | 'facebook_group'

export const FIND_DATA_VALUE_KINDS: readonly FindDataValueKind[] = ['phone', 'uid', 'zalo_group', 'post_link', 'facebook_group']

/** Một nguồn đọc từ DB (V755 aka_agent_find_data_source_json). Bản rút gọn chỉ có 300 ký tự đầu của nội dung (contentTruncated). */
export interface FindDataSource {
  id: number
  campaignId: number
  campaignName: string
  kind: FindDataSourceKind
  containerKind: FindDataSourceContainerKind | null
  containerName: string
  containerUrl: string
  postUrl: string
  commentUrl: string
  authorName: string
  authorUrl: string
  postContent: string
  commentContent: string
  contentTruncated: boolean
  searchKeyword: string
  keywordFilter: string
  aiPrompt: string
  aiMatched: boolean | null
  aiReason: string
  firstFoundAt: string
  foundAt: string
}

/** Cột "Nguồn bài" của một data: nguồn mới nhất + tổng số nguồn. */
export interface FindDataSourceSummary {
  total: number
  latest: FindDataSource | null
}

export interface FindDataMemberSourceSummary extends FindDataSourceSummary {
  memberId: number
}

export interface FindDataValueSourceSummary extends FindDataSourceSummary {
  kind: FindDataValueKind
  value: string
}

/** Một mục nguồn bộ chạy gửi lên (action 'record'). */
export interface FindDataSourceRecordItem {
  kind: FindDataSourceKind
  postKey?: string
  commentKey?: string
  containerKind?: FindDataSourceContainerKind
  containerName?: string
  containerUrl?: string
  postUrl?: string
  commentUrl?: string
  authorName?: string
  authorUid?: string
  authorUrl?: string
  postContent?: string
  commentContent?: string
  searchKeyword?: string
  keywordFilter?: string
  aiPrompt?: string
  aiMatched?: boolean
  aiReason?: string
  aiLogId?: number
  values: Partial<Record<FindDataValueKind, string[]>>
}

/** Giới hạn của DB (V755): 500 nguồn mỗi lần ghi, 300 data mỗi loại mỗi nguồn, 3.000 bài đã đọc mỗi lần ghi. */
export const FIND_DATA_SOURCES_RECORD_MAX = 500
export const FIND_DATA_SOURCE_VALUES_MAX = 300
export const FIND_DATA_SEEN_RECORD_MAX = 3000
/** Tối đa data mỗi lần hỏi nguồn của tab "Data tìm được" / danh sách Nhóm data. */
export const FIND_DATA_SOURCES_LOOKUP_MAX = 1000

const text = (value: unknown): string => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value))
const num = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}

const SOURCE_KINDS: readonly string[] = ['post', 'comment', 'group', 'group_admin']
const CONTAINER_KINDS: readonly string[] = ['group', 'profile', 'page', 'unknown']

// ------------------------------------------------------------------ Làm sạch nội dung bài / comment đọc từ trang Facebook
// Chữ đọc trên trang dính nút "Ẩn bớt" (đã bấm "Xem thêm"), dòng ngày đăng ở đầu bài; comment chỉ có ảnh / GIF thì chỉ còn tên người viết, "·",
// ngày, "3 năm", "Tenor", "Trả lời". Làm sạch lúc ghi nguồn và lúc hiện (dòng đã lưu trước đó cũng sạch).

const FB_DATE_LINE_RE = new RegExp([
  '^(?:(?:Thứ\\s+(?:Hai|Ba|Tư|Năm|Sáu|Bảy)|Chủ\\s+Nhật),\\s*)?\\d{1,2}\\s+Tháng\\s+\\d{1,2}(?:,\\s*\\d{4})?(?:\\s+lúc\\s+\\d{1,2}:\\d{2})?$',
  '^(?:(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),\\s*)?(?:January|February|March|April|May|June|July|August|September|October|November|December)\\s+\\d{1,2}(?:,\\s*\\d{4})?(?:\\s+at\\s+\\d{1,2}:\\d{2}\\s*(?:AM|PM)?)?$'
].join('|'), 'i')
const FB_RELATIVE_TIME_RE = /^(?:\d+\s*(?:giây|phút|giờ|ngày|tuần|tháng|năm|s|m|h|d|w|y)|vừa xong|just now)$/i
const FB_COMMENT_META_LINES = new Set(['·', 'trả lời', 'reply', 'thích', 'like', 'tenor', 'giphy', 'đã chỉnh sửa', 'edited', 'tác giả', 'author',
  'người đóng góp nổi bật', 'top contributor', 'xem bản dịch', 'see translation'])
const FB_SEE_LESS_TAIL_RE = /\s*(?:Ẩn bớt|Xem ít hơn|See less)\s*$/i

const cleanLine = (line: string) => line.replace(/[ ​‎‏﻿]/g, ' ').trim()

/** Nội dung bài: bỏ "Ẩn bớt" ở cuối và dòng ngày đăng ở đầu. */
export function cleanFindDataPostContent(value: unknown): string {
  let content = text(value).replace(FB_SEE_LESS_TAIL_RE, '').trim()
  const firstBreak = content.indexOf('\n')
  if (firstBreak > 0 && FB_DATE_LINE_RE.test(cleanLine(content.slice(0, firstBreak)))) content = content.slice(firstBreak + 1).trim()
  return content
}

/**
 * Nội dung comment: bỏ "Ẩn bớt" ở cuối; comment có dấu hiệu là chữ đọc cả khung (dòng đầu là tên người viết, có dòng "·" hoặc dòng ngày)
 * thì bỏ các dòng tên / "·" / ngày / "3 năm" / "Trả lời"…, comment chỉ có ảnh / GIF thành rỗng. Comment không có dấu hiệu đó giữ nguyên.
 */
export function cleanFindDataCommentContent(value: unknown, authorName?: unknown): string {
  const content = text(value).replace(FB_SEE_LESS_TAIL_RE, '').trim()
  if (!content) return ''
  const lines = content.split('\n')
  const author = cleanLine(text(authorName)).toLowerCase()
  const firstIndex = lines.findIndex(line => cleanLine(line))
  const firstIsAuthor = !!author && firstIndex >= 0 && cleanLine(lines[firstIndex]).toLowerCase() === author
  const hasMeta = lines.some(line => { const c = cleanLine(line); return c === '·' || FB_DATE_LINE_RE.test(c) })
  if (!firstIsAuthor && !hasMeta) return content
  const kept = lines.filter((line, index) => {
    const c = cleanLine(line)
    if (!c) return true
    if (index === firstIndex && firstIsAuthor) return false
    return !(FB_COMMENT_META_LINES.has(c.toLowerCase()) || FB_DATE_LINE_RE.test(c) || FB_RELATIVE_TIME_RE.test(c))
  })
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function parseFindDataSource(raw: unknown): FindDataSource | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const id = num(row.id)
  const kind = text(row.kind)
  if (id <= 0 || !SOURCE_KINDS.includes(kind)) return null
  const containerKind = text(row.containerKind)
  return {
    id,
    campaignId: num(row.campaignId),
    campaignName: text(row.campaignName),
    kind: kind as FindDataSourceKind,
    containerKind: CONTAINER_KINDS.includes(containerKind) ? (containerKind as FindDataSourceContainerKind) : null,
    containerName: text(row.containerName),
    containerUrl: text(row.containerUrl),
    postUrl: text(row.postUrl),
    commentUrl: text(row.commentUrl),
    authorName: text(row.authorName),
    authorUrl: normalizeFacebookProfileUrl(row.authorUrl),
    postContent: cleanFindDataPostContent(row.postContent),
    commentContent: cleanFindDataCommentContent(row.commentContent, row.authorName),
    contentTruncated: row.contentTruncated === true,
    searchKeyword: text(row.searchKeyword),
    keywordFilter: text(row.keywordFilter),
    aiPrompt: text(row.aiPrompt),
    aiMatched: typeof row.aiMatched === 'boolean' ? row.aiMatched : null,
    aiReason: text(row.aiReason),
    firstFoundAt: text(row.firstFoundAt),
    foundAt: text(row.foundAt)
  }
}

export function parseFindDataSourceList(raw: unknown): FindDataSource[] {
  const list = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).sources : null
  if (!Array.isArray(list)) return []
  const out: FindDataSource[] = []
  for (const item of list) {
    const source = parseFindDataSource(item)
    if (source) out.push(source)
  }
  return out
}

export function parseFindDataMemberSourceSummaries(raw: unknown): FindDataMemberSourceSummary[] {
  const list = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).items : null
  if (!Array.isArray(list)) return []
  const out: FindDataMemberSourceSummary[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const memberId = num(row.memberId)
    const total = num(row.total)
    if (memberId <= 0 || total <= 0) continue
    out.push({ memberId, total, latest: parseFindDataSource(row.latest) })
  }
  return out
}

export function parseFindDataValueSourceSummaries(raw: unknown): FindDataValueSourceSummary[] {
  const list = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).items : null
  if (!Array.isArray(list)) return []
  const out: FindDataValueSourceSummary[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const kind = text(row.kind)
    const total = num(row.total)
    if (!FIND_DATA_VALUE_KINDS.includes(kind as FindDataValueKind) || total <= 0) continue
    out.push({ kind: kind as FindDataValueKind, value: text(row.value), total, latest: parseFindDataSource(row.latest) })
  }
  return out
}

/** Khoá so khớp phía app cho một data (cùng cách chuẩn hoá thô với DB để ghép kết quả `campaign_values` về đúng dòng). */
export function findDataValueLookupKey(kind: FindDataValueKind, value: string): string {
  return `${kind}:${String(value || '').trim()}`
}

// ------------------------------------------------------------------ Yêu cầu đọc (Desktop IPC, API Web)

/** Các lệnh chỉ đọc giao diện được gọi (Nhóm data: members / member_detail; tab "Data tìm được": campaign_values / campaign_detail). */
export type FindDataSourcesReadRequest =
  | { action: 'members'; groupId: number; memberIds: number[]; includeContent?: boolean }
  | { action: 'member_detail'; groupId: number; memberId: number }
  | { action: 'campaign_values'; campaignId: number; values: Array<{ kind: FindDataValueKind; value: string }>; includeContent?: boolean }
  | { action: 'campaign_detail'; campaignId: number; kind: FindDataValueKind; value: string }

const readPositiveId = (value: unknown): number | null => {
  const n = Number(value)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}
const readValueKind = (value: unknown): FindDataValueKind | null =>
  FIND_DATA_VALUE_KINDS.includes(value as FindDataValueKind) ? value as FindDataValueKind : null

/** Kiểm yêu cầu đọc từ giao diện; sai thì null. Danh sách quá FIND_DATA_SOURCES_LOOKUP_MAX cũng là sai (bên gọi tự chia lô). */
export function parseFindDataSourcesReadRequest(raw: unknown): FindDataSourcesReadRequest | null {
  const req = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  const includeContent = req.includeContent === true
  switch (req.action) {
    case 'members': {
      const groupId = readPositiveId(req.groupId)
      if (!groupId || !Array.isArray(req.memberIds) || req.memberIds.length > FIND_DATA_SOURCES_LOOKUP_MAX) return null
      const memberIds = Array.from(new Set(req.memberIds.map(readPositiveId).filter((id): id is number => id !== null)))
      return { action: 'members', groupId, memberIds, includeContent }
    }
    case 'member_detail': {
      const groupId = readPositiveId(req.groupId)
      const memberId = readPositiveId(req.memberId)
      return groupId && memberId ? { action: 'member_detail', groupId, memberId } : null
    }
    case 'campaign_values': {
      const campaignId = readPositiveId(req.campaignId)
      if (!campaignId || !Array.isArray(req.values) || req.values.length > FIND_DATA_SOURCES_LOOKUP_MAX) return null
      const values = req.values.flatMap(item => {
        const row = item && typeof item === 'object' ? item as Record<string, unknown> : {}
        const kind = readValueKind(row.kind)
        const value = typeof row.value === 'string' ? row.value.trim().slice(0, 2000) : ''
        return kind && value ? [{ kind, value }] : []
      })
      return { action: 'campaign_values', campaignId, values, includeContent }
    }
    case 'campaign_detail': {
      const campaignId = readPositiveId(req.campaignId)
      const kind = readValueKind(req.kind)
      const value = typeof req.value === 'string' ? req.value.trim().slice(0, 2000) : ''
      return campaignId && kind && value ? { action: 'campaign_detail', campaignId, kind, value } : null
    }
    default:
      return null
  }
}

/** Câu tiếng Việt cho mã lỗi `find_data_sources:<mã>` của hàm DB. */
export const FIND_DATA_SOURCES_ERROR_TEXT: Readonly<Record<string, string>> = {
  campaign_not_found: 'Không tìm thấy chiến dịch',
  invalid_sources: 'Danh sách nguồn không hợp lệ',
  invalid_values: 'Danh sách data không hợp lệ',
  invalid_member_ids: 'Danh sách data của nhóm không hợp lệ',
  action_not_allowed: 'Thao tác không được phép',
  identity_required: 'Phiên đăng nhập đã hết, đăng nhập lại để xem nguồn data',
  unknown_action: 'Thao tác không được phép'
}

/** Mã lỗi trong câu lỗi của hàm DB (`find_data_sources:<mã>`), không có thì null. */
export function findDataSourcesErrorCode(message: unknown): string | null {
  const match = /find_data_sources:([a-z_]+)/.exec(String(message || ''))
  return match ? match[1] : null
}

/** Kết quả đọc nguồn trả cho Web (API) — `available: false` = DB chưa có V755, giao diện ẩn cột nguồn. */
export interface FindDataSourcesReadResponse {
  available: boolean
  /** Nhóm được chia sẻ cho nhân viên (không phải chủ): không xem nguồn. */
  restricted: boolean
  members: FindDataMemberSourceSummary[]
  values: FindDataValueSourceSummary[]
  sources: FindDataSource[]
}

export const FIND_DATA_SOURCES_EMPTY_RESPONSE: FindDataSourcesReadResponse = {
  available: true, restricted: false, members: [], values: [], sources: []
}

/** Đổi kết quả jsonb của hàm DB thành FindDataSourcesReadResponse theo lệnh đã gọi. */
export function parseFindDataSourcesReadResult(action: FindDataSourcesReadRequest['action'], raw: unknown): FindDataSourcesReadResponse {
  const row = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  const restricted = row.restricted === true
  if (action === 'members') return { ...FIND_DATA_SOURCES_EMPTY_RESPONSE, restricted, members: restricted ? [] : parseFindDataMemberSourceSummaries(row) }
  if (action === 'campaign_values') return { ...FIND_DATA_SOURCES_EMPTY_RESPONSE, values: parseFindDataValueSourceSummaries(row) }
  return { ...FIND_DATA_SOURCES_EMPTY_RESPONSE, restricted, sources: restricted ? [] : parseFindDataSourceList(row) }
}

// ------------------------------------------------------------------ Chữ cho khách (anh duyệt 10/12/2026)

export const FIND_DATA_SOURCE_COLUMN_LABEL = 'Nguồn bài'
export const FIND_DATA_SOURCE_PANEL_TITLE = 'Nguồn data'

export function findDataSourceKindLabel(kind: FindDataSourceKind): string {
  switch (kind) {
    case 'post': return 'Bài viết'
    case 'comment': return 'Comment'
    case 'group': return 'Group'
    case 'group_admin': return 'Quản trị viên group'
  }
}

export function findDataSourceContainerLabel(source: FindDataSource): string {
  return source.containerName || shortFacebookUrlLabel(source.containerUrl) || ''
}

const FACEBOOK_HOST_RE = /^(?:[a-z0-9-]+\.)*(?:facebook|fb)\.com$/i
const FACEBOOK_UID_RE = /^\d{5,}$/

/** Link Facebook không có "https://www." và dấu / cuối, để làm nhãn khi thiếu tên ("facebook.com/groups/abc"). */
export function shortFacebookUrlLabel(url: unknown): string {
  return text(url).trim().replace(/^https?:\/\/(?:www\.|m\.)?/i, '').replace(/\/+$/, '')
}

/**
 * Link trang cá nhân Facebook gọn: bỏ mã theo dõi Facebook gắn vào link (__cft__, __tn__…).
 * Biết UID (truyền vào, hoặc đọc từ /user/<UID>, profile.php?id=<UID>) thì thành facebook.com/<UID>.
 * Link rỗng giữ rỗng; link không phải Facebook giữ nguyên.
 */
export function normalizeFacebookProfileUrl(url: unknown, uid?: unknown): string {
  const raw = text(url).trim()
  if (!raw) return ''
  let parsed: URL | null = null
  try { parsed = new URL(raw) } catch { parsed = null }
  if (!parsed || !FACEBOOK_HOST_RE.test(parsed.hostname)) return raw
  let id = text(uid).trim()
  if (!FACEBOOK_UID_RE.test(id)) {
    const path = parsed.pathname
    id = (path.match(/\/user\/(\d{5,})(?:\/|$)/) || [])[1]
      || (/^\/profile\.php$/i.test(path) ? (parsed.searchParams.get('id') || '').trim() : '')
      || (path.match(/^\/(\d{5,})\/?$/) || [])[1]
      || ''
  }
  if (FACEBOOK_UID_RE.test(id)) return `https://www.facebook.com/${id}`
  const path = parsed.pathname.replace(/\/+$/, '')
  const profileId = /^\/profile\.php$/i.test(path) ? (parsed.searchParams.get('id') || '').trim() : ''
  if (profileId) return `https://www.facebook.com/profile.php?id=${encodeURIComponent(profileId)}`
  return path ? `https://www.facebook.com${path}` : raw
}

export function findDataSourceAiLabel(source: FindDataSource): string {
  if (source.aiMatched === true) return 'Khớp'
  if (source.aiMatched === false) return 'Không khớp'
  return ''
}

/** Nhãn ô nơi đăng trong bảng "Nguồn data": quản trị viên thì là group họ quản trị. */
export function findDataSourceContainerFieldLabel(kind: FindDataSourceKind): string {
  if (kind === 'group') return 'Group'
  if (kind === 'group_admin') return 'Group quản trị'
  return 'Nơi đăng'
}

export interface FindDataSourceCellParts {
  /** Nơi đăng của nguồn mới nhất (tên, không có thì link, không có thì loại nguồn). */
  head: string
  /** Đầu nội dung bài / comment của nguồn mới nhất (tối đa 60 ký tự, một dòng). */
  snippet: string
  /** Số nguồn còn lại ("N nguồn khác"). */
  others: number
}

/** Ô "Nguồn bài": nơi đăng + đầu nội dung bài + "N nguồn khác" (bản nháp mục 3.4, anh duyệt; "nguồn" thay "bài" anh chốt 10/12). */
export function findDataSourceCellParts(summary: FindDataSourceSummary | null | undefined): FindDataSourceCellParts | null {
  if (!summary || summary.total <= 0) return null
  const latest = summary.latest
  const head = latest ? (findDataSourceContainerLabel(latest) || findDataSourceKindLabel(latest.kind)) : ''
  const rawSnippet = latest ? (latest.kind === 'comment' ? latest.commentContent || latest.postContent : latest.postContent) : ''
  const oneLine = rawSnippet.replace(/\s+/g, ' ').trim()
  const snippet = oneLine.length > 60 ? `${oneLine.slice(0, 60).trimEnd()}…` : oneLine
  return { head, snippet, others: Math.max(0, summary.total - 1) }
}

/** Chữ đầy đủ của ô "Nguồn bài" (tooltip, tìm kiếm). */
export function describeFindDataSourceCell(summary: FindDataSourceSummary | null | undefined): string {
  const parts = findDataSourceCellParts(summary)
  if (!parts) return ''
  return [parts.head, parts.snippet, parts.others > 0 ? `${parts.others} nguồn khác` : ''].filter(Boolean).join(' · ')
}

// ------------------------------------------------------------------ Excel (một dòng mỗi data, cột lấy từ nguồn mới nhất)

export const FIND_DATA_SOURCE_EXCEL_COLUMNS = [
  'Nơi đăng', 'Link nơi đăng', 'Link bài', 'Nội dung bài', 'Comment', 'Từ khóa tìm', 'AI đánh giá', 'Lý do AI', 'Số nơi tìm thấy'
] as const

export type FindDataSourceExcelColumn = typeof FIND_DATA_SOURCE_EXCEL_COLUMNS[number]

/** Ô Excel của một data; nguồn kiểu group / quản trị viên group để trống phần bài / AI. Excel giữ tối đa 32.767 ký tự mỗi ô. */
export function findDataSourceExcelCells(summary: FindDataSourceSummary | null | undefined): Record<FindDataSourceExcelColumn, string | number> {
  const latest = summary && summary.total > 0 ? summary.latest : null
  const isPostLike = latest ? latest.kind === 'post' || latest.kind === 'comment' : false
  const clip = (value: string) => (value.length > 32000 ? value.slice(0, 32000) : value)
  return {
    'Nơi đăng': latest ? findDataSourceContainerLabel(latest) : '',
    'Link nơi đăng': latest ? latest.containerUrl : '',
    'Link bài': latest && isPostLike ? latest.postUrl : '',
    'Nội dung bài': latest && isPostLike ? clip(latest.postContent) : '',
    'Comment': latest && latest.kind === 'comment' ? clip(latest.commentContent) : '',
    'Từ khóa tìm': latest ? latest.searchKeyword : '',
    'AI đánh giá': latest && isPostLike ? findDataSourceAiLabel(latest) : '',
    'Lý do AI': latest && isPostLike ? clip(latest.aiReason) : '',
    // Tổng số bài / comment / group đã ra data này, gồm cả nguồn đang ghi trên dòng (anh chốt 10/12, thay "Số bài khác").
    'Số nơi tìm thấy': summary && summary.total > 0 ? summary.total : ''
  }
}
