/**
 * Bot từ khoá (V692): một RPC theo phiên Desktop `aka_agent_desktop_keyword_bot(p_action, p_payload)`. Nhân viên lấy từ phiên, app không đọc
 * bảng nào trực tiếp. Lỗi nghiệp vụ DB trả `{ok:false, code, message}`; lỗi PostgREST ném nguyên để nơi gọi phân biệt lỗi mạng.
 */
import { getSupabaseClient } from '../supabaseClient'
import { KEYWORD_BOT_CHANNEL_MESSENGER, KEYWORD_BOT_RULE_FORMAT, keywordBotDbPayload, type KeywordBotCallResult } from '../../../shared/keywordBot'

const RPC = 'aka_agent_desktop_keyword_bot'
const TIMEOUT_MS = 20_000

export class KeywordBotError extends Error {
  constructor(public readonly code: string, message: string, public readonly detail: Record<string, unknown> = {}) {
    super(message)
    this.name = 'KeywordBotError'
  }
}

export interface KeywordBotClientInfo {
  kind: 'desktop'
  version: string
}

export async function callKeywordBotRpc(
  action: string,
  payload: Record<string, unknown>,
  client: KeywordBotClientInfo
): Promise<KeywordBotCallResult> {
  const { data, error } = await getSupabaseClient()
    .rpc(RPC, {
      p_action: action,
      p_payload: { ...keywordBotDbPayload(payload), client: { ...client, channels: [KEYWORD_BOT_CHANNEL_MESSENGER], ruleFormat: KEYWORD_BOT_RULE_FORMAT } }
    })
    .abortSignal(AbortSignal.timeout(TIMEOUT_MS))
  if (error) throw error
  const value = data as KeywordBotCallResult | null
  if (!value || typeof value !== 'object' || typeof (value as { ok?: unknown }).ok !== 'boolean') throw new Error('Bot từ khoá trả kết quả lạ')
  return value
}

/** Như trên nhưng lỗi nghiệp vụ thành `KeywordBotError` (bộ chạy). */
export async function runKeywordBotAction<T>(action: string, payload: Record<string, unknown>, client: KeywordBotClientInfo): Promise<T> {
  const result = await callKeywordBotRpc(action, payload, client)
  if (!result.ok) throw new KeywordBotError(result.code, result.message, result.detail ?? {})
  return result.data as T
}

/** DB chưa có hàm (chưa apply V692): ẩn trang, bộ chạy tắt im lặng. */
export function isKeywordBotRpcMissing(error: unknown): boolean {
  const value = error as { code?: unknown; message?: unknown } | null
  const code = String(value?.code ?? '')
  return code === 'PGRST202' || code === '42883' || /Could not find the function/i.test(String(value?.message ?? ''))
}
