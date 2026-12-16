// Lý do ngắn trên từng dòng chiến dịch (phương án tốc độ, mục B): đọc từ dữ liệu danh sách đang có, không gọi DB.
// Lý do đầy đủ vẫn ở nút "Tại sao CD không chạy?".
import type { AutoAccount, CampaignListItem } from './types'

export type CampaignShortReasonTone = 'danger' | 'warn' | 'info' | 'muted'

export interface CampaignShortReason {
  text: string
  tone: CampaignShortReasonTone
  /** Khách cần làm gì đó (đăng nhập lại, xem lý do dừng). Dùng cho khối "Cần xử lý". */
  needsAction: boolean
  /** Lấy từ ghi chú của chiến dịch: dòng đang hiện ghi chú thì không cần nhắc lại. */
  fromNote?: boolean
}

type ReasonCampaign = Pick<CampaignListItem, 'status' | 'note' | 'schedule' | 'inputDataCompletedCount' | 'inputDataTotalCount' | 'dataTargetSourceMode'>
type ReasonAccount = Pick<AutoAccount, 'loginStatus' | 'status' | 'isActive'> | null | undefined

const VN_TIME = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false })
const VN_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' })

function vnDayKey(ms: number): string { return VN_DAY.format(new Date(ms)) }

function formatRunAt(ms: number, nowMs: number): string {
  const time = VN_TIME.format(new Date(ms))
  if (vnDayKey(ms) === vnDayKey(nowMs)) return time
  const [, month, day] = vnDayKey(ms).split('-')
  return `${time} ${day}/${month}`
}

const LIMIT_NOTE = /đạt giới hạn|đủ lượt|giới hạn (?:ngày|giờ|lượt)|hết lượt/i
const WAIT_UNTIL_NOTE = /chạy tiếp lúc\s+(\d{1,2}:\d{2}(?:\s+\d{1,2}\/\d{1,2}(?:\/\d{4})?)?)/i

/** Trạng thái hoạt động của chiến dịch (không phải "hoàn thành"). */
function isLive(status: string): boolean {
  return status === 'chờ xử lý' || status === 'đang chạy'
}

export function campaignShortReason(campaign: ReasonCampaign, account: ReasonAccount, nowMs: number = Date.now()): CampaignShortReason | null {
  const status = campaign.status
  const note = (campaign.note || '').trim()
  if (status === 'hoàn thành') return null

  if (account && isLive(status)) {
    if (account.loginStatus === 'checkpoint') return { text: 'Tài khoản cần xác minh', tone: 'danger', needsAction: true }
    if (account.loginStatus && account.loginStatus !== 'đã đăng nhập') return { text: 'Mất đăng nhập', tone: 'danger', needsAction: true }
    if (account.isActive === false || account.status === 'tạm dừng') return { text: 'Tài khoản đang tạm dừng', tone: 'warn', needsAction: true }
  }

  if (status === 'tạm dừng') {
    return note
      ? { text: 'Đã bị dừng, xem lý do', tone: 'danger', needsAction: true, fromNote: true }
      : { text: 'Bạn đã tạm dừng', tone: 'muted', needsAction: false }
  }

  if (status === 'đang chạy') return null

  const waitUntil = note.match(WAIT_UNTIL_NOTE)
  if (waitUntil) return { text: `Chạy tiếp lúc ${waitUntil[1]}`, tone: 'info', needsAction: false, fromNote: true }
  if (note && LIMIT_NOTE.test(note)) return { text: 'Đủ lượt, chờ lượt mới', tone: 'info', needsAction: false, fromNote: true }

  const scheduleMs = campaign.schedule ? Date.parse(campaign.schedule) : NaN
  if (Number.isFinite(scheduleMs) && scheduleMs > nowMs + 30_000) {
    return { text: `Chạy lúc ${formatRunAt(scheduleMs, nowMs)}`, tone: 'info', needsAction: false }
  }

  const total = campaign.inputDataTotalCount || 0
  const fromDataGroup = campaign.dataTargetSourceMode === 'data_group'
  if (!fromDataGroup && total > 0 && (campaign.inputDataCompletedCount || 0) >= total) {
    return { text: 'Đã chạy hết data', tone: 'warn', needsAction: true }
  }
  return null
}
