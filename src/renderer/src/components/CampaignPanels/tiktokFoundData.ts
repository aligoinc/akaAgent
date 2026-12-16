// Dựng file Excel. Chỉ tải khi bấm Xuất (kéo theo thư viện Excel); phần đọc và hiển thị nằm ở tiktokFoundModel.ts.
import { utils, type WorkBook } from 'xlsx'
import { TIKTOK_COLLECT_INFO_KEYS, extractTiktokBioContacts, tiktokCollectFieldValue, tiktokCollectInfoValues, type TiktokCollectField, type TiktokCollectInfoMap } from '../../../../shared/tiktokCollect'
import { tiktokFoundColumns, type TiktokFoundOwner } from './tiktokFoundModel'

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
