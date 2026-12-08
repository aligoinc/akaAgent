/**
 * Ghép ba bản khi lưu chiến dịch đã sửa (akaAgent docs/CAMPAIGN_VIEW_THEN_EDIT_PLAN.md mục 5.5).
 *
 * Chiến dịch vẫn chạy trong lúc khách sửa form, và bộ chạy có ghi vào cột cấu hình (dời lịch, dấu đã lấy danh sách trong
 * `extraSettings`). Form không được ghi đè bản cũ của mình lên các giá trị đó, nên chỉ ghi các ô khách đã đổi:
 *
 * - `base` / `next`: dữ liệu sẽ lưu, dựng bằng đúng hàm lúc lưu, chụp lúc vào chế độ sửa (P0) và lúc bấm Lưu (P1).
 *   So hai bản này (không so với DB) để biết khách đổi ô nào: form tự chuẩn hoá / thêm mặc định cho chiến dịch cũ.
 * - `before` / `latest`: cấu hình đọc từ DB lúc vào chế độ sửa (B) và sau khi chiến dịch đã tạm dừng (D), cùng tên khoá
 *   với dữ liệu sẽ lưu. Khoá không có trong cấu hình (dữ liệu đi kèm như data mới) coi như nơi khác không đổi.
 *
 * Ô khách đổi mà nơi khác cũng đổi sang giá trị khác thì không lưu (xung đột), trừ các ô bộ chạy tự ghi: khách thắng.
 * `extraSettings` so theo từng khoá cấp một; khối được ghi là khối của D cộng các khoá khách đổi (khách bỏ khoá thì bỏ).
 *
 * Tệp này chép nguyên văn sang akaAgent `src/shared/campaignEditMerge.ts`; sửa ở đây trước rồi chép lại.
 */

/** Cột bộ chạy tự ghi khi chiến dịch đang chạy (bảo trì đầu ngày, hết khung giờ, lặp lại, chạy tiếp ở ngày mới). */
export const CAMPAIGN_RUNTIME_OWNED_FIELDS: readonly string[] = ['schedule']

/** Khoá `extraSettings` bộ chạy tự ghi: vị trí xoay vòng, chiến dịch con đã tạo, dấu đã lấy danh sách đầu lượt. */
export const CAMPAIGN_RUNTIME_OWNED_EXTRA_KEYS: readonly string[] = [
  'sourceLinkIndex',
  'contentRotationIndex',
  'postBumpRotationIndex',
  'internalSmsCreatedCampaignIdsByAccount',
  'postBumpCreatedCampaignIdsByAccount',
  'zaloFriendDataMaterializedAt',
  'zaloFriendMaterializedCount',
  'zaloBirthdayDataMaterializedDate',
  'zaloBirthdayMaterializedCount',
  'zaloFriendRecommendationDataMaterializedAt',
  'zaloFriendRecommendationMaterializedCount',
  'zaloCancelFriendRequestDataMaterializedAt',
  'zaloCancelFriendRequestMaterializedCount'
]

export type CampaignEditRecord = Record<string, unknown>

export interface CampaignEditMergeInput {
  /** P0: dữ liệu sẽ lưu, dựng lúc vào chế độ sửa. */
  base: CampaignEditRecord
  /** P1: dữ liệu sẽ lưu, dựng lúc bấm Lưu. */
  next: CampaignEditRecord
  /** B: cấu hình DB lúc vào chế độ sửa. */
  before: CampaignEditRecord
  /** D: cấu hình DB sau khi chiến dịch đã tạm dừng. */
  latest: CampaignEditRecord
  /** Tên khoá chứa cài đặt thêm (mặc định `extraSettings`). */
  extraKey?: string
}

export type CampaignEditMergeResult =
  | { kind: 'unchanged' }
  | { kind: 'write'; updates: CampaignEditRecord; changedFields: string[] }
  | { kind: 'conflict'; fields: string[] }

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** JSON có sắp khoá, bỏ khoá mang `undefined` (như JSON.stringify), để so hai giá trị không phụ thuộc thứ tự khoá. */
export function campaignEditCanonical(value: unknown): string {
  if (value === undefined || value === null) return 'null'
  if (Array.isArray(value)) return `[${value.map(item => campaignEditCanonical(item === undefined ? null : item)).join(',')}]`
  if (isPlainObject(value)) {
    const keys = Object.keys(value).filter(key => value[key] !== undefined).sort()
    return `{${keys.map(key => `${JSON.stringify(key)}:${campaignEditCanonical(value[key])}`).join(',')}}`
  }
  if (typeof value === 'number' && !Number.isFinite(value)) return 'null'
  if (value instanceof Date) return JSON.stringify(value.toISOString())
  return JSON.stringify(value)
}

export const sameCampaignEditValue = (a: unknown, b: unknown): boolean => campaignEditCanonical(a) === campaignEditCanonical(b)

const has = (record: CampaignEditRecord, key: string): boolean => Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined

function unionKeys(...records: CampaignEditRecord[]): string[] {
  const keys: string[] = []
  for (const record of records) {
    for (const key of Object.keys(record)) if (keys.indexOf(key) < 0) keys.push(key)
  }
  return keys.sort()
}

/**
 * Mốc thay cho P0 khi form không dựng được dữ liệu sẽ lưu lúc mở (form đang dở, ví dụ chiến dịch cũ thiếu một ô bắt buộc):
 * cấu hình lúc vào chế độ sửa (B), riêng các khoá `extraSettings` bộ chạy tự ghi lấy theo P1. Khách không sửa được các khoá này,
 * còn form điền mặc định cho khoá B chưa có; so thẳng với B thì giá trị mặc định đó bị coi là khách đổi và đè lên giá trị bộ chạy
 * vừa ghi trong lúc khách sửa.
 */
export function campaignEditFallbackBase(before: CampaignEditRecord, next: CampaignEditRecord, extraKey = 'extraSettings'): CampaignEditRecord {
  const beforeExtra = isPlainObject(before[extraKey]) ? before[extraKey] as Record<string, unknown> : {}
  const nextExtra = isPlainObject(next[extraKey]) ? next[extraKey] as Record<string, unknown> : {}
  const extra: Record<string, unknown> = { ...beforeExtra }
  for (const key of CAMPAIGN_RUNTIME_OWNED_EXTRA_KEYS) {
    if (has(nextExtra, key)) extra[key] = nextExtra[key]
    else delete extra[key]
  }
  return { ...before, [extraKey]: extra }
}

/** Dữ liệu sẽ lưu có khác nhau không (P0 so với P1). */
export function campaignEditPayloadChanged(base: CampaignEditRecord, next: CampaignEditRecord): boolean {
  return !sameCampaignEditValue(base, next)
}

export function mergeCampaignEdit(input: CampaignEditMergeInput): CampaignEditMergeResult {
  const { base, next, before, latest } = input
  const extraKey = input.extraKey || 'extraSettings'
  const updates: CampaignEditRecord = {}
  const changedFields: string[] = []
  const conflicts: string[] = []

  for (const key of unionKeys(base, next)) {
    if (sameCampaignEditValue(base[key], next[key])) continue
    if (key === extraKey) {
      const extra = mergeExtraSettings(base[key], next[key], before[key], latest[key])
      if (extra.conflicts.length > 0) {
        for (const field of extra.conflicts) conflicts.push(`${extraKey}.${field}`)
        continue
      }
      if (extra.changed.length === 0) continue
      updates[key] = extra.value
      for (const field of extra.changed) changedFields.push(`${extraKey}.${field}`)
      continue
    }
    // Khoá không có trong cấu hình đọc từ DB (dữ liệu đi kèm) thì không có "nơi khác" để so.
    const tracked = has(before, key) || has(latest, key)
    const otherChanged = tracked && !sameCampaignEditValue(before[key], latest[key])
    if (otherChanged && !sameCampaignEditValue(latest[key], next[key]) && CAMPAIGN_RUNTIME_OWNED_FIELDS.indexOf(key) < 0) {
      conflicts.push(key)
      continue
    }
    updates[key] = next[key]
    changedFields.push(key)
  }

  if (conflicts.length > 0) return { kind: 'conflict', fields: conflicts }
  if (changedFields.length === 0) return { kind: 'unchanged' }
  return { kind: 'write', updates, changedFields }
}

function mergeExtraSettings(baseValue: unknown, nextValue: unknown, beforeValue: unknown, latestValue: unknown) {
  const base = isPlainObject(baseValue) ? baseValue : {}
  const next = isPlainObject(nextValue) ? nextValue : {}
  const before = isPlainObject(beforeValue) ? beforeValue : {}
  const latest = isPlainObject(latestValue) ? latestValue : {}
  const value: Record<string, unknown> = { ...latest }
  const changed: string[] = []
  const conflicts: string[] = []
  for (const key of unionKeys(base, next)) {
    if (sameCampaignEditValue(base[key], next[key])) continue
    const otherChanged = !sameCampaignEditValue(before[key], latest[key])
    if (otherChanged && !sameCampaignEditValue(latest[key], next[key]) && CAMPAIGN_RUNTIME_OWNED_EXTRA_KEYS.indexOf(key) < 0) {
      conflicts.push(key)
      continue
    }
    if (has(next, key)) value[key] = next[key]
    else delete value[key]
    changed.push(key)
  }
  return { value, changed, conflicts }
}
