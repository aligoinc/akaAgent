import {
  AI_ASSISTANT_DESKTOP_NOT_READY, AI_ASSISTANT_DESKTOP_PREFIX, AI_ASSISTANT_DESKTOP_UNAVAILABLE, aiAssistantDesktopMessage,
  type AiAssistantDesktopRequest, type AiAssistantDesktopResult, type AiAssistantDesktopUpload
} from '../../shared/aiAssistantDesktop'

/**
 * Trợ lý aka trên Desktop (docs/AKA_ASSISTANT_DESKTOP_PLAN.md) gọi API Web `/api/aka-agent/desktop/v1/ai-assistant/*`
 * (akaAgentWebApp `aiAssistant.desktop.ts`) bằng token phiên Desktop. Renderer chỉ gửi đường + phương thức + thân; tệp này gắn
 * token, đọc hộp `{status, errorCode, message, data}` của API Web và trả `{ ok, data }` / `{ ok: false, status, code, message }`.
 * Tải tệp đính kèm (PUT thẳng lên kho) cũng đi đây, vì trang `file://` của app không qua được CORS của kho; chỉ nhận đúng các
 * đường vé mà máy chủ vừa cấp trong lần xin vé gần đây. Không tự gửi lại, không hẹn giờ. Không nhập Electron hay Supabase.
 */

/** `AKA_AGENT_AI_ASSISTANT_API_URL` chỉ để kiểm thử hoặc triển khai riêng. */
export const AI_ASSISTANT_API_URL = process.env.AKA_AGENT_AI_ASSISTANT_API_URL
  || `https://agent.akabiz.net${AI_ASSISTANT_DESKTOP_PREFIX}`

const TIMEOUT_MS = 30_000
/** Lượt gửi tin: lớp điều phối trả lời trong cùng request (API Web chờ tới ~90 giây). */
const LONG_TIMEOUT_MS = 120_000
const UPLOAD_TIMEOUT_MS = 180_000
const UPLOAD_TICKET_TTL_MS = 30 * 60_000
const MAX_UPLOAD_TICKETS = 200
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024
const SAFE_CODE = /^[a-z][a-z0-9_]{1,80}$/

export interface AiAssistantApiDeps {
  url: string
  token(signal: AbortSignal): Promise<string>
  fetch: typeof fetch
  now?: () => number
}

const isRow = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

function failure(status: number, code: string, message?: string): AiAssistantDesktopResult {
  return { ok: false, status, code, message: message || aiAssistantDesktopMessage(code) }
}

/** Đường vé tải tệp đã thấy trong câu trả lời xin vé: url → hạn. */
export class AiAssistantUploadTickets {
  private readonly tickets = new Map<string, number>()

  constructor(private readonly now: () => number = Date.now) {}

  remember(data: unknown): void {
    if (!isRow(data) || !Array.isArray(data.items)) return
    const expires = this.now() + UPLOAD_TICKET_TTL_MS
    for (const item of data.items) {
      const url = isRow(item) && isRow(item.upload) ? item.upload.url : null
      if (typeof url === 'string' && /^https:\/\//.test(url) && url.length <= 4096) this.tickets.set(url, expires)
    }
    while (this.tickets.size > MAX_UPLOAD_TICKETS) {
      const first = this.tickets.keys().next().value
      if (first === undefined) break
      this.tickets.delete(first)
    }
  }

  /** Dùng một lần: tải xong (hay hỏng) thì xin vé mới. */
  take(url: string): boolean {
    const expires = this.tickets.get(url)
    if (expires === undefined) return false
    this.tickets.delete(url)
    return expires > this.now()
  }

  clear(): void {
    this.tickets.clear()
  }
}

export async function callAiAssistantApi(
  deps: AiAssistantApiDeps,
  request: AiAssistantDesktopRequest,
  tickets?: AiAssistantUploadTickets
): Promise<AiAssistantDesktopResult> {
  const signal = AbortSignal.timeout(request.long ? LONG_TIMEOUT_MS : TIMEOUT_MS)
  let token: string
  try {
    token = await deps.token(signal)
  } catch {
    return failure(0, AI_ASSISTANT_DESKTOP_UNAVAILABLE)
  }
  const hasBody = request.body !== undefined
  let response: Response
  try {
    response = await deps.fetch(`${deps.url}${request.path}`, {
      method: request.method, signal, redirect: 'error',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(hasBody ? { 'Content-Type': 'application/json' } : {}) },
      ...(hasBody ? { body: JSON.stringify(request.body) } : {})
    })
  } catch {
    return failure(0, AI_ASSISTANT_DESKTOP_UNAVAILABLE)
  }
  let payload: unknown = null
  try {
    const type = response.headers.get('content-type') || ''
    payload = type.includes('application/json') ? await response.json() : null
  } catch {
    payload = null
  }
  if (response.ok) {
    const data = isRow(payload) && 'data' in payload ? payload.data : payload
    if (tickets && request.method === 'POST' && request.path === '/ai-assistant/attachments') tickets.remember(data)
    return { ok: true, data }
  }
  const body = isRow(payload) ? payload : {}
  const headerCode = response.headers.get('x-akaagent-error-code')
  const code = [headerCode, body.code, body.errorCode].find((value): value is string => typeof value === 'string' && SAFE_CODE.test(value))
  // API cũ (chưa có đường Desktop) hoặc cổng trung gian: 404/405 không kèm mã của API là "chưa sẵn sàng".
  if (!code && (response.status === 404 || response.status === 405)) return failure(response.status, AI_ASSISTANT_DESKTOP_NOT_READY)
  if (!code && response.status === 401) return failure(401, 'access_denied')
  const text = typeof body.message === 'string' && body.message.trim() && body.message.length <= 600 ? body.message
    : typeof body.error === 'string' && body.error.trim() && body.error.length <= 600 ? body.error : undefined
  return failure(response.status, code ?? AI_ASSISTANT_DESKTOP_UNAVAILABLE, text)
}

export async function uploadAiAssistantAttachment(
  deps: Pick<AiAssistantApiDeps, 'fetch'>,
  upload: AiAssistantDesktopUpload,
  tickets: AiAssistantUploadTickets
): Promise<AiAssistantDesktopResult> {
  const fail = () => failure(0, 'ai_assistant_attachment_upload_failed')
  if (!upload || typeof upload.url !== 'string' || !(upload.bytes instanceof Uint8Array)) return failure(400, 'ai_assistant_invalid_request')
  if (upload.bytes.byteLength === 0 || upload.bytes.byteLength > MAX_UPLOAD_BYTES) return failure(400, 'ai_assistant_invalid_request')
  if (!tickets.take(upload.url)) return failure(400, 'ai_assistant_invalid_request')
  const headers: Record<string, string> = {}
  if (isRow(upload.headers)) {
    for (const [name, value] of Object.entries(upload.headers)) {
      if (typeof value === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(name) && value.length <= 2048 && !/[\r\n]/.test(value)) headers[name] = value
    }
  }
  try {
    const response = await deps.fetch(upload.url, {
      method: 'PUT', headers, body: upload.bytes, redirect: 'error', signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
    })
    return response.ok ? { ok: true, data: null } : fail()
  } catch {
    return fail()
  }
}
