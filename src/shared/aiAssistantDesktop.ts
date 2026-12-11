// Phần riêng của Desktop cho Trợ lý aka (docs/AKA_ASSISTANT_DESKTOP_PLAN.md). Hợp đồng chung (`aiAssistant*.ts` cùng thư mục) chép
// nguyên văn akaAgentWebApp `packages/control-api/src/` (sửa ở WebApp trước rồi chép lại); tệp này chỉ nối hợp đồng đó với IPC
// và đường API Desktop `/api/aka-agent/desktop/v1/ai-assistant/*` (akaAgentWebApp `aiAssistant.desktop.ts`).

export const AI_ASSISTANT_DESKTOP_IPC = {
  call: 'ai-assistant:call',
  upload: 'ai-assistant:upload'
} as const

/** Tiền tố đường API Web cho Desktop (token phiên Desktop). Đường sau tiền tố giống hệt Web (`AI_ASSISTANT_ENDPOINTS`). */
export const AI_ASSISTANT_DESKTOP_PREFIX = '/api/aka-agent/desktop/v1'

/** API Web chưa có đường của Desktop (chưa deploy): ẩn nút Trợ lý aka, chỉ còn Góp ý / Báo lỗi. */
export const AI_ASSISTANT_DESKTOP_NOT_READY = 'ai_assistant_not_ready'
export const AI_ASSISTANT_DESKTOP_UNAVAILABLE = 'ai_assistant_unavailable'

export type AiAssistantDesktopMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface AiAssistantDesktopRequest {
  method: AiAssistantDesktopMethod
  /** Đường sau tiền tố, kèm query nếu có, ví dụ `/ai-assistant/stream?limit=30&notices=1`. */
  path: string
  body?: unknown
  /** Lượt gửi tin chờ lớp điều phối trả lời ngay trong request nên cần hạn dài hơn. */
  long?: boolean
}

export type AiAssistantDesktopResult =
  | { ok: true; data: unknown }
  | { ok: false; status: number; code: string; message: string }

export interface AiAssistantDesktopUpload {
  url: string
  headers: Record<string, string>
  bytes: Uint8Array
  contentType?: string
}

const ID = '[1-9][0-9]{0,15}'
const QUERY = '(?:\\?[A-Za-z0-9_=&,.%-]{0,200})?'
const PATHS = new RegExp(`^(?:/ai-assistant/(?:turn|commands|stream|sync|read|attachments|attachments/${ID}(?:/complete)?|agent-sessions/${ID}/close|works/${ID}/(?:cancel|rating)|proactive(?:/(?:feedback|acted|prefs))?|business-profile)`
  + `|/ai-schedules(?:/preview|/${ID}(?:/(?:pause|resume|restore|read|run-now|runs))?)?)${QUERY}$`)

const METHODS: readonly AiAssistantDesktopMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const MAX_BODY_CHARS = 128 * 1024

/** Chỉ nhận đúng các đường của Trợ lý aka; tiến trình chính không gửi đi đường nào khác bằng token phiên Desktop. */
export function isAiAssistantDesktopRequest(value: unknown): value is AiAssistantDesktopRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const request = value as Record<string, unknown>
  if (!METHODS.includes(request.method as AiAssistantDesktopMethod)) return false
  if (typeof request.path !== 'string' || !PATHS.test(request.path)) return false
  if (request.long !== undefined && typeof request.long !== 'boolean') return false
  if (request.body === undefined) return true
  try {
    return JSON.stringify(request.body).length <= MAX_BODY_CHARS
  } catch {
    return false
  }
}

const MESSAGES: Record<string, string> = {
  [AI_ASSISTANT_DESKTOP_NOT_READY]: 'Trợ lý aka đang được cập nhật trên máy chủ.',
  [AI_ASSISTANT_DESKTOP_UNAVAILABLE]: 'Chưa kết nối được máy chủ. Kiểm tra mạng rồi thử lại nhé.',
  access_denied: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  ai_assistant_invalid_request: 'Yêu cầu không hợp lệ.',
  ai_assistant_attachment_upload_failed: 'Chưa tải được tệp lên. Kiểm tra mạng rồi thử lại nhé.'
}

export const aiAssistantDesktopMessage = (code: string): string => MESSAGES[code] ?? MESSAGES[AI_ASSISTANT_DESKTOP_UNAVAILABLE]
