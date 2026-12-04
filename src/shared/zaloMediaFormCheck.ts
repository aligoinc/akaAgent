// Kiểm tệp gửi kèm chiến dịch Zalo lúc lưu (V8, docs/ZALO_VIDEO_SEND_PLAN.md của akaAgent).
// - Tài khoản Zalo trình duyệt (isZaloShowWeb) chỉ gửi được ảnh JPG, JPEG, PNG, WEBP, GIF (zaloRuntimeService của Desktop từ chối mọi tệp
//   khác lúc gửi; engine v2 tạm dừng chiến dịch CFG10, bộ chạy cũ đóng từng người nhận "thất bại"): chặn lưu.
// - Video lớn (trên 20 MB, khi biết dung lượng): gửi chậm và dễ lỗi hơn (7 ngày tới 04/12/2026, VPS 20–32 MB hỏng 5,5%): chỉ nhắc.
// Chọn tệp và đoán loại tệp đúng như bước kiểm CFG10 của lõi engine (validateZaloMessagePhone / validateZaloShare: công tắc "Nhắn tin",
// mediaOption của nội dung nâng cao, campaignMediaSourceHint, isZaloWebSupportedAttachment). Tệp lõi không đoán được đuôi thì đoán như app
// Desktop tải tệp về lúc gửi (getMediaDownloadExtension: đuôi của URL, rồi của tên, rồi theo kiểu MIME, không có thì .bin). So với lõi bằng
// bộ thử lặp scripts/zalo-video-fuzz/form-fuzz.cjs của akaAgent. Chép nguyên văn sang akaAgent src/shared/zaloMediaFormCheck.ts (sửa ở
// WebApp trước).

export const ZALO_BROWSER_MEDIA_ERROR_CODE = 'campaign_zalo_browser_media_unsupported'
export const ZALO_LARGE_VIDEO_WARN_BYTES = 20 * 1024 * 1024
export const ZALO_LARGE_VIDEO_WARNING = 'Video trên 20 MB gửi chậm và dễ lỗi hơn. Nên dùng video nhỏ hơn.'

/** Loại chiến dịch Zalo có bước gửi tin kèm tệp (có luật kiểm CFG10 ở lõi engine). */
export const ZALO_MEDIA_MESSAGE_ACTION_IDS: ReadonlySet<string> = new Set([
  'zalo_message_phone',
  'zalo_message_friend',
  'zalo_message_group',
  'zalo_message_group_member',
  'zalo_message_group_realtime',
  'zalo_message_birthday',
  'zalo_message_remarketing_customer',
  'zalo_message_friend_recommendation'
])

/** Loại luôn gửi tin, không theo công tắc "Nhắn tin" (lõi: nhắn group, friendMessage của nhắn bạn bè / sinh nhật). */
const ALWAYS_MESSAGE_ACTION_IDS: ReadonlySet<string> = new Set(['zalo_message_friend', 'zalo_message_group', 'zalo_message_birthday'])

const WEB_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif'])
const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm', '3gp', 'wmv', 'flv', 'mpeg', 'mpg'])
/** Kiểu MIME lõi dùng để đoán đuôi khi đường dẫn, URL, tên đều không có đuôi (campaignMediaSourceHint). */
const HINT_MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'application/pdf': 'pdf'
}
/** Đuôi app Desktop đặt cho tệp tải về theo kiểu MIME (getRuntimeMediaDownloadExtensionForMimeType, akaAgent src/shared/mediaTypes.ts). */
const DOWNLOAD_MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif', 'video/mp4': '.mp4',
  'video/quicktime': '.mov', 'video/webm': '.webm', 'video/x-msvideo': '.avi', 'video/mpeg': '.mpeg', 'video/x-matroska': '.mkv',
  'video/ogg': '.ogv', 'video/x-ms-wmv': '.wmv', 'video/3gpp': '.3gp', 'video/3gpp2': '.3g2', 'video/mp2t': '.m2ts', 'application/pdf': '.pdf',
  'text/plain': '.txt'
}

export type ZaloFormMediaKind = 'image' | 'video' | 'file'

export interface ZaloMediaFormCheckInput {
  actionId: string | null | undefined
  /** Có tài khoản Zalo trình duyệt (isZaloShowWeb === true) trong các tài khoản chạy chiến dịch. */
  browserAccount: boolean
  imageOption?: string | null
  images?: readonly unknown[] | null
  advancedContentEnabled?: boolean
  advancedContentItems?: readonly unknown[] | null
  /**
   * Công tắc "Nhắn tin" (extraSettings.enableMessage === true). Nhắn bạn bè / group / sinh nhật luôn gửi tin; loại khác (theo SĐT, thành
   * viên nhóm, group thời gian thực, khách hàng cũ, đề xuất Zalo) chỉ gửi tin khi bật. null / không truyền: coi như bật.
   */
  enableMessage?: boolean | null
}

export interface ZaloMediaFormCheck {
  /** Câu chặn lưu (Zalo trình duyệt + tệp không phải ảnh), hoặc null. */
  blockMessage: string | null
  /** Tên tệp không gửi được bằng tài khoản Zalo trình duyệt. */
  browserUnsupported: string[]
  /** Câu nhắc (không chặn lưu). */
  warnings: string[]
  /** Tên video lớn hơn ngưỡng. */
  largeVideos: string[]
}

type MediaRecord = Record<string, unknown>

/** Như lõi: String(giá trị ?? '').trim(). */
function str(value: unknown): string {
  return String(value ?? '').trim()
}

function asRecord(item: unknown): MediaRecord | null {
  return item && typeof item === 'object' && !Array.isArray(item) ? item as MediaRecord : null
}

/** Tệp có nguồn: chuỗi khác rỗng, hoặc có localPath / cloudUrl (hasDeclaredMediaSource của lõi). */
function hasMediaSource(item: unknown): boolean {
  if (typeof item === 'string') return item.trim() !== ''
  const record = asRecord(item)
  return record !== null && (str(record.localPath) !== '' || str(record.cloudUrl) !== '')
}

/** Đuôi tệp (chữ thường, bỏ query / #) của tên, đường dẫn hay URL; ảnh data: lấy theo kiểu ảnh; không có thì '' (zaloMediaExtension của lõi). */
export function zaloFormMediaExtension(name: string): string {
  const path = String(name ?? '').trim().split(/[?#]/, 1)[0] ?? ''
  if (/^data:/i.test(path)) return /^data:image\/(gif|jpe?g|png|webp)[;,]/i.exec(path)?.[1]?.toLowerCase() ?? ''
  const fileName = path.split(/[\\/]/).pop() ?? ''
  const dot = fileName.lastIndexOf('.')
  return dot > 0 && dot < fileName.length - 1 ? fileName.slice(dot + 1).toLowerCase() : ''
}

/** Đường dẫn / tên có đuôi tệp lõi dùng để kiểm (campaignMediaSourceHint): đường dẫn trên máy, rồi URL, rồi tên, rồi MIME; không có thì ''. */
function engineSourceHint(item: unknown): string {
  const hasExt = (value: string): boolean => /\.[a-z0-9]{1,8}$/i.test(value.split(/[?#]/, 1)[0] ?? '')
  if (typeof item === 'string') return item.trim()
  const record = asRecord(item) ?? {}
  const local = str(record.localPath)
  if (local && (local.startsWith('data:') || hasExt(local))) return local
  const cloud = str(record.cloudUrl)
  let cloudPath = ''
  try { cloudPath = cloud ? new URL(cloud).pathname : '' } catch { cloudPath = '' }
  if (cloudPath && hasExt(cloudPath)) return cloudPath
  const name = str(record.name)
  if (name && hasExt(name)) return name
  const mime = str(record.mimeType).toLowerCase()
  return HINT_MIME_EXTENSIONS[mime] ? `${name || 'media'}.${HINT_MIME_EXTENSIONS[mime]}` : ''
}

/** Đuôi như path.extname của Node (bỏ "/" ở cuối; dấu chấm ở đầu tên không tính; có dấu chấm), '' nếu không có. */
function nodeExtension(path: string): string {
  const trimmed = path.replace(/\/+$/, '')
  const base = trimmed.slice(trimmed.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  return base === '..' || dot <= 0 ? '' : base.slice(dot)
}

/** Tệp app Desktop sẽ gửi khi lõi không đoán được đuôi: tải từ URL, đặt đuôi theo URL, rồi tên, rồi MIME, không có thì .bin. */
function downloadedSource(item: unknown): string {
  const record = asRecord(item) ?? {}
  const cloud = str(record.cloudUrl)
  const local = str(record.localPath)
  if (!cloud) return local
  let ext = ''
  try { ext = nodeExtension(new URL(cloud).pathname) } catch { ext = '' }
  if (!ext) ext = nodeExtension(String(record.name || '') || local.split(/[\\/]/).pop() || cloud.split('/').pop()?.split('?')[0] || 'media')
  if (!ext) ext = DOWNLOAD_MIME_EXTENSIONS[String(record.mimeType || '').split(';')[0]!.trim().toLowerCase()] || '.bin'
  return `media${ext}`
}

/** Đuôi như getAttachmentExtension của zaloRuntimeService (dấu chấm ở đầu tên vẫn tính). */
function attachmentExtension(source: string): string {
  const withoutQuery = source.trim().split(/[?#]/, 1)[0] ?? ''
  const fileName = withoutQuery.split(/[\\/]/).pop() || withoutQuery
  const dot = fileName.lastIndexOf('.')
  return dot < 0 || dot === fileName.length - 1 ? '' : fileName.slice(dot + 1).toLowerCase()
}

/** Tài khoản Zalo trình duyệt gửi được (isZaloWebSupportedAttachment): ảnh data: hoặc đuôi JPG, JPEG, PNG, WEBP, GIF. */
function browserSendable(source: string): boolean {
  const trimmed = source.trim()
  if (!trimmed) return false
  if (/^data:image\/(?:gif|jpe?g|png|webp)(?:[;,])/i.test(trimmed)) return true
  return WEB_IMAGE_EXTENSIONS.has(attachmentExtension(trimmed))
}

interface MediaFacts { name: string; kind: ZaloFormMediaKind; browserSendable: boolean; largeVideo: boolean }

function mediaFacts(item: unknown): MediaFacts | null {
  if (!hasMediaSource(item)) return null
  const record = asRecord(item)
  const hint = engineSourceHint(item)
  const source = hint || downloadedSource(item)
  const ext = zaloFormMediaExtension(source)
  const kind: ZaloFormMediaKind = WEB_IMAGE_EXTENSIONS.has(ext) ? 'image' : VIDEO_EXTENSIONS.has(ext) ? 'video' : 'file'
  const fallback = (typeof item === 'string' ? item.trim() : str(record?.localPath) || str(record?.cloudUrl)).split(/[?#]/, 1)[0] ?? ''
  const size = record ? Number(record.sizeBytes) : NaN
  return {
    name: (record ? str(record.name) : '') || fallback.split(/[\\/]/).pop() || fallback || 'media',
    kind,
    browserSendable: browserSendable(source),
    // Như lõi: chỉ khi lõi đoán được đuôi video và biết dung lượng.
    largeVideo: Boolean(hint) && kind === 'video' && Number.isFinite(size) && size > ZALO_LARGE_VIDEO_WARN_BYTES
  }
}

/** Loại tệp theo cách lõi (và app Desktop lúc gửi) đọc; tệp không có nguồn thì null. */
export function zaloFormMediaKind(item: unknown): ZaloFormMediaKind | null {
  return mediaFacts(item)?.kind ?? null
}

/** Chiến dịch có gửi tin không: loại nhắn tin Zalo, và loại có công tắc "Nhắn tin" thì công tắc phải bật. */
export function zaloFormSendsMessage(input: Pick<ZaloMediaFormCheckInput, 'actionId' | 'enableMessage'>): boolean {
  const actionId = typeof input.actionId === 'string' ? input.actionId : ''
  if (!ZALO_MEDIA_MESSAGE_ACTION_IDS.has(actionId)) return false
  return ALWAYS_MESSAGE_ACTION_IDS.has(actionId) || input.enableMessage !== false
}

/**
 * Các tệp chiến dịch có thể gửi, theo đúng cách lõi đọc: nội dung nâng cao thì tệp của các mục có mediaOption 'all' / 'random' (giá trị
 * lạ hoặc thiếu là không gửi tệp); không thì ảnh của chiến dịch khi imageOption khác 'none'. Không xét công tắc "Nhắn tin".
 */
export function zaloFormMediaItems(input: Pick<ZaloMediaFormCheckInput, 'imageOption' | 'images' | 'advancedContentEnabled' | 'advancedContentItems'>): unknown[] {
  if (input.advancedContentEnabled === true) {
    const items: readonly unknown[] = Array.isArray(input.advancedContentItems) ? input.advancedContentItems : []
    return items.flatMap(raw => {
      const item = asRecord(raw)
      if (!item) return []
      const option = String(item.mediaOption || '').trim()
      if (option !== 'all' && option !== 'random') return []
      return Array.isArray(item.mediaItems) ? (item.mediaItems as unknown[]).filter(hasMediaSource) : []
    })
  }
  if (String(input.imageOption || 'all') === 'none') return []
  return Array.isArray(input.images) ? (input.images as unknown[]).filter(hasMediaSource) : []
}

/** Các tệp chiến dịch sẽ gửi: không gửi tin thì không gửi tệp. */
export function zaloFormSentMediaItems(input: ZaloMediaFormCheckInput): unknown[] {
  return zaloFormSendsMessage(input) ? zaloFormMediaItems(input) : []
}

/** Tên các tệp chiến dịch có thể gửi (theo thứ tự), dùng để biết lần lưu có đổi tệp không. */
export function zaloFormMediaNames(input: Pick<ZaloMediaFormCheckInput, 'imageOption' | 'images' | 'advancedContentEnabled' | 'advancedContentItems'>): string[] {
  return zaloFormMediaItems(input).map(item => mediaFacts(item)?.name ?? '')
}

/**
 * Khoá so sánh để biết lần sửa có đổi tệp sẽ gửi, loại chiến dịch, việc gửi tin hoặc loại tài khoản không. Sửa chiến dịch chỉ chặn khi khoá
 * đổi, nên chiến dịch cũ đang lưu sẵn video vẫn sửa được lịch, giới hạn. So theo tên tệp vì API chuẩn hoá lại danh sách tệp khi lưu.
 */
export function zaloMediaFormChangeKey(input: ZaloMediaFormCheckInput): string {
  return JSON.stringify([typeof input.actionId === 'string' ? input.actionId : '', input.browserAccount === true, zaloFormSendsMessage(input),
    zaloFormMediaNames(input)])
}

/** Câu chặn lưu: tạo mới (before null) thì chặn khi có; sửa thì chỉ chặn khi lần lưu đổi khoá so sánh. */
export function zaloMediaSaveBlockMessage(next: ZaloMediaFormCheckInput, before: ZaloMediaFormCheckInput | null): string | null {
  const message = checkZaloMediaForm(next).blockMessage
  if (!message || !before) return message
  return zaloMediaFormChangeKey(next) === zaloMediaFormChangeKey(before) ? null : message
}

function nameList(names: string[]): string {
  const shown = names.slice(0, 3).join(', ')
  return names.length > 3 ? `${shown} và ${names.length - 3} tệp khác` : shown
}

export function checkZaloMediaForm(input: ZaloMediaFormCheckInput): ZaloMediaFormCheck {
  const browserUnsupported: string[] = []
  const unsupportedKinds = new Set<ZaloFormMediaKind>()
  const largeVideos: string[] = []
  for (const item of zaloFormSentMediaItems(input)) {
    const media = mediaFacts(item)
    if (!media) continue
    if (input.browserAccount === true && !media.browserSendable) {
      browserUnsupported.push(media.name)
      unsupportedKinds.add(media.kind)
    }
    if (media.largeVideo) largeVideos.push(media.name)
  }
  const unsupported = Array.from(new Set(browserUnsupported))
  const large = Array.from(new Set(largeVideos))
  const label = unsupportedKinds.size === 1 && unsupportedKinds.has('video') ? 'video' : 'tệp'
  return {
    blockMessage: unsupported.length > 0
      ? `Tài khoản Zalo trình duyệt chỉ gửi được ảnh JPG, PNG, WEBP hoặc GIF. Bỏ ${label} ${nameList(unsupported)}, hoặc chọn tài khoản Zalo đăng nhập bằng QR.`
      : null,
    browserUnsupported: unsupported,
    warnings: large.length > 0 ? [ZALO_LARGE_VIDEO_WARNING] : [],
    largeVideos: large
  }
}
