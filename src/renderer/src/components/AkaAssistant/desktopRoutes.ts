/**
 * Đường dẫn kiểu Web mà Trợ lý aka đưa ra (nút trong câu trả lời, tin chủ động, link trong chữ) → màn tương ứng của Desktop.
 * Màn nào Desktop không có thì mở trang Web akaAgent trong trình duyệt của máy (`external`).
 */
export const AKA_AGENT_WEB_ORIGIN = 'https://agent.akabiz.net'
const CHAT_WEB_HOST = 'chat.akabiz.biz'

export type AssistantDesktopRoute =
  | { kind: 'campaign'; id: number }
  | { kind: 'campaigns' }
  | { kind: 'account'; id: number }
  | { kind: 'accounts' }
  | { kind: 'dataGroup'; id: number | null }
  | { kind: 'notification'; id: number | null }
  | { kind: 'newCampaign' }
  | { kind: 'facebookMessages' }
  | { kind: 'emailNotifications' }
  | { kind: 'media' }
  | { kind: 'chat'; conversationId: string }
  | { kind: 'external'; url: string }

const ID = /^[1-9][0-9]{0,15}$/

function positiveId(value: string | null | undefined): number | null {
  return value && ID.test(value) ? Number(value) : null
}

export function assistantDesktopRoute(raw: string): AssistantDesktopRoute | null {
  const value = raw.trim()
  if (!value) return null
  let url: URL
  try {
    url = new URL(value, AKA_AGENT_WEB_ORIGIN)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.hostname === CHAT_WEB_HOST) {
    const match = /^\/c\/([A-Za-z0-9_-]{1,128})\/?$/.exec(url.pathname)
    return match ? { kind: 'chat', conversationId: match[1]! } : { kind: 'external', url: url.href }
  }
  if (url.origin !== AKA_AGENT_WEB_ORIGIN) return url.protocol === 'https:' ? { kind: 'external', url: url.href } : null

  const path = url.pathname.replace(/\/+$/, '') || '/'
  const query = url.searchParams
  if (path === '/campaigns') {
    const id = positiveId(query.get('campaign'))
    return id ? { kind: 'campaign', id } : { kind: 'campaigns' }
  }
  if (path === '/campaigns/new' || path.startsWith('/campaigns/new/')) return { kind: 'newCampaign' }
  const campaignPath = /^\/campaigns\/([1-9][0-9]{0,15})$/.exec(path)
  if (campaignPath) return { kind: 'campaign', id: Number(campaignPath[1]) }
  if (path === '/accounts') {
    const id = positiveId(query.get('accountId'))
    return id ? { kind: 'account', id } : { kind: 'accounts' }
  }
  if (path === '/data-groups') return { kind: 'dataGroup', id: positiveId(query.get('groupId')) }
  if (path === '/notifications') return { kind: 'notification', id: null }
  const notificationPath = /^\/notifications\/([1-9][0-9]{0,15})$/.exec(path)
  if (notificationPath) return { kind: 'notification', id: Number(notificationPath[1]) }
  if (path === '/facebook-messages') return { kind: 'facebookMessages' }
  if (path === '/settings' && query.get('menu') === 'emailNotifications') return { kind: 'emailNotifications' }
  if (path === '/media') return { kind: 'media' }
  // Bản nháp chiến dịch Facebook do Trợ lý soạn, cài đặt khác, gói…: Desktop chưa có màn tương ứng.
  return { kind: 'external', url: url.href }
}
