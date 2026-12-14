import { AlertCircle, BarChart3, Bell, Bot, CalendarClock, CheckCircle2, CreditCard, Sun, UserRound, Users } from 'lucide-react'
import type { AiAssistantNotice, NotificationListItem } from './contract'
import { isPackageExpiringNotification, notificationEventLabel } from '../../../../shared/notificationCenter'
import type { NotificationContentSection } from '../../../../shared/types'
import { renewalReminderTexts } from '../../../../shared/renewalReminder'
import { useRenewalReminderStore } from '../../stores/renewalReminderStore'
import { useUiStore, type AlertType } from '../../stores/uiStore'
import { NotificationContentSectionView } from '../Notifications/NotificationDetailView'

/**
 * Bản Desktop của các phần nhỏ mà giao diện Trợ lý aka của Web dùng (akaAgentWebApp `lib/notifications`, `lib/format`,
 * `components/NotificationItem`, `components/NotificationSection`, `components/UiFeedback`, `RenewalReminderProvider`).
 */

export const formatDateTime = (value?: string | null): string => {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(date)
}

export function notificationTypeLabel(type: string): string {
  return notificationEventLabel(type)
}

export function NotificationTypeIcon({ type, size = 16 }: { type: string; size?: number }) {
  if (type === 'report.morning') return <Sun size={size} aria-hidden="true" />
  if (type === 'report.scheduled') return <BarChart3 size={size} aria-hidden="true" />
  if (type === 'campaign.status_changed') return <CheckCircle2 size={size} aria-hidden="true" />
  if (type === 'account.status_changed') return <UserRound size={size} aria-hidden="true" />
  if (type === 'data_group.membership_changed') return <Users size={size} aria-hidden="true" />
  if (type === 'package.expiring') return <CreditCard size={size} aria-hidden="true" />
  if (type === 'assistant.proactive') return <AlertCircle size={size} aria-hidden="true" />
  if (type === 'assistant.result') return <Bot size={size} aria-hidden="true" />
  if (type.startsWith('assistant')) return <CalendarClock size={size} aria-hidden="true" />
  return <Bell size={size} aria-hidden="true" />
}

export function NotificationSection({ section }: { section: NotificationContentSection }) {
  return <NotificationContentSectionView section={section} />
}

/** Chỉ nhận đường dẫn bên trong app (bắt đầu bằng một dấu "/"). */
export function safeAppPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /^\/[^/?#]*:/.test(value)) return null
  return value
}

function positiveId(value: unknown): number | null {
  const id = typeof value === 'number' ? value : typeof value === 'string' && /^[1-9][0-9]{0,17}$/.test(value) ? Number(value) : Number.NaN
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

type NoticeSource = Pick<AiAssistantNotice, 'notificationId' | 'eventType' | 'entityKey' | 'campaignId' | 'accountId' | 'dataGroupId'>

function entityId(notice: NoticeSource, kind: string, column: number | null): number | null {
  if (column !== null && positiveId(column)) return column
  const [entityKind, rawId] = (notice.entityKey || '').split(':')
  return entityKind === kind ? positiveId(rawId) : null
}

/** Chép từ Web (control-api `notifications.ts`): thông báo của Trợ lý aka mở hội thoại hay kết quả một lịch hẹn. */
export function assistantNotificationTarget(item: { eventType?: string | null; entityKey?: string | null } | null | undefined):
  { kind: 'chat' } | { kind: 'schedule'; scheduleId: number } | null {
  if (item?.eventType !== 'assistant.result') return null
  const [kind, rawId] = String(item?.entityKey ?? '').split(':')
  if (kind === 'assistant_schedule' && /^[1-9][0-9]{0,15}$/.test(rawId ?? '')) return { kind: 'schedule', scheduleId: Number(rawId) }
  return { kind: 'chat' }
}

/** Như `assistantNoticeAction` của Web: nút mở chiến dịch / tài khoản / nhóm data của một mục thông báo. */
export function assistantNoticeAction(notice: NoticeSource): { path: string; label: string } | null {
  if (notice.eventType === 'campaign.status_changed') {
    const id = entityId(notice, 'campaign', notice.campaignId)
    if (id) return { path: `/campaigns?campaign=${id}`, label: 'Xem chiến dịch' }
  }
  if (notice.eventType === 'account.status_changed') {
    const id = entityId(notice, 'account', notice.accountId)
    if (id) return { path: `/accounts?accountId=${id}`, label: 'Xem tài khoản' }
  }
  if (notice.eventType === 'data_group.membership_changed') {
    const id = entityId(notice, 'group', notice.dataGroupId)
    if (id) return { path: `/data-groups?groupId=${id}`, label: 'Xem nhóm data' }
  }
  if (notice.eventType === 'report.scheduled' || notice.eventType === 'report.morning' || notice.eventType === 'package.expiring') return null
  const assistant = assistantNotificationTarget({ eventType: notice.eventType, entityKey: notice.entityKey })
  if (assistant?.kind === 'schedule') return { path: `/assistant/schedules?schedule=${assistant.scheduleId}`, label: 'Xem kết quả lịch' }
  if (assistant) return null
  return notice.notificationId ? { path: `/notifications/${notice.notificationId}`, label: 'Xem chi tiết' } : null
}

export interface RenewalReminderAction { texts: { button: string }; openRenewal: () => void }

/** Lời nhắc gia hạn đang có (nút "Gia hạn" của thông báo Gói sắp hết hạn); null khi không có lời nhắc. */
export function useRenewalReminder(): RenewalReminderAction | null {
  const state = useRenewalReminderStore(store => store.state)
  if (!state?.enabled || !state.reminder || !state.today) return null
  const button = renewalReminderTexts(state.reminder, state.today).button
  if (!button) return null
  return { texts: { button }, openRenewal: () => useRenewalReminderStore.getState().openWindow() }
}

export function packageRenewalAction(
  item: Pick<NotificationListItem, 'eventType'> | null | undefined,
  renewal: RenewalReminderAction | null
): { label: string; run: () => void } | null {
  if (!renewal || !isPackageExpiringNotification(item)) return null
  return { label: renewal.texts.button, run: renewal.openRenewal }
}

export function useUiFeedback() {
  const showAlert = useUiStore(store => store.showAlert)
  const showConfirm = useUiStore(store => store.showConfirm)
  const closeAlert = useUiStore(store => store.closeAlert)
  const closeConfirm = useUiStore(store => store.closeConfirm)
  return { showAlert, showConfirm, closeAlert, closeConfirm }
}

export function useOptionalUiFeedback(): { showAlert(message: string, type?: AlertType): void } {
  return useUiFeedback()
}

/** Hộp xác nhận của Desktop dạng hứa hẹn: đồng ý → true; bấm Huỷ / đóng hộp → false. */
export function confirmAsync(message: string, options?: { confirmText?: string; title?: string }): Promise<boolean> {
  return new Promise(resolve => {
    let settled = false
    let unsubscribe = () => {}
    const done = (value: boolean) => { if (!settled) { settled = true; unsubscribe(); resolve(value) } }
    const onConfirm = () => done(true)
    useUiStore.getState().showConfirm(message, onConfirm,
      { title: options?.title, confirmText: options?.confirmText, variant: 'primary', onCancel: () => done(false) })
    // Hộp bị đóng bằng X, hoặc bị một hộp xác nhận khác thay chỗ: coi như không đồng ý.
    unsubscribe = useUiStore.subscribe(state => {
      if (!state.confirm.isOpen || state.confirm.onConfirm !== onConfirm) queueMicrotask(() => done(false))
    })
  })
}
