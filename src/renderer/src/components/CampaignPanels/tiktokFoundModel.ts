// "Data tìm được" của TikTok - Comment seeding (V758, docs/TIKTOK_COMMENT_SEEDING_PLAN.md mục 2.7): chủ các video đã comment, đọc từ
// data.tiktok của dòng Lịch sử hành động "Comment TikTok", mỗi tài khoản một dòng (giữ video comment đầu tiên), dựng file Excel.
import {
  TIKTOK_COLLECT_FIELDS, TIKTOK_COLLECT_INFO_KEYS, extractTiktokBioContacts, readTiktokOwnerRecord, tiktokCollectFieldValue,
  tiktokCollectInfoValues, type TiktokCollectField, type TiktokCollectInfoMap, type TiktokOwnerRecord
} from '../../../../shared/tiktokCollect'
import type { CampaignDetail } from '../../../../shared/types'
import { readTiktokSearchFound, type TiktokSearchFoundRecord } from '../../../../shared/tiktokSearch'

export interface TiktokFoundOwner extends TiktokOwnerRecord {
  foundAt?: string
  accountId?: number
  /** Số video đã comment của tài khoản này trong chiến dịch. */
  commentCount: number
}

/** Chủ video theo thứ tự comment (dòng cũ trước), mỗi tài khoản một dòng. */
export function collectTiktokOwners(details: readonly CampaignDetail[]): TiktokFoundOwner[] {
  const rows = [...details].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.id - b.id)
  const out: TiktokFoundOwner[] = []
  const byName = new Map<string, TiktokFoundOwner>()
  for (const detail of rows) {
    // TT14 (V793): comment bị TikTok ẩn ghi "thất bại" nhưng chủ video vẫn là data tìm được (cũng được đẩy Nhóm data).
    const hiddenComment = (detail.data as { tiktok?: { hidden?: unknown } } | null | undefined)?.tiktok?.hidden === true
    if (detail.status !== 'thành công' && !hiddenComment) continue
    const record = readTiktokOwnerRecord(detail.data)
    if (!record) continue
    const seen = byName.get(record.username)
    if (seen) {
      seen.commentCount += 1
      continue
    }
    const owner: TiktokFoundOwner = { ...record, foundAt: detail.createdAt, accountId: detail.accountId, commentCount: 1 }
    byName.set(record.username, owner)
    out.push(owner)
  }
  return out
}

/** File Excel: chín cột theo mẫu nhập Nhóm data (Tên, Uid, Sđt, Email, Info1–Info5 theo lựa chọn của chiến dịch), rồi mọi trường lấy thêm. */
/** Trường "Thông tin lấy thêm" khách chọn, theo thứ tự danh mục. */
export function tiktokFoundColumns(fields: readonly TiktokCollectField[]): ReadonlyArray<{ key: TiktokCollectField; label: string }> {
  return TIKTOK_COLLECT_FIELDS.filter(field => fields.includes(field.key))
}

// --- "TikTok - Tìm kiếm & tương tác": mọi tài khoản / video tìm được (data.tiktok.found của dòng "Tìm kiếm TikTok"), như Tìm kiếm data Facebook.

export interface TiktokSearchFoundRow extends TiktokSearchFoundRecord {
  foundAt?: string
  accountId?: number
}

/** Kết quả tìm được theo thứ tự tìm (dòng cũ trước), bỏ trùng: video theo link, tài khoản theo tên tài khoản. */
export function collectTiktokSearchFound(details: readonly CampaignDetail[]): TiktokSearchFoundRow[] {
  const rows = [...details].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.id - b.id)
  const out: TiktokSearchFoundRow[] = []
  const seen = new Set<string>()
  for (const detail of rows) {
    for (const record of readTiktokSearchFound(detail.data)) {
      const key = record.kind === 'video' ? `v:${record.videoUrl || record.username}` : `a:${record.username}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ ...record, foundAt: detail.createdAt, accountId: detail.accountId })
    }
  }
  return out
}

export type TiktokSearchFoundColumnKey = 'kind' | 'keyword' | TiktokCollectField
/** Cột của bảng và file Excel (sau 9 cột mẫu nhập Nhóm data). */
export const TIKTOK_SEARCH_FOUND_COLUMNS: ReadonlyArray<{ key: TiktokSearchFoundColumnKey; label: string }> = [
  { key: 'kind', label: 'Loại' },
  { key: 'keyword', label: 'Từ khoá' },
  { key: 'nickname', label: 'Tên hiển thị' },
  { key: 'username', label: '@username' },
  { key: 'profileUrl', label: 'Link tài khoản' },
  { key: 'bio', label: 'Giới thiệu' },
  { key: 'bioLink', label: 'Link trong giới thiệu' },
  { key: 'followers', label: 'Người theo dõi' },
  { key: 'videoCount', label: 'Số video' },
  { key: 'videoUrl', label: 'Link video' },
  { key: 'caption', label: 'Caption' }
]

export function tiktokSearchFoundValue(row: TiktokSearchFoundRecord, key: TiktokSearchFoundColumnKey): string {
  if (key === 'kind') return row.kind === 'video' ? 'Video' : 'Tài khoản'
  if (key === 'keyword') return row.keyword
  return tiktokCollectFieldValue(row, key)
}

/** Info1–Info5 của file Excel (mẫu nhập Nhóm data): @username, link tài khoản, người theo dõi, link video, từ khoá. */
export const TIKTOK_SEARCH_FOUND_INFO: readonly TiktokSearchFoundColumnKey[] = ['username', 'profileUrl', 'followers', 'videoUrl', 'keyword']
