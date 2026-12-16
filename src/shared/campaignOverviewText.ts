// Câu ngắn của mục Tổng quan một chiến dịch: lịch chạy, giới hạn. Hàm thuần; kiểm ở scripts/ui-speed-fe/row-view-smoke.cjs.
import { limitUnit, mainLimitAction } from './campaignRowView'
import { campaignUsesNextDayStart, nextDayStartTimeFromSettings } from './campaignNextDayStart'
import type { CampaignLimitProgressItem } from './campaignLimitProgress'
import type { CampaignConfig } from './types'

const WEEKDAYS: Record<string, string> = { 2: 'thứ 2', 3: 'thứ 3', 4: 'thứ 4', 5: 'thứ 5', 6: 'thứ 6', 7: 'thứ 7', 8: 'chủ nhật' }

/** Giờ:phút Việt Nam của một mốc ISO, bỏ số 0 đầu ("8:00"). */
function vnTime(value?: string | null): string | null {
  const ms = Date.parse(value || '')
  if (!Number.isFinite(ms)) return null
  const date = new Date(ms + 7 * 3_600_000)
  return `${date.getUTCHours()}:${String(date.getUTCMinutes()).padStart(2, '0')}`
}

function clock(value?: string | null): string | null {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})/)
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null
  return `${Number(match[1])}:${match[2]}`
}

function vnDate(value?: string | null): string | null {
  const ms = Date.parse(value || '')
  if (!Number.isFinite(ms)) return null
  const date = new Date(ms + 7 * 3_600_000)
  return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

// Đọc ngày đúng như bộ chạy (parseNumberList ở src/main/data/repositories/campaignRepository.ts): số nguyên trong khoảng, bỏ trùng, sắp tăng.
// "01" là ngày 1, chữ / số ngoài khoảng bị bỏ qua; danh sách rỗng là chiến dịch không có ngày chạy.
const DAY_TOKEN = /^\+?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/
function dayList(value: unknown, min: number, max: number): number[] {
  return Array.from(new Set(
    String(value ?? '').split(',').map(item => item.trim()).filter(item => DAY_TOKEN.test(item))
      .map(Number).filter(item => Number.isInteger(item) && item >= min && item <= max)
  )).sort((a, b) => a - b)
}

/** Gộp từ 3 ngày liền trở lên thành "a–b": [1..14, 16..31] → "1–14, 16–31". */
function dayRanges(days: number[]): string[] {
  const parts: string[] = []
  for (let index = 0; index < days.length;) {
    let end = index
    while (end + 1 < days.length && days[end + 1] === days[end] + 1) end++
    if (end - index >= 2) parts.push(`${days[index]}–${days[end]}`)
    else for (let item = index; item <= end; item++) parts.push(String(days[item]))
    index = end + 1
  }
  return parts
}

function monthDaysText(days: number[]): string {
  if (days.length === 0) return 'Theo tháng'
  if (days.length === 31) return 'Mọi ngày trong tháng'
  const parts = dayRanges(days)
  return parts.length <= 6 ? `Ngày ${parts.join(', ')} mỗi tháng` : `${days.length} ngày mỗi tháng`
}

/** "Hằng ngày, 8:00 tới 20:00", "Thứ 2, thứ 4, từ 8:00, tới hết 20/12". */
export function describeCampaignSchedule(config: CampaignConfig): string {
  const start = vnTime(config.originalSchedule || config.schedule)
  const stop = clock(config.dailyStopTime)
  const hours = start && stop ? `${start} tới ${stop}` : start ? `từ ${start}` : stop ? `dừng lúc ${stop}` : ''
  let days = 'Hằng ngày'
  if (config.scheduleType === 'weekly') {
    const picked = dayList(config.scheduleWeekDays, 2, 8)
    days = picked.length === 7 ? 'Mọi ngày trong tuần' : picked.map(day => WEEKDAYS[day]).join(', ') || 'Theo tuần'
  } else if (config.scheduleType === 'monthly') days = monthDaysText(dayList(config.scheduleDays, 1, 31))
  const parts = [days.charAt(0).toUpperCase() + days.slice(1), hours]
  if (campaignUsesNextDayStart(config)) {
    const next = clock(nextDayStartTimeFromSettings(config.extraSettings as Record<string, unknown> | undefined))
    if (next && next !== start) parts.push(`hôm sau chạy tiếp lúc ${next}`)
  }
  const end = config.scheduleType === 'weekly' || config.scheduleType === 'monthly' ? vnDate(config.scheduleEndDate) : null
  if (end) parts.push(`tới hết ${end}`)
  return parts.filter(Boolean).join(', ')
}

/** "120 tin mỗi ngày, 9 tin trong 65 phút, nghỉ 30 giây". Số giới hạn là số đang có hiệu lực (kể cả theo nhóm tài khoản, theo gói). */
export function describeCampaignLimits(config: CampaignConfig, item?: CampaignLimitProgressItem | null): string {
  const settings = config.extraSettings?.actionLimits
  const action = mainLimitAction(item)
  const unit = action ? limitUnit(action.code) : 'lượt'
  const day = action ? action.dayLimit : settings?.dailyLimit
  const count = action ? action.windowLimit : settings?.rateLimitCount
  const minutes = action ? action.windowMinutes : settings?.rateLimitMinutes
  const parts: string[] = []
  if (day) parts.push(`${day} ${unit} mỗi ngày`)
  if (count) parts.push(`${count} ${unit} trong ${minutes || 65} phút`)
  const sleep = settings?.sleepBetweenActions
  if (typeof sleep === 'number' && sleep > 0) parts.push(`nghỉ ${sleep} giây`)
  return parts.join(', ') || 'Không giới hạn'
}
