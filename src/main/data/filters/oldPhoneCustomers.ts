import { randomUUID } from 'node:crypto'
import {
  OLD_PHONE_CACHE_BYTES,
  OldPhoneCache,
  oldPhoneText,
  type OldPhoneRequest,
  type OldPhoneResponse,
} from '../../../shared/oldPhoneCustomers'
import { onCurrentUserSessionChanged, requireCurrentUser } from '../currentUser'
import { getSupabaseClient } from '../supabaseClient'
import { columnReads } from './dataColumnReadService'
import { FilterRequestNotSentError, FilterTransportTimeoutError, filterRequestNeverSent } from './filterReadCoordinator'

/**
 * Lượt bị thay / huỷ (tìm chiến dịch mới, đổi phạm vi, đóng form, đổi phiên) vẫn chờ câu trả lời HTTP của chính nó: tín hiệu huỷ của bộ
 * điều phối không gửi cho HTTP, nên chỗ đọc được trả đúng lúc câu lệnh DB xong. Chỉ khi mất kết nối mà không chắc yêu cầu đã rời máy,
 * bộ điều phối mới giữ chỗ trọn 60 giây của DB.
 */
const TRANSPORT_TIMEOUT_MS = 65_000

const cache = new OldPhoneCache(OLD_PHONE_CACHE_BYTES, OLD_PHONE_CACHE_BYTES)
let session = 0
onCurrentUserSessionChanged(() => {
  session++
  cache.clear()
})

export async function readOldPhoneCustomers(sender: number, request: OldPhoneRequest): Promise<OldPhoneResponse> {
  const { staffId, organizationId } = requireCurrentUser()
  const current = session
  const owner = [sender, staffId, organizationId, current].join(':')
  try {
    const response = await cache.read(owner, request, (name, params) =>
      columnReads.read(
        owner + ':old-phone:' + (request.op === 'campaigns' ? 'list' : 'batch'),
        randomUUID(),
        async () => {
          if (current !== session) throw new Error()
          const transport = new AbortController()
          const timer = setTimeout(() => transport.abort(), TRANSPORT_TIMEOUT_MS)
          try {
            const result = await getSupabaseClient()
              .rpc(name, {
                p_staff_id: staffId,
                p_organization_id: organizationId,
                p_request: params,
              })
              .abortSignal(transport.signal)
            if (filterRequestNeverSent(result, transport.signal.aborted)) throw new FilterRequestNotSentError('transport')
            if (transport.signal.aborted || result.status === 0 || (result.error && !result.error.code)) {
              throw new FilterTransportTimeoutError(oldPhoneText.failed)
            }
            // Bộ điều phối chỉ giữ lỗi kiểu Error: giữ mã Postgres để 42501 hiện đúng câu không có quyền.
            if (result.error) throw Object.assign(new Error(String(result.error.message ?? '')), { code: result.error.code })
            if (current !== session) throw new Error()
            return result.data
          } finally {
            clearTimeout(timer)
          }
        }
      )
    )
    if (session === current) return response
    return { error: oldPhoneText.expired }
  } catch (e) {
    return { error: (e as { code?: string })?.code === '42501' ? oldPhoneText.denied : oldPhoneText.failed }
  }
}
