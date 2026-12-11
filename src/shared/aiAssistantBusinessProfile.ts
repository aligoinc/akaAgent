/**
 * Hồ sơ kinh doanh của khách cho Trợ lý aka (akaAgent V700, docs/AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 7): bán gì, khách là ai,
 * khu vực, mức giá, kênh. Trợ lý dùng để gợi ý tìm khách đúng nơi và mẫu tin; khách xem, sửa, xoá ở Cài đặt (Web, iOS).
 * Mỗi trường lưu kèm nguồn: `customer` (khách tự nhập / tự nói) hoặc `inferred` (trợ lý suy ra, khách đã xác nhận).
 */
export const AI_ASSISTANT_BUSINESS_PROFILE_ENDPOINT = '/ai-assistant/business-profile'
export const AI_ASSISTANT_BUSINESS_PROFILE_MAX_LENGTH = 300

export const AI_ASSISTANT_BUSINESS_PROFILE_FIELDS = [
  { key: 'sells', label: 'Bạn bán gì', placeholder: 'Ví dụ: căn hộ 2 phòng ngủ, vay tín chấp, mỹ phẩm' },
  { key: 'customers', label: 'Khách của bạn là ai', placeholder: 'Ví dụ: vợ chồng trẻ mua nhà lần đầu, công nhân khu công nghiệp' },
  { key: 'area', label: 'Khu vực', placeholder: 'Ví dụ: Quận 7, TP.HCM' },
  { key: 'priceRange', label: 'Mức giá', placeholder: 'Ví dụ: 2–3 tỷ, từ 300.000 đ' },
  { key: 'channels', label: 'Kênh đang dùng', placeholder: 'Ví dụ: Zalo, nhóm Facebook' }
] as const

export type AiAssistantBusinessProfileField = typeof AI_ASSISTANT_BUSINESS_PROFILE_FIELDS[number]['key']
export const AI_ASSISTANT_BUSINESS_PROFILE_KEYS = AI_ASSISTANT_BUSINESS_PROFILE_FIELDS.map(field => field.key) as AiAssistantBusinessProfileField[]

export interface AiAssistantBusinessProfileEntry {
  value: string
  source: 'customer' | 'inferred'
  at: string | null
}

export interface AiAssistantBusinessProfile {
  /** false: tính năng chưa mở cho người này (hoặc máy chủ chưa có); app không hiện mục. */
  enabled: boolean
  profile: Partial<Record<AiAssistantBusinessProfileField, AiAssistantBusinessProfileEntry>>
  updatedAt: string | null
}

export const AI_ASSISTANT_BUSINESS_PROFILE_EMPTY: AiAssistantBusinessProfile = { enabled: false, profile: {}, updatedAt: null }

/** Bản nháp form: mỗi trường một chuỗi. */
export type AiAssistantBusinessProfileDraft = Record<AiAssistantBusinessProfileField, string>

const isRow = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown): string => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''

export function parseAiAssistantBusinessProfile(value: unknown): AiAssistantBusinessProfile {
  const row = isRow(value) ? value : {}
  if (row.enabled !== true) return { ...AI_ASSISTANT_BUSINESS_PROFILE_EMPTY }
  const source = isRow(row.profile) ? row.profile : {}
  const profile: AiAssistantBusinessProfile['profile'] = {}
  for (const key of AI_ASSISTANT_BUSINESS_PROFILE_KEYS) {
    const raw = source[key]
    const entry = isRow(raw) ? raw : typeof raw === 'string' ? { value: raw } : null
    const v = entry ? text(entry.value).slice(0, AI_ASSISTANT_BUSINESS_PROFILE_MAX_LENGTH) : ''
    if (!v) continue
    profile[key] = { value: v, source: entry?.source === 'inferred' ? 'inferred' : 'customer', at: typeof entry?.at === 'string' ? entry.at : null }
  }
  return { enabled: true, profile, updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : null }
}

export function aiAssistantBusinessProfileDraft(profile: AiAssistantBusinessProfile['profile']): AiAssistantBusinessProfileDraft {
  const draft = {} as AiAssistantBusinessProfileDraft
  for (const key of AI_ASSISTANT_BUSINESS_PROFILE_KEYS) draft[key] = profile[key]?.value ?? ''
  return draft
}

/** Trường đã đổi so với hồ sơ đang lưu (chuỗi rỗng = xoá trường). Không đổi gì thì null. */
export function aiAssistantBusinessProfileChanges(draft: AiAssistantBusinessProfileDraft,
  profile: AiAssistantBusinessProfile['profile']): Partial<AiAssistantBusinessProfileDraft> | null {
  const changes: Partial<AiAssistantBusinessProfileDraft> = {}
  for (const key of AI_ASSISTANT_BUSINESS_PROFILE_KEYS) {
    const next = text(draft[key]).slice(0, AI_ASSISTANT_BUSINESS_PROFILE_MAX_LENGTH)
    if (next !== (profile[key]?.value ?? '')) changes[key] = next
  }
  return Object.keys(changes).length ? changes : null
}

/** Công tắc `ai_assistant.sales_today` (đọc giống hàm DB V700): thiếu dòng = mọi người, giá trị hỏng = tắt. */
export function aiAssistantSalesTodayAudienceAllows(value: unknown, isAdminAkabiz: boolean): boolean {
  if (value === null || value === undefined) return true
  let parsed: unknown = value
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value) } catch { return false }
  }
  const audience = isRow(parsed) && typeof parsed.audience === 'string' ? parsed.audience : 'off'
  return audience === 'all' || (audience === 'admin_akabiz' && isAdminAkabiz)
}
