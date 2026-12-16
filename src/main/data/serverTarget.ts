/**
 * Công tắc máy chủ dữ liệu của Desktop (chuyển Supabase từ cloud Singapore sang máy tự vận hành ở Việt Nam).
 *
 * - Chỉ hai địa chỉ khóa cứng dưới đây; DB chỉ trả chữ `cloud` hoặc `viettel`, không bao giờ trả địa chỉ,
 *   nên sửa DB cũng không trỏ được app sang máy lạ.
 * - Lựa chọn nằm trong file `server-target.json` ở userData, đọc lúc mở app (serverTargetBootstrap.ts).
 *   Chưa có file = `cloud`, nên bản mới chạy y như bản cũ tới khi bật công tắc.
 * - Có `SUPABASE_URL` trong môi trường (dev, App Server) thì công tắc không áp dụng.
 * Module này không import electron để kiểm thử được bằng node.
 */
export type ServerTarget = 'cloud' | 'viettel'

export const SERVER_ENDPOINTS: Readonly<Record<ServerTarget, string>> = Object.freeze({
  cloud: 'https://cgjbsmqtfhqvttudyjzq.supabase.co',
  viettel: 'https://supabase.akabiz.biz'
})

export const SERVER_TARGET_FILE = 'server-target.json'
/** RPC đọc trước đăng nhập (chỉ apikey công khai), trả `{"value":"cloud"|"viettel"}` hoặc null. */
export const SERVER_TARGET_RPC = 'aka_agent_desktop_server_target'

export interface StoredServerTarget {
  target: ServerTarget
  changedAt: string
}

let selectedTarget: ServerTarget | null = null

export function isServerTarget(value: unknown): value is ServerTarget {
  return value === 'cloud' || value === 'viettel'
}

export function otherServerTarget(target: ServerTarget): ServerTarget {
  return target === 'cloud' ? 'viettel' : 'cloud'
}

/** File hỏng hoặc lạ = không có lựa chọn (dùng cloud). */
export function parseStoredServerTarget(text: string): StoredServerTarget | null {
  try {
    const value = JSON.parse(text) as Record<string, unknown>
    if (!value || !isServerTarget(value.target)) return null
    const changedAt = typeof value.changedAt === 'string' && !Number.isNaN(Date.parse(value.changedAt))
      ? value.changedAt
      : new Date(0).toISOString()
    return { target: value.target, changedAt }
  } catch {
    return null
  }
}

export function serializeStoredServerTarget(target: ServerTarget, now: Date): string {
  return JSON.stringify({ target, changedAt: now.toISOString() } satisfies StoredServerTarget)
}

/** Chỉ một câu trả lời rõ ràng mới được tính: HTTP 200 và `{"value":"cloud"|"viettel"}`. */
export function parseServerTargetAnswer(status: number, body: unknown): ServerTarget | null {
  if (status !== 200 || !body || typeof body !== 'object') return null
  const value = (body as Record<string, unknown>).value
  return isServerTarget(value) ? value : null
}

/** Gọi đúng một lần lúc mở Desktop, trước khi tạo kết nối dữ liệu. */
export function selectDesktopServerTarget(target: ServerTarget): void {
  selectedTarget = target
}

export function getSelectedServerTarget(): ServerTarget {
  return selectedTarget ?? 'cloud'
}

export function resolveSupabaseUrl(environmentUrl: string | undefined): string {
  return environmentUrl || SERVER_ENDPOINTS[getSelectedServerTarget()]
}
