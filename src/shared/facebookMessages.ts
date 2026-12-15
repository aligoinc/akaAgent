/**
 * Trang "Tin nhắn": gom tin nhắn của nhiều tài khoản Facebook (Messenger) và TikTok vào một chỗ.
 *
 * Mỗi tài khoản được chọn có một <webview> riêng mở facebook.com/messages hoặc tiktok.com/messages,
 * dùng chung phân vùng `persist:account_<id>` (cookie, proxy) với tab Trình duyệt. Webview này
 * KHÔNG đăng ký vào WebviewRegistry nên chiến dịch không bao giờ chạy trên nó.
 *
 * Tên trang / mục menu theo gói (anh chốt 15/12/2026): chỉ Facebook thì "Tin nhắn Facebook" như cũ,
 * chỉ TikTok thì "Tin nhắn TikTok", có cả hai thì "Tin nhắn".
 */

export const FACEBOOK_MESSAGES_URL = 'https://www.facebook.com/messages/'
/** Danh sách đoạn chat; không kèm `?u=` nên không mở đoạn chat nào (không báo "Đã xem"). */
export const TIKTOK_MESSAGES_URL = 'https://www.tiktok.com/messages'

export type MessagesPlatform = 'facebook' | 'tiktok'

export interface MessagesScope {
  facebook: boolean
  tiktok: boolean
}

export function messagesPageTitle(scope: MessagesScope): string {
  if (scope.facebook && scope.tiktok) return 'Tin nhắn'
  return scope.tiktok ? 'Tin nhắn TikTok' : 'Tin nhắn Facebook'
}

export function messagesPlatformLabel(platform: MessagesPlatform): string {
  return platform === 'tiktok' ? 'TikTok' : 'Facebook'
}

export function messagesUrlFor(platform: MessagesPlatform): string {
  return platform === 'tiktok' ? TIKTOK_MESSAGES_URL : FACEBOOK_MESSAGES_URL
}

/** Tên nền tảng của các tài khoản trong phạm vi, dùng trong câu "Chưa có tài khoản … nào". */
export function messagesPlatformsText(scope: MessagesScope): string {
  if (scope.facebook && scope.tiktok) return 'Facebook, TikTok'
  return scope.tiktok ? 'TikTok' : 'Facebook'
}

/** Danh sách tài khoản được chọn lưu trên máy, theo tổ chức + nhân viên. */
export const FACEBOOK_MESSAGES_SELECTION_KEY_PREFIX = 'aka.fbMessages.selectedAccountIds.v1'

export function facebookMessagesSelectionKey(organizationId: number, staffId: number): string {
  return `${FACEBOOK_MESSAGES_SELECTION_KEY_PREFIX}:${organizationId}:${staffId}`
}

/** Đọc danh sách id đã lưu; dữ liệu hỏng thì coi như chưa chọn. */
export function parseFacebookMessagesSelection(raw: string | null | undefined): number[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    const ids: number[] = []
    for (const item of value) {
      const id = Number(item)
      if (Number.isSafeInteger(id) && id > 0 && !ids.includes(id)) ids.push(id)
    }
    return ids
  } catch {
    return []
  }
}

/**
 * Đếm số đoạn chat chưa đọc trong danh sách "Đoạn chat" của facebook.com/messages.
 * Tiêu đề trang KHÔNG có số (đo trên trang thật 20/11/2026: 8 đoạn chưa đọc mà tiêu
 * đề vẫn là "Messenger | Facebook"). Mỗi dòng chưa đọc có một chữ ẩn cho trình đọc
 * màn hình "Tin nhắn chưa đọc:" bên trong link /messages/t/<id> hoặc /messages/e2ee/t/<id>.
 * Chỉ đếm được các đoạn chat đang hiện trong danh sách (khoảng 20–30 đoạn gần nhất).
 * Trả về null khi trang không có danh sách đoạn chat (đang ở trang khác, đang tải).
 * Chạy bằng executeJavaScript trên webview của trang Tin nhắn, chỉ đọc DOM.
 */
// String.raw: template thường nuốt dấu \ của regex (\/ thành /).
export const FACEBOOK_UNREAD_COUNT_SCRIPT = String.raw`(() => {
  const marker = /^(Tin nhắn chưa đọc|Unread message):?$/i;
  const threads = new Set();
  const unread = new Set();
  for (const link of document.querySelectorAll('a[href*="/messages/t/"], a[href*="/messages/e2ee/t/"]')) {
    let path = '';
    try { path = new URL(link.getAttribute('href') || '', 'https://www.facebook.com/').pathname; } catch (error) { continue; }
    if (/^\/messages\/(e2ee\/)?t\/?$/.test(path)) continue;
    threads.add(path);
    for (const node of link.querySelectorAll('div, span')) {
      if (node.childElementCount === 0 && marker.test((node.textContent || '').trim())) {
        unread.add(path);
        break;
      }
    }
  }
  return threads.size > 0 ? unread.size : null;
})()`

/**
 * Đếm số đoạn chat chưa đọc trong danh sách của tiktok.com/messages: mỗi dòng
 * `[data-e2e=dm-new-conversation-item]` có ô số `[data-e2e=dm-new-conversation-unread]` khi còn tin chưa đọc
 * (đo trên trang thật 14/12/2026, cũng là cách bot từ khoá TikTok dò tin bị hụt). Trả về null khi trang
 * chưa có danh sách (đang tải, đang ở trang khác, chưa đăng nhập). Chỉ đọc DOM.
 */
export const TIKTOK_UNREAD_COUNT_SCRIPT = String.raw`(() => {
  if (!document.querySelector('[data-e2e="dm-new-conversation-list"]')) return null;
  let unread = 0;
  for (const row of document.querySelectorAll('[data-e2e="dm-new-conversation-item"]')) {
    if (row.querySelector('[data-e2e="dm-new-conversation-unread"]')) unread += 1;
  }
  return unread;
})()`

export function unreadCountScriptFor(platform: MessagesPlatform): string {
  return platform === 'tiktok' ? TIKTOK_UNREAD_COUNT_SCRIPT : FACEBOOK_UNREAD_COUNT_SCRIPT
}

export function normalizeFacebookUnreadCount(value: unknown): number | null {
  const count = typeof value === 'number' ? value : Number.NaN
  return Number.isSafeInteger(count) && count >= 0 ? count : null
}

export function formatFacebookUnreadBadge(count: number): string {
  return count > 99 ? '99+' : String(count)
}

/**
 * Tổng hợp số đoạn chat chưa đọc cho mục "Tin nhắn Facebook" trên menu bên trái.
 * Chỉ tính các tài khoản đã chọn ở trang Tin nhắn Facebook. Tài khoản chưa đăng nhập
 * và tài khoản chưa đếm xong không được cộng vào tổng; ô hiện khi rê chuột ghi trạng thái.
 */
export type FacebookUnreadAccountState = 'counted' | 'loading' | 'logged_out'

export interface FacebookUnreadAccountSummary {
  id: number
  name: string
  /** Bỏ trống = Facebook (bản trước chỉ có Facebook). */
  platform?: MessagesPlatform
  state: FacebookUnreadAccountState
  unread: number
}

export interface FacebookUnreadSummary {
  total: number
  accounts: FacebookUnreadAccountSummary[]
}

export interface FacebookUnreadAccountInput {
  id: number
  name: string
  loggedIn: boolean
  platform?: MessagesPlatform
}

export function summarizeFacebookUnread(
  accounts: readonly FacebookUnreadAccountInput[],
  unreadById: ReadonlyMap<number, number>
): FacebookUnreadSummary {
  let total = 0
  const rows = accounts.map((account): FacebookUnreadAccountSummary => {
    const name = String(account.name || '').trim() || `Tài khoản ${account.id}`
    const base = account.platform === 'tiktok' ? { id: account.id, name, platform: 'tiktok' as const } : { id: account.id, name }
    if (!account.loggedIn) return { ...base, state: 'logged_out', unread: 0 }
    const unread = unreadById.get(account.id)
    if (unread === undefined) return { ...base, state: 'loading', unread: 0 }
    total += unread
    return { ...base, state: 'counted', unread }
  })
  return { total, accounts: rows }
}

/** Nhãn đọc cho trình đọc màn hình của mục menu. */
export function facebookUnreadMenuLabel(total: number, title = 'Tin nhắn Facebook'): string {
  if (total <= 0) return title
  return total > 99
    ? `${title}, hơn 99 đoạn chat chưa đọc`
    : `${title}, ${total} đoạn chat chưa đọc`
}

/** Số tài khoản hiện trong ô rê chuột; quá số này thì ghi "+N tài khoản khác". */
export const FACEBOOK_UNREAD_TOOLTIP_MAX_ACCOUNTS = 8
