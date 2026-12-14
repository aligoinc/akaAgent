// Phần riêng Desktop của form "Lấy data từ chiến dịch cũ". Hợp đồng chung ở campaignHistoryData.ts (chép nguyên văn WebApp, không sửa ở đây).
import { CAMPAIGN_HISTORY_CANCELLED, campaignHistoryDbFailure, type CampaignHistoryResponse } from './campaignHistoryData'

export type CampaignHistoryIpcResult =
  | { ok: true; data: CampaignHistoryResponse }
  | { ok: false; code: string; message: string }

/** Mã lỗi khi lượt đọc bị lượt mới cùng loại thay thế hoặc phiên đăng nhập đổi: giao diện bỏ qua, không báo lỗi. */
export { CAMPAIGN_HISTORY_CANCELLED }

/** Lấy mã `campaign_history_*` từ lỗi của hàm DB / PostgREST (cùng bảng mã với API Web). */
export function campaignHistoryErrorCode(error: unknown): string {
  return campaignHistoryDbFailure(error as { code?: unknown; message?: unknown } | null | undefined).code
}
