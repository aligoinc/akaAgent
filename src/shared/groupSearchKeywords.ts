export const GROUP_SEARCH_POST_YEAR_MIN = 2004
/** Tối đa số từ khóa tìm trong group mỗi chiến dịch (anh chốt 10/12/2026). */
export const GROUP_SEARCH_KEYWORD_MAX = 20

export interface GroupSearchPostYearOption {
  value: string
  label: string
}

/**
 * Tách danh sách từ khóa tìm kiếm trong group: chấp nhận phân tách bằng dấu phẩy (`,`), chấm phẩy (`;`)
 * hoặc xuống dòng (`\n`), loại khoảng trắng thừa và loại trùng không phân biệt hoa/thường.
 * Không cắt ở GROUP_SEARCH_KEYWORD_MAX: form báo lỗi khi quá, bộ lập lịch tự lấy GROUP_SEARCH_KEYWORD_MAX từ khóa đầu.
 */
export function parseGroupSearchKeywords(raw: unknown): string[] {
  if (typeof raw !== 'string') return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(/[\r\n,;]+/)) {
    const clean = part.trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
  }
  return out
}

export function normalizeGroupSearchPostYear(value: unknown, currentYear = new Date().getFullYear()): string {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw || raw === 'all') return 'all'
  if (/^\d{4}$/.test(raw)) {
    const year = Number(raw)
    if (year >= GROUP_SEARCH_POST_YEAR_MIN && year <= Math.max(currentYear, 2026) + 1) {
      return String(year)
    }
  }
  return 'all'
}

export function getGroupSearchPostYearOptions(currentYear = new Date().getFullYear()): GroupSearchPostYearOption[] {
  const maxYear = Math.max(currentYear, 2026)
  const options: GroupSearchPostYearOption[] = [{ value: 'all', label: 'Ngày bất kỳ' }]
  for (let year = maxYear; year >= GROUP_SEARCH_POST_YEAR_MIN; year--) {
    options.push({ value: String(year), label: String(year) })
  }
  return options
}

export function formatGroupSearchPostYearLabel(value: unknown): string {
  const normalized = normalizeGroupSearchPostYear(value)
  return normalized === 'all' ? 'Ngày bất kỳ' : normalized
}
