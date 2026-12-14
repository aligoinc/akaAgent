import { randomUUID } from 'node:crypto'
import {
  CampaignHistoryRequestError,
  campaignHistoryErrorMessage,
  campaignHistoryRpcPayload,
  normalizeCampaignHistoryRequest,
  type CampaignHistoryResponse,
} from '../../../shared/campaignHistoryData'
import {
  CAMPAIGN_HISTORY_CANCELLED,
  campaignHistoryErrorCode,
  type CampaignHistoryIpcResult,
} from '../../../shared/campaignHistoryDataDesktop'
import { onCurrentUserSessionChanged, requireCurrentUser } from '../currentUser'
import { getSupabaseClient } from '../supabaseClient'
import { FilterReadCoordinator, FilterTransportTimeoutError } from './filterReadCoordinator'

/**
 * Form "Lấy data từ chiến dịch cũ": đọc qua public.aka_agent_campaign_history_v1 (chỉ đọc). Tối đa 2 lượt cùng lúc trong
 * tiến trình, hạn 65 giây (hàm DB 60 giây). Lượt mới cùng cửa sổ + cùng chế độ thay lượt cũ. Không cache, không hẹn giờ.
 */
export const CAMPAIGN_HISTORY_RPC = 'aka_agent_campaign_history_v1'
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
    const data = await reads.read(`${sender}:history:${request.mode}`, randomUUID(), async (signal) => {
      if (current !== session) throw new Error('session')
      const result = await getSupabaseClient()
        .rpc(CAMPAIGN_HISTORY_RPC, {
          p_staff_id: staffId,
          p_organization_id: organizationId,
          p_request: campaignHistoryRpcPayload(request),
        })
        .abortSignal(signal)
      if (signal.aborted || result.status === 0) throw new FilterTransportTimeoutError('timeout')
      if (result.error) throw result.error
      return result.data as Record<string, unknown> | null
    })
    if (current !== session) return cancelled()
    if (!data || typeof data !== 'object') return failure('campaign_history_failed')
    return { ok: true, data: { ...(data as object), mode: request.mode } as CampaignHistoryResponse }
  } catch (error) {
    if (error instanceof CampaignHistoryRequestError) return failure(error.code)
    const message = error instanceof Error ? error.message : ''
    // Lượt bị lượt mới thay hoặc phiên đổi (thông báo cố định của FilterReadCoordinator): giao diện bỏ qua.
    if (message === 'Đã hủy lượt lọc dữ liệu.' || message === 'Phiên đăng nhập đã thay đổi.' || message === 'session') return cancelled()
    const code = campaignHistoryErrorCode(error)
    if (code === 'campaign_history_failed') console.warn('[CampaignHistory] read failed', mode, message.slice(0, 200))
    return failure(code)
  }
}

const cancelled = (): CampaignHistoryIpcResult => ({ ok: false, code: CAMPAIGN_HISTORY_CANCELLED, message: '' })
const failure = (code: string): CampaignHistoryIpcResult => ({ ok: false, code, message: campaignHistoryErrorMessage(code) })
