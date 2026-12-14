// Phần riêng Desktop của form "Lấy data từ chiến dịch cũ". Hợp đồng chung ở campaignHistoryData.ts (chép nguyên văn WebApp, không sửa ở đây).
import type { CampaignHistoryResponse } from './campaignHistoryData'

export type CampaignHistoryIpcResult =
  | { ok: true; data: CampaignHistoryResponse }
  | { ok: false; code: string; message: string }

/** Mã lỗi khi lượt đọc bị lượt mới cùng loại thay thế hoặc phiên đăng nhập đổi: giao diện bỏ qua, không báo lỗi. */
export const CAMPAIGN_HISTORY_CANCELLED = 'campaign_history_cancelled'

/** Lấy mã `campaign_history_*` từ lỗi của hàm DB / PostgREST. PGRST202 (chưa có hàm) = chưa sẵn sàng. */
export function campaignHistoryErrorCode(error: unknown): string {
  const e = (error ?? {}) as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown }
  if (e.code === 'PGRST202' || e.code === '42883') return 'campaign_history_not_ready'
  for (const part of [e.message, e.details, e.hint]) {
    const match = typeof part === 'string' ? part.match(/campaign_history_[a-z_]+/) : null
    if (match) return match[0]
  }
  if (e.code === '42501') return 'campaign_history_denied'
  return 'campaign_history_failed'
}
