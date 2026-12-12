/** OA do API Web quản lý, không có phiên trình duyệt, SMS hay lượt chạy trên Desktop. */
export const ZBS_ACTION = 'zbs_send'
export const ZBS_PLATFORM = 'zalo_oa'
export const ZBS_SETTING = 'zbs.campaigns'
export const ZBS_CAMPAIGN_NAME = 'Zalo - ZBS - Gửi tin nhắn'

export function isZbs(action?: string | null, platform?: string | null): boolean {
  return action?.trim() === ZBS_ACTION || platform?.trim().toLowerCase() === ZBS_PLATFORM
}

/** Chỉ để ẩn/hiện menu. API Web vẫn kiểm tra phiên, gói và công tắc ở từng yêu cầu. */
export function zbsCoversOrganization(raw: unknown, organizationId: number): boolean {
  if (!Number.isSafeInteger(organizationId) || organizationId < 1) return false
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!value || typeof value !== 'object' || value.enabled !== true) return false
    return value.allOrganizations === true ||
      (Array.isArray(value.organizationIds) && value.organizationIds.includes(organizationId))
  } catch { return false }
}

export function assertDesktopCampaignWritable(action?: string | null, platform?: string | null): void {
  if (isZbs(action, platform)) throw new Error('Vui lòng mở mục ZBS để thay đổi chiến dịch và xác nhận chi phí.')
}
