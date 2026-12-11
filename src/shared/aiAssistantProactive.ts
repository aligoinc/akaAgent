/**
 * Trợ lý aka chủ động, đợt 1 "việc đang kẹt" (akaAgent V697, docs/AKA_ASSISTANT_PROACTIVE.md).
 *
 * DB nhận ra việc khách cần làm (A1 chiến dịch bị hệ thống tạm dừng, A2 tài khoản mất đăng nhập / checkpoint, A3 chiến dịch đã gửi
 * hết data khi lịch còn ngày, A4 app máy tính chưa mở khi chiến dịch đã tới giờ; V701: A5 khách hỏi giá chưa được trả lời quá 2 giờ;
 * 06/12/2026: A6 email nhận thông báo đang lỗi — thư gửi tới địa chỉ đó bị trả về nên akaBiz đã ngừng gửi),
 * gom theo người rồi tạo thông báo loại
 * `assistant.proactive` đã sẵn sàng. Thông báo đi vào hộp Trợ lý aka như mọi mục "thông báo" (V624); nội dung đã dựng
 * (`notice.content`) có thêm `proactive: true`, `level`, `actions` và `items`.
 *
 * Nút là danh sách cố định (`kind`), không phải chữ tự do: app tự quyết định mở màn nào cho từng loại.
 */
import type { AiAssistantItem, AiAssistantNotice } from './aiAssistant.js'

export const NOTIFICATION_ASSISTANT_PROACTIVE = 'assistant.proactive'

export const AI_ASSISTANT_PROACTIVE_CODES = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'] as const
export type AiAssistantProactiveCode = (typeof AI_ASSISTANT_PROACTIVE_CODES)[number]

export const AI_ASSISTANT_PROACTIVE_CODE_LABELS: Record<AiAssistantProactiveCode, string> = {
  A1: 'Chiến dịch bị tạm dừng',
  A2: 'Tài khoản mất đăng nhập',
  A3: 'Chiến dịch đã gửi hết data',
  A4: 'App máy tính chưa mở khi chiến dịch tới giờ',
  A5: 'Khách hỏi giá chưa được trả lời',
  A6: 'Email nhận thông báo đang lỗi'
}

/** Mô tả từng loại ở khối bật / tắt trong Cài đặt thông báo (Web, iOS). */
export const AI_ASSISTANT_PROACTIVE_CODE_HINTS: Record<AiAssistantProactiveCode, string> = {
  A1: 'Chiến dịch bị hệ thống tạm dừng: báo lý do, kèm nút Tiếp tục chạy.',
  A2: 'Tài khoản đang giữ chiến dịch bị đăng xuất hoặc cần xác minh.',
  A3: 'Chiến dịch đã gửi hết data trong khi lịch còn ngày chạy.',
  A4: 'Chiến dịch chạy trên máy tính đã tới giờ mà app akaBiz trên máy tính chưa mở.',
  A5: 'Khách trả lời tin chiến dịch, hỏi giá hoặc hỏi thêm thông tin, quá 2 giờ chưa được nhắn lại (tài khoản Zalo có Chat).',
  A6: 'Thư thông báo gửi tới email của bạn bị trả về (sai địa chỉ, hộp thư đầy hoặc bị khóa) nên akaBiz đã ngừng gửi tới địa chỉ đó.'
}

/** Câu dưới khối bật / tắt. */
export const AI_ASSISTANT_PROACTIVE_PREFS_NOTE = 'Tắt một loại thì Trợ lý aka không nhắn loại đó nữa; thông báo chiến dịch, tài khoản bạn đã chọn vẫn gửi như trước. Lưu ngay khi bấm, dùng chung cho web và iPhone.'

/** Trạng thái sau khi đổi một loại (hiện ngay trên màn hình trong lúc chờ máy chủ). */
export function withAiAssistantProactivePref(state: AiAssistantProactiveState, code: AiAssistantProactiveCode, mode: 'on' | 'off'): AiAssistantProactiveState {
  return { ...state, prefs: { ...state.prefs, [code]: mode } }
}

/** Mức báo trên iPhone: khẩn (hiện cả khi đang Tập trung), thường, lặng (chỉ vào Trung tâm thông báo). */
export type AiAssistantProactiveLevel = 'time-sensitive' | 'active' | 'passive'

export const AI_ASSISTANT_PROACTIVE_ACTION_KINDS = [
  'resume_campaign', 'open_campaign', 'open_campaigns', 'relogin_account', 'add_data', 'open_chat', 'open_notification_settings'
] as const
export type AiAssistantProactiveActionKind = (typeof AI_ASSISTANT_PROACTIVE_ACTION_KINDS)[number]

export interface AiAssistantProactiveAction {
  kind: AiAssistantProactiveActionKind
  label: string
  campaignId: number | null
  campaignIds: number[]
  accountId: number | null
  platform: string | null
  /** Lệnh ghi (Tiếp tục chiến dịch): app hỏi xác nhận trước. */
  confirm: boolean
  /** `open_chat` (A5, V701): mã hội thoại Chat Web (22 ký tự) và mã số hội thoại (màn Hội thoại của iOS). */
  conversationId: string | null
  chatConversationId: number | null
}

/** Một việc trong dải "Cần bạn xử lý" (cũng là một dòng của tin gom). */
export interface AiAssistantProactiveTodo {
  signalId: number
  code: AiAssistantProactiveCode
  title: string
  line: string
  level: AiAssistantProactiveLevel
  actions: AiAssistantProactiveAction[]
  campaignId: number | null
  accountId: number | null
  detectedAt: string | null
  notificationId: number | null
  /** Mục của tin trong hộp Trợ lý aka (mở thẳng tới tin). */
  assistantItemId: number | null
}

export interface AiAssistantProactiveState {
  /** Người này đang ở nhóm nhận tin chủ động (theo thiết lập `ai_assistant.proactive`). */
  enabled: boolean
  todo: AiAssistantProactiveTodo[]
  prefs: Record<AiAssistantProactiveCode, 'on' | 'off'>
  /**
   * Các loại DB đang có (những mã có trong `prefs` DB trả), theo thứ tự của `AI_ASSISTANT_PROACTIVE_CODES`. Khối bật / tắt chỉ
   * hiện các loại này: app và API mới chạy với DB chưa có một loại (vd A6 trước khi DB được nâng) thì không hiện công tắc mà DB
   * sẽ từ chối.
   */
  prefCodes: AiAssistantProactiveCode[]
  serverTime: string | null
}

export type AiAssistantProactiveFeedback = 'useful' | 'mute'

export const AI_ASSISTANT_PROACTIVE_ENDPOINTS = {
  state: '/ai-assistant/proactive',
  feedback: '/ai-assistant/proactive/feedback',
  acted: '/ai-assistant/proactive/acted',
  prefs: '/ai-assistant/proactive/prefs'
} as const

/** Tối đa số việc hiện ở dải ghim. */
export const AI_ASSISTANT_PROACTIVE_TODO_LIMIT = 5

const isRow = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const posInt = (value: unknown): number | null => {
  const n = typeof value === 'string' && /^\d{1,15}$/.test(value) ? Number(value) : value
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null
}
const str = (value: unknown, max = 500): string => (typeof value === 'string' ? value.slice(0, max) : '')

export function parseAiAssistantProactiveLevel(value: unknown): AiAssistantProactiveLevel {
  return value === 'time-sensitive' || value === 'passive' ? value : 'active'
}

/** Đọc một nút; nút loại lạ (máy chủ thêm sau) hoặc thiếu đối tượng thì bỏ. */
export function parseAiAssistantProactiveAction(value: unknown): AiAssistantProactiveAction | null {
  if (!isRow(value)) return null
  const kind = value.kind
  if (typeof kind !== 'string' || !(AI_ASSISTANT_PROACTIVE_ACTION_KINDS as readonly string[]).includes(kind)) return null
  const action: AiAssistantProactiveAction = {
    kind: kind as AiAssistantProactiveActionKind,
    label: str(value.label, 40) || 'Xem',
    campaignId: posInt(value.campaignId),
    campaignIds: Array.isArray(value.campaignIds) ? value.campaignIds.map(posInt).filter((id): id is number => id !== null).slice(0, 50) : [],
    accountId: posInt(value.accountId),
    platform: typeof value.platform === 'string' ? value.platform : null,
    confirm: value.confirm === true || kind === 'resume_campaign',
    conversationId: typeof value.conversationId === 'string' && /^[A-Za-z0-9_-]{10,40}$/.test(value.conversationId) ? value.conversationId : null,
    chatConversationId: posInt(value.chatConversationId)
  }
  if ((action.kind === 'resume_campaign' || action.kind === 'open_campaign' || action.kind === 'add_data') && !action.campaignId) return null
  if (action.kind === 'open_campaigns' && action.campaignIds.length === 0) return null
  if (action.kind === 'relogin_account' && !action.accountId) return null
  if (action.kind === 'open_chat' && !action.conversationId && !action.chatConversationId) return null
  return action
}

export function parseAiAssistantProactiveActions(value: unknown, max = 2): AiAssistantProactiveAction[] {
  if (!Array.isArray(value)) return []
  return value.map(parseAiAssistantProactiveAction).filter((a): a is AiAssistantProactiveAction => a !== null).slice(0, max)
}

export function parseAiAssistantProactiveTodo(value: unknown): AiAssistantProactiveTodo | null {
  if (!isRow(value)) return null
  const code = value.code
  const signalId = posInt(value.signalId)
  if (!signalId || typeof code !== 'string' || !(AI_ASSISTANT_PROACTIVE_CODES as readonly string[]).includes(code)) return null
  return {
    signalId, code: code as AiAssistantProactiveCode, title: str(value.title, 120), line: str(value.line, 600),
    level: parseAiAssistantProactiveLevel(value.level), actions: parseAiAssistantProactiveActions(value.actions),
    campaignId: posInt(value.campaignId), accountId: posInt(value.accountId),
    detectedAt: typeof value.detectedAt === 'string' ? value.detectedAt : null,
    notificationId: posInt(value.notificationId), assistantItemId: posInt(value.assistantItemId)
  }
}

export function parseAiAssistantProactiveState(value: unknown): AiAssistantProactiveState {
  const r = isRow(value) ? value : {}
  const prefsRaw = isRow(r.prefs) ? r.prefs : {}
  const prefs = Object.fromEntries(AI_ASSISTANT_PROACTIVE_CODES.map(code => [code, prefsRaw[code] === 'off' ? 'off' : 'on'])) as
    Record<AiAssistantProactiveCode, 'on' | 'off'>
  // DB trả `prefs` đủ các mã nó biết; API đọc bằng chính hàm này rồi gửi kèm `prefCodes` (vì `prefs` gửi đi đã được điền mặc
  // định cho mọi mã). App đọc `prefCodes` của API; API bản cũ không gửi thì suy từ `prefs`.
  const listed = Array.isArray(r.prefCodes) ? r.prefCodes : null
  const prefCodes = AI_ASSISTANT_PROACTIVE_CODES.filter(code => (listed ? listed.includes(code) : prefsRaw[code] === 'on' || prefsRaw[code] === 'off'))
  const todo = Array.isArray(r.todo) ? r.todo.map(parseAiAssistantProactiveTodo).filter((t): t is AiAssistantProactiveTodo => t !== null) : []
  return { enabled: r.enabled === true, todo, prefs, prefCodes, serverTime: typeof r.serverTime === 'string' ? r.serverTime : null }
}

/** Trạng thái rỗng (máy chủ chưa có V697, đang tắt, lỗi mạng): không hiện dải, không có nút cài đặt. */
export const AI_ASSISTANT_PROACTIVE_EMPTY: AiAssistantProactiveState = Object.freeze({
  enabled: false, todo: [], prefs: { A1: 'on', A2: 'on', A3: 'on', A4: 'on', A5: 'on', A6: 'on' }, prefCodes: [], serverTime: null
}) as AiAssistantProactiveState

export interface AiAssistantProactiveNoticeView {
  level: AiAssistantProactiveLevel
  actions: AiAssistantProactiveAction[]
  todos: AiAssistantProactiveTodo[]
}

/** Phần chủ động của một mục "thông báo" (null với thông báo thường). */
export function aiAssistantProactiveNotice(notice: Pick<AiAssistantNotice, 'eventType' | 'content'> | null | undefined): AiAssistantProactiveNoticeView | null {
  if (!notice || notice.eventType !== NOTIFICATION_ASSISTANT_PROACTIVE) return null
  const content = isRow(notice.content) ? notice.content : {}
  const todos = Array.isArray(content.items) ? content.items.map(parseAiAssistantProactiveTodo).filter((t): t is AiAssistantProactiveTodo => t !== null) : []
  return { level: parseAiAssistantProactiveLevel(content.level), actions: parseAiAssistantProactiveActions(content.actions), todos }
}

export function isAiAssistantProactiveItem(item: Pick<AiAssistantItem, 'kind' | 'notice'> | null | undefined): boolean {
  return item?.kind === 'notice' && item.notice?.eventType === NOTIFICATION_ASSISTANT_PROACTIVE
}

/**
 * Câu gợi ý trên ô nhập lấy theo việc đang mở của khách (thay bảy câu cố định khi có việc). Tối đa `max` câu, không trùng.
 */
export function aiAssistantProactiveStarters(todo: readonly AiAssistantProactiveTodo[], max = 3): string[] {
  const out: string[] = []
  const name = (line: string) => /"([^"]{1,60})"/.exec(line)?.[1] ?? null
  for (const item of todo) {
    let text: string | null = null
    if (item.code === 'A1') text = name(item.line) ? `Vì sao chiến dịch "${name(item.line)}" bị dừng?` : 'Vì sao chiến dịch bị dừng?'
    else if (item.code === 'A2') text = name(item.line) ? `Cách đăng nhập lại tài khoản "${name(item.line)}"` : 'Cách đăng nhập lại tài khoản'
    else if (item.code === 'A3') text = name(item.line) ? `Thêm data cho chiến dịch "${name(item.line)}" thế nào?` : 'Thêm data cho chiến dịch thế nào?'
    else if (item.code === 'A4') text = 'Chiến dịch có chạy khi tắt máy tính không?'
    else if (item.code === 'A5') text = 'Ai đang chờ tôi trả lời?'
    else if (item.code === 'A6') text = 'Vì sao tôi không nhận được email thông báo?'
    if (text && !out.includes(text)) out.push(text)
    if (out.length >= max) break
  }
  return out
}

/**
 * Loại nhóm nút của thông báo đẩy (iOS `UNNotificationCategory`). App đăng ký đúng các mã này lúc mở; máy chủ gửi
 * `category` = `aka.proactive.<kind nút đầu>`. Nút trên thông báo luôn mở app (không làm lệnh ghi khi app đang đóng).
 */
export const AI_ASSISTANT_PROACTIVE_PUSH_CATEGORIES: Record<string, { id: string; title: string }[]> = {
  'aka.proactive.resume_campaign': [{ id: 'resume', title: 'Tiếp tục chạy' }, { id: 'open', title: 'Xem lý do' }],
  'aka.proactive.open_campaign': [{ id: 'open', title: 'Xem chiến dịch' }],
  'aka.proactive.open_campaigns': [{ id: 'open', title: 'Xem các chiến dịch' }],
  'aka.proactive.relogin_account': [{ id: 'relogin', title: 'Đăng nhập lại' }],
  'aka.proactive.add_data': [{ id: 'add_data', title: 'Thêm data' }, { id: 'open', title: 'Xem chiến dịch' }],
  'aka.proactive.open_chat': [{ id: 'reply', title: 'Trả lời khách' }],
  'aka.proactive.open_notification_settings': [{ id: 'open', title: 'Sửa email' }],
  'aka.proactive.none': [{ id: 'open', title: 'Mở Trợ lý aka' }]
}
