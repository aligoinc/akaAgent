import {
  IMPORT_MAX_ROWS, importTargetField, verifyImportRows,
  type ImportSourceRow, type ImportVerificationResult
} from './campaignImportVerification'
import type { CampaignImportDataRow, CampaignImportPlatform } from './types'

/**
 * Ô "Dán danh sách" của Tạo nhanh (docs/UI_UX_SPEED_PLAN.md, đợt 4).
 * Mỗi dòng một người (hoặc một nhóm): tách phần tên ra khỏi SĐT / link, rồi kiểm bằng đúng bộ kiểm của cửa sổ
 * Upload (`verifyImportRows`), nên SĐT hay link nào được nhận thì giống hệt khi nhập file.
 */
export interface QuickPasteResult {
  /** Dòng dùng được, đúng dạng cửa sổ Upload thêm vào chiến dịch (`row` của mục hợp lệ). */
  rows: CampaignImportDataRow[]
  validCount: number
  duplicateCount: number
  rejectedCount: number
  /** Số dòng có chữ trong ô. */
  lineCount: number
  tooMany: boolean
}

export const QUICK_PASTE_SOURCE = 'Dán danh sách'

/** Cụm có từ 9 chữ số trở lên, cho phép dấu cách / chấm / gạch giữa các số (0909 123 456, +84.909.123.456). */
const PHONE_CANDIDATE = /(?:\+?\d[\d .\-()]{7,}\d)/g
const LINK_CANDIDATE = /(?:https?:\/\/|www\.|(?:m\.|mbasic\.|web\.)?facebook\.com\/|fb\.com\/|zalo\.me\/)\S+/i
const SEPARATORS = /^[\s,;:|\-–—\t.]+|[\s,;:|\-–—\t.]+$/g

const cleanName = (value: string): string => value.replace(/\s+/g, ' ').replace(SEPARATORS, '').trim()
const digitCount = (value: string): number => value.replace(/\D/g, '').length

/**
 * Một cụm số có thể là nhiều SĐT viết liền ("0901234567 0907654321"): cắt theo khoảng trắng, gom từng mẩu tới khi
 * đủ một số (10 chữ số, hoặc 11 khi bắt đầu bằng 84), cụm sau bắt đầu bằng 0 / + thì sang số mới.
 */
function splitPhoneRun(run: string): string[] {
  const tokens = run.trim().split(/\s+/).filter(Boolean)
  const phones: string[] = []
  let current: string[] = []
  const flush = () => { if (current.length) phones.push(current.join(' ')); current = [] }
  for (const token of tokens) {
    const digits = digitCount(current.join(''))
    const startsNew = /^(?:\+|0)/.test(token)
    if (digits >= 10 && (startsNew || digitCount(token) >= 9 || digits >= 11)) flush()
    current.push(token)
  }
  flush()
  return phones
}

/** Loại chiến dịch chỉ nhận link / mã nhóm Facebook: dòng không có link hay mã số thì báo sai, không nhận chữ bất kỳ. */
const GROUP_LINK_ACTIONS = new Set(['facebook_group_post', 'facebook_comment_seeding'])
/** Bỏ phần theo dõi của link (?ref=share, #…) và dấu / cuối, để cùng một nhóm dán hai kiểu chỉ tính một lần. */
const tidyLink = (value: string): string => value.replace(/[?#].*$/, '').replace(/\/+$/, '')

/** Tách một dòng thành tên + phần nhận (SĐT có thể nhiều số, cách nhau bằng dấu phẩy để bộ kiểm tách tiếp). */
export function splitQuickPasteLine(line: string, target: 'phone' | 'uid' | 'email'): { name: string; value: string; found: boolean } {
  const text = line.trim()
  if (!text) return { name: '', value: '', found: false }
  if (target === 'phone') {
    const runs = (text.match(PHONE_CANDIDATE) || []).filter(part => digitCount(part) >= 9)
    if (runs.length === 0) return { name: '', value: text, found: false }
    let rest = text
    for (const run of runs) rest = rest.replace(run, ' ')
    const phones = runs.flatMap(splitPhoneRun)
    return { name: cleanName(rest), value: phones.join(', '), found: true }
  }
  if (target === 'email') {
    const email = text.match(/[^\s,;<>]+@[^\s,;<>]+/)?.[0] || ''
    return email ? { name: cleanName(text.replace(email, ' ')), value: email, found: true } : { name: '', value: text, found: false }
  }
  const link = text.match(LINK_CANDIDATE)?.[0]
  if (link) return { name: cleanName(text.replace(link, ' ')), value: link.replace(/[),.;]+$/, ''), found: true }
  // Mã số (UID / mã nhóm) đứng riêng, có thể kèm tên: "Hội mẹ bỉm 123456789012345".
  const id = text.match(/(?:^|\s)(\d{5,})(?=\s|$)/)?.[1]
  if (id) return { name: cleanName(text.replace(id, ' ')), value: id, found: true }
  return { name: '', value: text, found: false }
}

export function quickPasteSourceRows(text: string, platform: CampaignImportPlatform, actionId: string): { rows: ImportSourceRow[]; unrecognized: number } {
  const target = importTargetField(platform, actionId)
  const strictGroups = target === 'uid' && GROUP_LINK_ACTIONS.has(actionId)
  let unrecognized = 0
  const rows = text.replace(/\r\n?/g, '\n').split('\n').flatMap((line, index) => {
    const { name, value, found } = splitQuickPasteLine(line, target)
    if (!value) return []
    if (strictGroups && !found) { unrecognized++; return [] }
    return [{
      data: { name, [target]: strictGroups ? tidyLink(value) : value },
      location: { source: QUICK_PASTE_SOURCE, sheet: '', row: index + 1, item: 1 }
    }]
  })
  return { rows, unrecognized }
}

export function parseQuickPaste(text: string, platform: CampaignImportPlatform, actionId: string): QuickPasteResult {
  const { rows: sources, unrecognized } = quickPasteSourceRows(text, platform, actionId)
  const lineCount = sources.length + unrecognized
  if (sources.length === 0) return { rows: [], validCount: 0, duplicateCount: 0, rejectedCount: unrecognized, lineCount, tooMany: false }
  if (lineCount > IMPORT_MAX_ROWS) {
    return { rows: [], validCount: 0, duplicateCount: 0, rejectedCount: 0, lineCount, tooMany: true }
  }
  let report: ImportVerificationResult
  try {
    report = verifyImportRows(sources, { platform, actionId, kind: 'textbox' })
  } catch {
    return { rows: [], validCount: 0, duplicateCount: 0, rejectedCount: 0, lineCount, tooMany: true }
  }
  return {
    rows: report.valid.map(entry => entry.row),
    validCount: report.valid.length,
    duplicateCount: report.duplicates.length,
    rejectedCount: report.rejected.length + unrecognized,
    lineCount,
    tooMany: report.limitExceeded
  }
}
