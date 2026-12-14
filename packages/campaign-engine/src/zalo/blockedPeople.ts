/**
 * Nhắn tin theo SĐT không gửi cho người tài khoản gửi đã chặn, tầng 2 (akaAgent docs/ZALO_BLOCKED_BY_ACCOUNT_PHONE_PLAN.md mục 3.2; anh chốt
 * 10/12/2026). Tầng 1 (V753, chỉ DB) bỏ trước khi tra số những người app đã biết SĐT; tầng này so người vừa tra được (Zalo ID của đúng tài
 * khoản gửi + Global ID) với danh sách chặn của tài khoản.
 *
 * Danh sách đọc qua RPC V754 aka_agent_engine_blocked_people_v1 (xác thực bằng lease) một lần mỗi lượt chạy, đọc lại sau 10 phút; DB quyết
 * có bật không (loại, có nhắn tin, ô "Không gửi tin đến Zalo đã bị tài khoản chặn", công tắc campaign.skip_blocked_by_account, tài khoản có
 * chặn ai). Trùng thì tín hiệu engine 'blocked_by_account' (EXC07, chính sách như EXC01: data "tạm dừng" kèm câu, không gửi, không tính
 * lượt, không cộng chuỗi, chạy data kế). Đọc danh sách lỗi (DB chưa có V754, mạng) thì gửi như thường, đọc lại sau 1 phút.
 */
import type { RawOutcome } from '../contracts.js'
import type { StepContext } from '../runUnit.js'
import { CancelledError, errorMessage, withDeadline } from '../boundary.js'

type JsonObject = Record<string, unknown>

export const BLOCKED_BY_ACCOUNT_SIGNAL = 'blocked_by_account'
export const BLOCKED_BY_ACCOUNT_ERROR_CODE = 'err_engine_blocked_by_account'
/** Ghi chú data (câu anh duyệt 07/12/2026, như V729 / V753); chính sách V754 ghi '{message}' vào ghi chú. */
export const BLOCKED_BY_ACCOUNT_NOTE = 'Không gửi vì tài khoản đã chặn người này.'
/** Khoá trong extra_settings của ô chọn (V729). Chưa có khoá = tích; chỉ JSON false là bỏ tích. */
export const BLOCKED_BY_ACCOUNT_SETTING_KEY = 'zaloSkipBlockedByAccount'
export const BLOCKED_PEOPLE_TTL_MS = 10 * 60_000
export const BLOCKED_PEOPLE_RETRY_MS = 60_000
const BLOCKED_PEOPLE_TIMEOUT_MS = 15_000
const ZALO_MESSAGE_PHONE = 'zalo_message_phone'

export interface BlockedPeople {
  /** DB có bật bước này cho chiến dịch + tài khoản không. */
  enabled: boolean
  /** Zalo ID (riêng theo nick của tài khoản gửi) của người bị chặn. */
  uids: readonly string[]
  /** Zalo Global ID của người bị chặn. */
  globalIds: readonly string[]
}

export interface ZaloBlockedPeoplePort {
  /** V754 aka_agent_engine_blocked_people_v1. Ném lỗi khi không đọc được (kể cả DB trả { ok: false }). Nơi chạy chưa có thì bỏ bước này. */
  blockedPeople?(ctx: StepContext): Promise<BlockedPeople>
}

interface BlockedCampaign { id: number; actionId: string; extraSettings: JsonObject }

/** Chiến dịch có bước này không (phần biết trên máy; phần còn lại DB quyết qua `enabled`). */
export function blockedPhoneActive(campaign: BlockedCampaign): boolean {
  const extra = campaign.extraSettings
  return campaign.actionId === ZALO_MESSAGE_PHONE && extra.enableMessage === true && extra[BLOCKED_BY_ACCOUNT_SETTING_KEY] !== false
}

// Như private.aka_agent_uid_guard_norm (V679) và normalizeGuardUid của Desktop / Web: bỏ khoảng trắng (cả U+001C–U+001F, U+0085 mà \s
// của DB production nhận) và một đuôi "_0".
const UID_SPACE = new RegExp('[\\s\\u001c-\\u001f\\u0085\\u00a0\\u1680\\u2000-\\u200b\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+', 'g')
export function normalizeBlockedUid(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  return String(value).replace(UID_SPACE, '').replace(/_0$/, '')
}
const normalizeGid = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '')

interface Entry { at: number; value: { enabled: boolean; uids: Set<string>; globalIds: Set<string> } | null }
const ENTRY_LIMIT = 64
const entries = new Map<string, Entry>()
function remember(key: string, entry: Entry): void {
  entries.delete(key)
  entries.set(key, entry)
  while (entries.size > ENTRY_LIMIT) {
    const oldest = entries.keys().next().value
    if (oldest === undefined) break
    entries.delete(oldest)
  }
}
/** Chỉ dùng trong bài kiểm. */
export function resetBlockedPeopleCache(): void {
  entries.clear()
}

function parse(value: unknown): Entry['value'] {
  if (!value || typeof value !== 'object') throw new Error('Danh sách người bị chặn không hợp lệ')
  const row = value as Record<string, unknown>
  const list = (items: unknown, norm: (item: unknown) => string): Set<string> =>
    new Set((Array.isArray(items) ? items : []).map(norm).filter(item => item !== ''))
  return { enabled: row.enabled === true, uids: list(row.uids, normalizeBlockedUid), globalIds: list(row.globalIds, normalizeGid) }
}

export interface BlockedPersonInput {
  campaign: BlockedCampaign
  uid?: string | null
  globalId?: string | null
  trace?: (event: { type: string; [key: string]: unknown }) => void
  timeoutMs?: number
}

/**
 * Người vừa tra được có trong danh sách chặn của tài khoản gửi không. Trùng thì trả kết quả lỗi (tín hiệu blocked_by_account, chưa gửi
 * gì), không thì null. Huỷ (dừng từ ngoài) ném CancelledError.
 */
export async function checkBlockedPerson(port: ZaloBlockedPeoplePort, ctx: StepContext, input: BlockedPersonInput): Promise<RawOutcome | null> {
  if (!port.blockedPeople || !blockedPhoneActive(input.campaign)) return null
  const uid = normalizeBlockedUid(input.uid)
  const globalId = normalizeGid(input.globalId)
  if (!uid && !globalId) return null
  const key = `${ctx.leaseToken}:${input.campaign.id}`
  const now = performance.now()
  let entry = entries.get(key)
  if (!entry || now - entry.at >= (entry.value ? BLOCKED_PEOPLE_TTL_MS : BLOCKED_PEOPLE_RETRY_MS)) {
    let value: Entry['value'] = null
    try {
      const read = port.blockedPeople.bind(port)
      // Không để đọc danh sách ăn hết hạn của bước (bước còn kiểm từ chối nhận tin): tối đa 15 giây và một phần ba thời gian còn lại.
      const left = typeof ctx.remainingMs === 'function' ? ctx.remainingMs() : Number.POSITIVE_INFINITY
      const ms = Math.max(500, Math.min(input.timeoutMs ?? BLOCKED_PEOPLE_TIMEOUT_MS, Math.floor(left / 3)))
      value = parse(await withDeadline('blocked_people', ms, ctx.signal, s => read({ ...ctx, signal: s })))
    } catch (error) {
      if (ctx.signal.aborted || error instanceof CancelledError) throw error instanceof CancelledError ? error : new CancelledError('blocked_people')
      // Không đọc được: gửi như thường (như tầng 1 lỗi), thử lại sau 1 phút.
      input.trace?.({ type: 'blocked_people_failed', inputDataId: ctx.target.id, error: errorMessage(error) || 'Lỗi không xác định' })
    }
    entry = { at: now, value }
    remember(key, entry)
  }
  const list = entry.value
  if (!list || !list.enabled) return null
  const by = uid && list.uids.has(uid) ? 'uid' : globalId && list.globalIds.has(globalId) ? 'globalId' : null
  if (!by) return null
  return {
    ok: false,
    phase: 'before_send',
    signal: { kind: 'engine', code: BLOCKED_BY_ACCOUNT_SIGNAL, message: BLOCKED_BY_ACCOUNT_NOTE },
    data: { gate: BLOCKED_BY_ACCOUNT_SIGNAL, by, ...(uid ? { uid } : {}) }
  }
}
