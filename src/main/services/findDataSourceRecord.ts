import { createHash } from 'node:crypto'
import {
  FIND_DATA_SOURCES_RECORD_MAX,
  FIND_DATA_SOURCE_VALUES_MAX,
  FIND_DATA_SEEN_RECORD_MAX,
  FIND_DATA_VALUE_KINDS,
  type FindDataSourceContainerKind,
  type FindDataSourceKind,
  type FindDataSourceRecordItem,
  type FindDataValueKind,
  cleanFindDataCommentContent,
  cleanFindDataPostContent,
  normalizeFacebookProfileUrl
} from '../../shared/findDataSources'
import { GROUP_SEARCH_KEYWORD_MAX, normalizeGroupSearchPostYear, parseGroupSearchKeywords } from '../../shared/groupSearchKeywords'
import type { FacebookGroupAdmin } from '../../shared/facebookGroupAdmins'

/**
 * Nguồn data tìm được (V755) phía bộ lập lịch Desktop: dọn danh sách nguồn block trả về, dựng nguồn kiểu group / quản trị viên group
 * từ group tìm bằng search, và phạm vi nhớ bài đã đọc khi tìm từ khóa trong group. TypeScript thuần (không đọc DB).
 */

export const FIND_DATA_GROUP_ACTION = 'facebook_find_data_group'

const SOURCE_KINDS: readonly string[] = ['post', 'comment', 'group', 'group_admin']
const CONTAINER_KINDS: readonly string[] = ['group', 'profile', 'page', 'unknown']

const str = (value: unknown, max: number): string | undefined => {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const out = String(value).trim()
  return out ? out.slice(0, max) : undefined
}

function cleanValues(raw: unknown): Partial<Record<FindDataValueKind, string[]>> {
  const out: Partial<Record<FindDataValueKind, string[]>> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const kind of FIND_DATA_VALUE_KINDS) {
    const list = (raw as Record<string, unknown>)[kind]
    if (!Array.isArray(list)) continue
    const seen: string[] = []
    for (const item of list) {
      const value = str(item, 2000)
      if (value && !seen.includes(value)) seen.push(value)
      if (seen.length >= FIND_DATA_SOURCE_VALUES_MAX) break
    }
    if (seen.length > 0) out[kind] = seen
  }
  return out
}

/** Danh sách `sources` của bước tổng kết (block V752 / V756): giữ mục hợp lệ có data, tối đa 500. */
export function normalizeFindDataBlockSources(raw: unknown): FindDataSourceRecordItem[] {
  if (!Array.isArray(raw)) return []
  const out: FindDataSourceRecordItem[] = []
  for (const item of raw) {
    if (out.length >= FIND_DATA_SOURCES_RECORD_MAX) break
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const kind = String(row.kind || '')
    if (!SOURCE_KINDS.includes(kind)) continue
    const values = cleanValues(row.values)
    if (Object.keys(values).length === 0) continue
    const containerKind = String(row.containerKind || '')
    const aiLogId = Number(row.aiLogId)
    out.push({
      kind: kind as FindDataSourceKind,
      postKey: str(row.postKey, 300),
      commentKey: str(row.commentKey, 280),
      containerKind: CONTAINER_KINDS.includes(containerKind) ? containerKind as FindDataSourceContainerKind : undefined,
      containerName: str(row.containerName, 500),
      containerUrl: str(row.containerUrl, 2000),
      postUrl: str(row.postUrl, 2000),
      commentUrl: str(row.commentUrl, 2000),
      authorName: str(row.authorName, 500),
      authorUid: str(row.authorUid, 500),
      authorUrl: str(normalizeFacebookProfileUrl(row.authorUrl, row.authorUid), 2000),
      postContent: cleanFindDataPostContent(row.postContent).slice(0, 20000) || undefined,
      commentContent: cleanFindDataCommentContent(row.commentContent, row.authorName).slice(0, 20000) || undefined,
      searchKeyword: str(row.searchKeyword, 500),
      keywordFilter: str(row.keywordFilter, 4000),
      aiPrompt: str(row.aiPrompt, 8000),
      aiMatched: typeof row.aiMatched === 'boolean' ? row.aiMatched : undefined,
      aiReason: str(row.aiReason, 4000),
      aiLogId: Number.isSafeInteger(aiLogId) && aiLogId > 0 ? aiLogId : undefined,
      values
    })
  }
  return out
}

export interface FindDataSourceGroup {
  url: string
  name?: string
  keyword?: string
  admins?: ReadonlyArray<FacebookGroupAdmin>
}

function adminUid(admin: FacebookGroupAdmin): string {
  const uid = String(admin.uid ?? '').trim()
  if (/^\d{5,30}$/.test(uid)) return uid
  const fromUrl = /[?&]id=(\d{5,30})(?:&|$)/.exec(String(admin.url ?? ''))
  return fromUrl ? fromUrl[1] : String(admin.url ?? '').trim()
}

/**
 * Group tìm bằng search: mỗi group một nguồn kiểu group (data là link group), group có quản trị viên thêm một nguồn kiểu quản trị viên
 * group (data là UID / SĐT của quản trị viên, trừ tài khoản chạy chiến dịch). Không có nội dung bài / AI.
 */
export function buildFindDataGroupSources(groups: ReadonlyArray<FindDataSourceGroup>, ownFacebookUid?: string | null): FindDataSourceRecordItem[] {
  const out: FindDataSourceRecordItem[] = []
  const own = String(ownFacebookUid || '').trim()
  for (const group of groups) {
    if (out.length >= FIND_DATA_SOURCES_RECORD_MAX) break
    const url = str(group.url, 2000)
    if (!url) continue
    const base = { containerKind: 'group' as const, containerName: str(group.name, 500), containerUrl: url, searchKeyword: str(group.keyword, 500) }
    out.push({ kind: 'group', ...base, values: { facebook_group: [url] } })
    const uids: string[] = []
    const phones: string[] = []
    for (const admin of group.admins || []) {
      const uid = adminUid(admin)
      if (!uid || (own && uid === own)) continue
      if (!uids.includes(uid) && uids.length < FIND_DATA_SOURCE_VALUES_MAX) uids.push(uid)
      for (const phone of admin.phones || []) {
        const value = String(phone || '').trim()
        if (value && !phones.includes(value) && phones.length < FIND_DATA_SOURCE_VALUES_MAX) phones.push(value)
      }
    }
    if (uids.length > 0 && out.length < FIND_DATA_SOURCES_RECORD_MAX) {
      out.push({ kind: 'group_admin', ...base, values: { uid: uids, ...(phones.length > 0 ? { phone: phones } : {}) } })
    }
  }
  return out
}

/** Từ khóa tìm trong group đang bật của chiến dịch (cùng điều kiện bộ lập lịch gửi biến cho workflow 318). */
export function getGroupSearchKeywordList(actionId: string, extra: Record<string, unknown> | null | undefined): string[] {
  const e = extra || {}
  if (actionId !== FIND_DATA_GROUP_ACTION || e.isFindInGroupByKeywords !== true || e.isFindNewInteractors === true) return []
  if (e.isFindInPost !== true && e.isFindInComment !== true && e.isFindPostLink !== true) return []
  return parseGroupSearchKeywords(e.groupSearchKeywords).slice(0, GROUP_SEARCH_KEYWORD_MAX)
}

export interface FindDataSeenScope {
  groupKey: string
  conditionHash: string
}

/**
 * Phạm vi nhớ bài đã đọc (30 ngày, theo chiến dịch + group + điều kiện tìm). Điều kiện đổi (từ khóa, bộ lọc, câu AI, "Mới đây nhất",
 * năm, loại data cần tìm) thì ra mã khác, bài đọc theo điều kiện cũ không bị bỏ qua. Không tìm từ khóa thì không nhớ bài (null).
 */
export function findDataSeenScope(
  actionId: string,
  extra: Record<string, unknown> | null | undefined,
  input: { uid?: string | null; name?: string | null } | null | undefined
): FindDataSeenScope | null {
  const keywords = getGroupSearchKeywordList(actionId, extra)
  if (keywords.length === 0) return null
  const groupKey = String(input?.uid || input?.name || '').trim()
  if (!groupKey) return null
  const e = extra || {}
  const textIf = (on: unknown, value: unknown) => (on === true ? String(value ?? '').trim() : '')
  const condition = {
    v: 1,
    keywords: keywords.map(keyword => keyword.toLowerCase()).sort(),
    recentOnly: e.groupSearchRecentOnly === true,
    year: normalizeGroupSearchPostYear(e.groupSearchPostYear),
    inPost: e.isFindInPost === true,
    inComment: e.isFindInComment === true,
    find: [e.isFindPhone === true, e.isFindUid === true, e.isFindLinkGroupZalo === true, e.isFindPostLink === true],
    postKeywords: textIf(e.isFindPostByKeywords, e.postKeywords),
    postAI: textIf(e.isFindPostByContentAI, e.postContentAI),
    commentKeywords: textIf(e.isFindCommentByKeywords, e.commentKeywords),
    commentAI: textIf(e.isFindCommentByContentAI, e.commentContentAI)
  }
  return { groupKey, conditionHash: createHash('sha256').update(JSON.stringify(condition), 'utf8').digest('hex') }
}

/** Khoá bài đã đọc bước tổng kết trả về (lượt tìm từ khóa), tối đa 3.000. */
export function normalizeFindDataSeenPostKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const item of raw) {
    const key = str(item, 300)
    if (key && !out.includes(key)) out.push(key)
    if (out.length >= FIND_DATA_SEEN_RECORD_MAX) break
  }
  return out
}
