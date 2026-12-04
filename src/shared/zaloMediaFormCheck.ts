// Kiểm tệp gửi kèm chiến dịch Zalo lúc lưu (V8, docs/ZALO_VIDEO_SEND_PLAN.md của akaAgent).
// - Tài khoản Zalo trình duyệt chỉ gửi được ảnh JPG, JPEG, PNG, WEBP, GIF (zaloRuntimeService của Desktop từ chối mọi tệp khác lúc gửi; engine
//   v2 tạm dừng chiến dịch CFG10, bộ chạy cũ đóng từng người nhận "thất bại"): chặn lưu.
// - Video lớn (trên 20 MB, khi biết dung lượng): gửi chậm và dễ lỗi hơn (7 ngày tới 04/12/2026, VPS 20–32 MB hỏng 5,5%): chỉ nhắc.
// Chọn tệp theo đúng cách bộ chạy đọc (validateZaloMessagePhone của lõi engine): nội dung nâng cao thì tệp của các mục có mediaOption khác
// 'none'; không thì ảnh của chiến dịch khi imageOption khác 'none'. Chép nguyên văn sang akaAgent src/shared/zaloMediaFormCheck.ts (sửa ở
// WebApp trước).

export const ZALO_BROWSER_MEDIA_ERROR_CODE = 'campaign_zalo_browser_media_unsupported'
export const ZALO_LARGE_VIDEO_WARN_BYTES = 20 * 1024 * 1024
export const ZALO_LARGE_VIDEO_WARNING = 'Video trên 20 MB gửi chậm và dễ lỗi hơn. Nên dùng video nhỏ hơn.'

/** Loại chiến dịch Zalo có bước gửi tin kèm tệp. */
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

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif'])
const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm', '3gp', 'wmv', 'flv', 'mpeg', 'mpg'])

export type ZaloFormMediaKind = 'image' | 'video' | 'file'

interface MediaItemLike { mediaOption?: string | null; mediaItems?: readonly unknown[] | null }

export interface ZaloMediaFormCheckInput {
  actionId: string | null | undefined
  /** Có tài khoản Zalo trình duyệt trong các tài khoản chạy chiến dịch (Zalo Server không tính). */
  browserAccount: boolean
  imageOption?: string | null
  images?: readonly unknown[] | null
  advancedContentEnabled?: boolean
  advancedContentItems?: readonly MediaItemLike[] | null
  /** Nhắn theo SĐT: chỉ gửi tin khi bật "Nhắn tin" (enableMessage); loại khác luôn gửi tin. */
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

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Đuôi tệp (chữ thường, bỏ query / #) của tên, đường dẫn hay URL; ảnh data: lấy theo kiểu ảnh; không có thì ''. */
export function zaloFormMediaExtension(name: string): string {
  const path = String(name ?? '').trim().split(/[?#]/, 1)[0] ?? ''
  if (/^data:/i.test(path)) return /^data:image\/(gif|jpe?g|png|webp)[;,]/i.exec(path)?.[1]?.toLowerCase() ?? ''
  const fileName = path.split(/[\\/]/).pop() ?? ''
  const dot = fileName.lastIndexOf('.')
  return dot > 0 && dot < fileName.length - 1 ? fileName.slice(dot + 1).toLowerCase() : ''
}

/** Tệp có nguồn (chuỗi khác rỗng, hoặc có localPath / cloudUrl) như hasDeclaredMediaSource của lõi; không thì null. */
function mediaSource(item: unknown): { name: string; sources: string[]; sizeBytes: number | null; mimeType: string } | null {
  if (typeof item === 'string') {
    const value = item.trim()
    return value ? { name: value.split(/[\\/]/).pop() || value, sources: [value], sizeBytes: null, mimeType: '' } : null
  }
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null
  const record = item as Record<string, unknown>
  const localPath = text(record.localPath)
  const cloudUrl = text(record.cloudUrl)
  if (!localPath && !cloudUrl) return null
  const name = text(record.name) || (localPath || cloudUrl).split(/[?#]/, 1)[0]!.split(/[\\/]/).pop() || 'media'
  const size = Number(record.sizeBytes)
  return {
    name, sources: [text(record.name), localPath, cloudUrl].filter(Boolean),
    sizeBytes: Number.isFinite(size) && size > 0 ? size : null, mimeType: text(record.mimeType).toLowerCase()
  }
}

/** Loại tệp theo đuôi (tên trước, rồi đường dẫn, rồi URL); không có đuôi thì theo kiểu MIME; không biết thì là tệp. */
export function zaloFormMediaKind(item: unknown): ZaloFormMediaKind | null {
  const media = mediaSource(item)
  if (!media) return null
  for (const source of media.sources) {
    const ext = zaloFormMediaExtension(source)
    if (!ext) continue
    return IMAGE_EXTENSIONS.has(ext) ? 'image' : VIDEO_EXTENSIONS.has(ext) ? 'video' : 'file'
  }
  if (/^image\/(gif|jpe?g|png|webp)$/.test(media.mimeType)) return 'image'
  if (media.mimeType.startsWith('video/')) return 'video'
  return 'file'
}

/** Các tệp chiến dịch sẽ gửi, theo đúng cách bộ chạy đọc. */
export function zaloFormMediaItems(input: Pick<ZaloMediaFormCheckInput, 'imageOption' | 'images' | 'advancedContentEnabled' | 'advancedContentItems'>): unknown[] {
  if (input.advancedContentEnabled === true) {
    return (input.advancedContentItems ?? [])
      .filter(item => String(item?.mediaOption ?? 'all') !== 'none')
      .flatMap(item => [...(item?.mediaItems ?? [])])
      .filter(item => mediaSource(item) !== null)
  }
  if (String(input.imageOption || 'all') === 'none') return []
  return [...(input.images ?? [])].filter(item => mediaSource(item) !== null)
}

/** Tên các tệp chiến dịch sẽ gửi (theo thứ tự), dùng để biết lần lưu có đổi tệp không. */
export function zaloFormMediaNames(input: Pick<ZaloMediaFormCheckInput, 'imageOption' | 'images' | 'advancedContentEnabled' | 'advancedContentItems'>): string[] {
  return zaloFormMediaItems(input).map(item => mediaSource(item)?.name ?? '')
}

/**
 * Khoá so sánh để biết lần sửa có đổi tệp sẽ gửi, loại chiến dịch, cách nhắn hoặc loại tài khoản không. Sửa chiến dịch chỉ chặn khi khoá
 * đổi, nên chiến dịch cũ đang lưu sẵn video vẫn sửa được lịch, giới hạn. So theo tên tệp vì API chuẩn hoá lại danh sách tệp khi lưu.
 */
export function zaloMediaFormChangeKey(input: ZaloMediaFormCheckInput): string {
  return JSON.stringify([String(input.actionId || ''), input.browserAccount === true, input.enableMessage ?? null, zaloFormMediaNames(input)])
}

/** Câu chặn lưu: tạo mới (before null) thì chặn khi có; sửa thì chỉ chặn khi lần lưu đổi khoá so sánh. */
export function zaloMediaSaveBlockMessage(next: ZaloMediaFormCheckInput, before: ZaloMediaFormCheckInput | null): string | null {
  const message = checkZaloMediaForm(next).blockMessage
  if (!message || !before) return message
  return zaloMediaFormChangeKey(next) === zaloMediaFormChangeKey(before) ? null : message
}

function uniqueNames(names: string[]): string[] {
  return Array.from(new Set(names))
}

function nameList(names: string[]): string {
  const shown = names.slice(0, 3).join(', ')
  return names.length > 3 ? `${shown} và ${names.length - 3} tệp khác` : shown
}

export function checkZaloMediaForm(input: ZaloMediaFormCheckInput): ZaloMediaFormCheck {
  const none: ZaloMediaFormCheck = { blockMessage: null, browserUnsupported: [], warnings: [], largeVideos: [] }
  const actionId = String(input.actionId || '')
  if (!ZALO_MEDIA_MESSAGE_ACTION_IDS.has(actionId)) return none
  if (actionId === 'zalo_message_phone' && input.enableMessage === false) return none
  const items = zaloFormMediaItems(input)
  if (items.length === 0) return none
  const browserUnsupported: string[] = []
  const unsupportedKinds = new Set<ZaloFormMediaKind>()
  const largeVideos: string[] = []
  for (const item of items) {
    const media = mediaSource(item)
    const kind = zaloFormMediaKind(item)
    if (!media || !kind) continue
    if (input.browserAccount && kind !== 'image') {
      browserUnsupported.push(media.name)
      unsupportedKinds.add(kind)
    }
    if (kind === 'video' && media.sizeBytes !== null && media.sizeBytes > ZALO_LARGE_VIDEO_WARN_BYTES) largeVideos.push(media.name)
  }
  const unsupported = uniqueNames(browserUnsupported)
  const large = uniqueNames(largeVideos)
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
