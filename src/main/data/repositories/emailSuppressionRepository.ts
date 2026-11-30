import { getSupabaseClient } from '../supabaseClient'
import { requireCurrentUser, getCurrentUser } from '../currentUser'
import {
  normalizeEmailSuppressionAddress,
  type EmailSuppressionMatch,
  type EmailSuppressionPage,
  type EmailSuppressionQuery
} from '../../../shared/emailSuppressions'

type RpcResult = { ok?: boolean; code?: string } & Record<string, unknown>

async function call(action: string, payload: Record<string, unknown>): Promise<RpcResult> {
  const user = requireCurrentUser()
  const { data, error } = await getSupabaseClient().rpc('aka_agent_email_suppressions', { p_action: action, p_payload: payload })
  const current = getCurrentUser()
  if (current?.staffId !== user.staffId || current?.organizationId !== user.organizationId) {
    throw new Error('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.')
  }
  if (error) {
    const err = new Error(error.code === 'PGRST202' ? 'email_suppressions_not_ready' : `email_suppressions_failed: ${error.message}`)
    ;(err as Error & { code?: string }).code = error.code === 'PGRST202' ? 'not_installed' : 'failed'
    throw err
  }
  return (data && typeof data === 'object' ? data : {}) as RpcResult
}

/** Email nào trong danh sách đã có trong danh sách không nhận được thư của tổ chức. Lỗi thì ném (nơi gọi tự quyết). */
export async function checkEmailSuppressions(emails: string[]): Promise<Map<string, EmailSuppressionMatch>> {
  const normalized = Array.from(new Set(emails.map(normalizeEmailSuppressionAddress).filter((v): v is string => !!v))).slice(0, 200)
  const result = new Map<string, EmailSuppressionMatch>()
  if (normalized.length === 0) return result
  const data = await call('check', { emails: normalized })
  if (data.ok !== true || !Array.isArray(data.suppressed)) throw new Error(`email_suppressions_failed: ${String(data.code || 'invalid')}`)
  for (const item of data.suppressed as EmailSuppressionMatch[]) {
    if (item && typeof item.email === 'string') result.set(item.email, item)
  }
  return result
}

export async function listEmailSuppressions(query: EmailSuppressionQuery = {}): Promise<EmailSuppressionPage> {
  const page = Number.isSafeInteger(query.page) && Number(query.page) > 0 ? Math.min(Number(query.page), 1000000) : 1
  let data: RpcResult
  try {
    data = await call('list', { search: typeof query.search === 'string' ? query.search.trim().slice(0, 200) : '', page })
  } catch (err) {
    if ((err as { code?: string }).code === 'not_installed') return { items: [], total: 0, page: 1, pageSize: 50 }
    throw new Error('Không thể tải danh sách email không nhận được thư. Vui lòng thử lại.')
  }
  if (data.ok !== true || !Array.isArray(data.items)) throw new Error('Không thể tải danh sách email không nhận được thư. Vui lòng thử lại.')
  return data as unknown as EmailSuppressionPage
}

export async function removeEmailSuppression(id: number): Promise<void> {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Email không hợp lệ.')
  let data: RpcResult
  try {
    data = await call('remove', { id })
  } catch {
    throw new Error('Không gỡ được email. Vui lòng thử lại.')
  }
  if (data.ok !== true) throw new Error(data.code === 'not_found' ? 'Email này đã được gỡ khỏi danh sách.' : 'Không gỡ được email. Vui lòng thử lại.')
}
