/**
 * Bot từ khoá: gom tin của khách thành câu hỏi (thuần, không I/O).
 *
 * Mỗi đoạn chat gom riêng: tin chữ của khách mở một lượt gom, khách nhắn thêm thì đếm lại; hết thời gian chờ thì chốt. Tin của mình
 * (không phải của bot) chốt ngay lượt đang gom và đánh dấu "nhân viên đã trả lời". Giờ chờ đo bằng đồng hồ đơn điệu; giờ gửi của tin
 * là giờ máy chủ Facebook lấy từ mã tin.
 */

import { keywordDbText } from '../../../shared/keywordBot'

/** Một gói kênh nội bộ của Messenger (block `[bot] fb_messenger_listen`). */
export interface MessengerRawItem {
  uid: string
  from: string
  type: string
  text: string
  id: string
  source: string
}

export interface MessengerEvent {
  uid: string
  kind: 'customer_text' | 'customer_other' | 'own'
  id: string
  atMs: number
  text: string
}

const SNOWFLAKE_SHIFT = BigInt(22)

/** Giờ gửi (ms) nằm trong phần số cuối của mã tin (`<UID>@msgr.<số>`, số >> 22). Không đọc được thì null. */
export function messengerMessageTime(id: string): number | null {
  const match = /\.(\d{15,24})$/.exec(String(id))
  if (!match) return null
  const ms = Number(BigInt(match[1]) >> SNOWFLAKE_SHIFT)
  return ms > 1_400_000_000_000 && ms < 4_200_000_000_000 ? ms : null
}

export function parseMessengerItem(raw: unknown): MessengerEvent | null {
  const item = raw as Partial<MessengerRawItem> | null
  if (!item || typeof item !== 'object') return null
  const uid = String(item.uid ?? '')
  const id = String(item.id ?? '')
  const type = String(item.type ?? '')
  if (!/^\d{5,25}$/.test(uid) || !id || id.length > 200) return null
  const atMs = messengerMessageTime(id)
  if (atMs === null) return null
  if (/^currentUserSend/.test(type)) return { uid, kind: 'own', id, atMs, text: keywordDbText(item.text ?? '', 4000) }
  // Tin của khách thì người gửi phải là chính khách của đoạn chat.
  if (!/^participantSend/.test(type) || String(item.from ?? '') !== uid) return null
  return { uid, kind: type === 'participantSendText' ? 'customer_text' : 'customer_other', id, atMs, text: keywordDbText(item.text ?? '', 4000) }
}

export interface GatherMessage {
  id: string
  text: string
  atMs: number
}

export interface GatherBatch {
  uid: string
  messages: GatherMessage[]
  firstAtMs: number
  lastAtMs: number
  staffAnswered: boolean
}

interface OpenBatch {
  messages: GatherMessage[]
  dueAt: number
  startedAt: number
}

const SEEN_MAX = 5000

export class KeywordBotGather {
  private readonly open = new Map<string, OpenBatch>()
  private readonly seen = new Set<string>()

  constructor(private readonly options: { waitMs: () => number; maxWaitMs: number; maxMessages: number; maxAgeMs: number }) {}

  private remember(id: string): void {
    this.seen.add(id)
    if (this.seen.size > SEEN_MAX) {
      const oldest = this.seen.values().next().value
      if (oldest !== undefined) this.seen.delete(oldest)
    }
  }

  /** Tin của khách. Trả về `true` khi tin được nhận vào lượt gom. */
  customer(event: MessengerEvent, mono: number, serverNowMs: number): boolean {
    if (this.seen.has(event.id)) return false
    this.remember(event.id)
    const age = Math.max(0, serverNowMs - event.atMs)
    if (age > this.options.maxAgeMs) return false
    const current = this.open.get(event.uid)
    const wait = this.options.waitMs()
    // Tin phát lại lúc mở trang đã cũ vài giây: chỉ chờ phần còn lại, ít nhất 1 giây để các gói cùng lúc vào chung một lượt.
    const dueAt = mono + Math.max(1000, wait - age)
    if (event.kind !== 'customer_text') {
      if (current) current.dueAt = Math.max(current.dueAt, dueAt)
      return false
    }
    const message = { id: event.id, text: event.text, atMs: event.atMs }
    if (!current) {
      this.open.set(event.uid, { messages: [message], dueAt, startedAt: mono })
      return true
    }
    current.messages.push(message)
    current.messages.sort((a, b) => a.atMs - b.atMs)
    current.dueAt = Math.max(current.dueAt, dueAt)
    if (current.messages.length >= this.options.maxMessages) current.dueAt = mono
    return true
  }

  /** Tin của mình (không phải của bot): chốt lượt đang gom nếu tin này sau tin cuối của khách. */
  own(uid: string, atMs: number): GatherBatch | null {
    const current = this.open.get(uid)
    if (!current) return null
    const last = current.messages[current.messages.length - 1]
    if (atMs < last.atMs) return null
    this.open.delete(uid)
    return this.toBatch(uid, current, true)
  }

  takeDue(mono: number): GatherBatch[] {
    const due: GatherBatch[] = []
    for (const [uid, current] of Array.from(this.open.entries())) {
      if (mono < current.dueAt && mono - current.startedAt < this.options.maxWaitMs) continue
      this.open.delete(uid)
      due.push(this.toBatch(uid, current, false))
    }
    return due
  }

  /** Bỏ các lượt đang gom (tài khoản ngừng nghe) và quên mã tin của chúng, để lần mở lại trang nhận lại được. */
  clear(): void {
    for (const current of this.open.values()) for (const message of current.messages) this.seen.delete(message.id)
    this.open.clear()
  }

  get openCount(): number {
    return this.open.size
  }

  private toBatch(uid: string, current: OpenBatch, staffAnswered: boolean): GatherBatch {
    return {
      uid,
      messages: current.messages,
      firstAtMs: current.messages[0].atMs,
      lastAtMs: current.messages[current.messages.length - 1].atMs,
      staffAnswered
    }
  }
}
