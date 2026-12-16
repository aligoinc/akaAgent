// Chữ trên một dòng của danh sách chiến dịch ở giao diện mới: trạng thái, dòng lý do dưới tên, nút dừng / chạy tiếp, nút chính.
// Màu theo quy ước của Web (anh chốt 16/12/2026 "tương tự như phiên bản web"): đang chạy vàng, chờ chạy xanh dương, tạm dừng đỏ
// nhạt, hoàn thành xanh lá, lỗi / bị hệ thống dừng / đang kẹt đỏ đậm.
// Hàm thuần, chỉ dùng dữ liệu danh sách đang có; không gọi DB. Kiểm: scripts/ui-speed-fe/row-view-smoke.cjs.
import { campaignLimitActionView, formatCampaignLimitTime, type CampaignLimitAction, type CampaignLimitProgressItem } from './campaignLimitProgress'
import { CAMPAIGN_REPORT_AUXILIARY_ACTION_CODES } from './campaignRunReport'
import { campaignNoteText, campaignShortReason, normalizeCampaignStatus, normalizeLoginStatus, type CampaignShortReason } from './campaignShortReason'
import type { AutoAccount, CampaignListItem } from './types'

/** run vàng, wait xanh dương, paused đỏ nhạt (khách tự dừng), bad đỏ (lỗi, bị dừng, đang kẹt), done xanh lá, idle xám. */
export type CampaignRowTone = 'run' | 'bad' | 'wait' | 'paused' | 'idle' | 'done'
/** Biểu tượng trên nhãn trạng thái, để không phân biệt chỉ bằng màu (như Web). */
export type CampaignRowIcon = 'play' | 'clock' | 'pause' | 'check' | 'alert' | 'busy' | 'none'
export type CampaignRowToggle = 'pause' | 'resume' | 'none'
export type CampaignRowMainAction = 'pause' | 'resume' | 'login' | 'clone' | 'none'

type RowCampaign = Pick<CampaignListItem, 'status' | 'note' | 'schedule' | 'inputDataCompletedCount' | 'inputDataTotalCount' | 'dataTargetSourceMode' | 'completedAt' | 'lastRunAt'>
type RowAccount = Pick<AutoAccount, 'loginStatus' | 'status' | 'isActive' | 'flatformType'> | null | undefined

export interface CampaignRowView {
  statusWord: string
  statusTone: CampaignRowTone
  statusIcon: CampaignRowIcon
  /** Nút dừng / chạy tiếp cạnh nhãn trạng thái. */
  toggle: CampaignRowToggle
  /** Một dòng dưới tên chiến dịch: lý do đang chờ / bị dừng; rỗng khi không có gì cần nói. */
  hint: string
  hintTone: 'bad' | 'warn' | 'muted'
  todayText: string
  todayTone: 'normal' | 'bad' | 'muted'
  mainAction: CampaignRowMainAction
  mainLabel: string
  /** Nút chính là việc khách cần làm (viền màu). */
  mainUrgent: boolean
  reason: CampaignShortReason | null
}

const VN_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' })
const dayKey = (ms: number) => VN_DAY.format(new Date(ms))

/** "hôm nay", "hôm qua", "12/12" theo ngày Việt Nam. */
export function formatDayWord(ms: number, nowMs: number): string {
  const key = dayKey(ms)
  if (key === dayKey(nowMs)) return 'hôm nay'
  if (key === dayKey(nowMs - 86_400_000)) return 'hôm qua'
  const [, month, day] = key.split('-')
  return `${day}/${month}`
}

/** Bước phụ của một data (tìm số, gắn tag, đổi tên): không lấy làm con số "Hôm nay". */
const SIDE_ACTIONS = new Set(CAMPAIGN_REPORT_AUXILIARY_ACTION_CODES)

export function limitUnit(code: string): string {
  if (/post/.test(code)) return /like/.test(code) ? 'lượt thích' : 'bài'
  if (/comment/.test(code)) return 'comment'
  if (/add_friend|friend_request/.test(code)) return 'lời mời'
  if (/group_invite|add_group_member/.test(code)) return 'người'
  if (/join_group/.test(code)) return 'nhóm'
  if (/^sms/.test(code)) return 'SMS'
  if (/voice|call/.test(code)) return 'cuộc gọi'
  if (/^email/.test(code)) return 'email'
  if (/message/.test(code)) return 'tin'
  return 'lượt'
}

/** Hành động chính để hiện "82/120 tin": hành động có giới hạn ngày đầu tiên không phải bước phụ. */
export function mainLimitAction(item: CampaignLimitProgressItem | null | undefined): CampaignLimitAction | null {
  if (!item) return null
  const counted = item.actions.filter(action => action.limited && action.dayLimit !== null)
  return counted.find(action => !SIDE_ACTIONS.has(action.code)) || counted[0] || null
}

function limitText(item: CampaignLimitProgressItem | null | undefined, nowMs: number, nextDayStartsAtMs: number): string | null {
  const action = mainLimitAction(item)
  if (!action || action.dayLimit === null) return null
  const view = campaignLimitActionView(action, nowMs, nextDayStartsAtMs > 0 ? nextDayStartsAtMs : null)
  const used = view.state !== 'day' && nextDayStartsAtMs > 0 && nowMs >= nextDayStartsAtMs ? 0 : action.dayUsed
  const count = `${used ?? '—'}/${action.dayLimit}`
  if (view.state === 'locked') return view.resumeAt !== null ? `Tạm khoá tới ${formatCampaignLimitTime(view.resumeAt, nowMs)}` : 'Đang tạm khoá'
  if (view.state === 'day') return `${count}, đủ lượt`
  if (view.state === 'window') return view.resumeAt !== null ? `${count}, nghỉ tới ${formatCampaignLimitTime(Math.ceil(view.resumeAt / 60_000) * 60_000, nowMs)}` : `${count}, đang nghỉ`
  return `${count} ${limitUnit(action.code)}`
}

export interface CampaignRowViewInput {
  campaign: RowCampaign
  account: RowAccount
  /** Ghi chú đang hiện (ghi chú của chiến dịch hoặc kết quả "Vì sao chưa chạy?"). */
  note?: string | null
  limit?: CampaignLimitProgressItem | null
  nextDayStartsAtMs?: number
  pending?: 'pausing' | 'resuming' | null
  nowMs?: number
}

export function campaignRowView({ campaign, account, note, limit, nextDayStartsAtMs = 0, pending, nowMs = Date.now() }: CampaignRowViewInput): CampaignRowView {
  const reason = campaignShortReason(campaign, account, nowMs)
  const noteText = campaignNoteText(note)
  const status = normalizeCampaignStatus(campaign.status)
  const live = status === 'chờ xử lý' || status === 'đang chạy'
  const login = normalizeLoginStatus(account?.loginStatus)
  const loginLost = live && !!login && login !== 'đã đăng nhập' && account?.flatformType !== 'sms'
  const limits = live ? limitText(limit, nowMs, nextDayStartsAtMs) : null

  let statusWord = ''
  let statusTone: CampaignRowTone = 'idle'
  let statusIcon: CampaignRowIcon = 'none'
  let toggle: CampaignRowToggle = 'none'
  let todayText = ''
  let todayTone: CampaignRowView['todayTone'] = 'normal'
  let mainAction: CampaignRowMainAction = 'none'
  let mainLabel = ''
  let mainUrgent = false

  switch (status) {
    case 'đang chạy':
    case 'chờ xử lý': {
      const running = status === 'đang chạy'
      statusWord = running ? 'Đang chạy' : 'Chờ chạy'
      statusTone = running ? 'run' : 'wait'
      statusIcon = running ? 'play' : 'clock'
      toggle = 'pause'
      mainAction = 'pause'
      mainLabel = 'Tạm dừng'
      if (reason?.tone === 'danger') {
        statusWord = 'Đang kẹt'
        statusTone = 'bad'
        statusIcon = 'alert'
        todayText = reason.text
        todayTone = 'bad'
      } else if (reason && !reason.fromNote) {
        todayText = reason.text
      } else if (noteText && !running) {
        // Câu chờ của bộ chạy đã có giờ chạy tiếp: hiện câu ngắn, câu đủ nằm ở ô rê chuột.
        todayText = limits || reason?.text || 'Đang chờ'
      } else {
        todayText = limits || reason?.text || ''
      }
      if (loginLost) {
        mainAction = 'login'
        mainLabel = account?.loginStatus === 'checkpoint' ? 'Xác minh' : 'Đăng nhập'
        mainUrgent = true
      }
      break
    }
    case 'tạm dừng':
      // Khách tự dừng: đỏ nhạt như Web; bị hệ thống dừng (có ghi chú lý do): đỏ đậm vì cần khách xử lý.
      statusWord = noteText ? 'Bị dừng' : 'Tạm dừng'
      statusTone = noteText ? 'bad' : 'paused'
      statusIcon = noteText ? 'alert' : 'pause'
      toggle = 'resume'
      // Lý do đủ nằm ở dòng ghi chú dưới tên chiến dịch.
      todayText = noteText ? 'Đã bị dừng, xem lý do' : 'Bạn đã tạm dừng'
      todayTone = noteText ? 'bad' : 'muted'
      mainAction = 'resume'
      mainLabel = 'Chạy tiếp'
      mainUrgent = !!noteText
      break
    case 'hoàn thành': {
      statusWord = 'Hoàn thành'
      statusTone = 'done'
      statusIcon = 'check'
      const doneAt = Date.parse(campaign.completedAt || campaign.lastRunAt || '')
      todayText = Number.isFinite(doneAt) ? `Xong ${formatDayWord(doneAt, nowMs)}` : 'Đã xong'
      todayTone = 'muted'
      mainAction = 'clone'
      mainLabel = 'Nhân bản'
      break
    }
    case 'lỗi':
      statusWord = 'Lỗi'
      statusTone = 'bad'
      statusIcon = 'alert'
      todayText = 'Chiến dịch gặp lỗi'
      todayTone = 'bad'
      mainAction = 'clone'
      mainLabel = 'Nhân bản'
      break
    default:
      // Trạng thái khác (data lạ): hiện nguyên chữ, không có nút chính.
      statusWord = status ? `${status.charAt(0).toLocaleUpperCase('vi')}${status.slice(1, 30)}` : 'Không rõ'
  }
  if (pending) {
    statusWord = pending === 'pausing' ? 'Đang dừng…' : 'Đang chạy tiếp…'
    statusTone = 'idle'
    statusIcon = 'busy'
  }
  // Dòng dưới tên: lý do ngắn do app tự dựng; không có thì ghi chú của bộ chạy (câu đủ ở ô rê chuột). Chiến dịch đã xong
  // chỉ hiện ghi chú của bộ chạy, chữ xám ("Chiến dịch đã hết ngày kết thúc"), như Web; chiến dịch khách tự dừng không có
  // dòng này (nhãn trạng thái đã nói đủ).
  let hint = ''
  let hintTone: CampaignRowView['hintTone'] = 'muted'
  if (status === 'hoàn thành') hint = noteText
  else if (statusTone !== 'paused') {
    hint = reason && !reason.fromNote ? reason.text : noteText || reason?.text || ''
    hintTone = statusTone === 'bad' || reason?.tone === 'danger' ? 'bad' : reason?.tone === 'warn' ? 'warn' : 'muted'
  }
  return { statusWord, statusTone, statusIcon, toggle, hint, hintTone, todayText, todayTone, mainAction, mainLabel, mainUrgent, reason }
}

/** Cộng lượt hôm nay của các chiến dịch: mỗi (tài khoản, hành động) đếm một lần vì lượt tính theo tài khoản. */
export function sumTodayLimits(items: Iterable<CampaignLimitProgressItem>, nowMs: number, nextDayStartsAtMs: number): { used: number; limit: number } | null {
  const seen = new Map<string, { used: number; limit: number }>()
  for (const item of items) {
    const action = mainLimitAction(item)
    if (!action || action.dayLimit === null) continue
    const key = `${item.accountId}:${action.code}`
    const used = nextDayStartsAtMs > 0 && nowMs >= nextDayStartsAtMs ? 0 : action.dayUsed ?? 0
    const old = seen.get(key)
    seen.set(key, { used: Math.max(used, old?.used ?? 0), limit: Math.max(action.dayLimit, old?.limit ?? 0) })
  }
  if (!seen.size) return null
  let used = 0
  let limit = 0
  for (const value of seen.values()) { used += value.used; limit += value.limit }
  return { used, limit }
}
