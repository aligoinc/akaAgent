import { isPackageExpiringNotification } from '../../../../shared/notificationCenter'
import { renewalReminderTexts, type RenewalReminderState } from '../../../../shared/renewalReminder'
import type { NotificationContent, NotificationListItem } from '../../../../shared/types'

/**
 * Đích "Mở nhanh" của một thông báo trong Desktop, cùng quy tắc `notificationTargetPath()` của
 * WebApp: chiến dịch, tài khoản và nhóm data mở đúng đối tượng; "Gói sắp hết hạn" mở cửa sổ Gia hạn gói
 * khi đang có lời nhắc gia hạn; báo cáo và gửi thử chỉ xem chi tiết.
 */
export type NotificationEntityTargetKind = 'campaign' | 'account' | 'dataGroup'
export type NotificationTargetKind = NotificationEntityTargetKind | 'renewal'

export type NotificationTarget =
  | { kind: NotificationEntityTargetKind; id: number }
  /** Mở cửa sổ "Gia hạn gói"; `label` là chữ trên nút Gia hạn của lời nhắc hiện tại. */
  | { kind: 'renewal'; label: string }
  /** Mở hội thoại ở trang Chat (tin nhắc khách đang chờ, V701); `conversationId` là mã công khai của Chat Web. */
  | { kind: 'chat'; conversationId: string }

export const NOTIFICATION_TARGET_LABELS: Record<NotificationEntityTargetKind, string> = {
  campaign: 'Mở chiến dịch',
  account: 'Mở tài khoản',
  dataGroup: 'Mở nhóm data'
}

export function notificationTargetLabel(target: NotificationTarget): string {
  if (target.kind === 'renewal') return target.label
  if (target.kind === 'chat') return 'Trả lời khách'
  return NOTIFICATION_TARGET_LABELS[target.kind]
}

/**
 * Nút của tin chủ động Trợ lý aka (`content.actions`) trên Desktop: chỉ các việc mở. "Tiếp tục chạy" / "Thêm data" mở chiến dịch
 * (Desktop không làm lệnh ghi từ thông báo); "Đăng nhập lại" mở tài khoản; "Trả lời khách" mở hội thoại ở trang Chat, chỉ khi
 * nhân viên có trang Chat (`chatAvailable`). Trùng đích thì giữ nút đầu.
 */
export function notificationActionTargets(content: Pick<NotificationContent, 'actions'> | null | undefined,
  chatAvailable: boolean): Array<{ target: NotificationTarget; label: string; actionKind: string }> {
  const out: Array<{ target: NotificationTarget; label: string; actionKind: string }> = []
  const seen = new Set<string>()
  for (const action of content?.actions ?? []) {
    let target: NotificationTarget | null = null
    let label = action.label
    if (action.kind === 'open_chat') {
      if (chatAvailable && action.conversationId) target = { kind: 'chat', conversationId: action.conversationId }
    } else if (action.kind === 'relogin_account') {
      if (action.accountId) { target = { kind: 'account', id: action.accountId }; label = NOTIFICATION_TARGET_LABELS.account }
    } else {
      const id = action.campaignId ?? action.campaignIds[0] ?? null
      if (id) {
        target = { kind: 'campaign', id }
        if (action.kind === 'resume_campaign' || action.kind === 'add_data') label = NOTIFICATION_TARGET_LABELS.campaign
      }
    }
    if (!target) continue
    const key = target.kind === 'chat' ? `chat:${target.conversationId}` : `${target.kind}:${target.id}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ target, label, actionKind: action.kind })
  }
  return out
}

/**
 * Nút gia hạn cho thông báo "Gói sắp hết hạn": chỉ khi tiến trình chính đang có lời nhắc (chưa gia hạn, tính năng bật).
 * Đã gia hạn hoặc tính năng tắt thì không có nút, thông báo chỉ mở chi tiết.
 */
export function renewalNotificationTarget(state: RenewalReminderState | null | undefined): NotificationTarget | null {
  if (!state?.enabled || !state.reminder || !state.today) return null
  const label = renewalReminderTexts(state.reminder, state.today).button
  return label ? { kind: 'renewal', label } : null
}

type TargetSource = Pick<NotificationListItem, 'eventType' | 'entityKey' | 'campaignId' | 'accountId' | 'dataGroupId'>

function positiveId(value: unknown): number | null {
  const id = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : Number.NaN
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** Ưu tiên cột id của thông báo, nếu trống thì đọc từ `entityKey` dạng "campaign:12". */
function entityId(item: TargetSource, kind: string, column: number | null): number | null {
  const fromColumn = positiveId(column)
  if (fromColumn) return fromColumn
  const [entityKind, rawId] = (item.entityKey || '').split(':')
  return entityKind === kind ? positiveId(rawId) : null
}

export function notificationTarget(item: TargetSource, renewalState?: RenewalReminderState | null): NotificationTarget | null {
  if (isPackageExpiringNotification(item)) return renewalNotificationTarget(renewalState)
  if (item.eventType === 'campaign.status_changed') {
    const id = entityId(item, 'campaign', item.campaignId)
    return id ? { kind: 'campaign', id } : null
  }
  if (item.eventType === 'account.status_changed') {
    const id = entityId(item, 'account', item.accountId)
    return id ? { kind: 'account', id } : null
  }
  if ((item.eventType as string) === 'assistant.proactive') {
    // Tin chủ động (V697): tin một việc có cột chiến dịch / tài khoản; tin gom nhiều việc thì không có nút mở nhanh.
    const campaignId = positiveId(item.campaignId)
    if (campaignId) return { kind: 'campaign', id: campaignId }
    const accountId = positiveId(item.accountId)
    return accountId ? { kind: 'account', id: accountId } : null
  }
  if (item.eventType === 'data_group.membership_changed') {
    const id = entityId(item, 'group', item.dataGroupId)
    return id ? { kind: 'dataGroup', id } : null
  }
  return null
}
