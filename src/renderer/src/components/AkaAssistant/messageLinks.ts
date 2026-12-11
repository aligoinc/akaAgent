/**
 * Tách chữ của một tin nhắn thành các đoạn bấm được: đường link (mở), email và số điện thoại (sao chép).
 * Hàm thuần, không nhập React Native, dùng chung cho màn chat, Trợ lý aka và Hỏi đáp AI.
 */
export type MessageTextPart =
  | { kind: 'text'; text: string }
  /** `value` là địa chỉ mở được (đã thêm `https://` cho dạng `www.…`, `zalo.me/…`). */
  | { kind: 'url'; text: string; value: string }
  | { kind: 'email'; text: string; value: string }
  /** `value` là số đã bỏ dấu cách, dấu chấm, gạch nối: thứ được sao chép. */
  | { kind: 'phone'; text: string; value: string }

// Link và email tìm cùng một lượt: đoạn nào bắt đầu trước thắng, nên email trong đường link không bị tách ra.
const LINK_OR_EMAIL =
  /((?:https?:\/\/|www\.|zalo\.me\/)[^\s<>"'`]+)|([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/gi
// Số Việt Nam: 0 + 9 số (di động), 02 + 9 số (cố định), hoặc +84 / 84 thay cho số 0. Cho phép một dấu cách, chấm, gạch giữa các số.
const PHONE = /(?:\+84|84|0)(?:[ .-]?\d){9}/g
const TRAILING = /[.,;:!?'"`)\]}>…]$/
const LETTER_OR_DIGIT = /[0-9A-Za-zÀ-ỹ]/
const LINK_BEFORE = /[0-9A-Za-zÀ-ỹ@./_-]/
const EMAIL_BEFORE = /[0-9A-Za-zÀ-ỹ._%+-]/

/** Bỏ dấu câu dính cuối link; giữ dấu `)` khi link có dấu `(` tương ứng (vd. trang Wikipedia). */
function trimLink(raw: string) {
  let link = raw
  while (TRAILING.test(link)) {
    if (link.endsWith(')') && link.split('(').length >= link.split(')').length) break
    link = link.slice(0, -1)
  }
  return link
}

export function messageLinkHref(link: string): string | null {
  const href = /^https?:\/\//i.test(link) ? link : `https://${link}`
  // Phải có tên miền thật sau tiền tố.
  return /^https?:\/\/[^\s/?#.]+(?:\.[^\s/?#.]+)+/i.test(href) || /^https?:\/\/zalo\.me\//i.test(href) ? href : null
}

/** Số điện thoại hợp lệ (đã gọn) hoặc null. */
export function normalizeMessagePhone(raw: string): string | null {
  const digits = raw.replace(/[ .-]/g, '')
  if (/^0[1-9]\d{8}$/.test(digits) || /^02\d{9}$/.test(digits)) return digits
  if (/^\+84[1-9]\d{8}$/.test(digits) || /^\+842\d{9}$/.test(digits)) return digits
  if (/^84[1-9]\d{8}$/.test(digits) || /^842\d{9}$/.test(digits)) return digits
  return null
}

function phoneParts(text: string): MessageTextPart[] {
  const parts: MessageTextPart[] = []
  let last = 0
  for (const match of text.matchAll(PHONE)) {
    const start = match.index ?? 0
    if (start < last) continue
    let raw = match[0]
    // Số cố định 02x có 11 số: lấy thêm một số nếu dãy dài hơn là số cố định hợp lệ.
    const more = /^[ .-]?\d/.exec(text.slice(start + raw.length))?.[0]
    if (more && /^(?:\+?84|0)2/.test(raw.replace(/[ .-]/g, '')) && normalizeMessagePhone(raw + more)) raw += more
    const value = normalizeMessagePhone(raw)
    if (!value) continue
    const before = text[start - 1] ?? '',
      rest = text.slice(start + raw.length)
    // Nằm liền với chữ, số hoặc "+" là một phần của mã, số tiền, đường dẫn: bỏ qua.
    if (before && (LETTER_OR_DIGIT.test(before) || before === '+')) continue
    if (rest && LETTER_OR_DIGIT.test(rest[0])) continue
    // Dấu chấm hoặc gạch rồi số ngay sau: dãy dài hơn (số tài khoản, mã đơn), không phải một số điện thoại.
    if (/^[.-]\d/.test(rest)) continue
    if (start > last) parts.push({ kind: 'text', text: text.slice(last, start) })
    parts.push({ kind: 'phone', text: raw, value })
    last = start + raw.length
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) })
  return parts
}

export function messageTextParts(text: string): MessageTextPart[] {
  const parts: MessageTextPart[] = []
  let last = 0
  const pushText = (chunk: string) => {
    if (chunk) parts.push(...phoneParts(chunk))
  }
  for (const match of text.matchAll(LINK_OR_EMAIL)) {
    const start = match.index ?? 0
    if (start < last) continue
    const before = text[start - 1] ?? ''
    if (match[1]) {
      if (before && LINK_BEFORE.test(before)) continue
      const link = trimLink(match[1]),
        href = messageLinkHref(link)
      if (!href) continue
      pushText(text.slice(last, start))
      parts.push({ kind: 'url', text: link, value: href })
      last = start + link.length
    } else {
      if (before && EMAIL_BEFORE.test(before)) continue
      const email = match[2]
      pushText(text.slice(last, start))
      parts.push({ kind: 'email', text: email, value: email })
      last = start + email.length
    }
  }
  pushText(text.slice(last))
  return parts.length ? parts : [{ kind: 'text', text }]
}

/** Có đoạn nào bấm được không: không có thì nơi hiển thị in chữ như cũ. */
export const hasMessageLinks = (parts: readonly MessageTextPart[]) => parts.some((part) => part.kind !== 'text')

/** Một link YouTube đã nhận ra. `href` là đường link gốc (đã có `https://`). */
export type YoutubeLink =
  | { kind: 'video'; id: string; start: number; href: string }
  | { kind: 'playlist'; id: string; href: string }
  /** Trang kênh: YouTube không cho nhúng, chỉ hiện thẻ tên kênh. `name` lấy từ đường link (vd. "@akabiz"). */
  | { kind: 'channel'; name: string; href: string }

const YOUTUBE_HOST = /^https?:\/\/(?:(?:www|m|music)\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be)(?::\d+)?(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const LIST_ID = /^[A-Za-z0-9_-]{10,64}$/

/** Đọc một tham số của chuỗi truy vấn (không dùng `URL`: Hermes chưa có đủ `searchParams`). */
function queryParam(query: string, name: string): string | null {
  for (const pair of query.replace(/^\?/, '').split('&')) {
    const at = pair.indexOf('=')
    const key = at < 0 ? pair : pair.slice(0, at)
    if (key !== name) continue
    try {
      return decodeURIComponent((at < 0 ? '' : pair.slice(at + 1)).replace(/\+/g, ' '))
    } catch {
      return null
    }
  }
  return null
}

/** "90", "90s", "1m30s", "1h2m3s" → số giây; sai thì 0. */
function startSeconds(raw: string | null): number {
  if (!raw) return 0
  if (/^\d+$/.test(raw)) return Number(raw)
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw)
  if (!match || !match[0]) return 0
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)
}

/**
 * Nhận ra link YouTube: video (`watch?v=`, `youtu.be/`, `/shorts/`, `/live/`, `/embed/`), danh sách phát (`/playlist?list=`)
 * và trang kênh (`/@tên`, `/channel/…`, `/c/…`, `/user/…`). Tên miền phải đúng là YouTube (không nhận `youtube.com.vn.evil`).
 */
export function youtubeLinkOf(href: string): YoutubeLink | null {
  const match = YOUTUBE_HOST.exec(href)
  if (!match) return null
  const host = match[1].toLowerCase()
  const path = match[2] ?? '/'
  const query = match[3] ?? ''
  const segments = path.split('/').filter(Boolean)
  const hash = (match[4] ?? '').replace(/^#/, '')
  const start = startSeconds(queryParam(query, 't') ?? queryParam(query, 'start') ?? queryParam(hash, 't'))
  // `live_stream` (embed/live_stream?channel=…) dài đúng 11 ký tự nhưng không phải mã video.
  const video = (id: string | undefined | null): YoutubeLink | null =>
    id && VIDEO_ID.test(id) && id !== 'live_stream' ? { kind: 'video', id, start, href } : null
  if (host === 'youtu.be') return video(segments[0])
  const [first, second] = segments
  if (!first) return null
  if (first === 'watch') return video(queryParam(query, 'v'))
  if (['shorts', 'live', 'embed', 'v'].includes(first.toLowerCase())) {
    if (first === 'embed' && second === 'videoseries') {
      const list = queryParam(query, 'list')
      return list && LIST_ID.test(list) ? { kind: 'playlist', id: list, href } : null
    }
    return video(second)
  }
  if (first === 'playlist') {
    const list = queryParam(query, 'list')
    return list && LIST_ID.test(list) ? { kind: 'playlist', id: list, href } : null
  }
  if (host !== 'youtube.com') return null
  if (/^@[^/]{1,100}$/.test(first)) {
    let name = first
    try {
      name = decodeURIComponent(first)
    } catch {
      /* giữ nguyên */
    }
    return { kind: 'channel', name, href }
  }
  if (['channel', 'c', 'user'].includes(first) && second) return { kind: 'channel', name: first === 'channel' ? 'Kênh YouTube' : second, href }
  return null
}

/** Khóa để bỏ trùng hai link cùng một video / danh sách / kênh. */
const youtubeKey = (link: YoutubeLink) => (link.kind === 'channel' ? `channel:${link.href.toLowerCase()}` : `${link.kind}:${link.id}`)

/** Các link YouTube của một tin, theo thứ tự xuất hiện, không trùng, tối đa `max` (mặc định 2). */
export function youtubePreviewLinks(text: string, max = 2): YoutubeLink[] {
  const links: YoutubeLink[] = []
  const seen = new Set<string>()
  for (const part of messageTextParts(text)) {
    if (links.length >= max) break
    if (part.kind !== 'url') continue
    const link = youtubeLinkOf(part.value)
    if (!link || seen.has(youtubeKey(link))) continue
    seen.add(youtubeKey(link))
    links.push(link)
  }
  return links
}
