/**
 * Trợ lý aka: một hộp hội thoại, lớp điều phối ở giữa, hẹn lịch (docs/AKA_ASSISTANT.md, phương án ở docs/AKA_ASSISTANT_PLAN.md).
 *
 * Tệp này chỉ nhập `./aiAssistantAgents` (tệp đó không nhập gì) và không dùng DOM/Node. Nó giữ:
 *   - hợp đồng giữa app và API (`/ai-assistant/*`, `/ai-schedules/*`);
 *   - schema mà model của lớp điều phối và của bước kiểm tra câu trả lời phải trả về;
 *   - luật thuần của một lượt điều phối (`decideAssistantTurn`): model đề xuất, mã quyết có được làm hay phải hỏi lại.
 * Luật quan trọng nhất: chỉ khi đã rõ khách muốn gì (mức chắc chắn `high` và bản giao việc đủ) thì mới tạo việc cho
 * Claude Code hoặc ghi lịch. Chưa rõ thì hỏi lại hoặc xin xác nhận cách hiểu; không có đường nào giao việc khi còn mơ hồ.
 */
import {
  parseAiAssistantCampaignDraft, parseAiAssistantItemAgent,
  type AiAssistantCampaignDraft, type AiAssistantItemAgent, type AiAssistantTurnCommand
} from './aiAssistantAgents.js'
import { parseAiAssistantAnswerActions, type AiAssistantAnswerAction } from './aiAssistantAnswerActions.js'

export const AI_ASSISTANT_PROJECT_CODE = 'tro-ly-aka'
export const AI_ASSISTANT_ORCHESTRATOR_PROJECT_CODE = 'tro-ly-aka-dieu-phoi'
export const AI_ASSISTANT_GROUP_CODE = 'tro-ly-aka'
export const AI_ASSISTANT_ORCHESTRATOR_SECTION_ID = 'assistant.orchestrator'
export const AI_ASSISTANT_REVIEW_SECTION_ID = 'assistant.answer_review'
export const AI_ASSISTANT_ORCHESTRATOR_CODE = 'app_assistant_orchestrator'
export const AI_ASSISTANT_REVIEW_CODE = 'app_assistant_answer_review'
export type AiAssistantSection = typeof AI_ASSISTANT_ORCHESTRATOR_SECTION_ID | typeof AI_ASSISTANT_REVIEW_SECTION_ID
export const AI_ASSISTANT_NOT_READY = 'ai_assistant_not_ready'
// Trợ lý aka là tính năng cơ bản cho mọi tài khoản (người dùng chốt 18/11/2026): không có công tắc theo đối tượng, mục menu
// luôn hiện. Máy chủ chưa sẵn sàng (DB chưa áp, agent đang tắt khẩn cấp) thì trả AI_ASSISTANT_NOT_READY và trang báo một câu.
export const AI_ASSISTANT_MAX_TEXT = 4000
/** Số mục đọc mỗi lần của hộp hội thoại. */
export const AI_ASSISTANT_PAGE_SIZE = 30

export const AI_ASSISTANT_ENDPOINTS = {
  turn: '/ai-assistant/turn',
  /** Danh bạ agent gọi bằng "/" (docs/AKA_ASSISTANT_CAMPAIGN_CREATE.md). */
  commands: '/ai-assistant/commands',
  /** Khách thôi làm việc với agent (bấm × ở ô soạn): đóng phiên. */
  agentSessionClose: (threadId: number) => `/ai-assistant/agent-sessions/${threadId}/close`,
  stream: '/ai-assistant/stream',
  sync: '/ai-assistant/sync',
  read: '/ai-assistant/read',
  cancelWork: (messageId: number) => `/ai-assistant/works/${messageId}/cancel`,
  rateWork: (messageId: number) => `/ai-assistant/works/${messageId}/rating`,
  attachments: '/ai-assistant/attachments',
  attachment: (attachmentId: number) => `/ai-assistant/attachments/${attachmentId}`,
  attachmentComplete: (attachmentId: number) => `/ai-assistant/attachments/${attachmentId}/complete`,
  schedules: '/ai-schedules',
  schedulePreview: '/ai-schedules/preview',
  schedule: (scheduleId: number) => `/ai-schedules/${scheduleId}`,
  scheduleAction: (scheduleId: number, action: 'pause' | 'resume' | 'restore' | 'run-now' | 'read') => `/ai-schedules/${scheduleId}/${action}`,
  scheduleRuns: (scheduleId: number) => `/ai-schedules/${scheduleId}/runs`
} as const

// ---------------------------------------------------------------------------------------------------------------------
// Lịch hẹn
// ---------------------------------------------------------------------------------------------------------------------

export const AI_SCHEDULE_KINDS = ['once', 'daily', 'weekly', 'monthly', 'interval'] as const
export type AiScheduleKind = (typeof AI_SCHEDULE_KINDS)[number]
export type AiSchedulePauseReason = 'user' | 'failures' | 'unread' | 'expired' | 'system'

/**
 * Báo khi một lượt chạy của lịch có kết quả. `bell` = ghi vào hộp thông báo (tắt thì lịch không báo gì), `push` = đẩy tới
 * điện thoại đã bật thông báo, `email` = gửi tới email nhận thông báo đã xác minh. Lượt "không có gì mới" không báo.
 */
export interface AiScheduleNotify { bell: boolean; push: boolean; email: boolean }
export const AI_SCHEDULE_DEFAULT_NOTIFY: AiScheduleNotify = { bell: true, push: true, email: false }

export function parseAiScheduleNotify(value: unknown): AiScheduleNotify {
  const r = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  return { bell: r.bell !== false, push: r.push !== false, email: r.email === true }
}

export interface AiSchedule {
  id: number
  name: string
  prompt: string
  kind: AiScheduleKind
  /** Giờ Việt Nam `HH:MM` (daily, weekly, monthly). */
  time: string | null
  /** 1 = thứ Hai … 7 = Chủ nhật (weekly). */
  weekdays: number[]
  monthDay: number | null
  everyMinutes: number | null
  onceAt: string | null
  endAt: string | null
  maxRuns: number | null
  accountId: number | null
  accountName: string | null
  campaignId: number | null
  campaignName: string | null
  notify: AiScheduleNotify
  isPaused: boolean
  pauseReason: AiSchedulePauseReason | null
  nextRunAt: string | null
  lastRunAt: string | null
  lastMessageId: number | null
  lastStatus: string | null
  lastSummary: string | null
  hasNewResult: boolean
  runCount: number
  createdBy: 'user' | 'assistant'
  revision: number
  isDeleted: boolean
  createdAt: string
  updatedAt: string
}

/** Cấu hình lặp mà form và lớp điều phối gửi lên. Trường không dùng cho kiểu lặp thì bỏ trống. */
export interface AiScheduleInput {
  name?: string
  prompt: string
  kind: AiScheduleKind
  time?: string
  weekdays?: number[]
  monthDay?: number
  everyMinutes?: number
  /** `YYYY-MM-DD HH:MM` theo giờ Việt Nam. */
  onceAt?: string
  /** `YYYY-MM-DD` (hết ngày đó theo giờ Việt Nam); chuỗi rỗng để bỏ ngày kết thúc. */
  endAt?: string
  /** Bỏ trống: lịch mới dùng mặc định (hộp thông báo + đẩy), lịch đang sửa giữ cài đặt cũ. */
  notify?: AiScheduleNotify
}

export interface AiScheduleLimits { maxActive: number; minIntervalMinutes: number; maxRunsPerDay: number }
export interface AiScheduleList { items: AiSchedule[]; activeCount: number; limits: AiScheduleLimits; enabled: boolean; serverTime: string }
export interface AiSchedulePreview { nextRunAt: string | null; following: string[]; limitCode: string | null; serverTime: string }
export interface AiScheduleRuns { schedule: AiSchedule; items: AiAssistantItem[]; hasMore: boolean }

const WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const WEEKDAY_LONG = ['thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy', 'Chủ nhật']
const VN_OFFSET_MS = 7 * 3_600_000
const pad = (value: number) => String(value).padStart(2, '0')

/** Các phần ngày giờ Việt Nam của một thời điểm (Việt Nam không đổi giờ theo mùa). */
export function aiAssistantVnParts(iso: string | number | Date): { year: number; month: number; day: number; hour: number; minute: number; weekday: number; date: string; time: string } {
  const at = new Date(new Date(iso).getTime() + VN_OFFSET_MS)
  const year = at.getUTCFullYear(), month = at.getUTCMonth() + 1, day = at.getUTCDate(), hour = at.getUTCHours(), minute = at.getUTCMinutes()
  return { year, month, day, hour, minute, weekday: ((at.getUTCDay() + 6) % 7) + 1, date: `${year}-${pad(month)}-${pad(day)}`, time: `${pad(hour)}:${pad(minute)}` }
}

/** "08:00 hôm nay", "08:00 ngày mai", "08:00 T5 20/11". `nowIso` là giờ máy chủ để "hôm nay" không lệch theo máy khách. */
export function aiAssistantTimeLabel(iso: string | null | undefined, nowIso: string | number | Date): string {
  if (!iso || Number.isNaN(new Date(iso).getTime())) return ''
  const at = aiAssistantVnParts(iso), now = aiAssistantVnParts(nowIso)
  const dayIndex = (parts: { year: number; month: number; day: number }) => Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / 86_400_000)
  const delta = dayIndex(at) - dayIndex(now)
  if (delta === 0) return `${at.time} hôm nay`
  if (delta === 1) return `${at.time} ngày mai`
  if (delta === -1) return `${at.time} hôm qua`
  return `${at.time} ${WEEKDAY_SHORT[at.weekday - 1]} ${pad(at.day)}/${pad(at.month)}${at.year === now.year ? '' : `/${at.year}`}`
}

/** "Hàng ngày lúc 08:00", "Thứ Hai, thứ Năm lúc 09:00", "Ngày 5 hàng tháng lúc 08:00", "Mỗi 2 giờ", "Một lần lúc …". */
export function aiScheduleRepeatLabel(schedule: Pick<AiSchedule, 'kind' | 'time' | 'weekdays' | 'monthDay' | 'everyMinutes' | 'onceAt'>, nowIso?: string | number | Date): string {
  const time = schedule.time ?? ''
  switch (schedule.kind) {
    case 'daily': return `Hàng ngày lúc ${time}`
    case 'weekly': {
      const days = [...schedule.weekdays].sort((a, b) => a - b)
      if (days.length === 7) return `Hàng ngày lúc ${time}`
      if (days.join(',') === '1,2,3,4,5') return `Thứ Hai đến thứ Sáu lúc ${time}`
      const label = days.map(day => WEEKDAY_LONG[day - 1] ?? '').filter(Boolean).join(', ')
      return `${label.charAt(0).toUpperCase()}${label.slice(1)} lúc ${time}`
    }
    case 'monthly': return `Ngày ${schedule.monthDay ?? 1} hàng tháng lúc ${time}`
    case 'interval': {
      const minutes = schedule.everyMinutes ?? 0
      if (minutes > 0 && minutes % 1440 === 0) return `Mỗi ${minutes / 1440} ngày`
      if (minutes > 0 && minutes % 60 === 0) return `Mỗi ${minutes / 60} giờ`
      return `Mỗi ${minutes} phút`
    }
    default: return schedule.onceAt ? `Một lần lúc ${aiAssistantTimeLabel(schedule.onceAt, nowIso ?? schedule.onceAt)}` : 'Một lần'
  }
}

export function aiSchedulePauseLabel(reason: AiSchedulePauseReason | null): string {
  switch (reason) {
    case 'failures': return 'Tự dừng vì ba lượt liền chưa làm được'
    case 'unread': return 'Tự dừng vì nhiều kết quả chưa được mở'
    case 'expired': return 'Đã hết lượt'
    case 'system': return 'Tạm dừng vì tài khoản chưa dùng được Trợ lý aka'
    default: return 'Bạn đã tạm dừng'
  }
}

/** Mã lỗi của DB khi ghi lịch → câu cho khách. */
export function aiScheduleErrorMessage(code: string | null | undefined, limits?: Partial<AiScheduleLimits>): string {
  switch (code) {
    case 'ai_schedule_too_many': return `Bạn đang có ${limits?.maxActive ?? 3} lịch đang bật, là mức tối đa. Hãy tạm dừng hoặc xóa một lịch rồi thử lại.`
    case 'ai_schedule_too_many_runs': return `Tổng số lượt chạy theo lịch mỗi ngày đã tới mức tối đa (${limits?.maxRunsPerDay ?? 6} lượt). Hãy giảm tần suất hoặc tạm dừng một lịch khác.`
    case 'ai_schedule_interval_too_short': return `Khoảng lặp ngắn nhất là ${limits?.minIntervalMinutes ?? 60} phút.`
    case 'ai_schedule_duplicate': return 'Bạn đã có một lịch giống hệt lịch này đang bật.'
    case 'ai_schedule_no_future_run': return 'Lịch này không còn lượt chạy nào trong tương lai. Hãy xem lại giờ hoặc ngày kết thúc.'
    case 'ai_schedule_busy': return 'Lượt trước của lịch này còn đang làm. Bạn thử lại sau ít phút.'
    case 'ai_schedule_conflict': return 'Lịch vừa được sửa ở nơi khác. Hãy tải lại rồi thử lại.'
    case 'ai_schedule_not_found': return 'Không tìm thấy lịch này. Có thể lịch đã bị xóa.'
    case 'ai_schedule_disabled': return 'Hẹn lịch aka đang tạm tắt.'
    case 'ai_schedule_invalid': return 'Thông tin lịch chưa hợp lệ. Hãy xem lại giờ và cách lặp.'
    default: return 'Chưa lưu được lịch. Bạn thử lại giúp nhé.'
  }
}

/** Kiểm cấu hình lặp trước khi gửi (form) và trước khi ghi (lớp điều phối). Trả câu báo, hoặc null khi hợp lệ. */
export function validateAiScheduleInput(input: AiScheduleInput, options: { minIntervalMinutes?: number; nowIso?: string | number | Date } = {}): string | null {
  if (!input.prompt.trim()) return 'Hãy nhập việc trợ lý cần làm.'
  if (input.prompt.trim().length > AI_ASSISTANT_MAX_TEXT) return `Nội dung việc tối đa ${AI_ASSISTANT_MAX_TEXT} ký tự.`
  if (input.name && input.name.trim().length > 120) return 'Tên lịch tối đa 120 ký tự.'
  if (!AI_SCHEDULE_KINDS.includes(input.kind)) return 'Hãy chọn cách lặp.'
  const timeOk = typeof input.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)
  if ((input.kind === 'daily' || input.kind === 'weekly' || input.kind === 'monthly') && !timeOk) return 'Hãy chọn giờ chạy.'
  if (input.kind === 'weekly' && !(input.weekdays ?? []).some(day => Number.isInteger(day) && day >= 1 && day <= 7)) return 'Hãy chọn ít nhất một ngày trong tuần.'
  if (input.kind === 'monthly' && !(Number.isInteger(input.monthDay) && input.monthDay! >= 1 && input.monthDay! <= 28)) return 'Hãy chọn ngày trong tháng từ 1 đến 28.'
  if (input.kind === 'interval') {
    const min = Math.max(5, options.minIntervalMinutes ?? 60)
    if (!(Number.isInteger(input.everyMinutes) && input.everyMinutes! >= min && input.everyMinutes! <= 10_080)) return `Khoảng lặp từ ${min} phút đến 7 ngày.`
  }
  if (input.kind === 'once') {
    if (typeof input.onceAt !== 'string' || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$/.test(input.onceAt)) return 'Hãy chọn ngày và giờ chạy.'
    const at = Date.parse(`${input.onceAt.replace(' ', 'T')}:00+07:00`)
    if (Number.isNaN(at)) return 'Hãy chọn ngày và giờ chạy.'
    if (options.nowIso !== undefined && at <= new Date(options.nowIso).getTime()) return 'Thời điểm chạy phải ở tương lai.'
  }
  if (input.endAt && !/^\d{4}-\d{2}-\d{2}$/.test(input.endAt)) return 'Ngày kết thúc chưa hợp lệ.'
  return null
}

// ---------------------------------------------------------------------------------------------------------------------
// Hộp hội thoại
// ---------------------------------------------------------------------------------------------------------------------

export const AI_ASSISTANT_ACTIVE_STATUSES = ['chờ câu trả lời', 'đang lấy thông tin câu hỏi', 'đang tìm câu trả lời', 'đã có câu trả lời'] as const
export type AiAssistantStatus = (typeof AI_ASSISTANT_ACTIVE_STATUSES)[number] | 'hoàn thành' | 'lỗi' | 'đã hủy'

export const AI_ASSISTANT_ACTIONS = [
  'reply', 'ask_customer', 'confirm_understanding', 'dispatch_question', 'amend_question', 'cancel_work',
  'schedule_create', 'schedule_update', 'schedule_pause', 'schedule_resume', 'schedule_delete'
] as const
export type AiAssistantAction = (typeof AI_ASSISTANT_ACTIONS)[number]

export interface AiAssistantBrief {
  kind: 'question' | 'schedule'
  title: string
  doneWhen: string[]
  assumptions: string[]
  relatedMessageIds: number[]
  runLabel: string | null
  manual: boolean
  /** Việc có ảnh đi kèm (khách đã xác nhận). Ảnh do bộ tạo ảnh riêng làm, không phải bộ trả lời phần chữ. */
  image: { count: number } | null
  /** Mã các tệp khách gửi mà việc này dùng (tệp của hội thoại đã sinh ra việc). Rỗng khi không có. */
  attachments: number[]
  /**
   * Chủ đề tư vấn lớp điều phối đã gắn (một mã của `AI_ASSISTANT_CONSULTING_SKILLS`), null khi không phải câu tư vấn hoặc việc
   * giao trước khi có phần này. Bộ trả lời đọc kỹ năng của chủ đề qua API kiến thức (docs/AKA_ASSISTANT_TU_VAN_PLAN.md).
   * Bộ đọc luôn điền; tùy chọn trong kiểu để dữ liệu mẫu cũ không phải sửa.
   */
  skill?: string | null
}

// Câu hỏi tư vấn khách hàng ------------------------------------------------------------------------------------------------
/**
 * Nhóm kiến thức "Tư vấn khách hàng": bảng `ai_skill` (dòng `project_group_id` = id của nhóm `ai_project_group` này) do repo
 * SqlServerDashboard soạn. API chỉ đọc bảng `ai_skill` (role service_role không đọc được `ai_project_group`), nên ghi cố định id.
 */
export const AI_ASSISTANT_CONSULTING_GROUP = { id: 14, code: 'tu-van-khach-hang', name: 'Tư vấn khách hàng' } as const
/**
 * 11 chủ đề tư vấn = 11 kỹ năng (`ai_skill.code`, `kind = 'skill'`) theo giai đoạn khách hàng. Lớp điều phối ghi một mã vào
 * `question.skill`; mã lạ bị bỏ. Đổi danh sách thì sửa cùng lúc prompt điều phối (mục "Câu hỏi tư vấn và hỗ trợ sử dụng").
 */
export const AI_ASSISTANT_CONSULTING_SKILLS = [
  { code: 'tu-van-truoc-mua', stage: 1, name: 'Tư vấn trước khi mua' },
  { code: 'dung-thu', stage: 2, name: 'Dùng thử' },
  { code: 'dang-ky-thanh-toan-hoa-don', stage: 3, name: 'Đăng ký – thanh toán – hóa đơn' },
  { code: 'cai-dat-bat-dau', stage: 4, name: 'Cài đặt & bắt đầu sử dụng' },
  { code: 'huong-dan-su-dung', stage: 5, name: 'Hướng dẫn sử dụng tính năng' },
  { code: 'thong-so-an-toan', stage: 6, name: 'Thông số an toàn & bảo vệ nick' },
  { code: 'xu-ly-loi', stage: 7, name: 'Xử lý lỗi / sự cố' },
  { code: 'tai-khoan-thiet-bi', stage: 8, name: 'Hỗ trợ tài khoản & thiết bị' },
  { code: 'gia-han-nang-cap', stage: 9, name: 'Gia hạn – nâng cấp – đổi gói' },
  { code: 'thong-tin-chung', stage: 10, name: 'Thông tin chung & chính sách' },
  // Việc bán hàng hôm nay (docs/AKA_ASSISTANT_SALES_TODAY_PLAN.md): dữ liệu ở /data/today; dòng ai_skill nạp sau khi đội kinh doanh duyệt.
  { code: 'ke-hoach-ban-hang', stage: 11, name: 'Kế hoạch bán hàng hôm nay' }
] as const
export type AiAssistantConsultingSkill = (typeof AI_ASSISTANT_CONSULTING_SKILLS)[number]['code']
/** Mã chủ đề hợp lệ, hoặc null. */
export function aiAssistantConsultingSkill(value: unknown): AiAssistantConsultingSkill | null {
  const code = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return AI_ASSISTANT_CONSULTING_SKILLS.find(item => item.code === code)?.code ?? null
}

// Ảnh đi kèm câu trả lời -----------------------------------------------------------------------------------------------
export const AI_ASSISTANT_IMAGE_ASPECTS = ['square', 'portrait', 'landscape', 'story'] as const
export type AiAssistantImageAspect = (typeof AI_ASSISTANT_IMAGE_ASPECTS)[number]
export const AI_ASSISTANT_IMAGE_ACTIVE_STATUSES = ['chờ tạo ảnh', 'đang tạo ảnh'] as const
export type AiAssistantImageStatus = (typeof AI_ASSISTANT_IMAGE_ACTIVE_STATUSES)[number] | 'hoàn thành' | 'lỗi' | 'đã hủy'
/** Trần cứng của số ảnh mỗi việc (cài đặt `ai_assistant.max_images_per_work` không vượt được số này). */
export const AI_ASSISTANT_MAX_IMAGES_PER_WORK = 4
/** Kích thước gợi ý (px) theo tỉ lệ; bộ tạo ảnh dùng cỡ gần nhất mà model của nó hỗ trợ. */
export const AI_ASSISTANT_IMAGE_SIZES: Record<AiAssistantImageAspect, { width: number; height: number }> = {
  square: { width: 1024, height: 1024 }, portrait: { width: 1024, height: 1536 }, landscape: { width: 1536, height: 1024 }, story: { width: 1080, height: 1920 }
}
export const AI_ASSISTANT_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export const AI_ASSISTANT_IMAGE_MAX_BYTES = 5 * 1024 * 1024
/** Thông tin một ảnh khách muốn tạo, do lớp điều phối soạn và khách đã xác nhận. */
export interface AiAssistantImageRequest {
  count: number
  subject: string
  style: string
  textOnImage: string
  aspect: AiAssistantImageAspect
  note: string
}
/** Một ảnh của một việc, như app nhận về. `url` chỉ có khi `status` là `hoàn thành`. */
export interface AiAssistantImage {
  id: number
  seq: number
  status: AiAssistantImageStatus
  aspect: AiAssistantImageAspect
  url: string | null
  width: number | null
  height: number | null
  alt: string
  inLibrary: boolean
  progressNote: string | null
  errorMessage: string | null
}
export function isAiAssistantImagePending(status: string | null | undefined): boolean {
  return (AI_ASSISTANT_IMAGE_ACTIVE_STATUSES as readonly string[]).includes(status ?? '')
}
export function aiAssistantImageAspectLabel(aspect: AiAssistantImageAspect): string {
  return aspect === 'portrait' ? 'ảnh dọc' : aspect === 'landscape' ? 'ảnh ngang' : aspect === 'story' ? 'ảnh dọc cho story' : 'ảnh vuông'
}
// Ảnh và tệp khách gửi kèm tin --------------------------------------------------------------------------------------
export const AI_ASSISTANT_ATTACHMENT_KINDS = ['image', 'document', 'spreadsheet', 'video', 'audio'] as const
export type AiAssistantAttachmentKind = (typeof AI_ASSISTANT_ATTACHMENT_KINDS)[number]
/** Trần cứng của số tệp mỗi tin (cài đặt `ai_assistant.max_attachments_per_message` không vượt được số này; mặc định là 5). */
export const AI_ASSISTANT_MAX_ATTACHMENTS_PER_MESSAGE = 10
/** Số tệp tối đa một việc mang theo (tệp gần nhất của hội thoại đã sinh ra việc). */
export const AI_ASSISTANT_MAX_WORK_ATTACHMENTS = 10
/**
 * Một ảnh hoặc tệp của một tin đã gửi, như app nhận về để vẽ hộp hội thoại. Không có phần "đã đọc": không model nào đọc ảnh hay tệp
 * lúc khách gửi (người dùng chốt 19/11/2026); bộ trả lời tự mở bản gốc khi làm việc.
 */
export interface AiAssistantAttachment {
  id: number
  kind: AiAssistantAttachmentKind
  name: string
  mimeType: string
  sizeBytes: number
  url: string
  width: number | null
  height: number | null
  durationMs: number | null
}
export interface AiAssistantReview {
  verdict: 'ok' | 'incomplete' | 'ask_user' | 'nothing_new' | 'skipped'
  summaryLine: string
  askUser: string
}
export interface AiAssistantTurnResult {
  workMessageId: number | null
  schedules: AiSchedule[]
  blocked: string | null
  effect: string | null
}
/**
 * Mục "thông báo" (akaAgent V624, docs/NOTIFICATION_ASSISTANT_INBOX_PLAN.md): một thông báo của trung tâm thông báo (Chào ngày mới,
 * báo cáo, chiến dịch, tài khoản, nhóm data, gói) được chép vào hộp Trợ lý aka lúc nội dung vừa dựng xong. Không qua AI.
 * `content` có dạng `NotificationContent` (notifications.ts; tệp này không nhập tệp đó): đọc bằng `aiAssistantNoticeContent`.
 */
export interface AiAssistantNotice {
  notificationId: number
  eventType: string
  severity: 'info' | 'warning' | 'critical'
  entityKey: string
  campaignId: number | null
  accountId: number | null
  dataGroupId: number | null
  occurredAt: string | null
  title: string
  body: string
  content: Record<string, unknown> | null
}
/**
 * Một mục của hộp hội thoại: lượt trao đổi với lớp điều phối, một việc Claude Code làm (kể cả lượt hẹn lịch), hoặc một thông báo
 * (`notice`, chỉ khi app báo vẽ được: `includeNotices`). Bản app cũ đọc loại lạ thành `turn`, nên máy chủ không gửi `notice` cho nó.
 */
export interface AiAssistantItem {
  id: number
  kind: 'turn' | 'work' | 'notice'
  requestId: string
  /** turn: tin của khách. work: câu hỏi đã được soạn lại. */
  question: string
  /** turn: lời đáp của lớp điều phối. work: câu trả lời, chỉ có khi hoàn thành. */
  answer: string | null
  status: AiAssistantStatus
  progressNote: string | null
  askedAt: string
  completedAt: string | null
  deadlineAt: string
  errorMessage: string | null
  rating: 1 | -1 | null
  /** turn */
  action: AiAssistantAction | 'blocked' | null
  options: string[]
  result: AiAssistantTurnResult | null
  /** work */
  sourceMessageId: number | null
  scheduleId: number | null
  brief: AiAssistantBrief | null
  review: AiAssistantReview | null
  /** work: ảnh đi kèm, theo thứ tự `seq`. Rỗng khi việc không có ảnh. */
  images: AiAssistantImage[]
  /** turn: ảnh và tệp khách gửi kèm tin này, theo thứ tự gửi. Rỗng khi không có. */
  attachments: AiAssistantAttachment[]
  /** turn: lượt trao đổi với một agent cụ thể gọi bằng "/" (không phải lớp điều phối). Thiếu hoặc null: lượt thường. */
  agent?: AiAssistantItemAgent | null
  /** Bản nháp chiến dịch vừa tạo: ở lượt của agent, hoặc ở việc bộ trả lời làm xong (phiên có tệp). Thiếu hoặc null: không có. */
  campaign?: AiAssistantCampaignDraft | null
  /** notice: thông báo được chép vào hộp. Thiếu hoặc null với mọi loại khác. */
  notice?: AiAssistantNotice | null
  /** work: nút trên câu trả lời (đã kiểm chủ sở hữu ở API, `aiAssistantAnswerActions.ts`). Thiếu hoặc rỗng: không có nút. */
  actions?: AiAssistantAnswerAction[]
}
export interface AiAssistantLimits {
  turnsToday: number; maxTurns: number; questionsToday: number; maxQuestions: number; pendingWorks: number; maxPending: number
  activeSchedules: number; maxSchedules: number; minIntervalMinutes: number; scheduleEnabled: boolean
  /** Tạo ảnh: DB chưa có phần ảnh hoặc đang tắt thì `imageEnabled` là false và ba số còn lại là 0. */
  imageEnabled: boolean; imagesToday: number; maxImages: number; maxImagesPerWork: number
  /** Tệp khách gửi: DB chưa có phần tệp hoặc đang tắt thì `maxAttachmentsPerMessage` là 0 và app không hiện nút đính kèm. */
  attachmentsEnabled: boolean; maxAttachmentsPerMessage: number; attachmentsToday: number; maxAttachmentsPerDay: number
}
export interface AiAssistantStream { items: AiAssistantItem[]; hasMore: boolean; lastReadMessageId: number; limits: AiAssistantLimits; serverTime: string }
/**
 * Kết quả lượt báo "đã xem". `notificationUnreadCount` chỉ có khi lượt này vừa đánh dấu đã đọc ít nhất một thông báo kết quả
 * (số trên chuông cần cập nhật); còn lại là null.
 */
export interface AiAssistantReadResult { lastReadMessageId: number; notificationUnreadCount: number | null }
export function parseAiAssistantReadResult(value: unknown): AiAssistantReadResult {
  const r = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  const last = Number(r.lastReadMessageId)
  const unread = r.notificationUnreadCount
  return {
    lastReadMessageId: Number.isSafeInteger(last) && last > 0 ? last : 0,
    notificationUnreadCount: typeof unread === 'number' && Number.isSafeInteger(unread) && unread >= 0 ? unread : null
  }
}
export interface AiAssistantSync { items: AiAssistantItem[]; watched: AiAssistantItem[]; serverTime: string }
/** `text` được để trống khi tin chỉ có tệp. `attachmentIds`: mã các tệp đã tải xong, theo thứ tự khách chọn. */
export interface AiAssistantTurnRequest {
  requestId: string; text: string; attachmentIds?: number[]
  /** Làm việc với một agent cụ thể (khách chọn bằng "/"). Không gửi: lượt thường của Trợ lý aka. */
  command?: AiAssistantTurnCommand
}
export interface AiAssistantTurnResponse { items: AiAssistantItem[]; schedules: AiSchedule[]; blocked: string | null; limits: AiAssistantLimits }

export function isAiAssistantActive(status: string | null | undefined): boolean {
  return (AI_ASSISTANT_ACTIVE_STATUSES as readonly string[]).includes(status ?? '')
}
/** Việc còn ảnh đang chờ tạo. Việc đã bị hủy thì ảnh của nó không còn được tạo. */
export function aiAssistantHasPendingImages(item: Pick<AiAssistantItem, 'kind' | 'status' | 'images'>): boolean {
  return item.kind === 'work' && item.status !== 'đã hủy' && item.images.some(image => isAiAssistantImagePending(image.status))
}
/** Mục app còn phải hỏi lại máy chủ: việc đang làm, hoặc việc đã xong phần chữ mà ảnh chưa xong. */
export function aiAssistantNeedsWatch(item: Pick<AiAssistantItem, 'kind' | 'status' | 'images'>): boolean {
  return item.kind === 'work' && (isAiAssistantActive(item.status) || aiAssistantHasPendingImages(item))
}

/** Ba bước khách thấy khi một việc đang được làm. */
export function aiAssistantWorkStep(item: Pick<AiAssistantItem, 'status'>): 0 | 1 | 2 | 3 {
  if (item.status === 'chờ câu trả lời') return 0
  if (item.status === 'đang lấy thông tin câu hỏi' || item.status === 'đang tìm câu trả lời') return 1
  if (item.status === 'đã có câu trả lời') return 2
  return 3
}

export function aiAssistantErrorMessage(code: string | null | undefined): string {
  switch (code) {
    case 'ai_assistant_disabled':
    case AI_ASSISTANT_NOT_READY: return 'Trợ lý aka chưa sẵn sàng. Bạn quay lại sau nhé.'
    case 'ai_assistant_access_denied': return 'Tài khoản của bạn chưa dùng được Trợ lý aka.'
    case 'ai_assistant_daily_limit': return 'Hôm nay bạn đã trao đổi với trợ lý tới mức tối đa. Hẹn bạn ngày mai nhé.'
    case 'ai_assistant_busy': return 'Trợ lý đang xử lý tin trước của bạn. Bạn chờ một chút rồi gửi lại.'
    case 'ai_assistant_unavailable': return 'Trợ lý chưa hiểu được tin này. Bạn gửi lại giúp nhé.'
    case 'ai_assistant_invalid_request': return 'Tin nhắn chưa hợp lệ.'
    case 'ai_assistant_attachment_disabled': return 'Trợ lý đang tạm ngừng nhận ảnh và tệp. Bạn gửi tin không kèm tệp giúp nhé.'
    case 'ai_assistant_attachment_invalid': return 'Có tệp đính kèm không còn dùng được. Bạn bỏ tệp đó, chọn lại rồi gửi nhé.'
    case 'ai_assistant_attachment_too_many': return 'Số ảnh và tệp vượt mức cho phép. Bạn bỏ bớt rồi gửi phần còn lại ở tin sau nhé.'
    case 'ai_assistant_attachment_daily_limit': return 'Hôm nay bạn đã gửi ảnh và tệp tới mức tối đa. Hẹn bạn ngày mai nhé.'
    case 'ai_assistant_attachment_type': return 'Trợ lý chưa nhận loại tệp này. Bạn dùng ảnh, PDF, Word, Excel, video hoặc âm thanh nhé.'
    case 'ai_assistant_attachment_too_large': return 'Tệp lớn hơn mức cho phép. Bạn dùng tệp nhỏ hơn nhé.'
    case 'ai_assistant_attachment_upload_failed': return 'Chưa tải được tệp lên. Bạn thử lại nhé.'
    case 'ai_assistant_attachment_not_found': return 'Không tìm thấy tệp này. Bạn chọn lại tệp nhé.'
    case 'ai_assistant_attachment_sent': return 'Tệp đã gửi kèm tin nên không bỏ được nữa.'
    case 'ai_assistant_attachment_not_ready': return 'Trợ lý chưa nhận được ảnh và tệp. Bạn gửi tin không kèm tệp giúp nhé.'
    case 'ai_assistant_attachment_rate_limited': return 'Bạn đang gửi tệp quá nhanh. Chờ một chút rồi thử lại nhé.'
    case 'network_error': return 'Chưa gửi được vì mất kết nối. Bạn thử lại nhé.'
    case 'request_timeout': return 'Trợ lý trả lời chậm hơn thường lệ. Bạn gửi lại giúp nhé.'
    default: return code?.startsWith('ai_schedule_') ? aiScheduleErrorMessage(code) : 'Trợ lý chưa trả lời được. Bạn thử lại giúp nhé.'
  }
}

export function validateAiAssistantText(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed) return 'Hãy nhập nội dung.'
  if (trimmed.length > AI_ASSISTANT_MAX_TEXT) return `Tin nhắn tối đa ${AI_ASSISTANT_MAX_TEXT} ký tự. Tin dài hơn, bạn chia làm nhiều lần gửi nhé.`
  return null
}

/** Nhịp hỏi lại khi còn việc đang làm: 2 → 3 → 5 giây, tab ẩn thì 12 giây (như Hỏi đáp AI). */
export function aiAssistantPollDelayMs(elapsedMs: number, visible: boolean): number {
  if (!visible) return 12_000
  if (elapsedMs < 20_000) return 2_000
  if (elapsedMs < 60_000) return 3_000
  return 5_000
}

/** Gộp các mục máy chủ vừa trả vào danh sách đang có: thay theo id, giữ thứ tự tăng dần. */
export function mergeAiAssistantItems(current: readonly AiAssistantItem[], incoming: readonly AiAssistantItem[]): AiAssistantItem[] {
  if (!incoming.length) return current as AiAssistantItem[]
  const byId = new Map<number, AiAssistantItem>()
  for (const item of current) byId.set(item.id, item)
  for (const item of incoming) byId.set(item.id, item)
  return Array.from(byId.values()).sort((a, b) => a.id - b.id)
}

// ---------------------------------------------------------------------------------------------------------------------
// Đọc câu trả lời của máy chủ
// ---------------------------------------------------------------------------------------------------------------------

export class AiAssistantContractError extends Error {
  constructor(message: string) { super(message); this.name = 'AiAssistantContractError' }
}
type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
function row(value: unknown, what: string): Row {
  if (!isRow(value)) throw new AiAssistantContractError(`${what}: không phải object`)
  return value
}
function int(value: unknown, what: string): number {
  const parsed = typeof value === 'string' && /^\d{1,15}$/.test(value) ? Number(value) : value
  if (typeof parsed !== 'number' || !Number.isSafeInteger(parsed) || parsed < 0) throw new AiAssistantContractError(`${what}: không phải số nguyên`)
  return parsed
}
const intOrNull = (value: unknown, what: string) => value === null || value === undefined ? null : int(value, what)
function text(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new AiAssistantContractError(`${what}: không phải chuỗi`)
  return value
}
const textOrNull = (value: unknown) => typeof value === 'string' && value !== '' ? value : null
const texts = (value: unknown, max: number) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '').slice(0, max) : []
const ints = (value: unknown, max: number) => Array.isArray(value)
  ? value.map(item => typeof item === 'string' && /^\d{1,15}$/.test(item) ? Number(item) : item).filter((item): item is number => typeof item === 'number' && Number.isSafeInteger(item) && item > 0).slice(0, max) : []
function list<T>(value: unknown, what: string, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new AiAssistantContractError(`${what}: không phải mảng`)
  return value.map(parse)
}

export function parseAiSchedule(value: unknown): AiSchedule {
  const r = row(value, 'schedule')
  const kind = text(r.kind, 'schedule.kind') as AiScheduleKind
  if (!AI_SCHEDULE_KINDS.includes(kind)) throw new AiAssistantContractError('schedule.kind: giá trị lạ')
  const reason = textOrNull(r.pauseReason)
  return {
    id: int(r.id, 'schedule.id'), name: text(r.name, 'schedule.name'), prompt: text(r.prompt, 'schedule.prompt'), kind,
    time: textOrNull(r.time), weekdays: ints(r.weekdays, 7).filter(day => day <= 7), monthDay: intOrNull(r.monthDay, 'schedule.monthDay'),
    everyMinutes: intOrNull(r.everyMinutes, 'schedule.everyMinutes'), onceAt: textOrNull(r.onceAt), endAt: textOrNull(r.endAt),
    maxRuns: intOrNull(r.maxRuns, 'schedule.maxRuns'), accountId: intOrNull(r.accountId, 'schedule.accountId'), accountName: textOrNull(r.accountName),
    campaignId: intOrNull(r.campaignId, 'schedule.campaignId'), campaignName: textOrNull(r.campaignName),
    notify: parseAiScheduleNotify(r.notify), isPaused: r.isPaused === true,
    pauseReason: reason === 'user' || reason === 'failures' || reason === 'unread' || reason === 'expired' || reason === 'system' ? reason : null,
    nextRunAt: textOrNull(r.nextRunAt), lastRunAt: textOrNull(r.lastRunAt), lastMessageId: intOrNull(r.lastMessageId, 'schedule.lastMessageId'),
    lastStatus: textOrNull(r.lastStatus), lastSummary: textOrNull(r.lastSummary), hasNewResult: r.hasNewResult === true,
    runCount: int(r.runCount ?? 0, 'schedule.runCount'), createdBy: r.createdBy === 'assistant' ? 'assistant' : 'user',
    revision: int(r.revision ?? 1, 'schedule.revision'), isDeleted: r.isDeleted === true,
    createdAt: text(r.createdAt, 'schedule.createdAt'), updatedAt: text(r.updatedAt, 'schedule.updatedAt')
  }
}

function parseBrief(value: unknown): AiAssistantBrief | null {
  if (!isRow(value)) return null
  return {
    kind: value.kind === 'schedule' ? 'schedule' : 'question', title: typeof value.title === 'string' ? value.title : '',
    doneWhen: texts(value.doneWhen, 8), assumptions: texts(value.assumptions, 8), relatedMessageIds: ints(value.relatedMessageIds, 5),
    runLabel: textOrNull(value.runLabel), manual: value.manual === true,
    image: isRow(value.image) ? { count: clampImageCount(value.image.count, AI_ASSISTANT_MAX_IMAGES_PER_WORK) } : null,
    attachments: ints(value.attachments, AI_ASSISTANT_MAX_WORK_ATTACHMENTS),
    skill: aiAssistantConsultingSkill(value.skill)
  }
}
const imageAspect = (value: unknown): AiAssistantImageAspect =>
  (AI_ASSISTANT_IMAGE_ASPECTS as readonly string[]).includes(String(value)) ? value as AiAssistantImageAspect : 'square'
function clampImageCount(value: unknown, max: number): number {
  const count = typeof value === 'number' && Number.isInteger(value) ? value : 1
  return Math.min(Math.max(count, 1), Math.max(1, Math.min(max, AI_ASSISTANT_MAX_IMAGES_PER_WORK)))
}
const positiveOrNull = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
/** Một ảnh máy chủ trả. Dòng sai dạng bị bỏ qua (ảnh là phần phụ, không làm hỏng cả hộp hội thoại). */
export function parseAiAssistantImages(value: unknown): AiAssistantImage[] {
  if (!Array.isArray(value)) return []
  const images: AiAssistantImage[] = []
  for (const item of value) {
    if (!isRow(item)) continue
    const id = typeof item.id === 'string' && /^\d{1,15}$/.test(item.id) ? Number(item.id) : item.id
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) continue
    const status = item.status === 'đang tạo ảnh' || item.status === 'hoàn thành' || item.status === 'lỗi' || item.status === 'đã hủy' ? item.status : 'chờ tạo ảnh'
    // Chỉ nhận link https; ảnh "hoàn thành" mà thiếu link thì coi là lỗi để app không vẽ khung ảnh vỡ.
    const url = typeof item.url === 'string' && /^https:\/\/[^\s"'<>]+$/.test(item.url) ? item.url : null
    const done = status === 'hoàn thành'
    images.push({
      id, seq: typeof item.seq === 'number' && Number.isInteger(item.seq) && item.seq > 0 ? item.seq : images.length + 1,
      status: done && !url ? 'lỗi' : status, aspect: imageAspect(item.aspect), url: done ? url : null,
      width: done ? positiveOrNull(item.width) : null, height: done ? positiveOrNull(item.height) : null,
      alt: typeof item.alt === 'string' ? item.alt.slice(0, 200) : '', inLibrary: item.inLibrary === true,
      progressNote: isAiAssistantImagePending(status) ? textOrNull(item.progressNote) : null,
      errorMessage: status === 'lỗi' || (done && !url) ? textOrNull(item.errorMessage) ?? 'Chưa tạo được ảnh.' : null
    })
  }
  return images.sort((a, b) => a.seq - b.seq).slice(0, AI_ASSISTANT_MAX_IMAGES_PER_WORK)
}
/** Tệp của một tin máy chủ trả. Dòng sai dạng hoặc link không phải https bị bỏ qua (không làm hỏng cả hộp hội thoại). */
export function parseAiAssistantAttachments(value: unknown): AiAssistantAttachment[] {
  if (!Array.isArray(value)) return []
  const attachments: AiAssistantAttachment[] = []
  for (const item of value) {
    if (!isRow(item)) continue
    const id = typeof item.id === 'string' && /^\d{1,15}$/.test(item.id) ? Number(item.id) : item.id
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) continue
    if (typeof item.url !== 'string' || !/^https:\/\/[^\s"'<>]+$/.test(item.url)) continue
    if (!(AI_ASSISTANT_ATTACHMENT_KINDS as readonly string[]).includes(String(item.kind))) continue
    attachments.push({
      id, kind: item.kind as AiAssistantAttachmentKind, name: typeof item.name === 'string' && item.name ? item.name.slice(0, 255) : 'Tệp đính kèm',
      mimeType: typeof item.mimeType === 'string' ? item.mimeType : '', sizeBytes: typeof item.sizeBytes === 'number' && item.sizeBytes > 0 ? item.sizeBytes : 0,
      url: item.url, width: positiveOrNull(item.width), height: positiveOrNull(item.height), durationMs: positiveOrNull(item.durationMs)
    })
  }
  return attachments.slice(0, AI_ASSISTANT_MAX_ATTACHMENTS_PER_MESSAGE)
}
function parseReview(value: unknown): AiAssistantReview | null {
  if (!isRow(value)) return null
  const verdict = value.verdict === 'incomplete' || value.verdict === 'ask_user' || value.verdict === 'nothing_new' || value.verdict === 'skipped' ? value.verdict : 'ok'
  return { verdict, summaryLine: typeof value.summaryLine === 'string' ? value.summaryLine : '', askUser: typeof value.askUser === 'string' ? value.askUser : '' }
}
function parseTurnResult(value: unknown): AiAssistantTurnResult | null {
  if (!isRow(value)) return null
  return {
    workMessageId: intOrNull(value.workMessageId, 'result.workMessageId'),
    schedules: Array.isArray(value.schedules) ? value.schedules.map(parseAiSchedule) : [],
    blocked: textOrNull(value.blocked), effect: textOrNull(value.effect)
  }
}

export function parseAiAssistantItem(value: unknown): AiAssistantItem {
  const r = row(value, 'item')
  const status = text(r.status, 'item.status') as AiAssistantStatus
  // Hai dạng vào: mục của DB (phần của lượt / thông báo nằm trong `answerJson`) và mục API đã đọc gửi xuống app (các phần đó ở
  // ngay trong mục, không còn `answerJson`). App đọc lại kết quả của API bằng chính hàm này, nên phải nhận cả dạng đã đọc.
  const json = isRow(r.answerJson) ? r.answerJson : {}
  const output = isRow(json.output) ? json.output : {}
  const kind = r.kind === 'work' ? 'work' : r.kind === 'notice' ? 'notice' : 'turn'
  const actionValue = json.action ?? r.action
  const action = typeof actionValue === 'string' && (actionValue === 'blocked' || (AI_ASSISTANT_ACTIONS as readonly string[]).includes(actionValue))
    ? actionValue as AiAssistantAction | 'blocked' : null
  const agentValue = json.agent ?? r.agent
  return {
    id: int(r.id, 'item.id'), kind, requestId: text(r.requestId, 'item.requestId'), question: text(r.question, 'item.question'),
    answer: textOrNull(r.answer), status, progressNote: textOrNull(r.progressNote), askedAt: text(r.askedAt, 'item.askedAt'),
    completedAt: textOrNull(r.completedAt), deadlineAt: text(r.deadlineAt, 'item.deadlineAt'), errorMessage: textOrNull(r.errorMessage),
    rating: r.rating === 1 || r.rating === -1 ? r.rating : null,
    action: kind === 'turn' ? action : null,
    options: kind === 'turn' && (action === 'ask_customer' || action === 'confirm_understanding') ? texts(output.options ?? r.options, 4) : [],
    result: kind === 'turn' ? parseTurnResult(json.result ?? r.result) : null,
    sourceMessageId: intOrNull(r.sourceMessageId, 'item.sourceMessageId'), scheduleId: intOrNull(r.scheduleId, 'item.scheduleId'),
    brief: kind === 'work' ? parseBrief(r.brief) : null, review: kind === 'work' ? parseReview(r.review) : null,
    images: kind === 'work' ? parseAiAssistantImages(r.images) : [],
    attachments: kind === 'turn' ? parseAiAssistantAttachments(r.attachments) : [],
    agent: kind === 'turn' ? parseAiAssistantItemAgent(agentValue, r.threadId ?? (isRow(agentValue) ? agentValue.threadId : undefined)) : null,
    // Bản nháp: ở lượt của agent (tạo ngay) hoặc ở việc bộ trả lời vừa làm xong (phiên có tệp khách gửi).
    campaign: kind === 'notice' ? null : parseAiAssistantCampaignDraft(json.campaign ?? r.campaign),
    notice: kind === 'notice' ? parseAiAssistantNotice(json.notice ?? r.notice, r) : null,
    actions: kind === 'work' ? parseAiAssistantAnswerActions(json.actions ?? r.actions) : []
  }
}

function parseAiAssistantNotice(value: unknown, item: Record<string, unknown>): AiAssistantNotice {
  const r = isRow(value) ? value : {}
  const id = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null)
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const severity = r.severity === 'warning' || r.severity === 'critical' ? r.severity : 'info'
  return {
    notificationId: id(r.notificationId) ?? id(item.notificationId) ?? 0,
    eventType: str(r.eventType), severity, entityKey: str(r.entityKey),
    campaignId: id(r.campaignId), accountId: id(r.accountId), dataGroupId: id(r.dataGroupId),
    occurredAt: typeof r.occurredAt === 'string' ? r.occurredAt : null,
    title: str(r.title) || (typeof item.question === 'string' ? item.question : ''),
    body: str(r.body) || (typeof item.answer === 'string' ? item.answer : ''),
    content: isRow(r.content) ? r.content : null
  }
}

/** Mục này là một thông báo được chép vào hộp (không phải lượt trao đổi hay việc). */
export function isAiAssistantNotice(item: Pick<AiAssistantItem, 'kind'> | null | undefined): boolean {
  return item?.kind === 'notice'
}

/**
 * Mục cuối không phải thông báo: lựa chọn bấm nhanh, phiên agent "/" đang dở và câu hỏi lại tính theo mục này, để một thông báo
 * tới giữa lúc trao đổi không làm mất lựa chọn của câu hỏi cuối.
 */
export function aiAssistantLastExchangeItem<T extends Pick<AiAssistantItem, 'kind'>>(items: readonly T[]): T | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) if (items[index]!.kind !== 'notice') return items[index]
  return undefined
}

export function parseAiAssistantLimits(value: unknown): AiAssistantLimits {
  const r = row(value, 'limits')
  return {
    turnsToday: int(r.turnsToday ?? 0, 'limits.turnsToday'), maxTurns: int(r.maxTurns ?? 0, 'limits.maxTurns'),
    questionsToday: int(r.questionsToday ?? 0, 'limits.questionsToday'), maxQuestions: int(r.maxQuestions ?? 0, 'limits.maxQuestions'),
    pendingWorks: int(r.pendingWorks ?? 0, 'limits.pendingWorks'), maxPending: int(r.maxPending ?? 0, 'limits.maxPending'),
    activeSchedules: int(r.activeSchedules ?? 0, 'limits.activeSchedules'), maxSchedules: int(r.maxSchedules ?? 0, 'limits.maxSchedules'),
    minIntervalMinutes: int(r.minIntervalMinutes ?? 60, 'limits.minIntervalMinutes'), scheduleEnabled: r.scheduleEnabled !== false,
    // DB chưa có phần ảnh thì không trả các khóa này: coi như đang tắt.
    imageEnabled: r.imageEnabled === true, imagesToday: int(r.imagesToday ?? 0, 'limits.imagesToday'), maxImages: int(r.maxImages ?? 0, 'limits.maxImages'),
    maxImagesPerWork: Math.min(int(r.maxImagesPerWork ?? 0, 'limits.maxImagesPerWork'), AI_ASSISTANT_MAX_IMAGES_PER_WORK),
    // DB chưa có phần tệp khách gửi thì không trả các khóa này: coi như đang tắt, app không hiện nút đính kèm.
    attachmentsEnabled: r.attachmentsEnabled === true,
    maxAttachmentsPerMessage: r.attachmentsEnabled === true
      ? Math.min(int(r.maxAttachmentsPerMessage ?? 0, 'limits.maxAttachmentsPerMessage'), AI_ASSISTANT_MAX_ATTACHMENTS_PER_MESSAGE) : 0,
    attachmentsToday: int(r.attachmentsToday ?? 0, 'limits.attachmentsToday'), maxAttachmentsPerDay: int(r.maxAttachmentsPerDay ?? 0, 'limits.maxAttachmentsPerDay')
  }
}
export function parseAiAssistantStream(value: unknown): AiAssistantStream {
  const r = row(value, 'stream')
  return {
    items: list(r.items, 'stream.items', parseAiAssistantItem), hasMore: r.hasMore === true,
    lastReadMessageId: int(r.lastReadMessageId ?? 0, 'stream.lastReadMessageId'), limits: parseAiAssistantLimits(r.limits),
    serverTime: text(r.serverTime, 'stream.serverTime')
  }
}
export function parseAiAssistantSync(value: unknown): AiAssistantSync {
  const r = row(value, 'sync')
  return { items: list(r.items, 'sync.items', parseAiAssistantItem), watched: list(r.watched, 'sync.watched', parseAiAssistantItem), serverTime: text(r.serverTime, 'sync.serverTime') }
}
export function parseAiAssistantTurnResponse(value: unknown): AiAssistantTurnResponse {
  const r = row(value, 'turn')
  return {
    items: list(r.items, 'turn.items', parseAiAssistantItem), schedules: Array.isArray(r.schedules) ? r.schedules.map(parseAiSchedule) : [],
    blocked: textOrNull(r.blocked), limits: parseAiAssistantLimits(r.limits)
  }
}
export function parseAiScheduleList(value: unknown): AiScheduleList {
  const r = row(value, 'schedules')
  const limits = row(r.limits, 'schedules.limits')
  return {
    items: list(r.items, 'schedules.items', parseAiSchedule), activeCount: int(r.activeCount ?? 0, 'schedules.activeCount'),
    limits: { maxActive: int(limits.maxActive, 'limits.maxActive'), minIntervalMinutes: int(limits.minIntervalMinutes, 'limits.minIntervalMinutes'), maxRunsPerDay: int(limits.maxRunsPerDay, 'limits.maxRunsPerDay') },
    enabled: r.enabled !== false, serverTime: text(r.serverTime, 'schedules.serverTime')
  }
}
export function parseAiSchedulePreview(value: unknown): AiSchedulePreview {
  const r = row(value, 'preview')
  return { nextRunAt: textOrNull(r.nextRunAt), following: texts(r.following, 3), limitCode: textOrNull(r.limitCode), serverTime: text(r.serverTime, 'preview.serverTime') }
}
export function parseAiScheduleRuns(value: unknown): AiScheduleRuns {
  const r = row(value, 'runs')
  return { schedule: parseAiSchedule(r.schedule), items: list(r.items, 'runs.items', parseAiAssistantItem), hasMore: r.hasMore === true }
}

// ---------------------------------------------------------------------------------------------------------------------
// Lớp điều phối: schema model trả về, ngữ cảnh gửi model, luật của một lượt
// ---------------------------------------------------------------------------------------------------------------------

const STRING = { type: 'string' } as const
const INTEGER = { type: 'integer' } as const
const STRINGS = { type: 'array', items: STRING } as const
const INTEGERS = { type: 'array', items: INTEGER } as const
const BOOLEAN = { type: 'boolean' } as const

/**
 * Schema của lớp điều phối, viết cho Structured Outputs của Claude: mọi trường bắt buộc, không có `null`, không có kiểu hợp,
 * không ràng buộc độ dài. "Không có" là chuỗi rỗng, mảng rỗng hoặc số 0.
 */
export const AI_ASSISTANT_ORCHESTRATOR_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['action', 'confidence', 'conversation', 'reply', 'options', 'question', 'image', 'schedules', 'targetScheduleId', 'targetWorkMessageId', 'summary', 'reason'],
  properties: {
    action: { type: 'string', enum: [...AI_ASSISTANT_ACTIONS] },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    conversation: { type: 'string', enum: ['continue', 'new', 'close'] },
    reply: STRING,
    options: STRINGS,
    question: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'text', 'doneWhen', 'assumptions', 'relatedMessageIds', 'skill'],
      // `skill`: mã chủ đề tư vấn (AI_ASSISTANT_CONSULTING_SKILLS) hoặc chuỗi rỗng. Để chuỗi, không enum: mã do code kiểm.
      properties: { title: STRING, text: STRING, doneWhen: STRINGS, assumptions: STRINGS, relatedMessageIds: INTEGERS, skill: STRING }
    },
    // Ảnh khách muốn tạo kèm câu trả lời. Không có thì `wanted` là false và các chuỗi để rỗng.
    image: {
      type: 'object',
      additionalProperties: false,
      required: ['wanted', 'count', 'subject', 'style', 'textOnImage', 'aspect', 'note'],
      properties: {
        wanted: BOOLEAN, count: INTEGER, subject: STRING, style: STRING, textOnImage: STRING,
        aspect: { type: 'string', enum: [...AI_ASSISTANT_IMAGE_ASPECTS] }, note: STRING
      }
    },
    schedules: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'prompt', 'kind', 'time', 'weekdays', 'monthDay', 'everyMinutes', 'onceAt', 'endAt'],
        properties: {
          name: STRING, prompt: STRING, kind: { type: 'string', enum: [...AI_SCHEDULE_KINDS] }, time: STRING, weekdays: INTEGERS,
          monthDay: INTEGER, everyMinutes: INTEGER, onceAt: STRING, endAt: STRING
        }
      }
    },
    targetScheduleId: INTEGER,
    targetWorkMessageId: INTEGER,
    summary: STRING,
    reason: STRING
  }
} as const

/**
 * Hợp đồng của lớp điều phối TRƯỚC chủ đề tư vấn (dòng cấu hình V584 đang chạy: có `image`, `question` chưa có `skill`). Như lần
 * thêm ảnh: API kiểm schema trong DB khớp đúng bộ trường của hợp đồng, nên bản API có `skill` phải nhận cả dòng cấu hình cũ. Đầu ra
 * không có `question.skill` được đọc như "không phải câu tư vấn". Thứ tự đưa lên bắt buộc: deploy API (nhận cả ba) rồi mới áp tệp dữ
 * liệu mới; bản API cũ KHÔNG nhận schema có `skill`.
 */
export const AI_ASSISTANT_ORCHESTRATOR_SCHEMA_BEFORE_SKILL = (() => {
  const question = AI_ASSISTANT_ORCHESTRATOR_SCHEMA.properties.question
  const { skill: _skill, ...questionProperties } = question.properties
  return {
    ...AI_ASSISTANT_ORCHESTRATOR_SCHEMA,
    properties: {
      ...AI_ASSISTANT_ORCHESTRATOR_SCHEMA.properties,
      question: { ...question, required: question.required.filter(key => key !== 'skill'), properties: questionProperties }
    }
  }
})()

/**
 * Hợp đồng của lớp điều phối TRƯỚC phần ảnh (dòng cấu hình V570: không có `image`, cũng chưa có `question.skill`). API kiểm schema
 * trong DB phải khớp đúng bộ trường của hợp đồng, nên bản API có phần ảnh phải nhận cả dòng cấu hình cũ, nếu không deploy API trước
 * khi áp tệp dữ liệu mới là mọi lượt của Trợ lý aka hỏng. Đầu ra không có `image` được đọc như "không cần ảnh".
 */
export const AI_ASSISTANT_ORCHESTRATOR_SCHEMA_BEFORE_IMAGES = (() => {
  const { image: _image, ...properties } = AI_ASSISTANT_ORCHESTRATOR_SCHEMA_BEFORE_SKILL.properties
  return { ...AI_ASSISTANT_ORCHESTRATOR_SCHEMA_BEFORE_SKILL, required: AI_ASSISTANT_ORCHESTRATOR_SCHEMA_BEFORE_SKILL.required.filter(key => key !== 'image'), properties }
})()

export interface AiAssistantOrchestratorOutput {
  action: AiAssistantAction
  confidence: 'high' | 'medium' | 'low'
  conversation: 'continue' | 'new' | 'close'
  reply: string
  options: string[]
  /** `skill`: mã chủ đề tư vấn hợp lệ, chuỗi rỗng khi không phải câu tư vấn (kể cả mã lạ, hoặc dòng cấu hình cũ chưa có trường này). */
  question: { title: string; text: string; doneWhen: string[]; assumptions: string[]; relatedMessageIds: number[]; skill?: string }
  image: AiAssistantImageRequest & { wanted: boolean }
  schedules: Array<{ name: string; prompt: string; kind: AiScheduleKind; time: string; weekdays: number[]; monthDay: number; everyMinutes: number; onceAt: string; endAt: string }>
  targetScheduleId: number
  targetWorkMessageId: number
  summary: string
  reason: string
}

/** Schema của bước kiểm tra câu trả lời (cửa 2), cùng quy ước với schema trên. */
export const AI_ASSISTANT_REVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'missing', 'feedback', 'askUser', 'summaryLine'],
  properties: {
    verdict: { type: 'string', enum: ['ok', 'incomplete', 'ask_user', 'nothing_new'] },
    missing: STRINGS,
    feedback: STRING,
    askUser: STRING,
    summaryLine: STRING
  }
} as const
export interface AiAssistantReviewOutput {
  verdict: 'ok' | 'incomplete' | 'ask_user' | 'nothing_new'
  missing: string[]
  feedback: string
  askUser: string
  summaryLine: string
}

function parseJsonObject(content: string): Row | null {
  try {
    const value: unknown = JSON.parse(content)
    return isRow(value) ? value : null
  } catch { return null }
}
const clip = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : ''

/**
 * Đầu ra đúng schema nhưng rỗng ruột: model (Structured Outputs, effort low) đôi khi trả nguyên bộ khung với chuỗi rỗng (đo bằng yêu
 * cầu thật của khách 18/11/2026: 2/70 lượt). API gọi lại đúng một lần thay vì ghi câu dự phòng chung chung.
 */
export function isAiAssistantOutputDegenerate(output: AiAssistantOrchestratorOutput): boolean {
  if (!output.reply.trim() && !output.summary.trim()) return true
  if ((output.action === 'reply' || output.action === 'ask_customer' || output.action === 'confirm_understanding') && !output.reply.trim()) return true
  if ((output.action === 'dispatch_question' || output.action === 'amend_question') && output.question.text.trim().length < 8) return true
  return output.action === 'schedule_create' && output.schedules.length === 0
}

/** Đọc JSON model trả. Sai hình dạng thì trả null (lượt đó coi là hỏng, không tạo gì). */
export function parseAiAssistantOrchestratorOutput(content: string): AiAssistantOrchestratorOutput | null {
  const r = parseJsonObject(content)
  if (!r || typeof r.action !== 'string' || !(AI_ASSISTANT_ACTIONS as readonly string[]).includes(r.action)) return null
  const question = isRow(r.question) ? r.question : {}
  const schedules = Array.isArray(r.schedules) ? r.schedules.filter(isRow).slice(0, 5).map(item => ({
    name: clip(item.name, 120), prompt: clip(item.prompt, AI_ASSISTANT_MAX_TEXT),
    kind: (AI_SCHEDULE_KINDS as readonly string[]).includes(String(item.kind)) ? item.kind as AiScheduleKind : 'daily' as AiScheduleKind,
    time: clip(item.time, 5), weekdays: ints(item.weekdays, 7).filter(day => day <= 7),
    monthDay: typeof item.monthDay === 'number' && Number.isInteger(item.monthDay) ? item.monthDay : 0,
    everyMinutes: typeof item.everyMinutes === 'number' && Number.isInteger(item.everyMinutes) ? item.everyMinutes : 0,
    onceAt: clip(item.onceAt, 40), endAt: clip(item.endAt, 40)
  })) : []
  const id = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0
  // Dòng cấu hình cũ (prompt và schema chưa có `image`) không trả trường này: coi như khách không xin ảnh.
  const image = isRow(r.image) ? r.image : {}
  const imageSubject = clip(image.subject, 800)
  return {
    action: r.action as AiAssistantAction,
    confidence: r.confidence === 'high' ? 'high' : r.confidence === 'medium' ? 'medium' : 'low',
    conversation: r.conversation === 'new' ? 'new' : r.conversation === 'close' ? 'close' : 'continue',
    reply: clip(r.reply, 4000), options: texts(r.options, 4).map(option => option.trim().slice(0, 80)),
    question: {
      title: clip(question.title, 120), text: clip(question.text, AI_ASSISTANT_MAX_TEXT), doneWhen: texts(question.doneWhen, 6).map(item => item.trim().slice(0, 300)),
      assumptions: texts(question.assumptions, 6).map(item => item.trim().slice(0, 300)), relatedMessageIds: ints(question.relatedMessageIds, 3),
      // Dòng cấu hình cũ (chưa có `skill`) không trả trường này; mã lạ cũng coi như không phải câu tư vấn.
      skill: aiAssistantConsultingSkill(question.skill) ?? ''
    },
    image: {
      // Ảnh không có mô tả thì không tạo được: coi như không xin.
      wanted: image.wanted === true && imageSubject.length >= 4, count: clampImageCount(image.count, AI_ASSISTANT_MAX_IMAGES_PER_WORK),
      subject: imageSubject, style: clip(image.style, 400), textOnImage: clip(image.textOnImage, 300), aspect: imageAspect(image.aspect), note: clip(image.note, 400)
    },
    schedules, targetScheduleId: id(r.targetScheduleId), targetWorkMessageId: id(r.targetWorkMessageId),
    summary: clip(r.summary, 600), reason: clip(r.reason, 300)
  }
}

export function parseAiAssistantReviewOutput(content: string): AiAssistantReviewOutput | null {
  const r = parseJsonObject(content)
  if (!r || (r.verdict !== 'ok' && r.verdict !== 'incomplete' && r.verdict !== 'ask_user' && r.verdict !== 'nothing_new')) return null
  return {
    verdict: r.verdict, missing: texts(r.missing, 6).map(item => item.trim().slice(0, 300)), feedback: clip(r.feedback, 2000),
    askUser: clip(r.askUser, 600), summaryLine: clip(r.summaryLine, 300)
  }
}

/** Ngữ cảnh của một lượt mà DB trả cho API (`context`). Chỉ các trường luật cần; phần còn lại chuyển nguyên cho model. */
export interface AiAssistantTurnContext {
  now: string
  today: string
  time: string
  weekday: number
  staffName: string
  conversation: { id: number; state: string; summary: string; clarifyStreak: number; turnCount: number; turns: unknown[] } | null
  previous: { summary: string; turns: unknown[] } | null
  works: Array<{ id: number; title: string; status: string; scheduleId: number | null }>
  worksRaw: unknown[]
  schedules: AiSchedule[]
  limits: AiAssistantLimits
}

export function parseAiAssistantTurnContext(value: unknown): AiAssistantTurnContext {
  const r = row(value, 'context')
  const conversation = isRow(r.conversation) ? r.conversation : null
  const previous = isRow(r.previous) ? r.previous : null
  const staff = isRow(r.staff) ? r.staff : {}
  const worksRaw = Array.isArray(r.works) ? r.works : []
  return {
    now: text(r.now, 'context.now'), today: text(r.today, 'context.today'), time: text(r.time, 'context.time'), weekday: int(r.weekday, 'context.weekday'),
    staffName: typeof staff.name === 'string' ? staff.name : '',
    conversation: conversation ? {
      id: int(conversation.id, 'conversation.id'), state: typeof conversation.state === 'string' ? conversation.state : 'trao_doi',
      summary: typeof conversation.summary === 'string' ? conversation.summary : '', clarifyStreak: int(conversation.clarifyStreak ?? 0, 'conversation.clarifyStreak'),
      turnCount: int(conversation.turnCount ?? 0, 'conversation.turnCount'), turns: Array.isArray(conversation.turns) ? conversation.turns : []
    } : null,
    previous: previous ? { summary: typeof previous.summary === 'string' ? previous.summary : '', turns: Array.isArray(previous.turns) ? previous.turns : [] } : null,
    works: worksRaw.filter(isRow).map(item => ({
      id: int(item.id, 'work.id'), title: typeof item.title === 'string' ? item.title : '', status: typeof item.status === 'string' ? item.status : '',
      scheduleId: intOrNull(item.scheduleId, 'work.scheduleId')
    })),
    worksRaw,
    schedules: Array.isArray(r.schedules) ? r.schedules.map(parseAiSchedule) : [],
    limits: parseAiAssistantLimits(r.limits)
  }
}

/** Danh mục TÊN của chính khách để lớp điều phối hiểu "chiến dịch hôm qua" mà không phải hỏi. Không có SĐT, danh sách khách hay nội dung tin. */
export interface AiAssistantCatalog {
  accounts: Array<{ name: string; platform: string; status: string }>
  campaigns: Array<{ id: number; name: string; status: string; account: string }>
  dataGroups: Array<{ name: string; count: number }>
}
export const EMPTY_AI_ASSISTANT_CATALOG: AiAssistantCatalog = { accounts: [], campaigns: [], dataGroups: [] }

const WEEKDAY_NAMES = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật']

/**
 * Một ảnh hoặc tệp của tin đang gửi, như lớp điều phối nhận: CHỈ tên và loại. Lớp điều phối không nhìn thấy ảnh, không đọc tệp
 * (người dùng chốt 19/11/2026: ảnh và tệp do bộ trả lời Claude Code đọc). Không có link hay vị trí trong kho.
 */
export interface AiAssistantTurnAttachment {
  id: number
  name: string
  kind: AiAssistantAttachmentKind
}
/** Chốt ở mã: dù bên gọi hay DB có đưa gì thêm (tóm tắt, chữ, chi tiết), lớp điều phối chỉ nhận tên và loại. */
function turnAttachmentRow(item: Row): Row | null {
  const id = typeof item.id === 'number' && Number.isSafeInteger(item.id) && item.id > 0 ? item.id : 0
  if (!id) return null
  return {
    id, name: typeof item.name === 'string' && item.name ? item.name.slice(0, 255) : 'Tệp đính kèm',
    kind: (AI_ASSISTANT_ATTACHMENT_KINDS as readonly string[]).includes(String(item.kind)) ? item.kind : 'document'
  }
}
/** Các lượt cũ gửi lớp điều phối: tệp của mỗi lượt chỉ còn tên và loại. Lượt không có tệp giữ nguyên. */
function trimTurnAttachments(turns: readonly unknown[]): unknown[] {
  return turns.map(turn => {
    if (!isRow(turn) || !Array.isArray(turn.attachments)) return turn
    return { ...turn, attachments: turn.attachments.filter(isRow).map(turnAttachmentRow).filter(Boolean) }
  })
}
/** Mã các tệp đã gửi trong hội thoại điều phối đang mở (theo các lượt DB trả), mới nhất trước. */
export function aiAssistantConversationAttachmentIds(context: AiAssistantTurnContext): number[] {
  const ids: number[] = []
  const turns = context.conversation?.turns ?? []
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]
    if (!isRow(turn) || !Array.isArray(turn.attachments)) continue
    for (const item of turn.attachments) {
      const id = isRow(item) && typeof item.id === 'number' && Number.isSafeInteger(item.id) && item.id > 0 ? item.id : 0
      if (id && !ids.includes(id)) ids.push(id)
    }
  }
  return ids
}
/** Tin chỉ có tệp, khách không gõ chữ: câu được lưu thay cho tin ("[Gửi 2 ảnh, 1 tệp]"). */
export function aiAssistantAttachmentOnlyText(attachments: ReadonlyArray<{ kind: AiAssistantAttachmentKind }>): string {
  const images = attachments.filter(item => item.kind === 'image').length
  const files = attachments.length - images
  return `[Gửi ${[images ? `${images} ảnh` : '', files ? `${files} tệp` : ''].filter(Boolean).join(', ')}]`
}

/** Thân tin gửi model của lớp điều phối (một object JSON; prompt hệ thống giải thích từng trường). */
export function buildAiAssistantOrchestratorContext(context: AiAssistantTurnContext, message: string, catalog: AiAssistantCatalog,
  attachments: readonly AiAssistantTurnAttachment[] = []): Row {
  const current = attachments.map(item => turnAttachmentRow(item as unknown as Row)).filter(Boolean)
  return {
    now: `${context.today} ${context.time}`,
    weekday: WEEKDAY_NAMES[context.weekday - 1] ?? '',
    timezone: 'Asia/Ho_Chi_Minh',
    customerName: context.staffName,
    message,
    // Chỉ gửi khi tin có tệp, để thân tin của lượt không có tệp không đổi.
    ...(current.length ? { attachments: current } : {}),
    conversation: context.conversation
      ? { summary: context.conversation.summary, state: context.conversation.state, clarifyStreak: context.conversation.clarifyStreak,
          turns: trimTurnAttachments(context.conversation.turns) }
      : null,
    previousConversation: context.previous ? { ...context.previous, turns: trimTurnAttachments(context.previous.turns) } : null,
    works: context.worksRaw,
    schedules: context.schedules.map(schedule => ({
      id: schedule.id, name: schedule.name, prompt: schedule.prompt.slice(0, 400), repeat: aiScheduleRepeatLabel(schedule, context.now),
      isPaused: schedule.isPaused, nextRunAt: schedule.nextRunAt ? aiAssistantTimeLabel(schedule.nextRunAt, context.now) : ''
    })),
    catalog,
    limits: {
      activeSchedules: context.limits.activeSchedules, maxSchedules: context.limits.maxSchedules, minIntervalMinutes: context.limits.minIntervalMinutes,
      pendingWorks: context.limits.pendingWorks, maxPending: context.limits.maxPending, scheduleEnabled: context.limits.scheduleEnabled,
      // Chỉ gửi khi tính năng ảnh đang bật, để thân tin của các máy chủ chưa có phần ảnh không đổi.
      ...(context.limits.imageEnabled ? {
        imageEnabled: true, imagesLeftToday: Math.max(0, context.limits.maxImages - context.limits.imagesToday), maxImagesPerWork: Math.max(1, context.limits.maxImagesPerWork)
      } : {})
    }
  }
}

export type AiAssistantEffect =
  | { type: 'dispatch'; title: string; text: string; doneWhen: string[]; assumptions: string[]; relatedMessageIds: number[]; image?: AiAssistantImageRequest; attachments?: number[]; skill?: AiAssistantConsultingSkill }
  | { type: 'amend'; messageId: number; title: string; text: string; doneWhen: string[]; assumptions: string[]; relatedMessageIds: number[]; image?: AiAssistantImageRequest; attachments?: number[]; skill?: AiAssistantConsultingSkill }
  | { type: 'cancel_work'; messageId: number }
  | { type: 'schedule_create'; schedules: AiScheduleInput[] }
  | { type: 'schedule_update'; scheduleId: number; patch: Partial<AiScheduleInput> }
  | { type: 'schedule_pause' | 'schedule_resume' | 'schedule_delete'; scheduleId: number }

/** Quyết định cuối của một lượt sau khi mã áp luật lên đề xuất của model. Đây là thứ được ghi vào DB. */
export interface AiAssistantDecision {
  action: AiAssistantAction
  reply: string
  options: string[]
  conversation: 'continue' | 'new' | 'close'
  state: 'trao_doi' | 'cho_khach' | 'dang_lam'
  summary: string
  effect: AiAssistantEffect | null
  /** Mã đã hạ đề xuất của model xuống hỏi lại / xin xác nhận, kèm lý do (để đo). */
  downgraded: string | null
}

/** Phần của lượt mà luật cần biết ngoài đề xuất của model: tệp khách gửi kèm tin này. */
export interface AiAssistantTurnInput {
  /** Mã các tệp gửi kèm tin này. */
  attachmentIds?: readonly number[]
  /** Tin chỉ có tệp, khách không gõ chữ. */
  attachmentOnly?: boolean
}
export const AI_ASSISTANT_CONFIRM_OPTIONS = ['Đúng, làm đi', 'Chưa đúng'] as const
/** Nút của lượt xin xác nhận có ảnh. Khách phải bấm (hoặc nói) đồng ý thì việc mới được giao kèm ảnh. */
export const AI_ASSISTANT_IMAGE_CONFIRM_OPTIONS = ['Đúng, tạo ảnh', 'Không cần ảnh', 'Chưa đúng'] as const
/** Số câu hỏi lại liên tiếp tối đa trước khi phải nói ra cách hiểu và xin xác nhận. */
export const AI_ASSISTANT_MAX_CLARIFY = 2

const EFFECT_ACTIONS: readonly AiAssistantAction[] = ['dispatch_question', 'amend_question', 'cancel_work', 'schedule_create', 'schedule_update', 'schedule_pause', 'schedule_resume', 'schedule_delete']

function scheduleInput(item: AiAssistantOrchestratorOutput['schedules'][number]): AiScheduleInput {
  return {
    ...(item.name ? { name: item.name } : {}), prompt: item.prompt, kind: item.kind,
    ...(item.kind === 'daily' || item.kind === 'weekly' || item.kind === 'monthly' ? { time: item.time } : {}),
    ...(item.kind === 'weekly' ? { weekdays: item.weekdays } : {}),
    ...(item.kind === 'monthly' ? { monthDay: item.monthDay } : {}),
    ...(item.kind === 'interval' ? { everyMinutes: item.everyMinutes } : {}),
    ...(item.kind === 'once' ? { onceAt: item.onceAt.replace('T', ' ').slice(0, 16) } : {}),
    ...(/^\d{4}-\d{2}-\d{2}$/.test(item.endAt) ? { endAt: item.endAt } : {})
  }
}

function understanding(output: AiAssistantOrchestratorOutput, context: AiAssistantTurnContext): string {
  if (output.action.startsWith('schedule_') && output.action !== 'schedule_create') {
    const target = context.schedules.find(schedule => schedule.id === output.targetScheduleId)
    const verb = output.action === 'schedule_pause' ? 'tạm dừng' : output.action === 'schedule_resume' ? 'bật lại' : output.action === 'schedule_delete' ? 'xóa' : 'sửa'
    return target ? `Bạn muốn ${verb} lịch “${target.name}”` : ''
  }
  if (output.action === 'schedule_create') {
    const first = output.schedules[0]
    if (!first) return ''
    const label = aiScheduleRepeatLabel({ kind: first.kind, time: first.time, weekdays: first.weekdays, monthDay: first.monthDay, everyMinutes: first.everyMinutes, onceAt: null })
    return `Tôi hiểu là bạn muốn đặt lịch ${label.charAt(0).toLowerCase()}${label.slice(1)}: ${first.name || first.prompt}`
  }
  if (output.action === 'cancel_work') {
    const target = context.works.find(work => work.id === output.targetWorkMessageId)
    return target ? `Bạn muốn dừng việc “${target.title}”` : ''
  }
  const subject = output.question.title || output.question.text
  return subject ? `Tôi hiểu là bạn cần: ${subject}` : ''
}

/**
 * Ảnh của lượt này: `request` là ảnh sẽ tạo (đã kẹp theo hạn mức), `note` là câu nói với khách khi chưa tạo được ảnh.
 * Khách không xin ảnh thì cả hai đều trống.
 */
function imagePlan(output: AiAssistantOrchestratorOutput, context: AiAssistantTurnContext): { request: AiAssistantImageRequest | null; note: string } {
  if (!output.image.wanted) return { request: null, note: '' }
  const limits = context.limits
  if (!limits.imageEnabled) return { request: null, note: 'Hiện tôi chưa tạo được ảnh nên tôi làm phần nội dung trước.' }
  const left = limits.maxImages - limits.imagesToday
  if (left <= 0) return { request: null, note: `Hôm nay bạn đã dùng hết ${limits.maxImages} lượt tạo ảnh nên tôi làm phần nội dung trước.` }
  const { wanted: _wanted, ...image } = output.image
  return { request: { ...image, count: Math.min(image.count, Math.max(1, limits.maxImagesPerWork), left) }, note: '' }
}

/** Lượt ngay trước có phải lượt đã hỏi khách về việc tạo ảnh không (bản nháp của lượt xin xác nhận có `image.wanted`). */
function imageWasAsked(context: AiAssistantTurnContext): boolean {
  const turns = context.conversation?.turns ?? []
  const last = turns[turns.length - 1]
  if (!isRow(last) || last.action !== 'confirm_understanding' || !isRow(last.draft)) return false
  return isRow(last.draft.image) && last.draft.image.wanted === true
}

function imageQuestion(line: string, image: AiAssistantImageRequest): string {
  const subject = image.subject.length > 120 ? `${image.subject.slice(0, 117).trimEnd()}…` : image.subject
  const ask = `tạo kèm ${image.count} ${aiAssistantImageAspectLabel(image.aspect)} (${subject}) cùng với nội dung trả lời, đúng không?`
  return line ? `${line}. Bạn muốn tôi ${ask}` : `Bạn muốn tôi ${ask}`
}
const withNote = (reply: string, note: string) => note ? `${reply.trimEnd()} ${note}` : reply

/**
 * Luật của một lượt. Model đề xuất; mã chỉ cho làm khi mức chắc chắn là `high` và đề xuất đủ dữ kiện.
 * Mọi trường hợp còn lại thành câu hỏi lại hoặc câu xin xác nhận cách hiểu: không tạo việc, không ghi lịch.
 */
export function decideAssistantTurn(output: AiAssistantOrchestratorOutput, context: AiAssistantTurnContext, turn: AiAssistantTurnInput = {}): AiAssistantDecision {
  const streak = context.conversation?.clarifyStreak ?? 0
  // Tệp việc mang theo: tệp của tin này, và (khi vẫn là hội thoại đang mở) tệp của các lượt trước. Do mã quyết, không do model chọn.
  const currentAttachmentIds = (turn.attachmentIds ?? []).filter(id => Number.isSafeInteger(id) && id > 0)
  const workAttachmentIds = [...new Set([...currentAttachmentIds, ...(output.conversation === 'new' ? [] : aiAssistantConversationAttachmentIds(context))])]
    .slice(0, AI_ASSISTANT_MAX_WORK_ATTACHMENTS).sort((a, b) => a - b)
  // Model đôi khi trả tóm tắt rỗng: giữ tóm tắt của lượt trước thay vì xóa trắng trí nhớ của hội thoại.
  const base = { conversation: output.conversation, summary: output.summary.trim() ? output.summary : (context.conversation?.summary ?? '') }
  const ask = (reply: string, options: string[], downgraded: string | null): AiAssistantDecision =>
    ({ ...base, conversation: output.conversation === 'close' ? 'continue' : output.conversation, action: 'ask_customer', reply, options, state: 'cho_khach', effect: null, downgraded })
  // Ảnh chỉ đi kèm việc giao cho người làm việc; lịch hẹn và các hành động khác không mang ảnh.
  const forWork = output.action === 'dispatch_question' || output.action === 'amend_question' || output.action === 'confirm_understanding'
  const image = forWork ? imagePlan(output, context) : { request: null, note: '' }
  const confirm = (downgraded: string | null): AiAssistantDecision | null => {
    const line = understanding(output, context)
    // Có ảnh thì lượt xin xác nhận hỏi luôn về ảnh, để một lần bấm là đủ.
    if (image.request) {
      return { ...base, conversation: output.conversation === 'close' ? 'continue' : output.conversation, action: 'confirm_understanding',
        reply: imageQuestion(line, image.request), options: [...AI_ASSISTANT_IMAGE_CONFIRM_OPTIONS], state: 'cho_khach', effect: null, downgraded }
    }
    return line ? { ...base, conversation: output.conversation === 'close' ? 'continue' : output.conversation, action: 'confirm_understanding',
      reply: `${line}. Đúng không?`, options: [...AI_ASSISTANT_CONFIRM_OPTIONS], state: 'cho_khach', effect: null, downgraded } : null
  }
  const generic = 'Tôi chưa chắc đã hiểu đúng ý bạn. Bạn nói rõ hơn giúp tôi bạn muốn nhận về điều gì nhé?'
  // Lời hỏi trống mà có lựa chọn: câu dự phòng phải khớp với các nút đang hiện.
  const pick = 'Bạn chọn giúp tôi một mục dưới đây, hoặc nhắn rõ hơn nhé.'

  if (output.action === 'reply') {
    return { ...base, action: 'reply', reply: output.reply || 'Tôi đã ghi nhận.', options: [], state: 'trao_doi', effect: null, downgraded: null }
  }
  if (output.action === 'ask_customer') {
    // Đã hỏi lại đủ số lần: nói ra cách hiểu và xin xác nhận thay vì hỏi tiếp.
    if (streak >= AI_ASSISTANT_MAX_CLARIFY) {
      const confirmed = confirm('clarify_limit')
      if (confirmed) return confirmed
    }
    return ask(output.reply || (output.options.length ? pick : generic), output.options, null)
  }
  if (output.action === 'confirm_understanding') {
    if (image.request) {
      // Lời model tự viết chỉ được dùng khi nó có nhắc tới ảnh; còn lại mã dựng câu hỏi để khách chắc chắn được hỏi về ảnh.
      const own = /ảnh|hình/i.test(output.reply) ? output.reply : ''
      return { ...base, conversation: output.conversation === 'close' ? 'continue' : output.conversation, action: 'confirm_understanding',
        reply: own || imageQuestion(understanding(output, context), image.request), options: [...AI_ASSISTANT_IMAGE_CONFIRM_OPTIONS],
        state: 'cho_khach', effect: null, downgraded: null }
    }
    return { ...base, conversation: output.conversation === 'close' ? 'continue' : output.conversation, action: 'confirm_understanding',
      reply: withNote(output.reply || `${understanding(output, context) || 'Tôi hiểu yêu cầu của bạn như trên'}. Đúng không?`, image.note),
      options: [...AI_ASSISTANT_CONFIRM_OPTIONS], state: 'cho_khach', effect: null, downgraded: null }
  }
  if (!EFFECT_ACTIONS.includes(output.action)) return ask(generic, [], 'unknown_action')

  // Tin chỉ có tệp, khách không gõ chữ nào: không hành động có ghi nào được làm ngay, kể cả khi model báo `high`. Chữ trong ảnh
  // hay trong tệp là dữ liệu, không phải lời dặn của khách; khách phải bấm (hoặc nói) đồng ý.
  if (turn.attachmentOnly) {
    return confirm('attachment_only') ?? ask('Tôi đã nhận ảnh và tệp bạn gửi. Bạn muốn tôi làm gì với chúng?', [], 'attachment_only')
  }
  // Từ đây là hành động có ghi: phải chắc chắn và đủ dữ kiện.
  if (output.confidence !== 'high') return confirm('low_confidence') ?? ask(generic, [], 'low_confidence')

  if (output.action === 'dispatch_question' || output.action === 'amend_question') {
    if (output.question.text.length < 8) return ask(generic, [], 'empty_question')
    // Không có đường nào giao việc kèm ảnh mà khách chưa được hỏi: lượt ngay trước phải là lượt đã xin xác nhận về ảnh.
    if (image.request && !imageWasAsked(context)) {
      const confirmed = confirm('image_confirm')
      if (confirmed) return confirmed
    }
    const brief = {
      title: output.question.title, text: output.question.text, doneWhen: output.question.doneWhen, assumptions: output.question.assumptions,
      relatedMessageIds: output.question.relatedMessageIds, ...(image.request ? { image: image.request } : {}),
      // Chủ đề tư vấn chỉ đi kèm khi là mã hợp lệ (bộ đọc đã bỏ mã lạ); DB (bản vá migration_aka_assistant_consulting.sql) ghi vào brief.skill.
      ...(aiAssistantConsultingSkill(output.question.skill) ? { skill: aiAssistantConsultingSkill(output.question.skill)! } : {}),
      ...(workAttachmentIds.length ? { attachments: workAttachmentIds } : {})
    }
    if (output.action === 'amend_question') {
      const target = context.works.find(work => work.id === output.targetWorkMessageId && work.scheduleId === null)
      // Không tìm thấy việc cần sửa thì coi là một việc mới với bản đã soạn.
      return { ...base, action: target ? 'amend_question' : 'dispatch_question', reply: withNote(output.reply || 'Tôi làm lại theo ý bạn ngay.', image.note), options: [], state: 'dang_lam',
        effect: target ? { type: 'amend', messageId: target.id, ...brief } : { type: 'dispatch', ...brief }, downgraded: null }
    }
    return { ...base, action: 'dispatch_question', reply: withNote(output.reply || 'Tôi bắt đầu làm ngay.', image.note), options: [], state: 'dang_lam', effect: { type: 'dispatch', ...brief }, downgraded: null }
  }

  if (output.action === 'cancel_work') {
    const target = context.works.find(work => work.id === output.targetWorkMessageId && isAiAssistantActive(work.status))
    if (!target) return { ...base, action: 'reply', reply: 'Hiện không có việc nào đang làm để dừng.', options: [], state: 'trao_doi', effect: null, downgraded: 'no_active_work' }
    return { ...base, action: 'cancel_work', reply: output.reply || 'Tôi đã dừng việc đó.', options: [], state: 'trao_doi', effect: { type: 'cancel_work', messageId: target.id }, downgraded: null }
  }

  if (!context.limits.scheduleEnabled) {
    return { ...base, action: 'reply', reply: 'Hẹn lịch aka đang tạm tắt nên tôi chưa đặt hay sửa lịch được.', options: [], state: 'trao_doi', effect: null, downgraded: 'schedule_disabled' }
  }

  if (output.action === 'schedule_create') {
    const inputs = output.schedules.slice(0, 3).map(scheduleInput)
    if (!inputs.length) return ask('Bạn muốn tôi làm việc gì, và vào lúc nào?', [], 'empty_schedule')
    for (const input of inputs) {
      const problem = validateAiScheduleInput(input, { minIntervalMinutes: context.limits.minIntervalMinutes, nowIso: context.now })
      if (problem) return ask(`${problem} Bạn cho tôi biết lại giờ và cách lặp nhé.`, [], 'invalid_schedule')
    }
    return { ...base, action: 'schedule_create', reply: output.reply || 'Tôi đã đặt lịch.', options: [], state: 'trao_doi', effect: { type: 'schedule_create', schedules: inputs }, downgraded: null }
  }

  const target = context.schedules.find(schedule => schedule.id === output.targetScheduleId)
  if (!target) {
    const names = context.schedules.slice(0, 4).map(schedule => schedule.name)
    return names.length
      ? ask('Bạn muốn thay đổi lịch nào?', names, 'schedule_not_found')
      : { ...base, action: 'reply', reply: 'Bạn chưa có lịch hẹn nào.', options: [], state: 'trao_doi', effect: null, downgraded: 'schedule_not_found' }
  }
  if (output.action === 'schedule_update') {
    const first = output.schedules[0]
    if (!first) return ask(`Bạn muốn sửa gì ở lịch “${target.name}”: giờ, cách lặp hay nội dung việc?`, [], 'empty_schedule')
    const input = scheduleInput({ ...first, prompt: first.prompt || target.prompt })
    const problem = validateAiScheduleInput(input, { minIntervalMinutes: context.limits.minIntervalMinutes, nowIso: context.now })
    if (problem) return ask(`${problem} Bạn cho tôi biết lại giờ và cách lặp nhé.`, [], 'invalid_schedule')
    return { ...base, action: 'schedule_update', reply: output.reply || 'Tôi đã sửa lịch.', options: [], state: 'trao_doi',
      effect: { type: 'schedule_update', scheduleId: target.id, patch: { ...input, ...(first.name ? {} : { name: target.name }) } }, downgraded: null }
  }
  const type = output.action as 'schedule_pause' | 'schedule_resume' | 'schedule_delete'
  const fallback = type === 'schedule_pause' ? 'Tôi đã tạm dừng lịch.' : type === 'schedule_resume' ? 'Tôi đã bật lại lịch.' : 'Tôi đã xóa lịch.'
  return { ...base, action: type, reply: output.reply || fallback, options: [], state: 'trao_doi', effect: { type, scheduleId: target.id }, downgraded: null }
}

/** Câu thay cho lời đáp của model khi DB không tạo được việc hay lịch vì hạn mức (lời đáp phải khớp với thứ đã ghi). */
export function aiAssistantBlockedReplies(limits: AiAssistantLimits): Record<string, string> {
  const schedule = { maxActive: limits.maxSchedules, minIntervalMinutes: limits.minIntervalMinutes }
  return {
    too_many_pending: `Tôi đang làm ${limits.pendingWorks} việc cho bạn, là mức tối đa cùng lúc. Chờ một việc xong rồi bạn gửi lại yêu cầu này nhé.`,
    question_daily_limit: 'Hôm nay tôi đã nhận đủ số việc tối đa trong ngày. Hẹn bạn ngày mai nhé.',
    not_found: 'Tôi không tìm thấy việc hay lịch đó. Có thể nó đã xong hoặc đã bị xóa.',
    ai_schedule_too_many: aiScheduleErrorMessage('ai_schedule_too_many', schedule),
    ai_schedule_too_many_runs: aiScheduleErrorMessage('ai_schedule_too_many_runs'),
    ai_schedule_interval_too_short: aiScheduleErrorMessage('ai_schedule_interval_too_short', schedule),
    ai_schedule_duplicate: aiScheduleErrorMessage('ai_schedule_duplicate'),
    ai_schedule_no_future_run: aiScheduleErrorMessage('ai_schedule_no_future_run'),
    ai_schedule_disabled: aiScheduleErrorMessage('ai_schedule_disabled'),
    ai_schedule_invalid: 'Tôi chưa đặt được lịch vì thông tin giờ chưa hợp lệ. Bạn cho tôi biết lại giờ và cách lặp nhé.',
    default: 'Tôi chưa làm được việc này. Bạn thử lại giúp nhé.'
  }
}

/** Quyết định của cửa 2 sau khi model kiểm câu trả lời theo điều kiện xong của bản giao việc. */
export function decideAssistantReview(output: AiAssistantReviewOutput | null, input: { reviseCount: number; isScheduleRun: boolean }):
  { accept: true; review: AiAssistantReview & { missing: string[]; notify: boolean } } | { accept: false; feedback: string; missing: string[] } {
  if (!output) return { accept: true, review: { verdict: 'skipped', summaryLine: '', askUser: '', missing: [], notify: true } }
  if (output.verdict === 'incomplete' && input.reviseCount < 1 && (output.feedback || output.missing.length)) {
    return { accept: false, feedback: output.feedback || `Còn thiếu: ${output.missing.join('; ')}`, missing: output.missing }
  }
  // "Không có gì mới" chỉ có nghĩa với lượt hẹn lịch; việc khách tự hỏi luôn được báo.
  const verdict = output.verdict === 'nothing_new' && !input.isScheduleRun ? 'ok' : output.verdict
  return { accept: true, review: { verdict, summaryLine: output.summaryLine, askUser: verdict === 'ask_user' ? output.askUser : '', missing: output.missing, notify: verdict !== 'nothing_new' } }
}

export function newAiAssistantRequestId(): string {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID()
  const bytes = new Uint8Array(16)
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes)
  else for (let index = 0; index < 16; index += 1) bytes[index] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
