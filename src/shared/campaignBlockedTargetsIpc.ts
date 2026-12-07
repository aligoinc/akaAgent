import type { BlockedAccountResult, BlockedCampaignResult } from './campaignBlockedTargets'

/**
 * Người tài khoản gửi đã chặn trên Zalo (V729) trên Desktop: một kênh IPC chỉ đọc, không ném lỗi.
 * - Theo danh sách: loại chiến dịch + tài khoản + Zalo ID của danh sách đang soạn (rỗng = chỉ hỏi tài khoản đang chặn bao nhiêu người).
 * - Theo chiến dịch đã lưu: dòng đang chờ trùng người bị chặn (hỏi lại trước khi lưu bản sửa).
 * `available: false` = không kiểm được / không áp dụng: lưu như cũ. Hợp đồng chung ở `campaignBlockedTargets.ts`, chép nguyên văn từ akaAgentWebApp control-api.
 */
export const CAMPAIGN_BLOCKED_TARGETS_IPC = 'campaign:blocked-check'

export type BlockedTargetsIpcRequest =
  | { actionId: string; accountIds: number[]; uids: Array<string | null> }
  | { campaignId: number }

export interface BlockedTargetsCheck {
  available: boolean
  accounts: BlockedAccountResult[]
  campaign: BlockedCampaignResult | null
}

export type BlockedTargetsIpcResult =
  | { ok: true; data: BlockedTargetsCheck }
  | { ok: false; message: string }
