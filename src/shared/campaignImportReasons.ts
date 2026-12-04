/**
 * Lý do loại dòng khi nhập data (file Excel / CSV, dán danh sách, link Google Sheet) kèm cách sửa.
 * Gốc ở WebApp `packages/control-api`; Desktop chép nguyên văn sang `src/shared/campaignImportReasons.ts`
 * (smoke so md5). File này không import gì để chép được nguyên văn; không dùng cờ regex `u` hay trải Map/Set
 * vì renderer Desktop dựng không đặt target.
 */

export type ImportReasonCode =
  | 'PHONE_EMPTY' | 'PHONE_SCIENTIFIC' | 'PHONE_IS_DATE' | 'PHONE_NOT_VN_MOBILE' | 'PHONE_LENGTH'
  | 'PHONE_MULTIPLE' | 'PHONE_HAS_TEXT' | 'PHONE_LOOKS_UID' | 'PHONE_POLICY_DISCARD' | 'PHONE_POLICY_FIRST'
  | 'CELL_FORMULA_ERROR'
  | 'UID_EMPTY' | 'UID_ROUNDED' | 'UID_LOOKS_PHONE' | 'UID_INVALID' | 'UID_SCIENTIFIC'
  | 'GROUP_LINK_FORMAT' | 'TARGET_MISSING' | 'KEYWORD_EMPTY'
  | 'EMAIL_EMPTY' | 'EMAIL_FORMAT'
  | 'DUPLICATE_IN_FILE'

export type ImportFileWarningCode =
  | 'HEADER_NOT_FIRST_ROW' | 'CSV_ENCODING' | 'NUMERIC_ID_COLUMN' | 'UID_TOO_SHORT' | 'NO_TARGET_COLUMN'

export interface ImportReasonText { message: string; fix: string }

const REASONS: Record<ImportReasonCode, ImportReasonText> = {
  PHONE_EMPTY: { message: 'Thiếu số điện thoại.', fix: 'Điền số điện thoại hoặc xóa dòng trống.' },
  PHONE_SCIENTIFIC: {
    message: 'Excel đã đổi số này sang dạng khoa học (ví dụ 8.49E+10) nên mất chữ số.',
    fix: 'Đặt cột SĐT ở dạng Text (Định dạng ô → Văn bản) rồi gõ lại số đầy đủ.'
  },
  PHONE_IS_DATE: {
    message: 'Ô này đang là ngày tháng, không phải số điện thoại.',
    fix: 'Kiểm tra đúng cột SĐT đã chọn, hoặc đặt cột ở dạng Text rồi gõ lại số.'
  },
  PHONE_NOT_VN_MOBILE: {
    message: 'Đây là số máy bàn hoặc số nước ngoài.',
    fix: 'Chỉ nhận số di động Việt Nam 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09.'
  },
  PHONE_LENGTH: {
    message: 'Số có {n} chữ số, số di động phải có 10 chữ số.',
    fix: 'Kiểm tra lại số trong file gốc.'
  },
  PHONE_MULTIPLE: {
    message: 'Ô có nhiều số điện thoại viết liền bằng dấu cách.',
    fix: 'Ngăn cách các số bằng dấu phẩy, hoặc mỗi số một dòng.'
  },
  PHONE_HAS_TEXT: { message: 'Ô có chữ chen giữa các chữ số.', fix: 'Chỉ để lại số điện thoại trong ô.' },
  PHONE_LOOKS_UID: {
    message: 'Đây là UID Zalo, không phải số điện thoại.',
    fix: 'Chọn loại chiến dịch nhắn theo UID, hoặc chọn lại cột SĐT.'
  },
  PHONE_POLICY_DISCARD: { message: 'Bị bỏ theo lựa chọn bỏ dòng có nhiều SĐT.', fix: 'Đổi lựa chọn "Nếu một ô chứa nhiều SĐT" nếu muốn lấy các số này.' },
  PHONE_POLICY_FIRST: { message: 'Bị bỏ theo lựa chọn chỉ lấy số hợp lệ đầu tiên.', fix: 'Đổi lựa chọn "Nếu một ô chứa nhiều SĐT" nếu muốn lấy cả số này.' },
  CELL_FORMULA_ERROR: {
    message: 'Ô đang báo lỗi Excel {error}.',
    fix: 'Sửa công thức, hoặc dán giá trị (Dán đặc biệt → Giá trị) rồi tải lại.'
  },
  UID_EMPTY: { message: 'Thiếu UID Zalo.', fix: 'Điền UID hoặc xóa dòng trống.' },
  UID_ROUNDED: {
    message: 'Excel đã làm tròn UID này (ô đang ở dạng số) nên không còn đúng người.',
    fix: 'Đặt cột UID ở dạng Text rồi dán lại UID gốc, hoặc dán danh sách vào ô nhập chữ.'
  },
  UID_LOOKS_PHONE: {
    message: 'Đây là số điện thoại, không phải UID Zalo.',
    fix: 'Dùng chiến dịch Nhắn tin theo SĐT, hoặc chọn lại cột UID.'
  },
  UID_INVALID: { message: 'UID Zalo chỉ gồm chữ số.', fix: 'Kiểm tra lại cột đã chọn.' },
  UID_SCIENTIFIC: {
    message: 'Excel đã đổi số này sang dạng khoa học nên mất chữ số.',
    fix: 'Đặt cột ở dạng Text rồi dán lại giá trị đầy đủ.'
  },
  GROUP_LINK_FORMAT: {
    message: 'Link nhóm Zalo phải có dạng zalo.me/g/… .',
    fix: 'Mở nhóm trên Zalo → Chia sẻ link nhóm rồi dán lại link đầy đủ.'
  },
  TARGET_MISSING: { message: 'Thiếu {label}.', fix: 'Điền {label} hoặc xóa dòng trống.' },
  KEYWORD_EMPTY: { message: 'Thiếu từ khóa.', fix: 'Điền từ khóa hoặc xóa dòng trống.' },
  EMAIL_EMPTY: { message: 'Thiếu email.', fix: 'Điền email hoặc xóa dòng trống.' },
  EMAIL_FORMAT: { message: 'Email không đúng dạng ten@tenmien.com.', fix: 'Sửa lại địa chỉ email trong file.' },
  DUPLICATE_IN_FILE: { message: 'Trùng với một dòng khác trong lần nhập này.', fix: 'Không cần làm gì, dòng trùng đã được bỏ.' }
}

const WARNINGS: Record<ImportFileWarningCode, ImportReasonText> = {
  HEADER_NOT_FIRST_ROW: { message: 'Dòng tiêu đề ở dòng {row}, đã bỏ {n} dòng phía trên.', fix: 'Không cần làm gì nếu cột đã chọn đúng.' },
  CSV_ENCODING: {
    message: 'Tên trong file bị hỏng dấu tiếng Việt ({n} ô có ký tự lạ như ? hoặc �).',
    fix: 'Trong Excel chọn Lưu thành → CSV UTF-8 (hoặc lưu .xlsx) rồi tải lại.'
  },
  NUMERIC_ID_COLUMN: {
    message: 'Cột {label} đang ở dạng số trong Excel, {n} ô đã bị làm tròn.',
    fix: 'Đặt cột ở dạng Text (Định dạng ô → Văn bản) rồi dán lại giá trị gốc.'
  },
  UID_TOO_SHORT: {
    message: '{n} UID ngắn hơn 15 chữ số. UID Zalo thường dài 16–19 chữ số.',
    fix: 'Kiểm tra lại cột UID nếu đây không phải UID thật.'
  },
  NO_TARGET_COLUMN: { message: 'Chưa chọn cột {label}.', fix: 'Chọn cột {label} ở phần Cột người nhận.' }
}

const fill = (text: string, vars: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => key in vars ? String(vars[key]) : match)

export interface ImportReason { code: ImportReasonCode; message: string; fix: string }
export interface ImportFileWarning { code: ImportFileWarningCode; message: string; fix: string }

export const importReason = (code: ImportReasonCode, vars?: Record<string, string | number>): ImportReason =>
  ({ code, message: fill(REASONS[code].message, vars), fix: fill(REASONS[code].fix, vars) })

export const importFileWarning = (code: ImportFileWarningCode, vars?: Record<string, string | number>): ImportFileWarning =>
  ({ code, message: fill(WARNINGS[code].message, vars), fix: fill(WARNINGS[code].fix, vars) })

export const isImportReasonCode = (value: unknown): value is ImportReasonCode =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(REASONS, value)

/** Cách sửa theo mã; câu mã lạ (bản cũ) không có cách sửa. */
export const importReasonFix = (code?: string | null, vars?: Record<string, string | number>): string =>
  isImportReasonCode(code) ? fill(REASONS[code].fix, vars) : ''

/** Một ô số trong Excel chỉ giữ 15 chữ số; từ 10^15 trở lên là đã bị làm tròn. */
export const isExcelRoundedNumber = (value: unknown): boolean =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) >= 1e15

/** Chữ dạng ngày tháng (CSV lưu ô ngày thành chữ): 28/06/2021, 2021-06-28, 28.06.21. */
export const isImportDateText = (text: string): boolean =>
  /^(?:\d{1,2}[/.-]\d{1,2}[/.-](?:\d{2}|\d{4})|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/.test(text.trim())

/** Ô chữ đúng bằng mã lỗi công thức Excel (CSV lưu ô lỗi thành chữ #N/A, #REF!…). */
export const isExcelErrorText = (value: unknown): boolean =>
  typeof value === 'string' && /^#(?:N\/A|VALUE!|REF!|DIV\/0!|NAME\?|NULL!|NUM!|SPILL!|CALC!|GETTING_DATA|FIELD!|BLOCKED!|CONNECT!|BUSY!|UNKNOWN!)$/i.test(value.trim())

/** Lý do một ô SĐT không nhận được, khi bộ chuẩn hóa đã từ chối. Chỉ đoán từ chữ, không đổi luật nhận. */
export function classifyImportPhoneFailure(raw: unknown, options: { isDate?: boolean } = {}): ImportReason {
  const text = raw == null ? '' : String(raw).replace(/^'/, '').trim()
  if (!text) return importReason('PHONE_EMPTY')
  if (options.isDate || isImportDateText(text)) return importReason('PHONE_IS_DATE')
  if (!/\d/.test(text)) return importReason('PHONE_EMPTY')
  if (/^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(text)) return importReason('PHONE_SCIENTIFIC')
  const numericSpan = text.match(/\d[\s\S]*\d/)?.[0] || text
  const groups = numericSpan.split(/\s+/).filter(part => /\d/.test(part))
  if (groups.length > 1 && groups.filter(part => part.replace(/\D/g, '').length >= 9).length > 1) return importReason('PHONE_MULTIPLE')
  if (/[^\d\s().+\-​-‍﻿]/.test(numericSpan)) return importReason('PHONE_HAS_TEXT')
  const digits = text.replace(/\D/g, '')
  if (/^\d{13,}$/.test(digits) && !/^(?:00|\+)/.test(text)) return importReason('PHONE_LOOKS_UID')
  if (/^(?:\+|00)(?!84)/.test(text.replace(/\s/g, ''))) return importReason('PHONE_NOT_VN_MOBILE')
  const local = /^84\d{9}$/.test(digits) ? `0${digits.slice(2)}` : digits.length === 9 && !digits.startsWith('0') ? `0${digits}` : digits
  if (/^02\d{9}$/.test(local)) return importReason('PHONE_NOT_VN_MOBILE')
  if (local.length !== 10) return importReason('PHONE_LENGTH', { n: local.length })
  return importReason('PHONE_NOT_VN_MOBILE')
}

/** Ô có hỏng dấu do đọc CSV sai bảng mã: ký tự thay thế, hoặc `?` dính liền một chữ (Nguy?n, ??c L?, Hiên ??). */
export const isImportEncodingDamaged = (text: string): boolean =>
  text.includes('\ufffd') || /[A-Za-z\u00c0-\u1ef9]\?|\?[A-Za-z\u00c0-\u1ef9]|\?\?/.test(text)

/** Cảnh báo cả file khi nhiều ô tên / tiêu đề bị hỏng dấu (từ 3 ô và từ 1% số ô có chữ). */
export function importEncodingWarning(texts: readonly string[]): ImportFileWarning | null {
  const nonEmpty = texts.filter(text => text.trim())
  const damaged = nonEmpty.filter(isImportEncodingDamaged).length
  return damaged >= 3 && damaged * 100 >= nonEmpty.length ? importFileWarning('CSV_ENCODING', { n: damaged }) : null
}

/** Lỗi khi đọc file (SheetJS / trình đọc CSV) → câu cho khách. Lỗi đã là câu tiếng Việt thì giữ. */
export function importFileErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '')
  if (/password/i.test(raw)) return 'File đang đặt mật khẩu. Mở file trong Excel, bỏ mật khẩu (Tệp → Thông tin → Bảo vệ sổ làm việc) rồi tải lại.'
  if (/unsupported file|corrupted|end of data|zip|cfb|invalid html|bad compressed|unrecognized/i.test(raw) || !raw.trim()) {
    return 'Không đọc được file này như file Excel. Mở bằng Excel rồi Lưu thành .xlsx, sau đó tải lại.'
  }
  return raw
}

export const IMPORT_SHEET_MESSAGES = {
  empty: 'Vui lòng nhập link Google Sheet.',
  notGoogle: 'Chỉ hỗ trợ link Google Sheet từ docs.google.com.',
  notPublic: 'Không đọc được Google Sheet vì sheet chưa chia sẻ. Bấm Chia sẻ → Quyền truy cập chung → Bất kỳ ai có đường liên kết, rồi thử lại.',
  notFound: 'Không tìm thấy Google Sheet này. Kiểm tra lại link.',
  tooLarge: 'Google Sheet quá lớn (trên 10 MB). Chia nhỏ sheet rồi thử lại.',
  failed: 'Không tải được Google Sheet. Thử lại sau ít phút.'
} as const

/** Câu cho khách theo mã HTTP khi tải Google Sheet (không in mã HTTP). */
export const importSheetHttpMessage = (status: number): string =>
  status === 401 || status === 403 ? IMPORT_SHEET_MESSAGES.notPublic
    : status === 404 || status === 410 ? IMPORT_SHEET_MESSAGES.notFound
      : status === 413 ? IMPORT_SHEET_MESSAGES.tooLarge : IMPORT_SHEET_MESSAGES.failed

export type ImportSampleTarget = 'phone' | 'uid' | 'email' | 'group_link' | 'keyword' | 'phone_or_uid'

/** Tiêu đề file mẫu theo loại data; cột người nhận đứng thứ hai và phải ở dạng Text. */
export function importSampleColumns(target: ImportSampleTarget): { headers: string[]; textColumns: number[]; fileName: string } {
  const second = target === 'phone' ? ['SĐT'] : target === 'uid' ? ['UID'] : target === 'email' ? ['Email']
    : target === 'group_link' ? ['Link group'] : target === 'keyword' ? ['Từ khóa'] : ['SĐT', 'UID']
  const headers = ['Tên', ...second, 'Info1', 'Info2', 'Info3', 'Info4', 'Info5']
  return { headers, textColumns: second.map((_, index) => index + 1), fileName: `mau-${target.replace(/_/g, '-')}-akabiz.xlsx` }
}

/** Mẹo chuẩn bị file, hiện trong khung "Chuẩn bị file đúng". */
export const IMPORT_PREPARE_TIPS: readonly string[] = [
  'Dòng đầu tiên là tiêu đề cột (Tên, SĐT, UID, Email…), mỗi dòng sau là một người.',
  'Đặt cột SĐT / UID ở dạng Text trước khi dán số, để Excel không làm mất số 0 đầu, đổi sang dạng 8.49E+10 hay làm tròn UID.',
  'Một ô có nhiều SĐT thì ngăn cách bằng dấu phẩy, dấu chấm phẩy, dấu / hoặc xuống dòng.',
  'Lưu file dạng .xlsx. Nếu lưu CSV, chọn "CSV UTF-8" để giữ dấu tiếng Việt.',
  'Bỏ mật khẩu của file và các ô báo lỗi công thức (#N/A, #VALUE!) trước khi tải lên.',
  'Google Sheet phải chia sẻ "Bất kỳ ai có đường liên kết".'
]

const GROUP_TITLES: Partial<Record<ImportReasonCode, string>> = {
  PHONE_LENGTH: 'Số không đủ hoặc thừa chữ số (số di động phải có 10 chữ số).',
  CELL_FORMULA_ERROR: 'Ô đang báo lỗi công thức Excel.'
}

/** Gom lý do loại theo mã, nhiều nhất trước, để hiện khung "Vì sao bị loại". */
export function summarizeImportReasons<T extends { reasonCode?: string | null; reason: string }>(entries: readonly T[]):
  { code: string; message: string; fix: string; count: number; samples: T[] }[] {
  const groups = new Map<string, { code: string; message: string; fix: string; count: number; samples: T[] }>()
  for (const entry of entries) {
    const code = entry.reasonCode || ''
    const key = code || entry.reason
    const known = isImportReasonCode(code)
    const group = groups.get(key) ?? {
      code, count: 0, samples: [],
      message: known ? GROUP_TITLES[code] ?? (!/\{/.test(REASONS[code].message) ? REASONS[code].message : entry.reason) : entry.reason,
      fix: importReasonFix(code)
    }
    group.count += 1
    if (group.samples.length < 3) group.samples.push(entry)
    groups.set(key, group)
  }
  return Array.from(groups.values()).sort((left, right) => right.count - left.count)
}
