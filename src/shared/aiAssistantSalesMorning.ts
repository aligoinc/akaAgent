/**
 * Khối "Việc bán hàng hôm nay" của Chào ngày mới (docs/AKA_ASSISTANT_SALES_TODAY_PLAN.md mục 11, đợt 3), dựng từ dữ liệu
 * `aka_agent_assistant_sales_today_v1` (akaAgent V700). Tối đa 3 việc, xếp như mục 5: khách đang chờ và tin Messenger chưa đọc
 * luôn đứng đầu; các việc còn lại theo số người dự kiến trả lời (số người × tỉ lệ; tỉ lệ của chính khách khi đủ mẫu, không thì tỉ lệ
 * chung mục 3). Người chưa chạy chiến dịch 14 ngày nhận một "việc đầu tiên" (mục 3.11). Số chung của akaBiz chỉ nói dạng so sánh
 * (câu 13.3). Không nêu tên khách: Chào ngày mới đi qua email và màn hình khoá.
 */

type Row = Record<string, unknown>

export interface AiAssistantSalesMorningTask {
  key: 'waiting' | 'replied' | 'zaloWeb' | 'messenger' | 'past' | 'sourcing' | 'ready' | 'fbNotMember' | 'fbUnpostable' | 'firstStep'
  label: string
  value: string
  tone?: 'ok' | 'warn'
}

export interface AiAssistantSalesMorning {
  tasks: AiAssistantSalesMorningTask[]
  /** Một cụm cho dòng tóm tắt của thông báo (đứng đầu là việc gần ra đơn nhất). */
  summary: string
}

export const AI_ASSISTANT_SALES_MORNING_TITLE = 'Việc bán hàng hôm nay'
export const AI_ASSISTANT_SALES_MORNING_NOTE =
  'Hỏi Trợ lý aka "Hôm nay tôi nên làm gì để có khách?" để xem từng khách và tạo chiến dịch.'

/** Tỉ lệ trả lời chung (mục 3 của phương án): khách cũ từng trả lời, thành viên nhóm đúng nhu cầu, danh sách số điện thoại. */
const RATE = { past: 0.27, groupMember: 0.06, phone: 0.02 }
const OWN_SAMPLE = 20
const MAX_TASKS = 3

const obj = (value: unknown): Row => (value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {})
const arr = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(v => v && typeof v === 'object') as Row[] : [])
const num = (value: unknown): number => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}
const text = (value: unknown, max = 60): string | null => {
  if (typeof value !== 'string') return null
  const t = value.replace(/\s+/g, ' ').replace(/[0-9]{9,}/g, '…').trim()
  return t ? Array.from(t).slice(0, max).join('') : null
}
const count = (n: number) => new Intl.NumberFormat('vi-VN').format(n)

interface Scored { task: AiAssistantSalesMorningTask; score: number; first?: boolean }

export function aiAssistantSalesMorning(data: unknown): AiAssistantSalesMorning | null {
  const root = obj(data)
  if (root.enabled !== true) return null
  const coverage = obj(root.coverage)
  const waiting = obj(root.waiting)
  const counts = obj(waiting.counts)
  const items = arr(waiting.items)
  const facebook = obj(root.facebook)
  const profile = obj(root.profile)
  const sells = text(obj(profile.sells).value ?? profile.sells, 40)
  const out: Scored[] = []

  // 1. Khách đang chờ (Chat: chưa được nhắn lại; không Chat: app chưa thấy nhắn lại).
  const notFollowed = num(counts.notFollowedUp)
  const unknown = num(counts.unknownFollowUp)
  if (notFollowed > 0) {
    const interest = items.filter(i => i.followedUp === false && i.kind === 'interest').length
    out.push({ first: true, score: Number.MAX_SAFE_INTEGER, task: {
      key: 'waiting', label: 'Khách đang chờ bạn trả lời', tone: 'warn',
      value: `${count(notFollowed)} người trả lời bạn trong 3 ngày qua chưa được nhắn lại`
        + (interest > 0 ? ` (${count(interest)} người hỏi giá, hỏi thông tin)` : '') + '. Trả lời trong hôm nay.'
    } })
  } else if (unknown > 0) {
    out.push({ first: true, score: Number.MAX_SAFE_INTEGER - 1, task: {
      key: 'replied', label: 'Khách đã trả lời bạn', tone: 'warn',
      value: `${count(unknown)} người trả lời hoặc đồng ý kết bạn trong 3 ngày qua. Nhắn lại họ trước khi gửi thêm.`
    } })
  } else if (coverage.zaloWebOnly === true) {
    out.push({ first: true, score: Number.MAX_SAFE_INTEGER - 2, task: {
      key: 'zaloWeb', label: 'Xem tin mới trên Zalo',
      value: 'Trợ lý chưa xem được ai trả lời trên tài khoản Zalo trình duyệt. Mở Zalo xem tin mới trước khi gửi thêm.'
    } })
  }

  // Tin Messenger chưa đọc (app máy tính báo, V700): khách Facebook đang chờ.
  const unread = obj(facebook.messengerUnread)
  const unreadTotal = num(unread.total)
  if (unreadTotal > 0) {
    const accounts = arr(unread.accounts).length
    out.push({ first: true, score: Number.MAX_SAFE_INTEGER - 3, task: {
      key: 'messenger', label: 'Tin nhắn Facebook chưa đọc', tone: 'warn',
      value: `${count(unreadTotal)} đoạn chat chưa đọc${accounts > 1 ? ` trên ${count(accounts)} tài khoản` : ''}. Mở Tin nhắn Facebook trên app máy tính để trả lời.`
    } })
  }

  // 2. Khách cũ từng trả lời.
  const past = obj(root.pastResponders)
  const pastCount = num(past.count)
  if (pastCount >= 5) {
    const own = obj(past.ownRepeat)
    const sent = num(own.sent), replied = num(own.replied)
    const ownRate = sent >= OWN_SAMPLE ? replied / sent : null
    const evidence = ownRate !== null && replied > 0
      ? `Lần trước ${count(replied)} trong ${count(sent)} khách cũ bạn nhắn lại đã trả lời.`
      : 'Khách đã trả lời một lần thường trả lời lại nhiều hơn hẳn người mới.'
    out.push({ score: pastCount * (ownRate ?? RATE.past), task: {
      key: 'past', label: 'Khách cũ từng trả lời',
      value: `${count(pastCount)} người từng trả lời bạn trong 3 tháng qua chưa được nhắn lại. ${evidence}`
    } })
  }

  // 3. Tìm khách ở đúng nơi: đang nhắn chủ yếu theo danh sách số điện thoại.
  const categories = arr(obj(root.sourcing).byCategory)
  const messages = categories.reduce((sum, c) => sum + num(c.messages), 0)
  const phone = categories.find(c => c.category === 'phone')
  const phoneMessages = num(phone?.messages)
  if (messages >= 50 && phoneMessages / messages >= 0.7) {
    out.push({ score: (phoneMessages / 30) * (RATE.groupMember - RATE.phone), task: {
      key: 'sourcing', label: 'Tìm khách ở đúng nơi',
      value: `Bạn đang nhắn chủ yếu theo danh sách số điện thoại. Nhắn thành viên các nhóm Zalo ${sells ? `về ${sells}` : 'đúng nhu cầu'} thường được trả lời nhiều hơn hẳn.`
    } })
  }

  // 4. Data và tài khoản để không.
  const ready = obj(root.readyData)
  const uncared = num(ready.zaloUncaredUpperBound)
  const idle = arr(ready.idleZaloAccounts).length
  if (uncared > 0 && idle > 0) {
    const group = text(arr(ready.groups)[0]?.name, 40)
    out.push({ score: Math.min(uncared, idle * 30) * RATE.phone, task: {
      key: 'ready', label: 'Data đang để không',
      value: `Khoảng ${count(uncared)} người có Zalo trong Nhóm data chưa được nhắn${group ? `, nhiều nhất ở "${group}"` : ''}; ${count(idle)} tài khoản Zalo đang rảnh.`
    } })
  }

  // Facebook: nhóm chưa tham gia / không đăng được bài trong chiến dịch đăng nhóm.
  const notMember = num(obj(facebook.notMemberGroups).count)
  if (notMember > 0) {
    out.push({ score: notMember * 0.3, task: {
      key: 'fbNotMember', label: 'Nhóm Facebook chưa tham gia',
      value: `${count(notMember)} nhóm trong chiến dịch đăng bài bạn chưa tham gia nên bài bị bỏ qua. Tham gia trước, lượt sau bài sẽ được đăng.`
    } })
  }
  const unpostable = num(obj(facebook.unpostableGroups).count)
  if (unpostable > 0) {
    out.push({ score: unpostable * 0.1, task: {
      key: 'fbUnpostable', label: 'Nhóm không đăng được bài',
      value: `${count(unpostable)} nhóm không có ô đăng bài, lượt nào cũng bị bỏ qua. Bỏ các nhóm này khỏi chiến dịch.`
    } })
  }

  // Người chưa chạy chiến dịch 14 ngày, chưa có việc nào: một việc đầu tiên (mục 3.11).
  if (out.length === 0 && coverage.ranLast14Days !== true) {
    const zalo = num(coverage.zaloAccounts) > 0 && coverage.zaloWebOnly !== true
    const fb = num(coverage.facebookAccounts) > 0
    out.push({ score: 0, task: {
      key: 'firstStep', label: 'Việc đầu tiên',
      value: zalo
        ? `Tạo chiến dịch nhắn thành viên các nhóm Zalo ${sells ? `về ${sells}` : 'đúng nhu cầu khách của bạn'}: gửi cho người trong nhóm đúng nhu cầu được trả lời nhiều hơn hẳn gửi theo danh sách số.`
        : fb
          ? `Tìm nhóm Facebook theo từ khoá ${sells ? `về ${sells}` : 'về sản phẩm của bạn'}, tham gia các nhóm đó rồi đăng bài.`
          : 'Đăng nhập một tài khoản Zalo hoặc Facebook trên akaBiz để bắt đầu tìm khách.'
    } })
  }
  if (out.length === 0) return null

  const firsts = out.filter(s => s.first).sort((a, b) => b.score - a.score)
  const rest = out.filter(s => !s.first).sort((a, b) => b.score - a.score)
  const tasks = [...firsts, ...rest].slice(0, MAX_TASKS).map(s => s.task)
  const lead = tasks[0]
  const summary = lead.key === 'waiting' ? `${count(notFollowed)} khách đang chờ bạn trả lời`
    : lead.key === 'replied' ? `${count(unknown)} khách đã trả lời bạn`
    : lead.key === 'messenger' ? `${count(unreadTotal)} tin nhắn Facebook chưa đọc`
    : lead.key === 'past' ? `${count(pastCount)} khách cũ chưa được nhắn lại`
    : lead.label
  return { tasks, summary }
}
