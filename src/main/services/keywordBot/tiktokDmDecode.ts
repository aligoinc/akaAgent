/**
 * Bot từ khoá, kênh tin nhắn TikTok: giải gói tin của trang `tiktok.com/messages` (hàm thuần, không I/O).
 *
 * Trang TikTok nhận tin qua websocket `im-ws-*.tiktok.com/ws/v2` (khung protobuf, thân nén gzip) và tải tin cũ qua `im-api-*.tiktok.com`
 * (protobuf). App không tự gọi (mọi lệnh đều ký): cửa sổ nghe đọc khung / phản hồi trang tự nhận qua `webContents.debugger`, rồi giải ở đây.
 * Không có lược đồ: tìm mọi message con có mã đoạn chat ở trường `conv` và nội dung JSON ở trường `content` (đo 14/12/2026, mục 1.1 của
 * docs/KEYWORD_BOT_TIKTOK_PLAN.md). Số trường lấy từ block `[bot] tiktok_dm_listen` để TikTok đổi số thì sửa DB.
 *
 * Mọi chỗ đọc đều chặn đọc quá cuối mảng và giới hạn độ sâu / số nút: dữ liệu lạ không được làm treo tiến trình chính.
 */
import { gunzipSync } from 'zlib'
import { keywordDbText } from '../../../shared/keywordBot'
import type { MessengerEvent } from './keywordBotGather'
import type { ListenerLocation } from './keywordBotTypes'

export interface TiktokDmFields {
  conv: number
  serverId: number
  type: number
  sender: number
  content: number
  ext: number
  createMs: number
}

export const TIKTOK_DM_DEFAULT_FIELDS: TiktokDmFields = { conv: 1, serverId: 3, type: 6, sender: 7, content: 8, ext: 9, createMs: 10 }

/** Một tin giải từ gói, chưa biết của ai (cần uid của chính tài khoản). */
export interface TiktokDmRawMessage {
  conv: string
  serverId: string
  type: number
  sender: string
  content: string
  createMs: number
  ext: Record<string, string>
  /** Tin tới qua gói đẩy tức thời (không phải tải lại lúc mở trang). */
  realtime: boolean
}

type Field = { f: number; w: number; v: bigint | Uint8Array }

const MAX_DEPTH = 12
const MAX_NODES = 20_000
const MAX_GUNZIP = 8 * 1024 * 1024

function readVarint(b: Uint8Array, start: number): [bigint, number] {
  let result = 0n
  let shift = 0n
  let i = start
  for (let n = 0; n < 10; n += 1) {
    if (i >= b.length) throw new Error('eof')
    const c = b[i++]
    result |= BigInt(c & 0x7f) << shift
    shift += 7n
    if (c < 0x80) return [result, i]
  }
  throw new Error('varint')
}

/** Đọc một message protobuf (không lược đồ). Dữ liệu không phải protobuf thì null. */
export function parseProto(b: Uint8Array): Field[] | null {
  const out: Field[] = []
  let i = 0
  try {
    while (i < b.length) {
      let key: bigint
      ;[key, i] = readVarint(b, i)
      const f = Number(key >> 3n)
      const w = Number(key & 7n)
      if (f <= 0 || f > 536_870_911) return null
      if (w === 0) {
        let v: bigint
        ;[v, i] = readVarint(b, i)
        out.push({ f, w, v })
      } else if (w === 2) {
        let len: bigint
        ;[len, i] = readVarint(b, i)
        const l = Number(len)
        if (l < 0 || i + l > b.length) return null
        out.push({ f, w, v: b.subarray(i, i + l) })
        i += l
      } else if (w === 1) {
        if (i + 8 > b.length) return null
        out.push({ f, w, v: b.subarray(i, i + 8) })
        i += 8
      } else if (w === 5) {
        if (i + 4 > b.length) return null
        out.push({ f, w, v: b.subarray(i, i + 4) })
        i += 4
      } else {
        return null
      }
    }
  } catch {
    return null
  }
  return out.length ? out : null
}

function maybeGunzip(b: Uint8Array): Uint8Array {
  if (b.length < 3 || b[0] !== 0x1f || b[1] !== 0x8b) return b
  try {
    return gunzipSync(b, { maxOutputLength: MAX_GUNZIP })
  } catch {
    return b
  }
}

const utf8 = (b: Uint8Array): string => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('utf8')
const bytesOf = (field: Field | undefined): Uint8Array | null => field && field.w === 2 ? field.v as Uint8Array : null
const intOf = (field: Field | undefined): bigint | null => field && field.w === 0 ? field.v as bigint : null

const CONV_RE = /^\d+:\d+:\d+(:\d+)?$/

function readExt(fields: Field[], extField: number): Record<string, string> {
  const ext: Record<string, string> = {}
  for (const field of fields) {
    if (field.f !== extField || field.w !== 2) continue
    const kv = parseProto(field.v as Uint8Array)
    const k = bytesOf(kv?.find(x => x.f === 1))
    const v = kv?.find(x => x.f === 2)
    if (!k || !v) continue
    const key = utf8(k).slice(0, 80)
    ext[key] = v.w === 2 ? utf8(v.v as Uint8Array).slice(0, 120) : String(v.v)
    if (Object.keys(ext).length >= 40) break
  }
  return ext
}

/** Tìm mọi tin trong một khối protobuf (đã giải gzip ở mọi tầng). */
export function findTiktokDmMessages(root: Uint8Array, fields: TiktokDmFields = TIKTOK_DM_DEFAULT_FIELDS, realtime = false): TiktokDmRawMessage[] {
  const out: TiktokDmRawMessage[] = []
  let nodes = 0
  const walk = (b: Uint8Array, depth: number): void => {
    if (depth > MAX_DEPTH || nodes > MAX_NODES || out.length >= 500) return
    nodes += 1
    const parsed = parseProto(b)
    if (!parsed) return
    const conv = bytesOf(parsed.find(x => x.f === fields.conv))
    const content = bytesOf(parsed.find(x => x.f === fields.content))
    if (conv && content && conv.length <= 100) {
      const convText = utf8(conv)
      const contentText = utf8(content)
      if (CONV_RE.test(convText) && contentText.startsWith('{')) {
        const serverId = intOf(parsed.find(x => x.f === fields.serverId))
        const sender = intOf(parsed.find(x => x.f === fields.sender))
        const type = intOf(parsed.find(x => x.f === fields.type))
        const createMs = intOf(parsed.find(x => x.f === fields.createMs))
        if (serverId !== null && sender !== null && type !== null && createMs !== null) {
          out.push({
            conv: convText, serverId: serverId.toString(), type: Number(type), sender: sender.toString(),
            content: contentText.slice(0, 20_000), createMs: Number(createMs), ext: readExt(parsed, fields.ext), realtime
          })
        }
        return
      }
    }
    for (const field of parsed) {
      if (field.w !== 2) continue
      const value = field.v as Uint8Array
      if (value.length < 4) continue
      walk(maybeGunzip(value), depth + 1)
    }
  }
  walk(maybeGunzip(root), 0)
  return out
}

/** Lệnh của một khung websocket (500 = tin mới đẩy tới, 100 = gửi tin). Không đọc được thì null. */
export function tiktokFrameCommand(frame: Uint8Array): number | null {
  const top = parseProto(frame)
  const payload = bytesOf(top?.find(x => x.f === 8))
  if (!payload) return null
  const inner = parseProto(maybeGunzip(payload))
  const cmd = intOf(inner?.find(x => x.f === 1))
  return cmd === null ? null : Number(cmd)
}

/** Khung websocket → các tin trong đó; `realtime` khi đúng lệnh đẩy tin mới. */
export function decodeTiktokFrame(frame: Uint8Array, options: { fields?: TiktokDmFields; pushCommands?: readonly number[] } = {}): { cmd: number | null; messages: TiktokDmRawMessage[] } {
  const cmd = tiktokFrameCommand(frame)
  const realtime = cmd !== null && (options.pushCommands ?? [500]).includes(cmd)
  return { cmd, messages: findTiktokDmMessages(frame, options.fields, realtime) }
}

const MS_MIN = 1_400_000_000_000
const MS_MAX = 4_200_000_000_000
/** Tin hệ thống ("Yêu cầu trò chuyện đã được chấp nhận…"): không phải tin của ai. */
const SYSTEM_TYPES = new Set([1])
/** Tin chữ. */
const TEXT_TYPE = 7
/**
 * Tin của mình hiện trong khung chat (đo 14/12/2026): 7 chữ, 8 chia sẻ video, 1802 ảnh. Sau khi gửi, TikTok còn đẩy gói "của mình" không hiện ra
 * (không có trong lịch sử): không được coi là nhân viên trả lời. Tin nhân viên loại khác (nhãn dán…) vẫn bị block gửi bắt khi đọc lại khung chat.
 */
const OWN_VISIBLE_TYPES = new Set([7, 8, 1802])

function contentText(content: string): string | null {
  try {
    const value = JSON.parse(content) as { text?: unknown }
    return typeof value?.text === 'string' ? value.text : null
  } catch {
    return null
  }
}

/**
 * Tin → sự kiện của bộ gom. Chỉ đoạn chat 1-1 (`0:1:<uid>:<uid>`) có chính tài khoản; `uid` của sự kiện là uid khách.
 * Tin của mình gửi từ nơi khác (điện thoại, web) là `own`: bộ chạy coi là nhân viên đã trả lời (trừ tin của chính bot).
 */
export function tiktokDmEvent(message: TiktokDmRawMessage, ownUid: string): MessengerEvent | null {
  const match = /^0:1:(\d{1,25}):(\d{1,25})$/.exec(message.conv)
  if (!match || !/^\d{1,25}$/.test(ownUid)) return null
  const [a, b] = [match[1], match[2]]
  if (a === b || (a !== ownUid && b !== ownUid)) return null
  const customer = a === ownUid ? b : a
  if (!/^\d{1,30}$/.test(message.serverId) || SYSTEM_TYPES.has(message.type)) return null
  if (!(message.createMs > MS_MIN && message.createMs < MS_MAX)) return null
  const text = message.type === TEXT_TYPE ? contentText(message.content) : null
  const base = { uid: customer, id: message.serverId, atMs: message.createMs, text: keywordDbText(text ?? '', 4000) }
  if (message.sender === ownUid) return OWN_VISIBLE_TYPES.has(message.type) ? { ...base, kind: 'own' } : null
  if (message.sender !== customer) return null
  return { ...base, kind: text !== null && text.trim() !== '' ? 'customer_text' : 'customer_other' }
}

/** Trang nghe đang ở đâu: captcha → xác minh; trang đăng nhập hoặc mất cookie phiên → chưa đăng nhập; ngoài trang tin nhắn → trang lạ. */
export function tiktokListenerLocation(state: { href: string; challenge: boolean }, loggedInCookie: boolean): ListenerLocation {
  if (state.challenge) return 'checkpoint'
  let url: URL | null = null
  try { url = new URL(state.href) } catch { url = null }
  if (!url || !/(^|\.)tiktok\.com$/.test(url.hostname)) return 'elsewhere'
  if (/^\/login/.test(url.pathname) || !loggedInCookie) return 'not_logged_in'
  if (!url.pathname.startsWith('/messages')) return 'elsewhere'
  return 'ok'
}
