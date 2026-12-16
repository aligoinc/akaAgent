// Dựng file Excel. Chỉ tải khi bấm Xuất (kéo theo thư viện Excel); phần đọc và hiển thị nằm ở webScanFoundModel.ts.
import { utils, type WorkBook } from 'xlsx'
import { WEB_SCAN_INFO_KEYS, webScanInfoValues, type WebScanInfoMap, type WebScanSite } from '../../../../shared/webScan'
import { webScanFieldColumns, type WebScanFoundRecord } from './webScanFoundModel'

export * from './webScanFoundModel'

/**
 * File Excel: chín cột đầu theo mẫu nhập Nhóm data (Tên, Uid, Sđt, Email, Info1–Info5 theo lựa chọn của chiến dịch), rồi từ khoá, ngày tìm
 * và mọi trường lấy thêm.
 */
export function buildWebScanWorkbook(site: WebScanSite, records: readonly WebScanFoundRecord[], infoMap: WebScanInfoMap): WorkBook {
  const columns = webScanFieldColumns(site, records)
  const header = ['Tên', 'Uid', 'Sđt', 'Email', ...WEB_SCAN_INFO_KEYS.map((_key, index) => `Info${index + 1}`), 'Từ khoá', 'Ngày tìm',
    ...columns.map(column => column.label)]
  const rows = records.map(record => {
    const info = webScanInfoValues(record, infoMap)
    return [
      record.name || '', '', record.phone, record.email || record.fields.email || '',
      ...WEB_SCAN_INFO_KEYS.map(key => info[key] || ''),
      record.keyword || '', record.foundAt ? new Date(record.foundAt).toLocaleString('vi-VN') : '',
      ...columns.map(column => record.fields[column.key] || '')
    ]
  })
  const sheet = utils.aoa_to_sheet([header, ...rows])
  sheet['!cols'] = header.map((_label, index) => ({ wch: index < 4 ? [24, 10, 14, 26][index] : 18 }))
  const workbook = utils.book_new()
  utils.book_append_sheet(workbook, sheet, 'Sheet1')
  return workbook
}
