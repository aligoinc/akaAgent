/**
 * Tương tác của khách với thông báo trên app máy tính (V728, bảng auto_notification_events, RPC
 * aka_agent_notification_event_desktop). Dùng cho trang nội bộ "aka noti app" của dashboard đo phễu Xem / Bấm.
 * Ghi là việc phụ: gọi không chờ, lỗi thì bỏ, không bao giờ chặn việc khách đang làm.
 *
 *  - open:         khách mở chi tiết một thông báo (tiến trình chính ghi khi đọc chi tiết)
 *  - read_all:     khách bấm "Đánh dấu đã đọc tất cả" (tiến trình chính ghi TRƯỚC khi đánh dấu)
 *  - toast_click:  khách bấm nút trên thông báo nổi góc phải
 *  - action_click: khách bấm nút mở nhanh / nút của tin Trợ lý aka trong chi tiết thông báo
 */
export type NotificationEventName = 'open' | 'read_all' | 'toast_click' | 'action_click'
/** Hai sự kiện renderer được gửi qua IPC; open / read_all do tiến trình chính tự ghi. */
export type NotificationRendererEventName = 'toast_click' | 'action_click'

export interface NotificationRendererEvent {
  event: NotificationRendererEventName
  id: number
  detail: string
}

export type NotificationEventPayload =
  | { event: NotificationEventName; ids: number[]; detail?: string }
  | { event: 'read_all'; upToId: number; eventType?: string }

const DETAIL_MAX = 60

/** Mã chi tiết như DB chuẩn hoá (chữ thường, chỉ a-z 0-9 _ . : -, tối đa 60 ký tự). */
export function notificationEventDetail(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.trim().toLowerCase().replace(/[^a-z0-9_.:-]+/g, '_').slice(0, DETAIL_MAX)
}

const isPositiveId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

/** Kiểm đầu vào IPC từ renderer: chỉ hai sự kiện bấm, một id dương, chi tiết đã chuẩn hoá. */
export function sanitizeNotificationRendererEvent(event: unknown, id: unknown, detail: unknown): NotificationRendererEvent | null {
  if (event !== 'toast_click' && event !== 'action_click') return null
  if (!isPositiveId(id)) return null
  return { event, id, detail: notificationEventDetail(detail) }
}

/** Mã chi tiết cho nút mở trong chi tiết thông báo: loại việc của tin Trợ lý aka nếu có, không thì loại đích. */
export function notificationTargetEventDetail(target: { kind: string }, actionKind?: string | null): string {
  return notificationEventDetail(actionKind ? actionKind : `target:${target.kind}`)
}
