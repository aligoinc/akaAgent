import {
  BLOCKED_TARGETS_DEADLINE_MS, BLOCKED_TARGETS_DESKTOP_RPC, BLOCKED_TARGETS_MAX_ACCOUNTS,
  BLOCKED_TARGETS_RUN_ACTIONS, blockedTargetsApplyOnSave, blockedTargetsVisible, chunkBlockedCheckUids, collectBlockedCheckUids, mergeBlockedAccountResults,
  parseBlockedApplyResult, parseBlockedCampaignResult, parseBlockedUidsResult, removeBlockedRows,
  type BlockedAccountResult, type BlockedCampaignResult
} from '../../shared/campaignBlockedTargets'
import { getSupabaseClient } from '../data/supabaseClient'
import type { BlockedTargetsIpcResult } from '../../shared/campaignBlockedTargetsIpc'

/**
 * Không gửi tin đến Zalo đã bị tài khoản chặn (V729; docs/ZALO_BLOCKED_BY_ACCOUNT_EXCLUSION_PLAN.md). Luật nằm ở DB
 * (aka_agent_campaign_blocked_check_v1, nhân viên lấy từ phiên).
 * - Renderer hỏi để báo trước dưới ô chọn và bỏ người bị chặn trước khi tạo, qua IPC `campaign:blocked-check`.
 * - Handler của tiến trình chính bỏ người bị chặn ở Thêm data và chuyển dòng đang chờ sang "tạm dừng" sau khi lưu bản sửa,
 *   như guard DAT04 (V679). Không đặt trong repository: bộ lập lịch và App Server gọi thẳng repository.
 * Không kiểm được (DB chưa có hàm, lỗi, hết giờ, công tắc tắt) thì lưu như cũ, không lọc.
 */

type Rpc = (payload: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>

const defaultRpc: Rpc = async (payload, signal) => {
  const { data, error } = await getSupabaseClient().rpc(BLOCKED_TARGETS_DESKTOP_RPC, { p_payload: payload }).abortSignal(signal)
  if (error) throw Object.assign(new Error(error.message || 'rpc_error'), { code: error.code })
  return data
}

let rpc: Rpc = defaultRpc
/** Chỉ dùng trong bài kiểm. */
export function setBlockedTargetsRpcForTest(next: Rpc | null): void {
  rpc = next ?? defaultRpc
}

function warn(where: string, error: unknown): void {
  const code = (error as { code?: unknown })?.code
  // Thiếu hàm = DB chưa apply V729: không ghi log mỗi lần gọi.
  if (code === 'PGRST202' || code === '42883') return
  console.warn(`[blocked-targets] ${where}: không kiểm được, lưu như cũ`, error)
}

/** Người bị chặn trong các dòng data, theo từng tài khoản (≤ 50). Danh sách rỗng vẫn hỏi một lượt (tài khoản đang chặn bao nhiêu người). */
export async function checkBlockedForAccounts(accountIds: readonly number[], rows: readonly { uid?: unknown }[]): Promise<BlockedAccountResult[] | null> {
  if (accountIds.length === 0) return null
  const uids = collectBlockedCheckUids(rows)
  const signal = AbortSignal.timeout(BLOCKED_TARGETS_DEADLINE_MS)
  try {
    const parts: BlockedAccountResult[][] = []
    for (const chunk of uids.length ? chunkBlockedCheckUids(uids) : [[]]) {
      const parsed = parseBlockedUidsResult(await rpc({ mode: 'uids', accountIds: [...accountIds], uids: chunk }, signal))
      if (!parsed) return null
      parts.push(parsed)
    }
    const merged = mergeBlockedAccountResults(parts)
    return accountIds.flatMap(id => merged.filter(result => result.accountId === id))
  } catch (error) {
    warn('uids', error)
    return null
  }
}

export async function checkBlockedCampaign(campaignId: number): Promise<BlockedCampaignResult | null> {
  try {
    return parseBlockedCampaignResult(await rpc({ mode: 'campaign', campaignId }, AbortSignal.timeout(BLOCKED_TARGETS_DEADLINE_MS)))
  } catch (error) {
    warn('campaign', error)
    return null
  }
}

/** Chuyển dòng đang chờ trùng người bị chặn sang "tạm dừng" (DB tự xét ô chọn, công tắc, chiến dịch đang chạy). Lỗi thì 0. */
export async function applyBlockedCampaign(campaignId: number): Promise<number> {
  try {
    return parseBlockedApplyResult(await rpc({ mode: 'apply', campaignId }, AbortSignal.timeout(BLOCKED_TARGETS_DEADLINE_MS)))
  } catch (error) {
    warn('apply', error)
    return 0
  }
}

interface BlockedCampaign {
  id: number
  actionId?: string | null
  accountId?: number | null
  dataTargetSourceMode?: string | null
  extraSettings?: unknown
}

/** Thêm data: bỏ người tài khoản của chiến dịch đã chặn. Không áp dụng / không kiểm được thì giữ nguyên. */
export async function removeBlockedOnAppend<T extends { uid?: unknown }>(campaign: BlockedCampaign, rows: readonly T[]): Promise<{ kept: T[]; removed: number }> {
  if (!campaign.accountId || rows.length === 0 || !blockedTargetsApplyOnSave({
    actionId: campaign.actionId, dataTargetSourceMode: campaign.dataTargetSourceMode, extraSettings: campaign.extraSettings
  })) return { kept: [...rows], removed: 0 }
  const result = (await checkBlockedForAccounts([campaign.accountId], rows))?.[0]
  return result ? removeBlockedRows(rows, result.blockedUids) : { kept: [...rows], removed: 0 }
}

/** Sau khi lưu bản sửa: ô đang tích thì dòng đang chờ trùng người bị chặn sang "tạm dừng". */
export async function applyBlockedAfterUpdate(campaign: BlockedCampaign): Promise<number> {
  if (!blockedTargetsApplyOnSave({ actionId: campaign.actionId, dataTargetSourceMode: campaign.dataTargetSourceMode, extraSettings: campaign.extraSettings })) return 0
  return applyBlockedCampaign(campaign.id)
}

const positive = (value: unknown): number => {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0
}

/** IPC `campaign:blocked-check`. Không ném lỗi; không kiểm được thì `available: false`. */
export async function handleBlockedTargetsIpc(request: unknown): Promise<BlockedTargetsIpcResult> {
  const body = request && typeof request === 'object' ? request as Record<string, unknown> : {}
  const none = { ok: true as const, data: { available: false, accounts: [], campaign: null } }
  if (body.campaignId !== undefined) {
    const campaignId = positive(body.campaignId)
    if (!campaignId) return { ok: false, message: 'Chiến dịch không hợp lệ.' }
    const result = await checkBlockedCampaign(campaignId)
    return result ? { ok: true, data: { available: true, accounts: result.account ? [result.account] : [], campaign: result } } : none
  }
  if (!blockedTargetsVisible(body.actionId)) return none
  const accountIds = Array.isArray(body.accountIds)
    ? [...new Set(body.accountIds.map(positive).filter(id => id > 0))].slice(0, BLOCKED_TARGETS_MAX_ACCOUNTS)
    : []
  if (accountIds.length === 0) return { ok: false, message: 'Vui lòng chọn tài khoản.' }
  if (body.uids !== undefined && (!Array.isArray(body.uids) || body.uids.length > 100_000)) return { ok: false, message: 'Yêu cầu không hợp lệ.' }
  // Loại chỉ lọc lúc chạy (Nhắn tin theo SĐT): danh sách là SĐT, không có Zalo ID; chỉ hỏi tài khoản đang chặn bao nhiêu người.
  const runOnly = typeof body.actionId === 'string' && BLOCKED_TARGETS_RUN_ACTIONS.includes(body.actionId)
  const results = await checkBlockedForAccounts(accountIds, (!runOnly && Array.isArray(body.uids) ? body.uids : []).map(uid => ({ uid })))
  return results ? { ok: true, data: { available: true, accounts: results, campaign: null } } : none
}
