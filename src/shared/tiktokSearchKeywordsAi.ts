/**
 * Khung "aka gợi ý từ khoá" của chiến dịch "TikTok - Tìm kiếm & tương tác" (docs/TIKTOK_SEARCH_CAMPAIGN_PLAN.md mục 3).
 * Câu mô tả khách hàng → 3 nhóm từ khoá (Sát nhất / Mở rộng / Không dấu), hoặc một câu hỏi làm rõ kèm 2 lựa chọn.
 * Cấu hình AI ở ai_form_configs (mã khu vực campaign.tiktok.search_keywords, V805). Câu chữ anh duyệt 17/12/2026.
 */
import { CAMPAIGN_FORM_AI_MAX_PROMPT, type CampaignFormAiResult } from './campaignFormAi'
import { normalizeTiktokKeyword } from './tiktok'
import { TIKTOK_SEARCH_ACTION_ID, TIKTOK_SEARCH_DESCRIPTION_MAX_CHARS } from './tiktokSearch'

export const TIKTOK_KEYWORDS_AI_IPC = {
  generate: 'campaign-tiktok-keywords-ai:generate', cancel: 'campaign-tiktok-keywords-ai:cancel'
} as const

export const TIKTOK_KEYWORDS_AI_MESSAGES = {
  /** Mô tả quá ngắn / không phải mô tả khách hàng (câu anh duyệt). */
  short: 'Thêm vài chữ: bạn tìm ai, ở đâu, họ đang làm gì, để aka gợi ý sát hơn.',
  invalid: 'AI tạm thời chưa phản hồi. Vui lòng thử lại sau.',
  unavailable: 'AI tạm thời chưa phản hồi. Vui lòng thử lại sau.',
  /** Mọi từ khoá aka gợi ý đã có trong danh sách. */
  allExisting: 'Các từ khoá aka gợi ý đều đã có trong danh sách.'
} as const

/** Dưới số chữ này thì hiện câu nhắc thêm chữ (vẫn cho bấm, câu anh duyệt). */
export const TIKTOK_KEYWORDS_SHORT_WORDS = 3
export const TIKTOK_KEYWORDS_MAX_EXISTING = 200
const MAX_PER_GROUP = 8
const MAX_OPTION_CHARS = 60

export type TiktokKeywordGroupKey = 'close' | 'broad' | 'unaccented'
export const TIKTOK_KEYWORD_GROUPS: ReadonlyArray<{ key: TiktokKeywordGroupKey; title: string; hint: string }> = [
  { key: 'close', title: 'Sát nhất', hint: 'đúng đối tượng, ít kết quả hơn' },
  { key: 'broad', title: 'Mở rộng', hint: 'nhiều kết quả, có thể lẫn người không đúng' },
  { key: 'unaccented', title: 'Không dấu', hint: 'nhiều người gõ không dấu khi tìm trên TikTok' }
]

export interface TiktokKeywordsAiRequest {
  requestId: string
  description: string
  /** Từ khoá đã có trong danh sách (AI không gợi ý lại). */
  existing: string[]
  /** Câu trả lời cho câu hỏi làm rõ lần trước; '' = chưa có. "Bỏ qua, gợi ý luôn" gửi lựa chọn rỗng kèm skipQuestion. */
  answer: string
  skipQuestion: boolean
  /** "Gợi ý thêm": AI gợi ý từ khác hẳn các từ đã có. */
  more: boolean
}

export type TiktokKeywordsAiPatch =
  | { kind: 'groups'; groups: Record<TiktokKeywordGroupKey, string[]> }
  | { kind: 'question'; question: string; options: [string, string] }

export type TiktokKeywordsAiResult = CampaignFormAiResult<TiktokKeywordsAiPatch>

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const sameKeys = (value: Record<string, unknown>, expected: string[]) => Object.keys(value).sort().join() === [...expected].sort().join()

export function tiktokKeywordsDescriptionIsShort(description: string): boolean {
  return description.trim().split(/\s+/).filter(Boolean).length < TIKTOK_KEYWORDS_SHORT_WORDS
}

export function validateTiktokKeywordsAiRequest(input: unknown): TiktokKeywordsAiRequest {
  if (!record(input) || !sameKeys(input, ['requestId', 'description', 'existing', 'answer', 'skipQuestion', 'more'])
    || typeof input.requestId !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(input.requestId)
    || typeof input.description !== 'string' || !input.description.trim()
    || input.description.length > Math.min(CAMPAIGN_FORM_AI_MAX_PROMPT, TIKTOK_SEARCH_DESCRIPTION_MAX_CHARS)
    || !Array.isArray(input.existing) || input.existing.length > TIKTOK_KEYWORDS_MAX_EXISTING
    || !input.existing.every(item => typeof item === 'string' && item.length <= 200)
    || typeof input.answer !== 'string' || input.answer.length > 200
    || typeof input.skipQuestion !== 'boolean' || typeof input.more !== 'boolean') {
    throw new Error(TIKTOK_KEYWORDS_AI_MESSAGES.invalid)
  }
  return {
    requestId: input.requestId,
    description: input.description.replace(/\s+/g, ' ').trim(),
    existing: (input.existing as string[]).map(item => item.trim()).filter(Boolean),
    answer: input.answer.trim(),
    skipQuestion: input.skipQuestion,
    more: input.more
  }
}

/** Dữ liệu gửi AI (biến tiktokKeywordsContext của lời dặn V805). */
export function tiktokKeywordsAiContext(request: TiktokKeywordsAiRequest): string {
  return JSON.stringify({
    actionId: TIKTOK_SEARCH_ACTION_ID,
    description: request.description,
    existing: request.existing,
    answer: request.skipQuestion ? 'Không trả lời, cứ gợi ý theo mô tả.' : request.answer,
    more: request.more
  })
}

/**
 * Đọc câu trả lời AI: chuẩn hoá từ khoá (như danh sách từ khoá của form), bỏ trùng giữa các nhóm. Không còn từ nào thì coi như AI lỗi.
 * Không bỏ từ đã có trong danh sách: form tự đánh dấu "· đã có" cho từ đó (câu anh duyệt).
 */
export function parseTiktokKeywordsAiResponse(content: string, request: TiktokKeywordsAiRequest): TiktokKeywordsAiResult {
  let value: unknown
  try { value = JSON.parse(content) } catch { return { ok: false, code: 'invalid', message: TIKTOK_KEYWORDS_AI_MESSAGES.invalid } }
  if (!record(value) || !sameKeys(value, ['status', 'reason', 'question', 'groups'])) {
    return { ok: false, code: 'invalid', message: TIKTOK_KEYWORDS_AI_MESSAGES.invalid }
  }
  if (value.status === 'unsupported') return { ok: false, code: 'unsupported', message: TIKTOK_KEYWORDS_AI_MESSAGES.short }
  if (value.status === 'unclear') {
    const question = record(value.question) ? value.question : null
    const text = typeof question?.text === 'string' ? question.text.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    const options = Array.isArray(question?.options)
      ? question.options.filter((item): item is string => typeof item === 'string')
        .map(item => item.replace(/\s+/g, ' ').trim().slice(0, MAX_OPTION_CHARS)).filter(Boolean)
      : []
    // Đã trả lời / bỏ qua câu hỏi mà AI vẫn hỏi lại, hoặc câu hỏi hỏng: báo như mô tả chưa rõ.
    if (request.answer || request.skipQuestion || !text || options.length !== 2 || options[0] === options[1]) {
      return { ok: false, code: 'unclear', message: TIKTOK_KEYWORDS_AI_MESSAGES.short }
    }
    return { ok: true, patch: { kind: 'question', question: text, options: [options[0], options[1]] } }
  }
  if (value.status !== 'ok' || !record(value.groups)) return { ok: false, code: 'invalid', message: TIKTOK_KEYWORDS_AI_MESSAGES.invalid }
  const seen = new Set<string>()
  const groups = { close: [], broad: [], unaccented: [] } as Record<TiktokKeywordGroupKey, string[]>
  for (const { key } of TIKTOK_KEYWORD_GROUPS) {
    const raw = (value.groups as Record<string, unknown>)[key]
    if (!Array.isArray(raw)) continue
    for (const item of raw) {
      if (typeof item !== 'string' || groups[key].length >= MAX_PER_GROUP) continue
      const keyword = normalizeTiktokKeyword(item.replace(/^#+/, ''))
      if (!keyword || /https?:|@|\d{8,}/i.test(keyword)) continue
      const lower = keyword.toLowerCase()
      if (seen.has(lower)) continue
      seen.add(lower)
      groups[key].push(lower)
    }
  }
  if (seen.size === 0) return { ok: false, code: 'invalid', message: TIKTOK_KEYWORDS_AI_MESSAGES.invalid }
  return { ok: true, patch: { kind: 'groups', groups } }
}
