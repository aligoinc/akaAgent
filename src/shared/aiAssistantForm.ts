/**
 * Trợ lý aka: phần dùng chung giữa Web và app iOS cho giao diện (docs/AKA_ASSISTANT_IOS_PLAN.md, mục 4.4).
 *
 * Tệp này chỉ import `aiAssistant.ts` cùng gói, không dùng DOM, React hay React Native. Nó giữ:
 *   - câu gợi ý ở trang trống và lịch mẫu ở thẻ Hẹn lịch aka (cùng chữ trên mọi app);
 *   - chuyển qua lại giữa lịch và trạng thái của form thêm / sửa lịch;
 *   - chữ giờ dài ("09:00 thứ Hai, 23/11") và mốc thời gian chèn giữa các tin ("Hôm nay 09:12").
 * Sửa ở đây thì Web và iOS cùng đổi.
 */
import {
  aiAssistantVnParts, type AiSchedule, type AiScheduleInput, type AiScheduleKind
} from './aiAssistant.js'

// ---------------------------------------------------------------------------------------------------------------------
// Câu gợi ý ở trang trống
// ---------------------------------------------------------------------------------------------------------------------

export interface AiAssistantStarter {
  /** `now`: việc làm ngay. `help`: hỏi cách dùng, giá, thông số của akaBiz (câu hỏi tư vấn). `schedule`: hẹn giờ để trợ lý tự làm. */
  kind: 'now' | 'help' | 'schedule'
  /** Chữ trên thẻ (bản rút gọn). */
  label: string
  /** Câu gửi đi khi bấm thẻ (bản đầy đủ). */
  text: string
  /** Gợi ý biểu tượng cho app vẽ: viết nội dung, xem số liệu, hỏi cách dùng, hẹn lịch. */
  icon: 'write' | 'chart' | 'help' | 'calendar'
}

/**
 * Hai việc làm ngay, hai câu hỏi tư vấn (docs/AKA_ASSISTANT_TU_VAN_PLAN.md mục 11: để khách biết trợ lý trả lời được câu hỏi về cách
 * dùng akaBiz) và hai lịch mẫu. Bấm thẻ là gửi ngay câu đầy đủ.
 */
export const AI_ASSISTANT_STARTERS: readonly AiAssistantStarter[] = [
  { kind: 'now', icon: 'write', label: 'Viết 3 mẫu tin chăm sóc khách cũ', text: 'Viết giúp tôi 3 mẫu tin nhắn Zalo chăm sóc khách hàng cũ' },
  { kind: 'now', icon: 'chart', label: 'Hôm qua tôi gửi được bao nhiêu tin?', text: 'Hôm qua các chiến dịch của tôi gửi được bao nhiêu tin, kết quả thế nào?' },
  { kind: 'help', icon: 'help', label: 'Mỗi ngày nên gửi bao nhiêu tin?', text: 'Một nick Zalo mỗi ngày nên gửi bao nhiêu tin cho người lạ để an toàn?' },
  { kind: 'help', icon: 'help', label: 'Cài phần mềm trên máy Mac thế nào?', text: 'Tôi muốn cài phần mềm akaAgent trên máy Mac thì làm thế nào?' },
  { kind: 'help', icon: 'help', label: 'Xem video hướng dẫn tạo chiến dịch Zalo', text: 'Cho tôi xem video hướng dẫn tạo chiến dịch nhắn tin Zalo theo số điện thoại' },
  { kind: 'schedule', icon: 'calendar', label: 'Mỗi sáng 8 giờ báo kết quả hôm qua', text: '8 giờ sáng mỗi ngày hãy báo cho tôi kết quả gửi tin của ngày hôm trước' },
  { kind: 'schedule', icon: 'calendar', label: 'Thứ Hai hằng tuần tổng kết tuần', text: '9 giờ sáng thứ Hai hằng tuần hãy tổng kết kết quả gửi tin của tuần trước' }
]

// ---------------------------------------------------------------------------------------------------------------------
// Form thêm / sửa lịch
// ---------------------------------------------------------------------------------------------------------------------

export interface AiScheduleFormState {
  name: string
  prompt: string
  kind: AiScheduleKind
  /** `HH:MM`, giờ Việt Nam (Hàng ngày, Theo thứ, Hàng tháng). */
  time: string
  /** 1 = thứ Hai … 7 = Chủ nhật. */
  weekdays: number[]
  monthDay: number
  everyHours: number
  /** `YYYY-MM-DD` và `HH:MM` của lịch Một lần. */
  onceDate: string
  onceTime: string
  /** `YYYY-MM-DD` hoặc chuỗi rỗng. */
  endAt: string
  /** Báo khi có kết quả (hộp thông báo, kèm đẩy tới điện thoại khi `notifyPush`). */
  notifyOn: boolean
  /** Giữ lựa chọn đẩy của lịch đang sửa; lịch mới luôn bật. Form không có ô riêng cho mục này. */
  notifyPush: boolean
  notifyEmail: boolean
}

export const AI_SCHEDULE_KIND_LABELS: ReadonlyArray<{ kind: AiScheduleKind; label: string }> = [
  { kind: 'daily', label: 'Hàng ngày' }, { kind: 'weekly', label: 'Theo thứ' }, { kind: 'monthly', label: 'Hàng tháng' },
  { kind: 'interval', label: 'Cách đều' }, { kind: 'once', label: 'Một lần' }
]
/** Nhãn ngắn của 7 ngày, theo thứ tự 1 = thứ Hai … 7 = Chủ nhật. */
export const AI_SCHEDULE_WEEKDAY_SHORT: readonly string[] = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

export interface AiScheduleTemplate {
  key: string
  title: string
  detail: string
  form: Partial<AiScheduleFormState>
}

/** Lịch mẫu ở trang trống của thẻ Hẹn lịch aka: bấm là mở form đã điền sẵn, khách xem lại rồi lưu. */
export const AI_SCHEDULE_TEMPLATES: readonly AiScheduleTemplate[] = [
  { key: 'yesterday', title: 'Kết quả hôm qua, mỗi sáng', detail: 'Hàng ngày lúc 08:00', form: { name: 'Kết quả hôm qua', prompt: 'Tóm tắt kết quả gửi tin của tôi trong ngày hôm qua: đã gửi bao nhiêu, bao nhiêu người xem và phản hồi, chiến dịch nào cần chú ý.', kind: 'daily', time: '08:00' } },
  { key: 'week', title: 'Tổng kết tuần', detail: 'Thứ Hai lúc 09:00', form: { name: 'Tổng kết tuần', prompt: 'Tổng kết kết quả gửi tin của tôi trong 7 ngày qua và gợi ý ba việc nên làm trong tuần này.', kind: 'weekly', time: '09:00', weekdays: [1] } },
  { key: 'news', title: 'Tin mới về một chủ đề', detail: 'Hàng ngày lúc 08:00', form: { name: 'Tin mới mỗi sáng', prompt: 'Tổng hợp tin tức mới nhất về [chủ đề của bạn], kèm nguồn. Chỉ báo điều mới so với hôm qua.', kind: 'daily', time: '08:00' } }
]

/** Form trống: Hàng ngày 08:00, lịch Một lần mặc định 08:00 ngày mai, báo vào hộp thông báo và điện thoại. */
export function aiScheduleEmptyForm(nowMs: number): AiScheduleFormState {
  const tomorrow = aiAssistantVnParts(nowMs + 86_400_000)
  return {
    name: '', prompt: '', kind: 'daily', time: '08:00', weekdays: [1], monthDay: 1, everyHours: 4, onceDate: tomorrow.date, onceTime: '08:00', endAt: '',
    notifyOn: true, notifyPush: true, notifyEmail: false
  }
}

/** Form của một lịch đã có (màn Sửa). */
export function aiScheduleFormOf(schedule: AiSchedule, nowMs: number): AiScheduleFormState {
  const base = aiScheduleEmptyForm(nowMs)
  const once = schedule.onceAt ? aiAssistantVnParts(schedule.onceAt) : null
  return {
    name: schedule.name, prompt: schedule.prompt, kind: schedule.kind, time: schedule.time ?? base.time,
    weekdays: schedule.weekdays.length ? schedule.weekdays : base.weekdays, monthDay: schedule.monthDay ?? 1,
    everyHours: schedule.everyMinutes ? Math.max(1, Math.round(schedule.everyMinutes / 60)) : base.everyHours,
    onceDate: once?.date ?? base.onceDate, onceTime: once?.time ?? base.onceTime, endAt: schedule.endAt ? aiAssistantVnParts(schedule.endAt).date : '',
    notifyOn: schedule.notify.bell, notifyPush: schedule.notify.bell ? schedule.notify.push : true, notifyEmail: schedule.notify.bell && schedule.notify.email
  }
}

/** Dữ liệu gửi máy chủ từ form: trường không dùng cho cách lặp đang chọn thì bỏ. */
export function aiScheduleInputOf(form: AiScheduleFormState): AiScheduleInput {
  const timed = form.kind === 'daily' || form.kind === 'weekly' || form.kind === 'monthly'
  return {
    ...(form.name.trim() ? { name: form.name.trim() } : {}), prompt: form.prompt.trim(), kind: form.kind,
    ...(timed ? { time: form.time } : {}),
    ...(form.kind === 'weekly' ? { weekdays: [...form.weekdays].sort((a, b) => a - b) } : {}),
    ...(form.kind === 'monthly' ? { monthDay: form.monthDay } : {}),
    ...(form.kind === 'interval' ? { everyMinutes: form.everyHours * 60 } : {}),
    ...(form.kind === 'once' ? { onceAt: `${form.onceDate} ${form.onceTime}` } : {}),
    endAt: form.kind === 'once' ? '' : form.endAt,
    notify: { bell: form.notifyOn, push: form.notifyOn && form.notifyPush, email: form.notifyOn && form.notifyEmail }
  }
}

/** Khóa của phần quyết định giờ chạy: đổi thì mới hỏi lại máy chủ lượt kế tiếp (tên, nội dung, cách báo không tính). */
export function aiSchedulePreviewKey(input: AiScheduleInput): string {
  return JSON.stringify({ ...input, name: undefined, notify: undefined, prompt: input.prompt ? 'x' : '' })
}

// ---------------------------------------------------------------------------------------------------------------------
// Chữ giờ
// ---------------------------------------------------------------------------------------------------------------------

const WEEKDAY_LONG = ['thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy', 'Chủ nhật']
const pad = (value: number) => String(value).padStart(2, '0')
const dayIndex = (parts: { year: number; month: number; day: number }) => Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / 86_400_000)
const validTime = (iso: string | number | Date | null | undefined): iso is string | number | Date =>
  iso !== null && iso !== undefined && iso !== '' && !Number.isNaN(new Date(iso).getTime())

/** Dạng dài cho danh sách lịch và ô xem trước: "08:00 hôm nay", "08:00 ngày mai", "09:00 thứ Hai, 23/11". */
export function aiAssistantLongTimeLabel(iso: string | number | Date | null | undefined, nowIso: string | number | Date): string {
  if (!validTime(iso)) return ''
  const at = aiAssistantVnParts(iso), now = aiAssistantVnParts(nowIso)
  const delta = dayIndex(at) - dayIndex(now)
  if (delta === 0) return `${at.time} hôm nay`
  if (delta === 1) return `${at.time} ngày mai`
  if (delta === -1) return `${at.time} hôm qua`
  return `${at.time} ${WEEKDAY_LONG[at.weekday - 1]}, ${pad(at.day)}/${pad(at.month)}${at.year === now.year ? '' : `/${at.year}`}`
}

/** Mốc thời gian giữa các tin và đầu thẻ một lượt chạy: "Hôm nay 09:12", "Hôm qua 17:40", "T2 16/11 08:00". */
export function aiAssistantSeparatorLabel(iso: string | number | Date | null | undefined, nowIso: string | number | Date): string {
  if (!validTime(iso)) return ''
  const at = aiAssistantVnParts(iso), now = aiAssistantVnParts(nowIso)
  const delta = dayIndex(at) - dayIndex(now)
  if (delta === 0) return `Hôm nay ${at.time}`
  if (delta === -1) return `Hôm qua ${at.time}`
  if (delta === 1) return `Ngày mai ${at.time}`
  return `${AI_SCHEDULE_WEEKDAY_SHORT[at.weekday - 1]} ${pad(at.day)}/${pad(at.month)}${at.year === now.year ? '' : `/${at.year}`} ${at.time}`
}

/** Cách nhau từ 30 phút (hoặc khác ngày theo giờ Việt Nam) thì chèn một mốc thời gian. */
export const AI_ASSISTANT_SEPARATOR_GAP_MS = 30 * 60_000

/** Có chèn mốc thời gian trước một tin không: tin đầu tiên luôn có, các tin sau theo khoảng cách với tin liền trước. */
export function aiAssistantNeedsSeparator(previousIso: string | null | undefined, iso: string | null | undefined): boolean {
  if (!validTime(iso)) return false
  if (!validTime(previousIso)) return true
  const gap = new Date(iso).getTime() - new Date(previousIso).getTime()
  if (gap >= AI_ASSISTANT_SEPARATOR_GAP_MS) return true
  return aiAssistantVnParts(iso).date !== aiAssistantVnParts(previousIso).date
}
