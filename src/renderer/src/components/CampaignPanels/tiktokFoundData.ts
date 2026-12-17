// Dựng file Excel. Chỉ tải khi bấm Xuất (kéo theo thư viện Excel); phần đọc và hiển thị nằm ở tiktokFoundModel.ts.
import { utils, type WorkBook } from 'xlsx'
import { TIKTOK_COLLECT_INFO_KEYS, extractTiktokBioContacts, tiktokCollectFieldValue, tiktokCollectInfoValues, type TiktokCollectField, type TiktokCollectInfoMap } from '../../../../shared/tiktokCollect'
import {
  TIKTOK_SEARCH_FOUND_COLUMNS, TIKTOK_SEARCH_FOUND_INFO, tiktokFoundColumns, tiktokSearchFoundValue, type TiktokFoundOwner, type TiktokSearchFoundRow
} from './tiktokFoundModel'

export * from './tiktokFoundModel'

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

/** "TikTok - Tìm kiếm & tương tác": 9 cột mẫu nhập Nhóm data, rồi mọi thông tin của kết quả tìm được. */
export function buildTiktokSearchFoundWorkbook(rows: readonly TiktokSearchFoundRow[]): WorkBook {
  const header = ['Tên', 'Uid', 'Sđt', 'Email', ...TIKTOK_COLLECT_INFO_KEYS.map((_key, index) => `Info${index + 1}`),
    ...TIKTOK_SEARCH_FOUND_COLUMNS.map(column => column.label), 'Thời gian tìm']
  const body = rows.map(row => {
    const contacts = extractTiktokBioContacts(row.bio)
    return [
      row.nickname || `@${row.username}`, `@${row.username}`, contacts.phones.join(', '), contacts.emails.join(', '),
      ...TIKTOK_SEARCH_FOUND_INFO.map(key => tiktokSearchFoundValue(row, key).slice(0, 1000)),
      ...TIKTOK_SEARCH_FOUND_COLUMNS.map(column => tiktokSearchFoundValue(row, column.key)),
      row.foundAt ? new Date(row.foundAt).toLocaleString('vi-VN') : ''
    ]
  })
  const sheet = utils.aoa_to_sheet([header, ...body])
  sheet['!cols'] = header.map((_label, index) => ({ wch: index < 4 ? [24, 18, 14, 26][index] : 18 }))
  const workbook = utils.book_new()
  utils.book_append_sheet(workbook, sheet, 'Sheet1')
  return workbook
}
