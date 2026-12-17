/**
 * Chọn data theo khoảng số thứ tự (STT) và tìm kiếm nhiều từ: luật dùng chung Web, iOS và Desktop
 * (docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md mục 1 và 4).
 * Bản gốc: akaAgentWebApp packages/control-api/src/rangeSelection.ts. Desktop chép nguyên văn sang src/shared/rangeSelection.ts
 * (sửa ở WebApp trước rồi chép lại). File này không import gì để chép được nguyên văn.
 *
 * Luật:
 * - STT bắt đầu từ 1, tính theo bộ lọc và cách sắp xếp đang xem, chạy liên tục qua các trang.
 * - Gõ ngược (300 đến 101) thì tự đảo lại.
 * - Số cuối vượt tổng thì lấy tới dòng cuối; số đầu vượt tổng thì báo "STT chỉ có từ 1 đến N".
 * - "Tích chọn" cộng thêm vào phần đã chọn; "Bỏ chọn" bỏ đúng khoảng đó.
 * - Dòng không chọn được thì bỏ qua và báo số dòng đã bỏ.
 */

/** Trần số dòng mỗi lần chọn theo khoảng (phần đọc thêm trang từ máy chủ). */
export const RANGE_SELECTION_MAX_ROWS = 10_000

export const RANGE_SELECTION_LABEL = 'Chọn từ STT'
export const RANGE_SELECTION_TO_LABEL = 'đến'
export const RANGE_SELECTION_ADD_LABEL = 'Tích chọn'
export const RANGE_SELECTION_REMOVE_LABEL = 'Bỏ chọn'

export type RangeSelectionError = 'empty_list' | 'missing' | 'out_of_range' | 'too_many'

export type RangeSelectionResult =
  | { ok: true; start: number; end: number; count: number }
  | { ok: false; reason: RangeSelectionError; message: string }

export interface RangeSelectionInput {
  start: unknown
  end: unknown
  /** Tổng số dòng theo bộ lọc đang xem. */
  total: number
  /** Trần số dòng một lần chọn; bỏ trống thì không giới hạn. */
  maxRows?: number
}

export const formatRangeCount = (value: number): string => {
  const digits = String(Math.trunc(Math.abs(value)))
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return value < 0 ? `-${grouped}` : grouped
}

const toWholeNumber = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.floor(value) : null
  if (typeof value !== 'string') return null
  const cleaned = value.replace(/[.\s]/g, '').trim()
  if (!/^\d{1,9}$/.test(cleaned)) return null
  return Number(cleaned)
}

/** Tổng số dòng: số, hoặc chuỗi số không rỗng; null, thiếu, NaN, vô cực, chữ coi như 0 (danh sách rỗng). */
const toTotal = (value: unknown): number => {
  const parsed = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim() !== '' ? Number(value) : 0
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0
}

/** Kiểm và chuẩn hoá khoảng STT người dùng gõ. */
export function resolveRangeSelection(input: RangeSelectionInput): RangeSelectionResult {
  const total = toTotal(input.total)
  if (total === 0) return { ok: false, reason: 'empty_list', message: 'Danh sách chưa có dòng nào.' }
  const rawStart = toWholeNumber(input.start)
  const rawEnd = toWholeNumber(input.end)
  if (rawStart === null || rawEnd === null || rawStart < 1 || rawEnd < 1) {
    return { ok: false, reason: 'missing', message: 'Nhập đủ hai số, từ 1 trở lên.' }
  }
  const start = Math.min(rawStart, rawEnd)
  const end = Math.min(Math.max(rawStart, rawEnd), total)
  if (start > total) {
    return { ok: false, reason: 'out_of_range', message: `STT chỉ có từ 1 đến ${formatRangeCount(total)}.` }
  }
  const count = end - start + 1
  const maxRows = typeof input.maxRows === 'number' && Number.isFinite(input.maxRows) ? input.maxRows : undefined
  if (maxRows !== undefined && count > maxRows) {
    return { ok: false, reason: 'too_many', message: `Mỗi lần chọn tối đa ${formatRangeCount(maxRows)} dòng.` }
  }
  return { ok: true, start, end, count }
}

/** Câu báo sau khi chọn. */
export function rangeSelectionMessage(selected: number, skipped = 0): string {
  return skipped > 0
    ? `Đã chọn ${formatRangeCount(selected)} dòng, bỏ qua ${formatRangeCount(skipped)} dòng không chọn được.`
    : `Đã chọn ${formatRangeCount(selected)} dòng.`
}

/** Câu báo sau khi bỏ chọn. */
export function rangeUnselectMessage(removed: number): string {
  return `Đã bỏ chọn ${formatRangeCount(removed)} dòng.`
}

export interface RangeApplyResult<Id> {
  next: Set<Id>
  /** Số dòng mới được thêm (dòng đã chọn từ trước không tính). */
  added: number
  /** Số dòng trong khoảng không chọn được. */
  skipped: number
}

/**
 * Cộng khoảng [start, end] (STT, bắt đầu từ 1) của danh sách đang xem vào phần đã chọn.
 * `rows` là danh sách đúng thứ tự đang xem (đã lọc, đã sắp xếp).
 */
export function addRangeToSelection<Row, Id>(
  rows: readonly Row[],
  range: { start: number; end: number },
  current: ReadonlySet<Id>,
  idOf: (row: Row) => Id,
  canSelect: (row: Row) => boolean = () => true,
): RangeApplyResult<Id> {
  const next = new Set(current)
  let added = 0
  let skipped = 0
  for (const row of rows.slice(range.start - 1, range.end)) {
    if (!canSelect(row)) {
      skipped += 1
      continue
    }
    const id = idOf(row)
    if (!next.has(id)) {
      next.add(id)
      added += 1
    }
  }
  return { next, added, skipped }
}

/** Bỏ chọn khoảng [start, end] khỏi phần đã chọn. */
export function removeRangeFromSelection<Row, Id>(
  rows: readonly Row[],
  range: { start: number; end: number },
  current: ReadonlySet<Id>,
  idOf: (row: Row) => Id,
): { next: Set<Id>; removed: number } {
  const next = new Set(current)
  let removed = 0
  for (const row of rows.slice(range.start - 1, range.end)) {
    if (next.delete(idOf(row))) removed += 1
  }
  return { next, removed }
}

/** "Chỉ giữ từ … đến …" trong form: trả danh sách còn lại. */
export function keepRows<Row>(rows: readonly Row[], range: { start: number; end: number }): Row[] {
  return rows.slice(range.start - 1, range.end)
}

/** "Xoá từ … đến …" trong form: trả danh sách còn lại. */
export function dropRows<Row>(rows: readonly Row[], range: { start: number; end: number }): Row[] {
  return [...rows.slice(0, range.start - 1), ...rows.slice(range.end)]
}

/** Câu xác nhận trước khi "Chỉ giữ" / "Xoá" trong form. */
export function rangeTrimConfirmMessage(mode: 'keep' | 'drop', removed: number): string {
  return mode === 'keep'
    ? `Sẽ bỏ ${formatRangeCount(removed)} người nhận ngoài khoảng này khỏi danh sách.`
    : `Sẽ bỏ ${formatRangeCount(removed)} người nhận trong khoảng này khỏi danh sách.`
}

/** Câu sau khi "Chỉ giữ" / "Xoá" trong form, kèm nút Hoàn tác. */
export function rangeTrimDoneMessage(mode: 'keep' | 'drop', range: { start: number; end: number }, left: number): string {
  const from = formatRangeCount(range.start)
  const to = formatRangeCount(range.end)
  return mode === 'keep'
    ? `Đã giữ STT ${from} đến ${to}, danh sách còn ${formatRangeCount(left)} người nhận.`
    : `Đã xoá STT ${from} đến ${to}, danh sách còn ${formatRangeCount(left)} người nhận.`
}

/** Bỏ dấu, thường hoá để so tìm kiếm. */
export function normalizeSearchWords(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[Đđ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Từ gõ phải có từ chừng này chữ số mới được so như SĐT (tránh "0", "84" khớp mọi nick có SĐT). */
const SEARCH_PHONE_MIN_DIGITS = 4
/** Cụm số ngăn bằng 1 dấu cách, hoặc "." / "-" có thể kèm cách; "+" đứng trước không tính. */
const SEARCH_PHONE_RUN = /\d+(?:(?: ?[.-] ?| )\d+)*/g
const SEARCH_PHONE_SEP = /( ?[.-] ?| )/

/** Chữ số của từ gõ trông như (một phần) SĐT; kiểu IP hoặc dưới 4 chữ số thì null. */
function searchPhoneDigits(word: string): string | null {
  if (!/^\+?\d+(?:[.-]\d+)*$/.test(word)) return null
  const groups = word.replace(/^\+/, '').split(/[.-]/)
  if (word.includes('.') && groups.every((group) => group.length <= 3)) return null
  const digits = groups.join('')
  return digits.length >= SEARCH_PHONE_MIN_DIGITS ? digits : null
}

/** SĐT Việt Nam (số sau đầu 0 / 84) trong một trường; đoạn kiểu IPv4 không tính. */
function searchPhonesIn(text: string): string[] {
  const phones: string[] = []
  for (const run of text.match(SEARCH_PHONE_RUN) ?? []) {
    const parts = run.split(SEARCH_PHONE_SEP)
    const groups = parts.filter((_, index) => index % 2 === 0)
    const seps = parts.filter((_, index) => index % 2 === 1)
    for (let start = 0; start < groups.length; start += 1) {
      let digits = ''
      for (let end = start; end < groups.length; end += 1) {
        digits += groups[end]
        if (digits.length > 13) break
        const ipv4 = end - start === 3 && seps.slice(start, end).every((sep) => sep === '.')
          && groups.slice(start, end + 1).every((group) => group.length <= 3)
        const match = ipv4 ? null : /^(?:840?|0)([1-9]\d{8,9})$/.exec(digits)
        if (match) phones.push(match[1])
      }
    }
  }
  return phones
}

/**
 * Tìm nhiều từ: bỏ dấu, không phân biệt hoa thường, mọi từ gõ vào đều phải có trong một trong các trường.
 * Ô tìm trống thì khớp tất cả.
 *
 * Từ gõ từ 4 chữ số (có thể có "+" đầu, ngăn bằng "." hoặc "-", không phải kiểu IP) còn khớp SĐT
 * Việt Nam trong các trường ở dạng 0… hoặc 84…: gõ 0912… tìm được +84912…, gõ liền tìm được SĐT
 * viết cách / chấm / gạch ("096 009 6677"). Đoạn kiểu IPv4 trong trường không được nhận là SĐT.
 * Luật này chỉ thêm khớp, mọi từ khớp theo luật chuỗi con vẫn khớp như trước.
 *
 * Giới hạn đã biết:
 * - Gõ "+84 912 345 678" (cách sau "+84"): từ "+84" chỉ 2 chữ số nên theo luật cũ, không khớp nick
 *   có SĐT 0912…; gõ "+84912345678" hoặc "0912 345 678" thì khớp.
 * - Gõ "84" vẫn khớp mọi nick có SĐT +84… như trước (luật cũ).
 * - Nhiều cụm số là AND từng cụm: "0912 345 678" có thể khớp cả số +84912678345.
 * - SĐT dính liền dãy số khác trong cùng cụm ("09123456781") không nhận ra.
 */
export function matchesSearchWords(query: string, ...values: Array<string | number | null | undefined>): boolean {
  const words = normalizeSearchWords(query).split(' ').filter(Boolean)
  if (words.length === 0) return true
  const fields = values
    .filter((value) => value !== null && value !== undefined)
    .map((value) => normalizeSearchWords(String(value)))
  const haystack = fields.join('\n')
  let phones: string[] | null = null
  return words.every((word) => {
    if (haystack.includes(word)) return true
    const digits = searchPhoneDigits(word)
    if (!digits) return false
    phones ??= fields.flatMap(searchPhonesIn)
    return phones.some((phone) => `0${phone}`.includes(digits) || `84${phone}`.includes(digits))
  })
}

/** Ô tìm trong danh sách chọn nick chỉ hiện khi có từ chừng này nick trở lên. */
export const ACCOUNT_SEARCH_MIN_ITEMS = 9

/** "Đã chọn 5, đang hiện 2" khi đang tìm mà có nick đã chọn bị lọc khuất. */
export function selectionVisibilityText(selected: number, visible: number): string {
  return `Đã chọn ${formatRangeCount(selected)}, đang hiện ${formatRangeCount(visible)}`
}
