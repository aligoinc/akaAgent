/**
 * "Ngày mới chạy tiếp lúc X" của lịch Hàng ngày khi KHÔNG tích "Nếu chưa chạy hết danh sách, hôm sau chiến dịch sẽ tiếp tục chạy
 * theo thời gian hẹn giờ." (anh chốt 04/12/2026). Nhiều khách lỡ bỏ tích nên chiến dịch chạy cả nửa đêm; nay bỏ tích thì form hiện
 * ô "Chiến dịch sẽ tiếp tục chạy ở ngày mới vào giờ: X", X mặc định 08:00, khách muốn chạy nửa đêm thì tự đặt 00:00.
 *
 * - Tích: ngày mới chạy lại theo giờ hẹn ban đầu (như cũ).
 * - Bỏ tích: ngày mới chạy tiếp lúc X; có giờ dừng thì tới giờ dừng nghỉ, hôm sau lại chạy lúc X. Bỏ luật "có giờ dừng + bỏ tích thì
 *   chỉ chạy ngày đầu, đóng data còn lại" (PR akaAgent #784, 24/11/2026).
 * - Chiến dịch chưa lưu X (tạo trước khi có ô này) dùng 08:00.
 * - X không chạy được (từ 23:59, hoặc không trước giờ dừng) thì ngày mới dùng giờ hẹn ban đầu.
 * - Không áp cho các loại form ẩn ô tích: lướt newsfeed, chúc mừng sinh nhật, nhắn group thời gian thực (lưu "không tích" cố ý), SMS và
 *   gọi tự động (luôn lưu "có tích"; dòng cũ có thể còn "không tích").
 *
 * Lưu ở `auto_campaigns.extra_settings.nextDayStartTime` ("HH:mm"). Lịch ngày mới do bước cập nhật lịch đầu ngày đặt: Desktop + App
 * Server (akaAgent `maintainCampaignSchedules`), Fly (ChatApi `maintainCampaign`).
 *
 * Bản gốc: akaAgentWebApp packages/control-api/src/campaignNextDayStart.ts. Desktop chép nguyên văn sang
 * src/shared/campaignNextDayStart.ts (sửa ở WebApp trước rồi chép lại; bài kiểm so md5 hai bản). ChatApi có bản viết lại luật đọc giờ.
 */

/** Khoá trong `extra_settings`. */
export const NEXT_DAY_START_TIME_KEY = 'nextDayStartTime'
export const NEXT_DAY_START_DEFAULT_TIME = '08:00'
/** Chữ trước ô giờ (câu của anh). */
export const NEXT_DAY_START_LABEL = 'Chiến dịch sẽ tiếp tục chạy ở ngày mới vào giờ:'
/** Form Web bản 2: lựa chọn thay cho "Dừng, không gửi tiếp". */
export const NEXT_DAY_START_OPTION_TITLE = 'Hôm sau gửi tiếp vào giờ khác'
/** Dòng trong phần thông tin chiến dịch. */
export const NEXT_DAY_START_INFO_LABEL = 'Ngày mới tiếp tục chạy vào giờ'
export const NEXT_DAY_START_REQUIRED_ERROR = 'Vui lòng chọn giờ chạy tiếp ở ngày mới.'
export const NEXT_DAY_START_DRAIN_ERROR = 'Giờ chạy tiếp ở ngày mới phải sớm hơn 23:59.'
export const NEXT_DAY_START_BEFORE_STOP_ERROR = 'Giờ chạy tiếp ở ngày mới phải trước giờ dừng.'

/** Loại chiến dịch không có ô này: form ẩn ô tích (ba loại đầu lưu "không tích" cố ý, SMS / gọi tự động luôn lưu "có tích"). */
export const NEXT_DAY_START_EXCLUDED_ACTIONS: readonly string[] = [
  'facebook_newsfeed_interaction',
  'zalo_message_birthday',
  'zalo_message_group_realtime',
  'sms_send',
  'voice_call',
]

const TIME_TEXT = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/
/** 23:59 là phút hệ thống dừng nhận lượt mới để chuyển sang ngày mới. */
const DRAIN_MINUTE = 23 * 60 + 59

function minuteOfDay(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const match = TIME_TEXT.exec(value.trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  const second = match[3] === undefined ? 0 : Number(match[3])
  if (hour > 23 || minute > 59 || second > 59) return null
  return hour * 60 + minute
}

function secondOfDay(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const match = TIME_TEXT.exec(value.trim())
  if (!match) return null
  const minute = minuteOfDay(value)
  if (minute === null) return null
  return minute * 60 + (match[3] === undefined ? 0 : Number(match[3]))
}

/** "8:00", "08:00", "08:00:00" → "08:00"; không phải giờ hợp lệ thì null. */
export function normalizeNextDayStartTime(value: unknown): string | null {
  const minute = minuteOfDay(value)
  if (minute === null) return null
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
}

/** Giờ X đang lưu trong `extra_settings` (đã chuẩn hoá); chưa lưu hoặc sai thì 08:00. Dùng để điền ô lúc mở form. */
export function nextDayStartTimeFromSettings(settings: Record<string, unknown> | null | undefined): string {
  return normalizeNextDayStartTime(settings?.[NEXT_DAY_START_TIME_KEY]) ?? NEXT_DAY_START_DEFAULT_TIME
}

export interface NextDayStartCampaignShape {
  scheduleType?: string | null
  continueNextDay?: boolean | null
  actionId?: string | null
}

/** Loại chiến dịch có ô tích "hôm sau tiếp tục" (và vì vậy có ô giờ X khi bỏ tích). */
export function supportsNextDayStart(actionId: string | null | undefined): boolean {
  return !NEXT_DAY_START_EXCLUDED_ACTIONS.includes(String(actionId || ''))
}

/** Lịch Hàng ngày, không tích "hôm sau tiếp tục", loại chiến dịch có ô này: ngày mới chạy tiếp lúc X. */
export function campaignUsesNextDayStart(campaign: NextDayStartCampaignShape): boolean {
  const type = campaign.scheduleType || 'daily'
  return type === 'daily' && campaign.continueNextDay !== true && supportsNextDayStart(campaign.actionId)
}

/**
 * Lỗi của ô giờ X lúc lưu (chỉ kiểm khi ô đang hiện, tức lịch Hàng ngày và bỏ tích); null khi hợp lệ.
 * `dailyStopTime` là giờ dừng đang bật (để trống / null khi không đặt giờ dừng).
 */
export function nextDayStartError(time: unknown, dailyStopTime?: string | null): string | null {
  const minute = minuteOfDay(time)
  if (minute === null) return NEXT_DAY_START_REQUIRED_ERROR
  if (minute >= DRAIN_MINUTE) return NEXT_DAY_START_DRAIN_ERROR
  const stop = dailyStopTime && String(dailyStopTime).trim() ? secondOfDay(dailyStopTime) : null
  if (stop !== null && minute * 60 >= stop) return NEXT_DAY_START_BEFORE_STOP_ERROR
  return null
}

export interface NextDayStartRuntimeShape extends NextDayStartCampaignShape {
  dailyStopTime?: string | null
  extraSettings?: Record<string, unknown> | null
}

/**
 * Giờ ("HH:mm") bước cập nhật lịch đầu ngày đặt cho chiến dịch Hàng ngày bỏ tích. null = dùng giờ hẹn ban đầu: chiến dịch không
 * dùng ô này, hoặc X đang lưu không chạy được (từ 23:59, hoặc không trước giờ dừng; vd. chiến dịch cũ có giờ dừng 07:00 mà X mặc
 * định 08:00).
 */
export function resolveNextDayStartTime(campaign: NextDayStartRuntimeShape): string | null {
  if (!campaignUsesNextDayStart(campaign)) return null
  const time = nextDayStartTimeFromSettings(campaign.extraSettings)
  return nextDayStartError(time, campaign.dailyStopTime) === null ? time : null
}
