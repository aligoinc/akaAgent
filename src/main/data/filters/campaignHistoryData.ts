import { randomUUID } from 'node:crypto'
import {
  CampaignHistoryRequestError,
  campaignHistoryDbFailure,
  campaignHistoryErrorMessage,
  campaignHistoryRpcPayload,
  normalizeCampaignHistoryRequest,
  parseCampaignHistoryResponse,
} from '../../../shared/campaignHistoryData'
import { CAMPAIGN_HISTORY_CANCELLED, type CampaignHistoryIpcResult } from '../../../shared/campaignHistoryDataDesktop'
import { onCurrentUserSessionChanged, requireCurrentUser } from '../currentUser'
import { getSupabaseClient } from '../supabaseClient'
import { FILTER_READ_REJECT, FilterReadCoordinator, FilterRequestNotSentError, FilterTransportTimeoutError, filterRequestNeverSent } from './filterReadCoordinator'

/**
 * Form "Lấy data từ chiến dịch cũ": đọc qua public.aka_agent_campaign_history_v1 (chỉ đọc). Tối đa 2 lượt cùng lúc trong
 * tiến trình, hạn 65 giây (hàm DB 60 giây). Lượt mới cùng cửa sổ + cùng chế độ thay lượt cũ. Không cache, không hẹn giờ.
 * Lượt bị thay / huỷ vẫn chờ câu trả lời HTTP của chính nó (không gửi tín hiệu huỷ của bộ điều phối cho HTTP), nên chỗ của nó được trả
 * đúng lúc câu lệnh DB xong; chỉ khi mất kết nối thật (không có câu trả lời) bộ điều phối mới giữ chỗ trọn 60 giây của DB.
 */
export const CAMPAIGN_HISTORY_RPC = 'aka_agent_campaign_history_v1'
const TRANSPORT_TIMEOUT_MS = 65_000
const reads = new FilterReadCoordinator({ concurrency: 2, pending: 8, deadlineMs: 65_000, serverBudgetMs: 60_000 })
let session = 0
onCurrentUserSessionChanged(() => {
  session++
  reads.cancelAll()
})

export async function readCampaignHistory(sender: number, raw: unknown): Promise<CampaignHistoryIpcResult> {
  let mode = 'unknown'
  try {
    const request = normalizeCampaignHistoryRequest(raw)
    mode = request.mode
    const { staffId, organizationId } = requireCurrentUser()
    const current = session
    const data = await reads.read(`${sender}:history:${request.mode}`, randomUUID(), async () => {
      if (current !== session) throw new Error(FILTER_READ_REJECT.session)
      const transport = new AbortController()
      const timer = setTimeout(() => transport.abort(), TRANSPORT_TIMEOUT_MS)
      try {
        const result = await getSupabaseClient()
          .rpc(CAMPAIGN_HISTORY_RPC, {
            p_staff_id: staffId,
            p_organization_id: organizationId,
            p_request: campaignHistoryRpcPayload(request),
          })
          .abortSignal(transport.signal)
        // Yêu cầu chưa rời máy (không phân giải tên miền / không mở được kết nối): DB không chạy gì, trả chỗ đọc ngay.
        if (filterRequestNeverSent(result, transport.signal.aborted)) throw new FilterRequestNotSentError('transport')
        if (transport.signal.aborted || result.status === 0 || (result.error && !result.error.code)) {
          throw new FilterTransportTimeoutError('transport')
        }
        // Bộ điều phối chỉ giữ lỗi kiểu Error: giữ mã PostgREST / Postgres để phân loại.
        if (result.error) throw Object.assign(new Error(String(result.error.message ?? '')), { code: result.error.code })
        return result.data as unknown
      } finally {
        clearTimeout(timer)
      }
    })
    if (current !== session) return cancelled()
    const parsed = parseCampaignHistoryResponse(request.mode, data)
    if (!parsed) {
      console.warn('[CampaignHistory] unexpected response shape', mode)
      return failure('campaign_history_failed')
    }
    return { ok: true, data: parsed }
  } catch (error) {
    if (error instanceof CampaignHistoryRequestError) return failure(error.code)
    if (error instanceof FilterTransportTimeoutError || error instanceof FilterRequestNotSentError) return failure('campaign_history_timeout')
    const message = error instanceof Error ? error.message : ''
    if (message === FILTER_READ_REJECT.busy) return failure('campaign_history_busy')
    if (message === FILTER_READ_REJECT.deadline) return failure('campaign_history_timeout')
    // Lượt bị lượt mới thay, form đóng hoặc phiên đổi: giao diện bỏ qua.
    if (message === FILTER_READ_REJECT.cancelled || message === FILTER_READ_REJECT.closed || message === FILTER_READ_REJECT.session) return cancelled()
    if (message === FILTER_READ_REJECT.invalid) return failure('campaign_history_failed')
    const { code } = campaignHistoryDbFailure(error as { code?: unknown; message?: unknown })
    if (code === 'campaign_history_failed') console.warn('[CampaignHistory] read failed', mode, message.slice(0, 200))
    return failure(code)
  }
}

const cancelled = (): CampaignHistoryIpcResult => ({ ok: false, code: CAMPAIGN_HISTORY_CANCELLED, message: '' })
const failure = (code: string): CampaignHistoryIpcResult => ({ ok: false, code, message: campaignHistoryErrorMessage(code) })
