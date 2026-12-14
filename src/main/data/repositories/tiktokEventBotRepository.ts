/**
 * Bot sự kiện TikTok (docs/TIKTOK_EVENT_BOT_TECH.md mục 3): bốn RPC theo phiên Desktop. Trả nguyên `data` (jsonb `{ok, …}`) hoặc ném lỗi
 * PostgREST; bộ chạy tự đọc / xếp lỗi. Không đọc bảng nào trực tiếp.
 */
import { getSupabaseClient } from '../supabaseClient'
import type { TiktokEventBotReplyResult, TiktokEventBotScannedComment } from '../../../shared/tiktokEventBot'

export const TIKTOK_EVENT_BOT_RPC = {
  sync: 'aka_agent_desktop_tiktok_event_bot_sync_v1',
  comments: 'aka_agent_desktop_tiktok_event_bot_comments_v1',
  claim: 'aka_agent_desktop_tiktok_event_bot_claim_v1',
  report: 'aka_agent_desktop_tiktok_event_bot_report_v1'
} as const

async function call(name: string, args: Record<string, unknown> | undefined, timeoutMs: number): Promise<unknown> {
  const request = args ? getSupabaseClient().rpc(name, args) : getSupabaseClient().rpc(name)
  const { data, error } = await request.abortSignal(AbortSignal.timeout(timeoutMs))
  if (error) throw error
  return data
}

export interface TiktokEventBotRepository {
  sync(): Promise<unknown>
  comments(accountId: number, self: { uid: string | null; username: string | null }, comments: TiktokEventBotScannedComment[]): Promise<unknown>
  claim(runnerId: string, accountIds: number[], limit: number): Promise<unknown>
  report(jobId: number, claimToken: string, result: TiktokEventBotReplyResult): Promise<unknown>
}

export function createTiktokEventBotRepository(): TiktokEventBotRepository {
  return {
    sync: () => call(TIKTOK_EVENT_BOT_RPC.sync, undefined, 10_000),
    comments: (accountId, self, comments) =>
      call(TIKTOK_EVENT_BOT_RPC.comments, { p_account_id: accountId, p_self: self, p_comments: comments }, 15_000),
    claim: (runnerId, accountIds, limit) =>
      call(TIKTOK_EVENT_BOT_RPC.claim, { p_runner_id: runnerId, p_account_ids: accountIds, p_limit: limit }, 10_000),
    report: (jobId, claimToken, result) =>
      call(TIKTOK_EVENT_BOT_RPC.report, { p_job_id: jobId, p_claim_token: claimToken, p_result: result }, 10_000)
  }
}

/** DB chưa có hàm (chưa apply migration): bộ chạy tắt im lặng. */
export function isTiktokEventBotRpcMissing(error: unknown): boolean {
  const value = error as { code?: unknown; message?: unknown } | null
  const code = String(value?.code ?? '')
  return code === 'PGRST202' || code === '42883' || /Could not find the function/i.test(String(value?.message ?? ''))
}
