// Dựng file Excel "Data tìm được". Chỉ tải khi bấm Xuất (kéo theo thư viện Excel); phần đọc và hiển thị nằm ở foundDataModel.ts.
import { utils, type WorkBook } from 'xlsx'
import { FIND_DATA_SOURCE_EXCEL_COLUMNS, findDataSourceExcelCells } from '../../../../shared/findDataSources'
import {
  TEMPLATE_HEADERS, FOUND_DATA_KIND_EXCEL_COLUMN, FOUND_DATA_KIND_EXCEL_LABELS, GROUP_HEADERS, GROUP_COLUMN_WIDTHS, GROUP_ADMIN_HEADER, ADMIN_SHEET_NAME, ADMIN_HEADERS, ADMIN_COLUMN_WIDTHS, getUniqueItems, formatFoundAt, adminRows, groupRow, FOUND_GROUP_ADMIN_SHEET_NAME, FOUND_GROUP_ADMIN_HEADERS, FOUND_GROUP_ADMIN_COLUMN_WIDTHS, buildFoundGroupAdminList, profileReadLabel,
  type FoundDataExportItem
} from './foundDataModel'

export * from './foundDataModel'

export const buildFoundDataWorkbook = (
  items: readonly FoundDataExportItem[],
  actionId: string
): WorkBook => {
  const uniqueItems = getUniqueItems(items)
  const groups = actionId === 'facebook_find_data_search'
    ? uniqueItems.filter(item => item.kind === 'facebookGroup')
    : []
  const templateItems = groups.length > 0
    ? uniqueItems.filter(item => item.kind !== 'facebookGroup')
    : uniqueItems
  const workbook = utils.book_new()

  if (templateItems.length > 0 || groups.length === 0) {
    // Chỉ thêm cột "Từ khóa tìm" khi có data (SĐT/UID/Zalo/Link bài) tìm được bằng từ khóa trong group; file cũ giữ nguyên đúng mẫu 9 cột.
    const hasSearchKeywords = templateItems.some(item => item.kind !== 'facebookGroup' && (item.keywords?.length ?? 0) > 0)
    // Cột nguồn (bài mới nhất) chỉ khi có data đã lưu nguồn; "Từ khóa tìm" đã có thì không lặp.
    const sourceColumns = templateItems.some(item => (item.sources?.total ?? 0) > 0)
      ? FIND_DATA_SOURCE_EXCEL_COLUMNS.filter(column => !(hasSearchKeywords && column === 'Từ khóa tìm'))
      : []
    // Cột "Loại data" ngay sau 9 cột mẫu khi file có từ 2 loại data (UID, link group Zalo, link bài cùng nằm ở cột Uid); một loại thì giữ mẫu cũ.
    const hasKindColumn = new Set(templateItems.map(item => item.kind)).size > 1
    const sheet = utils.aoa_to_sheet([
      [...TEMPLATE_HEADERS, ...(hasKindColumn ? [FOUND_DATA_KIND_EXCEL_COLUMN] : []), ...(hasSearchKeywords ? ['Từ khóa tìm'] : []), ...sourceColumns],
      ...templateItems.map(item => {
        const sourceCells = sourceColumns.length > 0 ? findDataSourceExcelCells(item.sources) : null
        return [
          item.name || '',
          item.kind === 'phone' ? '' : item.value,
          item.kind === 'phone' ? item.value : '',
          '', '', '', '', '', '',
          ...(hasKindColumn ? [FOUND_DATA_KIND_EXCEL_LABELS[item.kind]] : []),
          ...(hasSearchKeywords ? [(item.keywords || []).join(', ')] : []),
          ...sourceColumns.map(column => sourceCells ? sourceCells[column] : '')
        ]
      })
    ])
    const sourceWidths: Record<string, number> = { 'Nơi đăng': 30, 'Link nơi đăng': 40, 'Link bài': 40, 'Nội dung bài': 60, 'Comment': 40, 'Từ khóa tìm': 20, 'AI đánh giá': 14, 'Lý do AI': 40, 'Số nơi tìm thấy': 14 }
    sheet['!cols'] = [
      24, 48, 18, 28, 14, 14, 14, 14, 14,
      ...(hasKindColumn ? [18] : []),
      ...(hasSearchKeywords ? [28] : []),
      ...sourceColumns.map(column => sourceWidths[column] || 20)
    ].map(wch => ({ wch }))
    utils.book_append_sheet(workbook, sheet, 'Sheet1')
  }

  if (groups.length > 0) {
    // Cột / sheet quản trị viên chỉ thêm khi có nhóm đã quét quản trị viên: file của chiến dịch không bật giữ nguyên mẫu 14 cột.
    const withAdmins = groups.some(item => item.facebookGroup?.adminScan)
    const sheet = utils.aoa_to_sheet([withAdmins ? [...GROUP_HEADERS, GROUP_ADMIN_HEADER] : GROUP_HEADERS, ...groups.map(item => groupRow(item, withAdmins))])
    sheet['!cols'] = (withAdmins ? [...GROUP_COLUMN_WIDTHS, 18] : GROUP_COLUMN_WIDTHS).map(wch => ({ wch }))
    sheet['!autofilter'] = { ref: sheet['!ref']! }
    utils.book_append_sheet(workbook, sheet, templateItems.length > 0 ? 'Group Facebook' : 'Sheet1')
    const admins = groups.flatMap(adminRows)
    if (admins.length > 0) {
      const adminSheet = utils.aoa_to_sheet([ADMIN_HEADERS, ...admins])
      adminSheet['!cols'] = ADMIN_COLUMN_WIDTHS.map(wch => ({ wch }))
      adminSheet['!autofilter'] = { ref: adminSheet['!ref']! }
      utils.book_append_sheet(workbook, adminSheet, ADMIN_SHEET_NAME)
    }
  }

  return workbook
}

/** File Excel của cách xem "Danh sách quản trị viên": một sheet, toàn bộ quản trị viên, mỗi người một dòng trong mỗi group. */
export const buildFoundGroupAdminWorkbook = (items: readonly FoundDataExportItem[]): WorkBook => {
  const { rows } = buildFoundGroupAdminList(items)
  const sheet = utils.aoa_to_sheet([
    FOUND_GROUP_ADMIN_HEADERS,
    ...rows.map(row => [
      row.admin.name,
      row.admin.uid || '',
      row.admin.url,
      row.admin.phones.join(', '),
      row.admin.emails.join(', '),
      profileReadLabel(row.admin),
      row.groupName,
      row.groupUrl,
      row.group.memberCount ?? '',
      row.group.postsPerDay ?? '',
      row.group.privacy,
      row.group.joinState,
      row.keywords,
      row.accountNames,
      formatFoundAt(row.foundAt)
    ])
  ])
  sheet['!cols'] = FOUND_GROUP_ADMIN_COLUMN_WIDTHS.map(wch => ({ wch }))
  sheet['!autofilter'] = { ref: sheet['!ref']! }
  const workbook = utils.book_new()
  utils.book_append_sheet(workbook, sheet, FOUND_GROUP_ADMIN_SHEET_NAME)
  return workbook
}
