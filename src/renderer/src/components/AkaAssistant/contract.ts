// Thay `@aka-agent/control-api` cho phần giao diện chép từ akaAgentWebApp `apps/web/src/features/assistant/`.
// Hợp đồng chép nguyên văn ở `src/shared/aiAssistant*.ts`; phần thêm dưới đây là bản riêng của Desktop.
import type { AiAssistantNotice } from '../../../../shared/aiAssistant'
import type { NotificationContent, NotificationContentSection } from '../../../../shared/types'

export * from '../../../../shared/aiAssistant'
export * from '../../../../shared/aiAssistantProactive'
export * from '../../../../shared/aiAssistantAnswerActions'
export * from '../../../../shared/aiAssistantBusinessProfile'
export * from '../../../../shared/aiAssistantSalesMorning'
export * from '../../../../shared/aiAssistantAgents'
export * from '../../../../shared/aiAssistantAttachments'
export * from '../../../../shared/aiAssistantForm'
export * from '../../../../shared/aiAssistantStream'
export type { NotificationListItem } from '../../../../shared/types'

/** Như `ApiError` của akaAgentWebApp `packages/control-api`: lỗi của một lời gọi API, kèm mã để chọn câu cho khách. */
export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly details?: unknown

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

/** Chép từ akaAgentWebApp `packages/control-api/src/notifications.ts` (`aiAssistantNoticeContent`). */
export function aiAssistantNoticeContent(notice: Pick<AiAssistantNotice, 'content'> | null | undefined): NotificationContent | null {
  const content = notice?.content
  if (!content || typeof content !== 'object') return null
  const record = content as Record<string, unknown>
  if (!Array.isArray(record.sections)) return null
  const sections = record.sections.filter((section): section is NotificationContentSection =>
    !!section && typeof section === 'object' && typeof (section as { title?: unknown }).title === 'string')
  return { ...(record as unknown as NotificationContent), headline: typeof record.headline === 'string' ? record.headline : '', sections }
}
