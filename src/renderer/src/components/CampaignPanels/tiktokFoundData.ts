// "Data tìm được" của TikTok - Comment seeding (V758, docs/TIKTOK_COMMENT_SEEDING_PLAN.md mục 2.7): chủ các video đã comment, đọc từ
// data.tiktok của dòng Lịch sử hành động "Comment TikTok", mỗi tài khoản một dòng (giữ video comment đầu tiên), dựng file Excel.
import { utils, type WorkBook } from 'xlsx'
import {
  TIKTOK_COLLECT_FIELDS, TIKTOK_COLLECT_INFO_KEYS, extractTiktokBioContacts, readTiktokOwnerRecord, tiktokCollectFieldValue,
  tiktokCollectInfoValues, type TiktokCollectField, type TiktokCollectInfoMap, type TiktokOwnerRecord
} from '../../../../shared/tiktokCollect'
import type { CampaignDetail } from '../../../../shared/types'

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

export function buildTiktokOwnersWorkbook(owners: readonly TiktokFoundOwner[], fields: readonly TiktokCollectField[], infoMap: TiktokCollectInfoMap): WorkBook {
  const columns = tiktokFoundColumns(fields)
  const header = ['Tên', 'Uid', 'Sđt', 'Email', ...TIKTOK_COLLECT_INFO_KEYS.map((_key, index) => `Info${index + 1}`),
    ...columns.map(field => field.label), 'Số video đã comment', 'Ngày comment']
  const rows = owners.map(owner => {
    const contacts = extractTiktokBioContacts(owner.bio)
    const info = tiktokCollectInfoValues(owner, infoMap)
    return [
      owner.nickname || `@${owner.username}`, `@${owner.username}`, contacts.phones.join(', '), contacts.emails.join(', '),
      ...TIKTOK_COLLECT_INFO_KEYS.map(key => info[key] || ''),
      ...columns.map(field => tiktokCollectFieldValue(owner, field.key)),
      owner.commentCount, owner.foundAt ? new Date(owner.foundAt).toLocaleString('vi-VN') : ''
    ]
  })
  const sheet = utils.aoa_to_sheet([header, ...rows])
  sheet['!cols'] = header.map((_label, index) => ({ wch: index < 4 ? [24, 18, 14, 26][index] : 18 }))
  const workbook = utils.book_new()
  utils.book_append_sheet(workbook, sheet, 'Sheet1')
  return workbook
}
