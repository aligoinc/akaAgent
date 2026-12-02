/**
 * "Đã nhắn lại" và loại câu trả lời đầu tiên của khách sau tin chiến dịch (Trợ lý aka "việc bán hàng hôm nay", V700).
 *
 * Từ một tin Zalo 1-1 bộ nghe nhận được (Desktop / App Server; Fly sau), dựng tối đa một mục cho
 * `aka_agent_followup_campaign_engagement`:
 *  - tin tài khoản tự gửi cho một người (gửi từ app, điện thoại hay chiến dịch) → `followup`: DB đánh dấu đã nhắn lại các lượt
 *    người đó đã trả lời / kết bạn trước tin này;
 *  - tin người đó gửi cho tài khoản → `reply` kèm MÃ loại câu (`zaloReplyKind`); DB chỉ ghi vào lượt chưa có loại.
 * Không mang nội dung tin, không mang mã tin. Tin hệ thống (thẻ kết bạn, xoá, thu hồi) và tin nhóm bị bỏ.
 */
import { isZaloNonReplyMessage } from './zaloCampaignEngagement'
import { zaloMessageText, zaloReplyKind, type ZaloReplyKind } from './zaloReplyKind'

export type EngagementFollowupKind = 'followup' | 'reply'
export interface EngagementFollowupItem {
  kind: EngagementFollowupKind
  accountId: string
  accountZaloUid: string
  targetZaloUid: string
  /** Giờ của tin (ISO). Không có giờ thì lấy giờ nhận theo đồng hồ DB. */
  at: string
  replyKind?: Exclude<ZaloReplyKind, 'system'>
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const id = (v: unknown): string => typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : ''
function messageTime(value: unknown, receivedAt: string): string {
  if (value === undefined || value === null || value === '') return receivedAt
  const n = Number(value)
  const ms = Number.isFinite(n) ? (n < 1e12 ? n * 1000 : n) : Date.parse(String(value))
  return Number.isFinite(new Date(ms).getTime()) ? new Date(ms).toISOString() : receivedAt
}

export function engagementFollowupItems(type: string, payload: unknown, accountId: string, ownUid: string, receivedAt: string): EngagementFollowupItem[] {
  if (type !== 'message' || !accountId || !ownUid) return []
  const row = record(payload)
  const data = record(row.data)
  if (row.isGroup === true || (row.type !== 0 && row.type !== 'user')) return []
  // Tin Zalo thật luôn có msgType; không có thì không phân loại được, bỏ.
  if (typeof data.msgType !== 'string' || !data.msgType.trim() || isZaloNonReplyMessage(data)) return []
  const at = messageTime(data.ts, receivedAt)
  if (row.isSelf === true) {
    // zca-js: tin tự gửi có threadId / idTo là người nhận, uidFrom là chính tài khoản.
    const target = id(row.threadId) || id(data.idTo)
    if (!target || target === ownUid || target === '0') return []
    return [{ kind: 'followup', accountId, accountZaloUid: ownUid, targetZaloUid: target, at }]
  }
  const target = id(data.uidFrom)
  if (!target || target === ownUid || target === '0') return []
  if (id(data.idTo) && id(data.idTo) !== ownUid) return []
  const replyKind = zaloReplyKind(data.msgType, zaloMessageText(data.content))
  if (replyKind === 'system') return []
  return [{ kind: 'reply', accountId, accountZaloUid: ownUid, targetZaloUid: target, at, replyKind }]
}
