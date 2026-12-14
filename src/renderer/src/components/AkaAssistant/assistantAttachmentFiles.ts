import {
  AI_ASSISTANT_ATTACHMENT_MAX_BYTES, AI_ASSISTANT_IMAGE_MAX_EDGE, AI_ASSISTANT_IMAGE_SOURCE_MAX_BYTES, aiAssistantAttachmentType,
  aiAssistantImageNeedsConversion, checkAiAssistantAttachment, type AiAssistantAttachmentKind
} from './contract'

/**
 * Chuẩn bị một tệp khách chọn trước khi tải lên kho (docs/AKA_ASSISTANT_ATTACHMENTS.md):
 *  - ảnh: thu nhỏ về cạnh dài 2.048 px và đổi sang JPG khi ảnh quá lớn hoặc ở dạng kho không nhận (HEIC, GIF, BMP…);
 *  - mọi tệp khác (PDF, Word, TXT, Excel, CSV, video, âm thanh): chỉ kiểm loại và cỡ theo TÊN và KÍCH THƯỚC tệp rồi tải nguyên tệp.
 * App KHÔNG mở, không đọc nội dung của tệp nào: trợ lý chỉ đọc ảnh (trên máy chủ), tệp do bộ trả lời tự mở tệp gốc.
 */
export interface PreparedAssistantFile {
  blob: Blob
  /** Tên gửi lên máy chủ: tên gốc, hoặc tên đã đổi đuôi `.jpg` khi ảnh được đổi dạng. */
  name: string
  kind: AiAssistantAttachmentKind
  width?: number
  height?: number
}

export class AssistantFileProblem extends Error {
  constructor(readonly code: 'ai_assistant_attachment_type' | 'ai_assistant_attachment_too_large' | 'ai_assistant_attachment_invalid', message: string) {
    super(message)
    this.name = 'AssistantFileProblem'
  }
}

/** Tệp này có phải ảnh không (theo đuôi tên, hoặc theo kiểu trình duyệt báo khi tên không có đuôi quen). */
export function isAssistantImageFile(file: { name: string; type: string }): boolean {
  const type = aiAssistantAttachmentType(file.name)
  return type ? type.kind === 'image' : file.type.toLowerCase().startsWith('image/')
}

async function prepareImage(file: File): Promise<PreparedAssistantFile> {
  if (file.size > AI_ASSISTANT_IMAGE_SOURCE_MAX_BYTES) {
    throw new AssistantFileProblem('ai_assistant_attachment_too_large', 'Ảnh quá lớn. Bạn dùng ảnh dưới 30 MB nhé.')
  }
  const convert = aiAssistantImageNeedsConversion(file.name, file.type, file.size)
  let bitmap: ImageBitmap | null = null
  try { bitmap = await createImageBitmap(file) } catch { bitmap = null }
  if (!bitmap) {
    // Trình duyệt không mở được ảnh: ảnh đúng dạng và đúng cỡ thì vẫn tải nguyên tệp (máy chủ kiểm lại chữ ký).
    if (convert) throw new AssistantFileProblem('ai_assistant_attachment_type', 'Không mở được ảnh này. Bạn dùng ảnh PNG hoặc JPG nhé.')
    return { blob: file, name: file.name, kind: 'image' }
  }
  try {
    const edge = Math.max(bitmap.width, bitmap.height)
    if (!convert && edge <= AI_ASSISTANT_IMAGE_MAX_EDGE) return { blob: file, name: file.name, kind: 'image', width: bitmap.width, height: bitmap.height }
    const scale = Math.min(1, AI_ASSISTANT_IMAGE_MAX_EDGE / edge)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new AssistantFileProblem('ai_assistant_attachment_type', 'Không xử lý được ảnh này trên trình duyệt. Bạn thử ảnh khác nhé.')
    // Nền trắng cho ảnh có vùng trong suốt (JPG không giữ được độ trong suốt).
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    let blob: Blob | null = null
    for (const quality of [0.88, 0.72]) {
      blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (blob && blob.size <= AI_ASSISTANT_ATTACHMENT_MAX_BYTES.image) break
    }
    if (!blob || blob.size > AI_ASSISTANT_ATTACHMENT_MAX_BYTES.image) {
      throw new AssistantFileProblem('ai_assistant_attachment_too_large', 'Ảnh quá lớn sau khi thu nhỏ. Bạn dùng ảnh khác nhé.')
    }
    const base = file.name.replace(/\.[A-Za-z0-9]{1,8}$/, '').trim() || 'anh'
    return { blob, name: `${base}.jpg`, kind: 'image', width: canvas.width, height: canvas.height }
  } finally {
    bitmap.close()
  }
}

/** Kiểm và chuẩn bị một tệp. Ném `AssistantFileProblem` (có câu cho khách) khi tệp không dùng được. */
export async function prepareAssistantFile(file: File): Promise<PreparedAssistantFile> {
  if (isAssistantImageFile(file)) return prepareImage(file)
  const checked = checkAiAssistantAttachment({ name: file.name, sizeBytes: file.size })
  if ('problem' in checked) throw new AssistantFileProblem(checked.problem.code, checked.problem.message)
  // Không mở tệp: tải nguyên tệp lên kho, nội dung do bộ trả lời đọc.
  return { blob: file, name: file.name, kind: checked.type.kind }
}

export interface AssistantUploadTarget { url: string; headers: Record<string, string> }

/**
 * Desktop: tiến trình chính `PUT` tệp lên kho bằng vé đã ký (trang `file://` của app không qua được CORS của kho). Không đo được
 * tiến độ qua IPC nên báo 0 rồi 1. Trả về khi kho nhận xong; lỗi mạng hoặc kho từ chối thì ném lỗi.
 */
export async function uploadAssistantFile(target: AssistantUploadTarget, blob: Blob, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  onProgress(0)
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  const result = await window.electronAPI.aiAssistantUpload({ url: target.url, headers: target.headers, bytes, contentType: blob.type || undefined })
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  if (!result.ok) throw new Error(result.code)
  onProgress(1)
}
