/**
 * Tệp đính kèm của tin nhắn Zalo, tách từ bộ chạy Desktop/VPS (campaignScheduler.ts): chọn media của chiến dịch
 * (resolveCampaignMediaForIndex + resolveMediaSelection, phần không có I/O), thứ tự gửi chữ/tệp (dispatchZaloMessage) và
 * đổi lỗi "hàng rào media" (CampaignMediaExecution, chung Desktop và runtime Fly) thành tín hiệu. Tải/đọc tệp là việc của
 * cổng (prepareMedia). Đặc tả: docs/engine-v2-specs/zalo-media.md.
 */
import type { Signal } from '../contracts.js'
import { ZaloPortError } from './common.js'

type JsonObject = Record<string, unknown>

/** Một mục media đã lưu (CampaignMediaInput): chuỗi cũ (đường dẫn, URL, data:) hoặc ảnh chụp tệp. */
export type CampaignMediaItem = string | {
  name?: string | null
  localPath?: string | null
  cloudUrl?: string | null
  mimeType?: string | null
  sizeBytes?: number | null
  provider?: string | null
}

/** Loại tệp gửi qua Zalo: ảnh (zca-js tải lên xong là có, không chờ "tải xong"), video, tệp khác (đều phải chờ "tải xong"). */
export type ZaloMediaKind = 'image' | 'video' | 'file'

/** Tệp đã sẵn sàng gửi: tên để ghi lịch sử, ref do cổng giữ (đường dẫn trên máy, hay { sourceUrl, fileName } cho Fly). */
export interface ZaloMediaFile {
  name: string
  ref: unknown
  /** Loại theo đuôi của tệp thật sẽ gửi (nơi chạy biết rõ hơn tên lưu, ví dụ data:image/…). Không có thì lõi đoán theo tên. */
  kind?: ZaloMediaKind
  /**
   * Tên (hoặc đường dẫn) tệp đúng như zca-js sẽ nhận, khi khác tên lưu: runtime Fly lấy đuôi trong URL trước tên lưu. Không có thì lõi
   * dùng ref nếu là chuỗi (Desktop: đường dẫn tệp trên máy), còn lại tên lưu. Chỉ dùng để biết zca-js có cho chữ làm chú thích không.
   */
  uploadName?: string
  /** Dung lượng (byte) và thời gian tải tệp từ kho về (ms) nếu nơi chạy biết; chỉ để ghi bản ghi kỹ thuật `media`. */
  bytes?: number | null
  downloadMs?: number | null
}

/** Ảnh zca-js gửi không cần chờ "tải xong" (ZALO_ATTACHMENT_EXTENSIONS_WITHOUT_UPLOAD_CALLBACK của Desktop, runtime Fly như vậy). */
const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif'])
const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm', '3gp', 'wmv', 'flv', 'mpeg', 'mpg'])

/** Đuôi tệp (chữ thường, bỏ query / #) của tên, đường dẫn hay URL; không có thì ''. */
export function zaloMediaExtension(name: string): string {
  const path = String(name ?? '').trim().split(/[?#]/, 1)[0] ?? ''
  if (/^data:/i.test(path)) return /^data:image\/(gif|jpe?g|png|webp)[;,]/i.exec(path)?.[1]?.toLowerCase() ?? ''
  const fileName = path.split(/[\\/]/).pop() ?? ''
  const dot = fileName.lastIndexOf('.')
  return dot > 0 && dot < fileName.length - 1 ? fileName.slice(dot + 1).toLowerCase() : ''
}

export function zaloMediaKind(name: string): ZaloMediaKind {
  const ext = zaloMediaExtension(name)
  return IMAGE_EXTENSIONS.has(ext) ? 'image' : VIDEO_EXTENSIONS.has(ext) ? 'video' : 'file'
}

/** Loại một tệp: kind cổng đã biết, rồi theo tên zca-js thật sự nhận (uploadName, Fly đặt theo đuôi URL), rồi theo tên hiển thị. */
export function zaloMediaFileKind(file: Pick<ZaloMediaFile, 'name' | 'kind' | 'uploadName'>): ZaloMediaKind {
  return file.kind ?? zaloMediaKind(file.uploadName ?? file.name)
}

/** Đuôi tệp như zca-js đọc (utils.getFileExtension = path.extname(...).slice(1)): giữ nguyên hoa thường, tên bắt đầu bằng dấu chấm không có đuôi. */
export function zcaFileExtension(name: string): string {
  const base = String(name ?? '').split(/[\\/]/).pop() ?? ''
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1) : ''
}

const ZCA_CAPTION_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp'])

/**
 * zca-js (sendMessage.js:432 canBeDesc) chỉ gửi chữ làm chú thích, tức chung một tin với tệp, khi tin có đúng 1 tệp đuôi jpg / jpeg / png /
 * webp viết thường theo tên tệp nó nhận; tệp khác (video, tệp thường, gif, ảnh đuôi viết hoa như .JPG) thì nó gửi chữ trước rồi mới tải
 * tệp lên. Lõi dựa vào đây để tách chữ gửi sau tệp (V6 cách A), không dựa vào loại tệp (zaloMediaKind không phân biệt hoa thường).
 */
export function zaloMediaCaptionable(file: Pick<ZaloMediaFile, 'name' | 'ref' | 'uploadName'>): boolean {
  const name = file.uploadName ?? (typeof file.ref === 'string' ? file.ref : file.name)
  return ZCA_CAPTION_EXTENSIONS.has(zcaFileExtension(name))
}

/** Loại chung của một tin nhiều tệp: có video là video, có tệp khác là tệp, còn lại ảnh (V9: câu "giao một phần" theo loại tệp). */
export function zaloMediaKindOf(files: readonly Pick<ZaloMediaFile, 'name' | 'kind' | 'uploadName'>[]): ZaloMediaKind {
  const kinds = new Set(files.map(zaloMediaFileKind))
  return kinds.has('video') ? 'video' : kinds.has('file') ? 'file' : 'image'
}

/** Chữ chỉ loại tệp trong câu cho khách. */
export function zaloMediaKindLabel(files: readonly Pick<ZaloMediaFile, 'name' | 'kind' | 'uploadName'>[]): 'video' | 'tệp' | 'ảnh' {
  const kind = zaloMediaKindOf(files)
  return kind === 'video' ? 'video' : kind === 'file' ? 'tệp' : 'ảnh'
}

/** Như hasDeclaredMediaSource (CS:17774): chuỗi không rỗng, hoặc ảnh chụp có localPath / cloudUrl. */
export function hasDeclaredMediaSource(item: unknown): item is CampaignMediaItem {
  if (typeof item === 'string') return item.trim() !== ''
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false
  const value = item as { localPath?: unknown; cloudUrl?: unknown }
  return String(value.localPath ?? '').trim() !== '' || String(value.cloudUrl ?? '').trim() !== ''
}

/** Như getCampaignMediaName (CS:17859): tên ảnh chụp, không thì tên tệp của đường dẫn / URL, không thì "media". */
export function campaignMediaName(item: CampaignMediaItem): string {
  if (typeof item === 'string') return item.split(/[\\/]/).pop() || item || 'media'
  return item?.name ||
    item?.localPath?.split(/[\\/]/).pop() ||
    item?.cloudUrl?.split('/').pop()?.split('?')[0] ||
    'media'
}

/**
 * Media gửi kèm một tin, nội dung cơ bản (không phải nội dung nâng cao): imageOption mặc định 'all' (extra.imageOption || 'all'),
 * randomImageCount mặc định 3; 'none' → không gửi tệp; 'random' → bốc lại mỗi lần gửi như Desktop
 * ([...declared].sort(() => 0.5 - random()).slice(0, max(1, count))). Media không phụ thuộc biến thể chữ.
 */
export function selectZaloCampaignMedia(campaign: { images?: readonly unknown[] | null; extraSettings: JsonObject },
  random: () => number = Math.random): CampaignMediaItem[] {
  const extra = campaign.extraSettings
  const option = String(extra.imageOption || 'all')
  if (option === 'none') return []
  const declared = (Array.isArray(campaign.images) ? campaign.images : []).filter(hasDeclaredMediaSource)
  if (option !== 'random') return declared
  const count = Math.max(1, Number(extra.randomImageCount || 3) || 1)
  return [...declared].sort(() => 0.5 - random()).slice(0, count)
}

/**
 * Đường dẫn/tên có đuôi tệp của một mục media, gần với tệp Desktop sẽ gửi (đường dẫn trên máy; tệp tải từ cloud lấy đuôi theo
 * URL, rồi tên, rồi MIME). Không xác định được đuôi thì '' (luật kiểm cấu hình bỏ qua, lỗi lúc gửi vẫn được bắt).
 */
export function campaignMediaSourceHint(item: CampaignMediaItem): string {
  const hasExt = (value: string): boolean => /\.[a-z0-9]{1,8}$/i.test(value.split(/[?#]/, 1)[0] ?? '')
  if (typeof item === 'string') return item.trim()
  const local = String(item?.localPath ?? '').trim()
  if (local && (local.startsWith('data:') || hasExt(local))) return local
  const cloud = String(item?.cloudUrl ?? '').trim()
  let cloudPath = ''
  try { cloudPath = cloud ? new URL(cloud).pathname : '' } catch { cloudPath = '' }
  if (cloudPath && hasExt(cloudPath)) return cloudPath
  const name = String(item?.name ?? '').trim()
  if (name && hasExt(name)) return name
  const mime = String(item?.mimeType ?? '').trim().toLowerCase()
  const fromMime: Record<string, string> = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
    'video/mp4': 'mp4', 'application/pdf': 'pdf' }
  return fromMime[mime] ? `${name || 'media'}.${fromMime[mime]}` : ''
}

/** Có media sẽ gửi (dùng để chọn hạn giờ bước gửi và luật kiểm cấu hình), không bốc ngẫu nhiên. */
export function campaignDeclaresMedia(campaign: { images?: readonly unknown[] | null; extraSettings: JsonObject }): boolean {
  return String(campaign.extraSettings.imageOption || 'all') !== 'none'
    && (Array.isArray(campaign.images) ? campaign.images : []).some(hasDeclaredMediaSource)
}

export type ZaloSendSequence = 'content_only' | 'combined' | 'media_only' | 'media_then_content' | 'content_then_media'
export interface ZaloSendCall { kind: 'media' | 'text' | 'combined'; stepKey: 'send_media' | 'send_content' | 'send_combined' }

/**
 * Thứ tự gửi như dispatchZaloMessage (CS:15555): ≥ 2 tệp → album rồi chữ; 1 tệp + chữ định dạng → chữ rồi tệp; 1 tệp còn lại →
 * một lần (chữ làm chú thích); không tệp → chỉ chữ. stepKey như bộ chạy cũ của Fly (khoá chống gửi trùng của lệnh giữ nguyên).
 *
 * separateText (V6 cách A, anh chốt 04/12/2026): 1 tệp zca-js không cho làm chú thích (zaloMediaCaptionable: video, tệp thường, gif,
 * ảnh đuôi viết hoa) + chữ thường thì tệp trước rồi chữ, như tin nhiều tệp. Gửi chung một lần thì zca-js tự gửi chữ trước rồi mới tải tệp
 * lên (sendMessage.js:433), nên tải lên treo là người nhận đã có chữ mà app chỉ biết "không rõ". Lời gọi gửi tệp KHÔNG kèm chữ (T7): kèm
 * chữ thì zca-js lại gửi chữ trước, chữ tới hai lần.
 */
export function planZaloSend(input: { fileCount: number; hasText: boolean; formatted: boolean; separateText?: boolean }): { sequence: ZaloSendSequence; calls: ZaloSendCall[] } {
  const media: ZaloSendCall = { kind: 'media', stepKey: 'send_media' }
  const text: ZaloSendCall = { kind: 'text', stepKey: 'send_content' }
  if (input.fileCount >= 2) return input.hasText ? { sequence: 'media_then_content', calls: [media, text] } : { sequence: 'media_only', calls: [media] }
  if (input.fileCount === 1) {
    if (input.formatted) return input.hasText ? { sequence: 'content_then_media', calls: [text, media] } : { sequence: 'media_only', calls: [media] }
    if (input.separateText === true && input.hasText) return { sequence: 'media_then_content', calls: [media, text] }
    return { sequence: input.hasText ? 'combined' : 'media_only', calls: [{ kind: 'combined', stepKey: 'send_combined' }] }
  }
  return { sequence: 'content_only', calls: [text] }
}

/** Mã lỗi của hàng rào media (CampaignMediaExecution, CME:14-28, 120-128), giống nhau trên Desktop và runtime Fly. */
const FENCE_TIMEOUT = 'campaign_media_timeout'
const FENCE_NOT_SENT = new Set(['campaign_runtime_unavailable'])
const FENCE_UNKNOWN = new Set([FENCE_TIMEOUT, 'command_result_unknown'])
/**
 * Mã nội bộ khi hàng rào xác nhận chưa gửi gì (V1 / V3): NET01 (anh chốt 04/12/2026 dùng lại NET01, không thêm mã). Phải ghi thẳng vào
 * tín hiệu: luật V495 xếp fly_command / campaign_media_timeout là UNK01 ở mọi pha, hàm phân loại V698 lấy errorCode trước mọi luật.
 */
export const ZALO_MEDIA_NOT_SENT_ERROR_CODE = 'err_network_offline'

/**
 * Lỗi hàng rào media → tín hiệu chung cho hai nơi chạy (luật V495 của nhóm fly_command): tác vụ đã đóng thì chưa gửi gì
 * (before_send); quá giờ / phiên dừng giữa chừng thì không rõ đã tới (in_flight, không gửi lại). Không phải lỗi hàng rào → null.
 *
 * notSent (V1 / V3): hàng rào của chính lần gửi xác nhận hết hạn / kết nối nghe đóng khi CHƯA có yêu cầu Zalo nào ngoài tải tệp lên
 * (T1, T2 của docs/ZALO_VIDEO_SEND_PLAN.md mục 3.3). Chỉ áp cho mã hết hạn; phiên dừng (command_result_unknown) luôn là không rõ.
 */
export function mediaFenceError(error: unknown, options: { notSent?: boolean } = {}): ZaloPortError | null {
  const code = String((error as { code?: unknown } | null)?.code ?? '').trim()
  if (!FENCE_NOT_SENT.has(code) && !FENCE_UNKNOWN.has(code)) return null
  const message = (error instanceof Error ? error.message : String(error ?? '')).trim() || code
  if (options.notSent === true && code === FENCE_TIMEOUT) {
    return new ZaloPortError(message, { code, phase: 'before_send',
      signal: { kind: 'fly_command', code, errorCode: ZALO_MEDIA_NOT_SENT_ERROR_CODE, message } })
  }
  const signal: Signal = { kind: 'fly_command', code, message }
  return FENCE_UNKNOWN.has(code)
    ? new ZaloPortError(message, { code, signal, phase: 'in_flight', evidence: { deliveryState: 'unknown' } })
    : new ZaloPortError(message, { code, signal, phase: 'before_send' })
}

/** Lỗi gửi tệp mà hàng rào đã xác nhận chưa gửi gì (V1 / V3): lõi được thử lại tại chỗ một lần (V5, T5). */
export function isZaloMediaNotSent(error: unknown): error is ZaloPortError {
  return error instanceof ZaloPortError && error.phase === 'before_send' && error.signal.kind === 'fly_command' &&
    error.signal.code === FENCE_TIMEOUT && error.signal.errorCode === ZALO_MEDIA_NOT_SENT_ERROR_CODE
}

/**
 * Số đo một lần gửi tệp qua hàng rào media (nơi chạy đo, lõi ghép vào bản ghi kỹ thuật `media`, mục 3.4 của phương án). Thời gian đo
 * bằng đồng hồ đơn điệu. stage: bước cuối cùng đã tới (upload: đang tải tệp lên; wait_file_done: tải xong, chờ Zalo báo "tải xong";
 * send: đã có yêu cầu gửi; done: xong).
 */
export interface ZaloMediaCallStats {
  stage: 'upload' | 'wait_file_done' | 'send' | 'done'
  zaloRequestStarted: boolean
  uploads?: number
  uploadMs?: number | null
  fileDoneWaitMs?: number | null
  /** V2: số lần "tải xong" tới trước khi zca-js đăng ký chờ, đã dùng lại. */
  earlyFileDone?: number
  /** V3: lần gửi bị cắt vì kết nối nghe của Zalo đóng khi đang chờ "tải xong". */
  listenerClosed?: boolean
  elapsedMs?: number
  timeoutMs?: number
}

/** Hạn hàng rào của một lần gửi tệp (Desktop ZALO_FILE_MESSAGE_SEND_TIMEOUT_MS, runtime Fly như vậy) và của một lần gửi chữ. */
export const ZALO_MEDIA_FENCE_TIMEOUT_MS = 180_000
export const ZALO_TEXT_SEND_TIMEOUT_MS = 90_000
/** Khoảng dư giữa các mức hạn (T3: hàng rào < hạn bước < hạn chờ lệnh, cách nhau ít nhất 30 giây). */
export const ZALO_MEDIA_RETRY_MARGIN_MS = 30_000
/** Hạn bước gửi cộng thêm để đủ chỗ cho một lần thử lại tại chỗ (V5): một hàng rào tệp + khoảng dư. */
export const ZALO_MEDIA_RETRY_ALLOWANCE_MS = ZALO_MEDIA_FENCE_TIMEOUT_MS + ZALO_MEDIA_RETRY_MARGIN_MS

/**
 * Mã Zalo 127 khi nhắn người lạ phụ thuộc khoảng cách tới tin người lạ gửi được trước đó: dưới 300 giây 8–19%, từ 360 giây gần như không còn
 * (đo 26/11 → 12/12/2026, 348.751 lượt); gửi lại sau 5–30 phút 16/16 lượt được. Album đã tới mà chữ bị 127 thì chờ chừng này rồi gửi lại chữ.
 */
export const ZALO_TEXT_RESEND_WAIT_MS = 360_000
const VN_OFFSET_MS = 7 * 3_600_000
/** Khách cài giờ dừng trong ngày; không cài thì lượt chạy dừng 23:59 (claim: least(daily_stop_time, 23:59)). */
const DAY_END_SECONDS = 23 * 3600 + 59 * 60

/** Chờ waitMs xong vẫn còn trong giờ chạy của ngày hôm nay (giờ Việt Nam), tức gửi nốt lúc đó không rơi ra ngoài giờ khách cài. */
export function withinDispatchDay(now: Date, waitMs: number, dailyStopTime: string | null | undefined): boolean {
  const vn = new Date(now.getTime() + VN_OFFSET_MS)
  const seconds = vn.getUTCHours() * 3600 + vn.getUTCMinutes() * 60 + vn.getUTCSeconds()
  const stop = /^(\d{1,2}):(\d{2})/.exec(String(dailyStopTime ?? '').trim())
  const cutoff = stop ? Math.min(Number(stop[1]) * 3600 + Number(stop[2]) * 60, DAY_END_SECONDS) : DAY_END_SECONDS
  return Number.isFinite(seconds) && seconds + waitMs / 1000 < cutoff
}

/**
 * Không dùng được tệp media (không tải được, đường dẫn mất, Zalo Server chỉ có tệp trên máy…): chưa gửi gì. Mã CFG01 (tạm dừng chiến dịch
 * một lần, data về hàng đợi) trên cả hai nơi chạy, câu giữ nguyên câu của Desktop/Fly. Nơi chạy biết tệp chỉ có trên máy mà không còn thì
 * truyền mã CFG20 (err_media_local_file_missing, V575, cùng cách xử lý); mặc định CFG01.
 */
export function mediaUnavailableError(message: string, errorCode = 'err_media_file_missing'): ZaloPortError {
  return new ZaloPortError(message, {
    code: 'media_unavailable',
    signal: { kind: 'engine', code: 'media_unavailable', errorCode, message },
    phase: 'before_send'
  })
}

/**
 * Công tắc gửi tệp (V10): dòng `auto_system_settings` `zalo.media_send`, giá trị JSON như {"retryInPlace": true, "earlyFileDone": true,
 * "listenerCloseCut": true, "resendText": true}. Thiếu dòng, dòng tắt (is_active false), giá trị đọc không được hay thiếu khoá đều là BẬT; chỉ `false` mới
 * tắt phần đó. Desktop / App Server và worker Fly đọc cùng một dòng, tối đa 5 phút một lần, chỉ khi có lượt gửi tệp.
 */
export const ZALO_MEDIA_SEND_SETTING_KEY = 'zalo.media_send'
export const ZALO_MEDIA_SEND_SETTING_TTL_MS = 5 * 60_000
export interface ZaloMediaSendSwitches {
  /** V5: thử lại tại chỗ một lần khi hàng rào xác nhận chưa gửi gì. */
  retryInPlace: boolean
  /** V2: "file_done" đến trước khi zca-js đăng ký chờ thì giữ lại cho lần chờ đó. */
  earlyFileDone: boolean
  /** V3: kết nối nghe đóng khi đang chờ "file_done" (chưa gửi gì) thì dừng ngay, báo chưa gửi. */
  listenerCloseCut: boolean
  /** Nhắn người lạ: tệp đã tới mà phần chữ bị Zalo từ chối 127 thì chờ ZALO_TEXT_RESEND_WAIT_MS rồi gửi lại riêng phần chữ một lần. */
  resendText: boolean
}
export const ZALO_MEDIA_SEND_DEFAULT_SWITCHES: Readonly<ZaloMediaSendSwitches> = Object.freeze({
  retryInPlace: true, earlyFileDone: true, listenerCloseCut: true, resendText: true
})

export function parseZaloMediaSendSwitches(row: { value?: unknown; is_active?: unknown } | null | undefined): ZaloMediaSendSwitches {
  const switches = { ...ZALO_MEDIA_SEND_DEFAULT_SWITCHES }
  if (!row || row.is_active === false) return switches
  let value: unknown = row.value
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return switches
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return switches
  const record = value as Record<string, unknown>
  for (const key of Object.keys(switches) as Array<keyof ZaloMediaSendSwitches>) {
    if (record[key] === false) switches[key] = false
  }
  return switches
}

/** Các phần đang tắt, ghi vào bản ghi `media` để số đo không lẫn (mục 3.4). */
export function disabledZaloMediaSwitches(switches: ZaloMediaSendSwitches): string[] {
  return (Object.keys(switches) as Array<keyof ZaloMediaSendSwitches>).filter(key => !switches[key])
}
