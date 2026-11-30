/**
 * Bot từ khoá: so khớp và kiểm quy tắc (hàm thuần, không I/O). Chép từ bot từ khoá của Chat Web
 * (akaAgentChatApi `packages/chat-domain/src/chatbotKeyword.ts`, `dev` 32cc526); cùng 200 ca chuẩn
 * `scripts/keyword-bot/chatbotKeyword.golden.json`. Đổi luật so khớp thì đổi ở Chat Web trước rồi chép lại.
 *
 * Khác bản gốc: regex viết bằng `new RegExp` và không trải chuỗi (tsconfig.web.json không đặt target).
 * Dùng chung cho tiến trình chính (bộ chạy) và giao diện (ô "Thử với tin mẫu").
 */

export type KeywordJoin = 'and' | 'or'
export type KeywordOperator = 'contains' | 'not_contains'
export type KeywordQuantifier = 'any' | 'all'

export interface KeywordCondition {
  /** Nối với điều kiện trước; điều kiện đầu luôn là `and`. */
  join: KeywordJoin
  field: 'message'
  operator: KeywordOperator
  quantifier: KeywordQuantifier
  keywords: string[]
}

export interface KeywordMatchRule {
  conditions: readonly KeywordCondition[]
  matchWholeWord: boolean
  matchIgnoreAccents: boolean
}

export interface KeywordConditionResult {
  matched: boolean
  /** Từ khoá tìm thấy trong tin (đúng cách viết đã lưu), theo thứ tự trong điều kiện. */
  hits: string[]
}

export interface KeywordRuleResult {
  matched: boolean
  /** Kết quả từng điều kiện có từ khoá, cùng thứ tự với `conditions` (điều kiện không có từ khoá: `null`). */
  conditions: Array<KeywordConditionResult | null>
  /** Từ khoá đã khớp của các điều kiện "Chứa" đúng. */
  matchedKeywords: string[]
}

/** Ký tự vô hình (zero-width, word joiner, BOM). Bỏ TRƯỚC khi NFC: nằm giữa chữ và dấu thì NFC không ghép được. */
const INVISIBLE_CHARS = /[​-‍⁠﻿]/g
/** Ký tự điều khiển C0/C1 (trừ xuống dòng, tab): Postgres không lưu được NUL, các ký tự còn lại không hiện được. */
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g
const TONE_PAIRS = new RegExp('[òóỏõọ][ae]|[ùúủũụ]y', 'gu')
const URL_PATHS = new RegExp('(?<=^|\\s)(?:https?:\\/\\/|www\\.)([^\\s/?#]*)\\S*', 'giu')
const NON_WORDS = new RegExp('[^\\p{L}\\p{N}]+', 'gu')

export function charCount(value: string): number {
  return Array.from(value).length
}

export function keywordNfc(value: string): string {
  return value.replace(INVISIBLE_CHARS, '').normalize('NFC')
}

/** Gọn một chuỗi người dùng nhập: bỏ ký tự vô hình, NFC, ký tự điều khiển thành khoảng trắng, gộp khoảng trắng, cắt hai đầu. */
export function cleanKeywordText(value: string): string {
  return keywordNfc(String(value)).replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim()
}

/** Nội dung trả lời: NFC, xuống dòng \n, bỏ ký tự điều khiển, cắt hai đầu. */
export function cleanKeywordReply(value: string): string {
  return keywordNfc(String(value)).replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, '').trim()
}

/** Hai cách đặt dấu thanh của cùng âm tiết ("khóa"/"khoá", "thủy"/"thuỷ"): đưa về dấu trên nguyên âm sau. */
function canonicalVietnameseTone(value: string): string {
  return value.replace(TONE_PAIRS, pair => {
    const decomposed = pair[0].normalize('NFD')
    return decomposed[0] + (pair[1] + decomposed.slice(1)).normalize('NFC')
  })
}

/** Chuẩn hoá để so: bỏ ký tự vô hình, NFC, chữ thường, thống nhất cách đặt dấu thanh; bỏ dấu (kể cả đ → d) khi được yêu cầu. */
export function normalizeKeywordHaystack(text: string, ignoreAccents: boolean): string {
  let value = canonicalVietnameseTone(keywordNfc(String(text)).toLowerCase())
  if (ignoreAccents) value = value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd')
  return value
}

/** Đường dẫn trong tin của khách chỉ giữ tên miền (phần `/bang-gia`, `?q=…` không phải lời khách). */
export function stripKeywordUrlPaths(text: string): string {
  return String(text).replace(INVISIBLE_CHARS, '').replace(URL_PATHS, (_match, host: string) => ` ${host} `)
}

function wordSequence(text: string): string {
  return ` ${text.replace(NON_WORDS, ' ').trim()} `
}

/** Một quy tắc đã dựng sẵn để so nhiều lần (chuẩn hoá từ khoá một lần). */
export class KeywordMatcher {
  private readonly prepared: Array<{ condition: KeywordCondition; needles: Array<{ value: string; mode: 'words' | 'text' }> } | null>

  constructor(private readonly rule: KeywordMatchRule) {
    this.prepared = rule.conditions.map(condition => {
      if (condition.keywords.length === 0) return null
      const needles = condition.keywords.map(keyword => {
        const normalized = normalizeKeywordHaystack(cleanKeywordText(keyword), rule.matchIgnoreAccents).trim()
        if (!rule.matchWholeWord) return { value: normalized, mode: 'text' as const }
        const words = wordSequence(normalized).trim()
        // Từ khoá không có chữ hay số ("🙏", "???"): không có "từ" để so nguyên từ, so nguyên chuỗi.
        return words ? { value: words, mode: 'words' as const } : { value: normalized, mode: 'text' as const }
      })
      return { condition, needles }
    })
  }

  evaluate(text: string): KeywordRuleResult {
    const normalized = normalizeKeywordHaystack(stripKeywordUrlPaths(text), this.rule.matchIgnoreAccents)
    const words = this.rule.matchWholeWord ? wordSequence(normalized) : ''
    const hasText = normalized.trim() !== ''
    const conditions = this.prepared.map((entry): KeywordConditionResult | null => {
      if (!entry) return null
      const hits: string[] = []
      entry.needles.forEach((needle, index) => {
        if (!needle.value) return
        const found = needle.mode === 'words' ? words.includes(` ${needle.value} `) : normalized.includes(needle.value)
        if (found) hits.push(entry.condition.keywords[index])
      })
      const contains = entry.condition.quantifier === 'any'
        ? hits.length > 0
        : hits.length === entry.needles.filter(needle => needle.value).length && hits.length > 0
      return { matched: entry.condition.operator === 'contains' ? contains : !contains, hits }
    })
    // Câu hỏi không có chữ không khớp quy tắc nào, kể cả quy tắc chỉ có "Không chứa".
    if (!hasText) {
      return { matched: false, conditions: conditions.map(result => result ? { matched: false, hits: [] } : null), matchedKeywords: [] }
    }
    // Điều kiện đầu và mọi điều kiện nối "Và" cùng đúng, hoặc có một điều kiện nối "Hoặc" đúng. Điều kiện không có từ khoá không tham gia.
    let andMatched = true
    let orMatched = false
    let effectiveIndex = 0
    let anyEffective = false
    conditions.forEach((result, index) => {
      if (!result) return
      anyEffective = true
      const join = effectiveIndex === 0 ? 'and' : this.rule.conditions[index].join
      effectiveIndex += 1
      if (join === 'and') andMatched = andMatched && result.matched
      else orMatched = orMatched || result.matched
    })
    const matched = anyEffective && (andMatched || orMatched)
    const matchedKeywords: string[] = []
    if (matched) {
      conditions.forEach((result, index) => {
        if (!result || !result.matched || this.rule.conditions[index].operator !== 'contains') return
        for (const hit of result.hits) if (!matchedKeywords.includes(hit)) matchedKeywords.push(hit)
      })
    }
    return { matched, conditions, matchedKeywords }
  }
}

export function evaluateKeywordRule(rule: KeywordMatchRule, text: string): KeywordRuleResult {
  return new KeywordMatcher(rule).evaluate(text)
}

/** Quy tắc khớp đầu tiên theo thứ tự, chỉ xét quy tắc đang bật. */
export function firstMatchingKeywordRule<T extends KeywordMatchRule & { isEnabled: boolean }>(
  rules: readonly T[],
  text: string
): { rule: T; index: number; result: KeywordRuleResult } | null {
  for (let index = 0; index < rules.length; index += 1) {
    const rule = rules[index]
    if (!rule.isEnabled) continue
    const result = evaluateKeywordRule(rule, text)
    if (result.matched) return { rule, index, result }
  }
  return null
}

/**
 * Điều kiện đọc từ DB có đúng khuôn app này hiểu không. Khác Chat Web (bản đó đọc phép so lạ thành "chứa"): app đã cài không sửa được,
 * nên gặp khuôn lạ thì KHÔNG chạy quy tắc thay vì đoán.
 */
export function parseStoredKeywordConditions(value: unknown): KeywordCondition[] | null {
  if (!Array.isArray(value)) return null
  const conditions: KeywordCondition[] = []
  for (let index = 0; index < value.length; index += 1) {
    const raw = value[index] as Record<string, unknown> | null
    if (!raw || typeof raw !== 'object' || (raw.field ?? 'message') !== 'message') return null
    if (raw.operator !== 'contains' && raw.operator !== 'not_contains') return null
    if (raw.quantifier !== 'any' && raw.quantifier !== 'all') return null
    if (index > 0 && raw.join !== 'and' && raw.join !== 'or') return null
    if (!Array.isArray(raw.keywords) || raw.keywords.some(keyword => typeof keyword !== 'string')) return null
    conditions.push({
      join: index === 0 ? 'and' : raw.join as KeywordJoin,
      field: 'message',
      operator: raw.operator,
      quantifier: raw.quantifier,
      keywords: (raw.keywords as string[]).filter(keyword => keyword.trim() !== '')
    })
  }
  return conditions
}
