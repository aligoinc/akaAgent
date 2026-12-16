import {
  IMPORT_MAX_ROWS, importTargetField, normalizeImportPhone, verifyImportRows,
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

/** Cụm có từ 9 chữ số trở lên, cho phép dấu cách / chấm / gạch / ngoặc giữa các số (0909 123 456, (+84) 909.123.456). Tab là ranh giới cột. */
const PHONE_RUN = /\(?\+?\d(?:[\d .\-()]*\d)?\)?/g
const LINK_CANDIDATE = /(?:https?:\/\/|www\.|(?:m\.|mbasic\.|web\.)?facebook\.com\/|fb\.com\/|zalo\.me\/)\S+/i
const ZERO_WIDTH = '\u200B-\u200D\u2060\uFEFF\u00AD\u200E\u200F'
const SEPARATORS = new RegExp(`^[\\s,;:|/\\-–—\\t.${ZERO_WIDTH}]+|[\\s,;:|/\\-–—\\t.${ZERO_WIDTH}]+$`, 'g')
/** Chép từ Excel / web hay có dấu cách cứng, chữ số toàn khổ, ký tự ẩn giữa các số. */
const FULLWIDTH = /[\uFF10-\uFF19\uFF0B\uFF08\uFF09]/g
const ZERO_WIDTH_NEAR_DIGIT = new RegExp(`[${ZERO_WIDTH}]+(?=[\\d+()])|(?<=[\\d+()])[${ZERO_WIDTH}]+`, 'g')
const UNICODE_SPACE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g
/**
 * Số thứ tự đầu dòng trước tên: "1) Lan", "2. Minh", "3: Hà", "4 - Hoa", "5 - ♥Hội…", "7. 18/07/2024 Vw", "21 - 1/1/2024".
 * Số dính liền sau dấu ("1.5 sao", "2:30", "1.1.2024", "12-05") là tên. Phía sau phải còn chữ ("1322: 0909…" thì 1322 là tên).
 */
const NAME_NUMBERING = /^(?:\(?\d{1,4}\)\s*|\d{1,4}[.:](?:\s+|(?=[^\s\d]))|\d{1,4}\s?[-–—]\s+)(?=\S)/u
/**
 * Mẩu chỉ là số thứ tự (đứng trước SĐT ở đầu dòng): "12", "12.", "(12)". Không nhận "1322:" ("tên: SĐT", tên là "1322");
 * trong một cụm số không bao giờ có dấu ":" nên luật này trùng luật cũ ở ca "12. 0934…".
 */
const LINE_NUMBER = /^\(?\d{1,4}[.)\-]?\s*$/
/** Cột số thứ tự tách bằng tab (chép từ Excel): "1⇥Lan⇥0909…". */
const TAB_NUMBERING = /^\(?\d{1,4}[.)]?\t+/

const digitCount = (value: string): number => value.replace(/\D/g, '').length

function prepareLine(text: string): string {
  return text.replace(FULLWIDTH, char => String.fromCharCode(char.charCodeAt(0) - 0xFEE0))
    .replace(ZERO_WIDTH_NEAR_DIGIT, '').replace(UNICODE_SPACE, ' ')
}

/** Bỏ cặp ngoặc rỗng và ngoặc lẻ (không có cặp); giữ ngoặc có cặp như "Shop (Hà Nội)". */
function dropStrayBrackets(value: string): string {
  let text = value
  for (let previous = ''; previous !== text;) { previous = text; text = text.replace(/\(\s*\)|\[\s*\]|\{\s*\}|<\s*>/g, ' ') }
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
  const stack: Array<{ char: string; index: number }> = []
  const drop = new Set<number>()
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '(' || char === '[' || char === '{') stack.push({ char, index })
    else if (pairs[char]) {
      if (stack.length && stack[stack.length - 1].char === pairs[char]) stack.pop()
      else drop.add(index)
    }
  }
  for (const open of stack) drop.add(open.index)
  // Vị trí đếm theo đơn vị UTF-16 (như vòng lặp trên): tách bằng split('') để emoji (cặp thay thế) không làm lệch vị trí.
  return drop.size ? text.split('').filter((_char, index) => !drop.has(index)).join('') : text
}

const cleanName = (value: string): string => {
  const text = dropStrayBrackets(value.replace(/\s+/g, ' ')).replace(/\s+/g, ' ')
  return text.replace(SEPARATORS, '').trim()
}

/** Bỏ ngoặc bọc ngoài / ngoặc lẻ ở hai đầu một SĐT: "(+84370001003)" → "+84370001003". */
function trimPhoneParens(value: string): string {
  let text = value.trim()
  for (let previous = ''; previous !== text;) {
    previous = text
    if (/^\([^()]*\)$/.test(text)) text = text.slice(1, -1).trim()
    const open = (text.match(/\(/g) || []).length
    const close = (text.match(/\)/g) || []).length
    if (open > close && text.startsWith('(')) text = text.slice(1).trim()
    if (close > open && text.endsWith(')')) text = text.slice(0, -1).trim()
  }
  return text
}

const isPhone = (piece: string): boolean => normalizeImportPhone(piece).value !== ''

/**
 * Tách một cụm số thành các SĐT dùng được. Mẩu số đứng đầu / đứng cuối không thuộc SĐT nào (số thứ tự, số phòng, năm sinh, "1" của "1/1/2024")
 * ở lại làm tên: chỉ đoạn [keepFrom, keepTo) của cụm là SĐT. Chọn cách chia nhiều SĐT nhất, rồi nhiều số viết kiểu 0… / 84… nhất,
 * rồi ít chữ số thừa nhất. null khi không tách được, khi đó dùng cách cũ.
 * Ca mơ hồ: "Nhà số 84 0909123456" thì "84 0909…" là SĐT viết kiểu +84 (tên còn "Nhà số"); "Kiot 0 909123456" đọc là 0909123456;
 * "0909 123 456 7" (thừa một số, cách bằng dấu cách) đọc là SĐT 0909123456, tên "7".
 */
function splitValidPhones(run: string): { phones: string[]; keepFrom: number; keepTo: number } | null {
  const atoms: Array<{ start: number; end: number }> = []
  for (const match of run.matchAll(/[^\s.\-]+/g)) {
    const atom = { start: match.index ?? 0, end: (match.index ?? 0) + match[0].length }
    if (!/\d/.test(match[0]) && atoms.length) atoms[atoms.length - 1].end = atom.end
    else atoms.push(atom)
  }
  if (atoms.length === 0 || atoms.length > 40) return null
  /** `next`: mẩu đầu tiên sau SĐT cuối; `plain`: số SĐT viết kiểu thường (0… / 84…). */
  type Cover = { phones: string[]; plain: number; next: number }
  const memo = new Map<number, Cover>()
  const cover = (from: number): Cover => {
    const cached = memo.get(from)
    if (cached) return cached
    let best: Cover = { phones: [], plain: 0, next: from }
    for (let to = from; to < Math.min(atoms.length, from + 8); to++) {
      const piece = run.slice(atoms[from].start, atoms[to].end)
      const digits = digitCount(piece)
      if (digits > 15) break
      if (digits < 9 || !isPhone(piece)) continue
      const tail = cover(to + 1)
      const plain = tail.plain + (/^\D*(?:0|84)/.test(piece) ? 1 : 0)
      const count = tail.phones.length + 1
      if (count > best.phones.length || (count === best.phones.length && (plain > best.plain || (plain === best.plain && tail.next > best.next)))) {
        best = { phones: [trimPhoneParens(piece), ...tail.phones], plain, next: tail.next }
      }
    }
    memo.set(from, best)
    return best
  }
  /** Mẩu thừa được phép: tối đa 6 chữ số, không có dấu + (dài hơn là SĐT gõ hỏng, để bộ kiểm báo sai). */
  const loose = (text: string): boolean => digitCount(text) <= 6 && !text.includes('+')
  let pick: { phones: string[]; keepFrom: number; keepTo: number; plain: number; lost: number } | null = null
  for (let skip = 0; skip < Math.min(4, atoms.length); skip++) {
    const prefix = run.slice(0, atoms[skip].start)
    if (skip > 0 && !loose(prefix)) break
    const found = cover(skip)
    if (found.phones.length === 0) continue
    const keepTo = atoms[found.next - 1].end
    const tail = run.slice(keepTo)
    // Mẩu cuối phải cách SĐT bằng khoảng trắng: "0909.123.456.7" là số gõ thừa, không phải SĐT + tên.
    if (found.next < atoms.length && !(loose(tail) && /^\s/.test(tail))) continue
    const lost = digitCount(prefix) + digitCount(tail)
    if (!pick || found.phones.length > pick.phones.length
      || (found.phones.length === pick.phones.length && (found.plain > pick.plain || (found.plain === pick.plain && lost < pick.lost)))) {
      pick = { phones: found.phones, keepFrom: atoms[skip].start, keepTo, plain: found.plain, lost }
    }
  }
  return pick && { phones: pick.phones, keepFrom: pick.keepFrom, keepTo: pick.keepTo }
}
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
    let prepared = prepareLine(text).trim()
    const tabNumbering = prepared.match(TAB_NUMBERING)
    if (tabNumbering && digitCount(prepared.slice(tabNumbering[0].length)) >= 9) prepared = prepared.slice(tabNumbering[0].length)
    const runs = [...prepared.matchAll(PHONE_RUN)].filter(match => digitCount(match[0]) >= 9)
    if (runs.length === 0) return { name: '', value: text, found: false }
    const phones: string[] = []
    const cuts: Array<[number, number]> = []
    for (const match of runs) {
      const run = match[0]
      const start = match.index ?? 0
      const split = splitValidPhones(run)
      if (!split) {
        phones.push(...splitPhoneRun(run))
        cuts.push([start, start + run.length])
        continue
      }
      phones.push(...split.phones)
      // Mẩu số trước SĐT ở đầu dòng là số thứ tự ("12. 0930 001 012 Lan"), giữa dòng là một phần của tên ("Phòng 302 0967…").
      // Số viết "+84" bắt đầu một cụm riêng ("12. (+84 901…)"): phần trước cụm SĐT đầu tiên chỉ là số thì cũng là số thứ tự,
      // trừ khi dòng đã bỏ cột số thứ tự tách bằng tab ("8⇥1322⇥0944…": "1322" là cột tên).
      const numbering = (start === 0 && split.keepFrom > 0 && LINE_NUMBER.test(run.slice(0, split.keepFrom)))
        || (!tabNumbering && cuts.length === 0 && start > 0 && split.keepFrom === 0 && LINE_NUMBER.test(prepared.slice(0, start).replace(/\(\s*$/, '')))
      cuts.push([numbering ? 0 : start + split.keepFrom, start + split.keepTo])
    }
    let rest = prepared
    for (const [from, to] of [...cuts].reverse()) rest = `${rest.slice(0, from)} ${rest.slice(to)}`
    rest = rest.trimStart().replace(NAME_NUMBERING, '')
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
