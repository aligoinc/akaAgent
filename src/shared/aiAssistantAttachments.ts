/**
 * Trợ lý aka: ảnh và tệp khách gửi kèm tin (docs/AKA_ASSISTANT_ATTACHMENTS.md). Phần dùng chung cho API, Web và app: loại tệp
 * được nhận, cỡ tối đa, chữ ký của tệp, dạng dữ liệu của bước xin vé và bước báo đã tải xong. Không model nào đọc ảnh hay tệp lúc
 * khách gửi, app và máy chủ cũng không đọc nội dung: bộ trả lời (Claude Code) tự mở bản gốc khi làm việc (người dùng chốt
 * 19/11/2026). Không import gì ngoài `aiAssistant.ts` cùng gói, không dùng DOM hay Node.
 */
import {
  AI_ASSISTANT_ATTACHMENT_KINDS, AI_ASSISTANT_MAX_ATTACHMENTS_PER_MESSAGE, AiAssistantContractError, type AiAssistantAttachmentKind
} from './aiAssistant.js'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
const MB = 1024 * 1024

export interface AiAssistantAttachmentType {
  kind: AiAssistantAttachmentKind
  /** Đuôi tệp chuẩn, không có dấu chấm. */
  extension: string
  /** Kiểu nội dung ghi vào kho; lấy theo đuôi tệp, không tin kiểu do máy khách khai. */
  mimeType: string
}

const TYPE_BY_EXTENSION: Record<string, { kind: AiAssistantAttachmentKind; mimeType: string; extension?: string }> = {
  png: { kind: 'image', mimeType: 'image/png' },
  jpg: { kind: 'image', mimeType: 'image/jpeg' },
  jpeg: { kind: 'image', mimeType: 'image/jpeg', extension: 'jpg' },
  webp: { kind: 'image', mimeType: 'image/webp' },
  pdf: { kind: 'document', mimeType: 'application/pdf' },
  docx: { kind: 'document', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  txt: { kind: 'document', mimeType: 'text/plain' },
  md: { kind: 'document', mimeType: 'text/markdown' },
  xlsx: { kind: 'spreadsheet', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  xls: { kind: 'spreadsheet', mimeType: 'application/vnd.ms-excel' },
  csv: { kind: 'spreadsheet', mimeType: 'text/csv' },
  mp4: { kind: 'video', mimeType: 'video/mp4' },
  mov: { kind: 'video', mimeType: 'video/quicktime' },
  mp3: { kind: 'audio', mimeType: 'audio/mpeg' },
  m4a: { kind: 'audio', mimeType: 'audio/mp4' },
  wav: { kind: 'audio', mimeType: 'audio/wav' }
}

/** Cỡ tối đa theo loại. Ảnh là cỡ SAU khi máy khách đã thu nhỏ. */
export const AI_ASSISTANT_ATTACHMENT_MAX_BYTES: Record<AiAssistantAttachmentKind, number> = {
  image: 5 * MB, document: 10 * MB, spreadsheet: 10 * MB, video: 25 * MB, audio: 25 * MB
}
/** Ảnh gốc lớn hơn mức này thì máy khách không thu nhỏ nữa mà báo lỗi ngay. */
export const AI_ASSISTANT_IMAGE_SOURCE_MAX_BYTES = 30 * MB
/** Cạnh dài tối đa của ảnh sau khi máy khách thu nhỏ (đủ để đọc chữ trong ảnh chụp màn hình, tải lên nhanh). */
export const AI_ASSISTANT_IMAGE_MAX_EDGE = 2048
/** Thuộc tính `accept` của ô chọn tệp. `image/*` để bảng chọn của điện thoại có sẵn mục chụp ảnh và thư viện ảnh. */
export const AI_ASSISTANT_ATTACHMENT_ACCEPT = 'image/*,.pdf,.docx,.txt,.md,.csv,.xlsx,.xls,.mp4,.mov,.mp3,.m4a,.wav,video/mp4,video/quicktime,audio/mpeg,audio/mp4,audio/wav'

export function aiAssistantFileExtension(name: string): string {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(name.trim())
  return match ? match[1]!.toLowerCase() : ''
}

/** Loại của một tệp theo đuôi tên. Tệp không có đuôi quen thì trả null (không nhận). */
export function aiAssistantAttachmentType(name: string): AiAssistantAttachmentType | null {
  const extension = aiAssistantFileExtension(name)
  const found = TYPE_BY_EXTENSION[extension]
  return found ? { kind: found.kind, extension: found.extension ?? extension, mimeType: found.mimeType } : null
}

/** Ảnh mà trình duyệt mở được nhưng kho không nhận nguyên dạng (HEIC, GIF, BMP…): máy khách đổi sang JPG trước khi tải. */
export function aiAssistantImageNeedsConversion(name: string, mimeType: string, sizeBytes: number): boolean {
  const type = aiAssistantAttachmentType(name)
  if (type && type.kind !== 'image') return false
  if (!type) return mimeType.toLowerCase().startsWith('image/')
  return sizeBytes > AI_ASSISTANT_ATTACHMENT_MAX_BYTES.image
}

export function aiAssistantFileSizeLabel(bytes: number): string {
  if (bytes >= MB) return `${(bytes / MB).toFixed(bytes >= 10 * MB ? 0 : 1).replace('.', ',').replace(/,0$/, '')} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export type AiAssistantAttachmentProblem = { code: 'ai_assistant_attachment_type' | 'ai_assistant_attachment_too_large'; message: string }

/** Kiểm một tệp trước khi tải: loại được nhận và cỡ tối đa. Trả loại của tệp, hoặc lý do kèm câu cho khách. */
export function checkAiAssistantAttachment(file: { name: string; sizeBytes: number }): { type: AiAssistantAttachmentType } | { problem: AiAssistantAttachmentProblem } {
  const type = aiAssistantAttachmentType(file.name)
  if (!type) {
    return { problem: { code: 'ai_assistant_attachment_type', message: 'Trợ lý chưa nhận loại tệp này. Bạn dùng ảnh, PDF, Word, Excel, video hoặc âm thanh nhé.' } }
  }
  const max = AI_ASSISTANT_ATTACHMENT_MAX_BYTES[type.kind]
  if (!Number.isSafeInteger(file.sizeBytes) || file.sizeBytes <= 0 || file.sizeBytes > max) {
    return { problem: { code: 'ai_assistant_attachment_too_large',
      message: `Tệp ${aiAssistantFileSizeLabel(Math.max(0, file.sizeBytes))}, lớn hơn mức ${aiAssistantFileSizeLabel(max)}. Bạn dùng tệp nhỏ hơn nhé.` } }
  }
  return { type }
}

const starts = (bytes: Uint8Array, ...signature: number[]) => bytes.length >= signature.length && signature.every((value, index) => bytes[index] === value)
const ascii = (bytes: Uint8Array, offset: number, word: string) => bytes.length >= offset + word.length
  && [...word].every((char, index) => bytes[offset + index] === char.charCodeAt(0))

/**
 * Các byte đầu của tệp có đúng chữ ký của đuôi tệp không (máy chủ đọc 16 byte đầu của tệp trong kho; không tin đuôi tên).
 * Tệp chữ thuần (txt, md, csv) không có chữ ký: chỉ cần không có byte 0.
 */
export function aiAssistantAttachmentSignatureOk(extension: string, bytes: Uint8Array): boolean {
  switch (extension) {
    case 'png': return starts(bytes, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
    case 'jpg': case 'jpeg': return starts(bytes, 0xff, 0xd8, 0xff)
    case 'webp': return ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')
    case 'pdf': return ascii(bytes, 0, '%PDF')
    case 'docx': case 'xlsx': return starts(bytes, 0x50, 0x4b, 0x03, 0x04)
    case 'xls': return starts(bytes, 0xd0, 0xcf, 0x11, 0xe0)
    case 'mp4': case 'mov': case 'm4a': return ascii(bytes, 4, 'ftyp') || ascii(bytes, 4, 'moov') || ascii(bytes, 4, 'mdat') || ascii(bytes, 4, 'wide') || ascii(bytes, 4, 'free')
    case 'mp3': return ascii(bytes, 0, 'ID3') || (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0)
    case 'wav': return ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WAVE')
    case 'txt': case 'md': case 'csv': return bytes.length > 0 && !bytes.includes(0)
    default: return false
  }
}

// Xin vé và báo đã tải xong -------------------------------------------------------------------------------------------

/** API chỉ dùng hai trạng thái này. (Bảng `ai_attachment` còn ba trạng thái của việc đọc ảnh; không đường nào của API đặt chúng.) */
export const AI_ASSISTANT_ATTACHMENT_STATUSES = ['chờ tải lên', 'đã tải lên'] as const
export type AiAssistantAttachmentStatus = (typeof AI_ASSISTANT_ATTACHMENT_STATUSES)[number]
export type AiAssistantAttachmentSource = 'picker' | 'paste' | 'drop' | 'camera'

/** Một tệp khách đang đính kèm (chưa gửi), như máy chủ trả sau bước xin vé và bước báo đã tải xong. */
export interface AiAssistantAttachmentDraft {
  id: number
  clientKey: string
  kind: AiAssistantAttachmentKind
  name: string
  mimeType: string
  sizeBytes: number
  status: AiAssistantAttachmentStatus
  /** Link của tệp; chỉ có sau khi đã tải xong. */
  url: string | null
  width: number | null
  height: number | null
  durationMs: number | null
}
export interface AiAssistantAttachmentUpload {
  url: string
  method: 'PUT'
  headers: Record<string, string>
  /** Vé đã ký; gửi lại ở bước báo đã tải xong. */
  receipt: string
  expiresAt: string
}
/** `upload` là null khi tệp đã tải xong từ lần gọi trước (gửi lại cùng `clientKey`). */
export interface AiAssistantAttachmentTicket { attachment: AiAssistantAttachmentDraft; upload: AiAssistantAttachmentUpload | null }
/** Một tệp trong lệnh xin vé. `name` là tên SAU khi máy khách đã đổi ảnh sang JPG (nếu có). */
export interface AiAssistantAttachmentFileInput {
  clientKey: string
  name: string
  sizeBytes: number
  source?: AiAssistantAttachmentSource
  width?: number
  height?: number
  durationMs?: number
}
export interface AiAssistantAttachmentRegisterRequest { files: AiAssistantAttachmentFileInput[] }
export interface AiAssistantAttachmentRegisterResponse {
  items: AiAssistantAttachmentTicket[]
  attachmentsToday: number
  maxAttachmentsPerDay: number
  maxAttachmentsPerMessage: number
}

const positive = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null

export function parseAiAssistantAttachmentDraft(value: unknown): AiAssistantAttachmentDraft {
  if (!isRow(value)) throw new AiAssistantContractError('attachment: không phải object')
  const id = typeof value.id === 'string' && /^\d{1,15}$/.test(value.id) ? Number(value.id) : value.id
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) throw new AiAssistantContractError('attachment.id: không phải số nguyên')
  if (!(AI_ASSISTANT_ATTACHMENT_KINDS as readonly string[]).includes(String(value.kind))) throw new AiAssistantContractError('attachment.kind: giá trị lạ')
  // Mọi trạng thái khác "chờ tải lên" nghĩa là tệp đã nằm trong kho.
  const status: AiAssistantAttachmentStatus = value.status === 'chờ tải lên' ? 'chờ tải lên' : 'đã tải lên'
  return {
    id, clientKey: typeof value.clientKey === 'string' ? value.clientKey : '', kind: value.kind as AiAssistantAttachmentKind,
    name: typeof value.name === 'string' && value.name ? value.name : 'Tệp đính kèm', mimeType: typeof value.mimeType === 'string' ? value.mimeType : '',
    sizeBytes: positive(value.sizeBytes) ?? 0, status,
    url: typeof value.url === 'string' && /^https:\/\/[^\s"'<>]+$/.test(value.url) ? value.url : null,
    width: positive(value.width), height: positive(value.height), durationMs: positive(value.durationMs)
  }
}

export function parseAiAssistantAttachmentRegisterResponse(value: unknown): AiAssistantAttachmentRegisterResponse {
  if (!isRow(value) || !Array.isArray(value.items)) throw new AiAssistantContractError('attachments: không phải object')
  const count = (input: unknown) => typeof input === 'number' && Number.isSafeInteger(input) && input >= 0 ? input : 0
  return {
    items: value.items.map(item => {
      if (!isRow(item)) throw new AiAssistantContractError('attachments.items: không phải object')
      const upload = isRow(item.upload) && typeof item.upload.url === 'string' && /^https:\/\//.test(item.upload.url) && typeof item.upload.receipt === 'string'
        ? {
            url: item.upload.url, method: 'PUT' as const,
            headers: isRow(item.upload.headers) ? Object.fromEntries(Object.entries(item.upload.headers).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {},
            receipt: item.upload.receipt, expiresAt: typeof item.upload.expiresAt === 'string' ? item.upload.expiresAt : ''
          }
        : null
      return { attachment: parseAiAssistantAttachmentDraft(item.attachment), upload }
    }),
    attachmentsToday: count(value.attachmentsToday), maxAttachmentsPerDay: count(value.maxAttachmentsPerDay),
    maxAttachmentsPerMessage: Math.min(count(value.maxAttachmentsPerMessage), AI_ASSISTANT_MAX_ATTACHMENTS_PER_MESSAGE)
  }
}
