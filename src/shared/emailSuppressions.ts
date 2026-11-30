/**
 * Email không nhận được thư (từ chối nhận tin của email, theo tổ chức; V694). DB tự ghi email "không tồn tại" và email bị
 * máy chủ thư trả lại vì địa chỉ không có thật; Desktop bỏ qua các email này khi chạy chiến dịch email_send.
 */
export const EMAIL_SUPPRESSIONS_LIST_IPC = 'settings:email-suppressions:list'
export const EMAIL_SUPPRESSIONS_REMOVE_IPC = 'settings:email-suppressions:remove'

export type EmailSuppressionReason = 'invalid_format' | 'no_domain' | 'not_found' | 'hard_bounce'

export const EMAIL_SUPPRESSION_REASON_LABELS: Record<EmailSuppressionReason, string> = {
  invalid_format: 'Địa chỉ email không hợp lệ',
  no_domain: 'Tên miền không nhận mail',
  not_found: 'Địa chỉ email không tồn tại',
  hard_bounce: 'Máy chủ thư trả lại: địa chỉ không tồn tại'
}

export function emailSuppressionReasonLabel(reason: string | null | undefined): string {
  return EMAIL_SUPPRESSION_REASON_LABELS[reason as EmailSuppressionReason] || 'Email không nhận được thư'
}

export interface EmailSuppressionMatch {
  email: string
  reason: EmailSuppressionReason
  firstSeenAt: string
  sourceCampaignName: string | null
}

export interface EmailSuppressionItem {
  id: number
  email: string
  reason: EmailSuppressionReason
  detail: string | null
  firstSeenAt: string
  lastSeenAt: string
  hitCount: number
  sourceCampaignId: number | null
  sourceCampaignName: string | null
}

export interface EmailSuppressionQuery {
  search?: string
  page?: number
}

export interface EmailSuppressionPage {
  items: EmailSuppressionItem[]
  total: number
  page: number
  pageSize: number
}

/** Chuẩn hoá như DB (private.aka_agent_email_suppression_address): phần trong <...>, bỏ khoảng trắng, chữ thường. */
export function normalizeEmailSuppressionAddress(value: unknown): string | null {
  const raw = String(value ?? '')
  const inner = /<([^<>]*)>/.exec(raw)?.[1] ?? raw
  const email = inner.trim().toLowerCase()
  return /^[^@\s<>]+@[^@\s<>]+$/.test(email) && email.length >= 3 && email.length <= 320 ? email : null
}
