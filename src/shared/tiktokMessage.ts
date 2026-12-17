import {
  isTiktokCommentSeedingAction, normalizeTiktokUsername, parseTiktokPostUrl, parseTiktokUrl, tiktokCommentLength, tiktokPostUrl
} from './tiktok'

export const TIKTOK_MESSAGE_ACTION_ID = 'tiktok_message'
export const TIKTOK_MESSAGE_ACTION_CODE = 'tiktok_message'
export const TIKTOK_MESSAGE_ACTION_NAME = 'Nhắn tin TikTok'
export const TIKTOK_MESSAGE_CONTENT_CHANNEL = 'tiktok_message'
export const TIKTOK_MESSAGE_MAX_CHARS_SETTING_KEY = 'tiktok.message_max_chars'
export const TIKTOK_MESSAGE_MAX_IMAGES = 9
export const TIKTOK_MESSAGE_DEFAULT_LIMITS = { daily: 30, hourly: 9, sleepSeconds: 30 } as const

export function isTiktokMessageAction(actionId: string | null | undefined): boolean {
  return String(actionId ?? '').trim() === TIKTOK_MESSAGE_ACTION_ID
}

/** Ô "Không nhắn lại người đã nhắn trong chiến dịch" (anh chốt 16/12/2026: bật sẵn; tắt thì thêm data trùng vẫn gửi lại).
 *  Chưa có cài đặt hoặc khác `false` = bật. */
export function tiktokMessageSkipMessaged(extraSettings: unknown): boolean {
  const settings = (extraSettings as { tiktokMessage?: unknown } | null | undefined)?.tiktokMessage
  return !(settings && typeof settings === 'object' && (settings as { skipMessaged?: unknown }).skipMessaged === false)
}

export function isTiktokCampaignAction(actionId: string | null | undefined): boolean {
  // 'tiktok_search' = TIKTOK_SEARCH_ACTION_ID (tiktokSearch.ts import file này, viết thẳng để tránh vòng import).
  return isTiktokCommentSeedingAction(actionId) || isTiktokMessageAction(actionId) || String(actionId ?? '').trim() === 'tiktok_search'
}

export type TiktokMessageTargetKind = 'account' | 'video'
export type TiktokMessageTargetRejection = 'empty' | 'short_link' | 'not_tiktok' | 'invalid'

export type TiktokMessageTarget = {
  kind: TiktokMessageTargetKind
  uid: string
  name: string
  videoId?: string
}

export type TiktokMessageTargetResult =
  | { ok: true; target: TiktokMessageTarget }
  | { ok: false; reason: TiktokMessageTargetRejection; raw: string }

export function normalizeTiktokMessageTarget(value: unknown): TiktokMessageTargetResult {
  const raw = String(value ?? '').trim()
  try {
    const account = normalizeTiktokUsername(raw)
    if (!account.ok) return { ...account, raw }
    // normalizeTiktokUsername cũng nhận mọi đường dẫn bắt đầu bằng /@user.
    // Không được biến link bài sai hoặc thiếu mã thành lệnh nhắn thẳng cho @user.
    const url = raw.includes('/') ? parseTiktokUrl(raw) : null
    if (url && !/^https?:$/.test(url.protocol)) return { ok: false, reason: 'invalid', raw }
    if (!url || /^\/@[^/]+\/?$/.test(url.pathname)) {
      return { ok: true, target: { kind: 'account', uid: account.username, name: account.username } }
    }
    const post = parseTiktokPostUrl(raw)
    if (!post || url.pathname.replace(/\/$/, '').split('/').length !== 4) return { ok: false, reason: 'invalid', raw }
    return { ok: true, target: {
      kind: 'video', uid: tiktokPostUrl({ username: post.username, postId: post.postId }),
      name: `${post.username} · video ${post.postId}`, videoId: post.postId
    } }
  } catch {
    // URL có escape % không hợp lệ.
    return { ok: false, reason: 'invalid', raw }
  }
}

export interface TiktokMessageTargetRows {
  rows: TiktokMessageTarget[]
  rejected: Array<{ line: number; raw: string; reason: TiktokMessageTargetRejection }>
  duplicates: number
}

export function parseTiktokMessageTargetRows(text: unknown): TiktokMessageTargetRows {
  const result: TiktokMessageTargetRows = { rows: [], rejected: [], duplicates: 0 }
  const seen = new Set<string>()
  String(text ?? '').split(/\r\n?|\n/).forEach((line, index) => {
    const parsed = normalizeTiktokMessageTarget(line)
    if (!parsed.ok) {
      result.rejected.push({ line: index + 1, raw: parsed.raw, reason: parsed.reason })
    } else if (seen.has(parsed.target.uid)) {
      result.duplicates++
    } else {
      seen.add(parsed.target.uid)
      result.rows.push(parsed.target)
    }
  })
  return result
}

export const TIKTOK_MESSAGE_TARGET_REJECTION_TEXT: Record<TiktokMessageTargetRejection, string> = {
  empty: 'Dòng trống.',
  short_link: 'Link rút gọn chưa dùng được, mở link rồi dán link đầy đủ.',
  not_tiktok: 'Không phải link TikTok.',
  invalid: 'Không đọc được tài khoản hoặc video TikTok.'
}

export function tiktokMessageLength(value: unknown): number {
  return tiktokCommentLength(value)
}

export function tiktokMessageTooLongQuestion(variants: readonly string[], maxChars: number): string | null {
  const index = variants.findIndex(variant => tiktokMessageLength(variant) > maxChars)
  if (index < 0) return null
  const length = tiktokMessageLength(variants[index]).toLocaleString('vi-VN')
  return `Tin nhắn thứ ${index + 1} dài ${length} ký tự, vượt giới hạn ${maxChars.toLocaleString('vi-VN')} ký tự. TikTok có thể không gửi được tin quá dài.`
}
