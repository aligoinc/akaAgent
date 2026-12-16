/**
 * TikTok: quyền theo tổ chức, giới hạn và các sổ của chiến dịch (xác thực bằng lease engine).
 */
import { getSupabaseClient } from '../supabaseClient'
import { requireCurrentUser } from '../currentUser'
import {
  parseTiktokLimits, parseTiktokSetting, tiktokCoversOrganization, TIKTOK_CAMPAIGNS_SETTING_KEY, TIKTOK_COMMENT_MAX_CHARS_SETTING_KEY,
  TIKTOK_MAX_COMMENTS_SETTING_KEY, type TiktokLimits
} from '../../../shared/tiktok'
import { TIKTOK_MESSAGE_MAX_CHARS_SETTING_KEY } from '../../../shared/tiktokMessage'

const SETTING_TIMEOUT_MS = 8_000
const RPC_TIMEOUT_MS = 15_000

/** Lúc đăng nhập: quyền dùng TikTok, trần số video, độ dài comment và tin nhắn. Lỗi đọc = tắt. */
export async function loadTiktokAccess(organizationId: number): Promise<{ enabled: boolean; limits: TiktokLimits }> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('auto_system_settings')
      .select('key,value')
      .in('key', [TIKTOK_CAMPAIGNS_SETTING_KEY, TIKTOK_MAX_COMMENTS_SETTING_KEY, TIKTOK_COMMENT_MAX_CHARS_SETTING_KEY, TIKTOK_MESSAGE_MAX_CHARS_SETTING_KEY])
      .eq('is_active', true)
      .abortSignal(AbortSignal.timeout(SETTING_TIMEOUT_MS))
    if (error) throw new Error(error.message)
    const byKey = new Map(((data || []) as Array<{ key: string; value: string | null }>).map(row => [row.key, row.value]))
    return {
      enabled: tiktokCoversOrganization(parseTiktokSetting(byKey.get(TIKTOK_CAMPAIGNS_SETTING_KEY) ?? null), organizationId),
      limits: parseTiktokLimits(
        byKey.get(TIKTOK_MAX_COMMENTS_SETTING_KEY), byKey.get(TIKTOK_COMMENT_MAX_CHARS_SETTING_KEY), byKey.get(TIKTOK_MESSAGE_MAX_CHARS_SETTING_KEY)
      )
    }
  } catch (error) {
    console.warn('[auth] Không đọc được thiết lập TikTok:', error)
    return { enabled: false, limits: parseTiktokLimits(null, null) }
  }
}

const withTimeout = (signal?: AbortSignal) => signal ? AbortSignal.any([signal, AbortSignal.timeout(RPC_TIMEOUT_MS)]) : AbortSignal.timeout(RPC_TIMEOUT_MS)

export class TiktokLedgerRefusedError extends Error {
  constructor(readonly reason: string) {
    super(`Sổ TikTok từ chối: ${reason}`)
    this.name = 'TiktokLedgerRefusedError'
  }
}

/** Trong các mã video vừa đọc: video tài khoản của lượt đã comment trong chiến dịch này (V758). */
export async function loadTiktokCommented(targetRunId: number, leaseToken: string, videoIds: readonly string[], signal?: AbortSignal): Promise<Set<string>> {
  const ids = [...new Set(videoIds.filter(id => /^\d{8,25}$/.test(id)))]
  if (!ids.length) return new Set()
  const out = new Set<string>()
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await getSupabaseClient()
      .rpc('aka_agent_tiktok_commented_v1', { p_target_run_id: targetRunId, p_lease_token: leaseToken, p_video_ids: ids.slice(i, i + 500) })
      .abortSignal(withTimeout(signal))
    if (error) throw new Error(`aka_agent_tiktok_commented_v1: ${error.message}`)
    const result = (data || {}) as { ok?: boolean; reason?: string; commented?: unknown }
    if (result.ok !== true) throw new TiktokLedgerRefusedError(String(result.reason || 'unknown'))
    for (const id of Array.isArray(result.commented) ? result.commented : []) out.add(String(id))
  }
  return out
}

/** Ghi video vào sổ "đã comment" ngay trước cú bấm Đăng (sau dấu "sắp gửi"). */
export async function markTiktokCommented(targetRunId: number, leaseToken: string, videoId: string, videoUrl: string, signal?: AbortSignal): Promise<void> {
  const { data, error } = await getSupabaseClient()
    .rpc('aka_agent_tiktok_comment_mark_v1', { p_target_run_id: targetRunId, p_lease_token: leaseToken, p_video_id: videoId, p_video_url: videoUrl })
    .abortSignal(withTimeout(signal))
  if (error) throw new Error(`aka_agent_tiktok_comment_mark_v1: ${error.message}`)
  const result = (data || {}) as { ok?: boolean; reason?: string }
  if (result.ok !== true) throw new TiktokLedgerRefusedError(String(result.reason || 'unknown'))
}

/** Nguồn "tìm tài khoản": trong các tài khoản vừa tìm được, tài khoản nào tài khoản của lượt đã xét trong chiến dịch này trong 90 ngày (V758). */
export async function loadTiktokSeenAccounts(targetRunId: number, leaseToken: string, usernames: readonly string[], signal?: AbortSignal): Promise<Set<string>> {
  const names = [...new Set(usernames.filter(name => /^[a-z0-9_.]{2,24}$/.test(name)))]
  if (!names.length) return new Set()
  const out = new Set<string>()
  for (let i = 0; i < names.length; i += 200) {
    const { data, error } = await getSupabaseClient()
      .rpc('aka_agent_tiktok_seen_accounts_v1', { p_target_run_id: targetRunId, p_lease_token: leaseToken, p_usernames: names.slice(i, i + 200) })
      .abortSignal(withTimeout(signal))
    if (error) throw new Error(`aka_agent_tiktok_seen_accounts_v1: ${error.message}`)
    const result = (data || {}) as { ok?: boolean; reason?: string; seen?: unknown }
    if (result.ok !== true) throw new TiktokLedgerRefusedError(String(result.reason || 'unknown'))
    for (const name of Array.isArray(result.seen) ? result.seen : []) out.add(String(name))
  }
  return out
}

/** Ghi tài khoản vào sổ "đã xét" sau khi xét xong (kể cả không có video hợp điều kiện). */
export async function markTiktokSeenAccount(targetRunId: number, leaseToken: string, username: string, signal?: AbortSignal): Promise<void> {
  const { data, error } = await getSupabaseClient()
    .rpc('aka_agent_tiktok_seen_account_mark_v1', { p_target_run_id: targetRunId, p_lease_token: leaseToken, p_username: username })
    .abortSignal(withTimeout(signal))
  if (error) throw new Error(`aka_agent_tiktok_seen_account_mark_v1: ${error.message}`)
  const result = (data || {}) as { ok?: boolean; reason?: string }
  if (result.ok !== true) throw new TiktokLedgerRefusedError(String(result.reason || 'unknown'))
}

/** V800: đối chiếu theo uid số (không theo @username / đường dẫn video). Một lượt chỉ cần tra một người. */
export async function wasTiktokMessaged(targetRunId: number, leaseToken: string, uid: string, signal: AbortSignal): Promise<boolean> {
  requireCurrentUser()
  const { data, error } = await getSupabaseClient()
    .rpc('aka_agent_tiktok_messaged_v1', { p_target_run_id: targetRunId, p_lease_token: leaseToken, p_recipient_uids: [uid] })
    .abortSignal(withTimeout(signal))
  if (error) throw new Error(error.message)
  const result = data as { ok?: boolean; code?: string; messaged?: unknown } | null
  if (result?.ok !== true || !Array.isArray(result.messaged) || result.messaged.some(id => id !== uid)) {
    throw new TiktokLedgerRefusedError(result?.code || 'invalid_response')
  }
  return result.messaged.includes(uid)
}

/** Sau dấu sắp gửi, hoàn tất ghi sổ trong hạn RPC kể cả khi dừng lượt. Bộ chạy kiểm lại tín hiệu dừng trước Enter. */
export async function markTiktokMessaged(targetRunId: number, leaseToken: string, uid: string, username: string): Promise<{ existed: boolean }> {
  requireCurrentUser()
  const { data, error } = await getSupabaseClient()
    .rpc('aka_agent_tiktok_message_mark_v1', { p_target_run_id: targetRunId, p_lease_token: leaseToken, p_recipient_uid: uid, p_username: username })
    .abortSignal(withTimeout())
  if (error) throw new Error(error.message)
  const result = data as { ok?: boolean; code?: string; existed?: boolean } | null
  if (result?.ok !== true || typeof result.existed !== 'boolean') throw new TiktokLedgerRefusedError(result?.code || 'invalid_response')
  return { existed: result.existed }
}
