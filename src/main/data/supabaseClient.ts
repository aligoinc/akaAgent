import { createClient, SupabaseClient } from '@supabase/supabase-js'
import type { RealtimeClientOptions } from '@supabase/realtime-js'
import * as dotenv from 'dotenv'
import { join } from 'path'
import { performance } from 'perf_hooks'
import WebSocket from 'ws'
import { DesktopSessionManager } from './desktopSession'
import { createDesktopSessionTransport } from './desktopSessionTransport'
import { SEND_EXCLUSION_RUNNER_HEADER, SEND_EXCLUSION_RUNNER_VERSION } from '../../shared/campaignSendExclusion'
import { createLimitedFetch, resolveServerDbMaxConcurrency, type RequestLimiterStats } from './serverRequestLimiter'
import { resolveSupabaseUrl } from './serverTarget'

dotenv.config({ path: join(process.cwd(), '.env') })

// Desktop: địa chỉ theo công tắc máy chủ (serverTarget.ts, đọc lúc mở app). Có SUPABASE_URL thì dùng nguyên giá trị đó.
const SERVER_URL_FROM_ENVIRONMENT = Boolean(process.env.SUPABASE_URL)
const SUPABASE_URL = resolveSupabaseUrl(process.env.SUPABASE_URL)
// This identifies the project only. Database access requires the user's login JWT.
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_cxvej8Ts6st_I5grW-bBuQ_tmfFtsaA'

let _client: SupabaseClient | null = null
let serverSecret: string | null = null
const realtimeTransport = WebSocket as unknown as NonNullable<RealtimeClientOptions['transport']>
const bootstrapRpcs = new Set(['aka_agent_staff_client', 'aka_agent_staff_access',
  'aka_agent_recover_staff_credentials', 'aka_agent_staff_security_status',
  'aka_agent_prepare_device_change', 'aka_agent_prepare_device_change_v2',
  'aka_agent_reset_device_binding', 'aka_agent_reset_device_binding_v2',
  'aka_agent_desktop_startup_policy', 'aka_agent_desktop_login_content'])

export const desktopSessionTransport = createDesktopSessionTransport(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
export const callDesktopSessionEndpoint = desktopSessionTransport.endpoint
export const desktopSession = new DesktopSessionManager(desktopSessionTransport.refresh, Date.now,
  desktopSessionTransport.revoke, () => performance.now())

async function desktopFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init)
  const url = new URL(request.url)
  if (url.origin !== new URL(SUPABASE_URL).origin) throw new Error('Địa chỉ truy cập DB không hợp lệ.')
  const rpc = url.pathname.startsWith('/rest/v1/rpc/') ? url.pathname.slice('/rest/v1/rpc/'.length) : ''
  const headers = new Headers(request.headers)
  let token: string | null = null
  if (bootstrapRpcs.has(rpc)) headers.delete('Authorization')
  else {
    token = await desktopSession.token(request.signal)
    headers.set('Authorization', `Bearer ${token}`)
  }
  request.signal.throwIfAborted()
  // No retry/fallback: a failed/uncertain write is returned to its existing caller.
  let response: Response
  try {
    response = await fetch(new Request(request, { headers }))
  } catch (error) {
    if (!request.signal.aborted) noteServerTrouble()
    throw error
  }
  if (response.status >= 500) noteServerTrouble()
  if (token && response.status === 401) await noteExpiredToken(response, token)
  return response
}

let serverTroubleListener: (() => void) | null = null

/** Chỉ báo cho công tắc máy chủ kiểm lại (có giãn cách ở bên nghe); không đổi kết quả trả cho bên gọi. */
function noteServerTrouble(): void {
  try { serverTroubleListener?.() } catch { /* Bên nghe lỗi không được ảnh hưởng request. */ }
}

export function onDesktopServerTrouble(listener: (() => void) | null): void {
  serverTroubleListener = listener
}

/** Công tắc máy chủ chỉ áp cho Desktop không đặt SUPABASE_URL (dev / App Server đặt thì giữ nguyên). */
export function isDesktopServerSwitchAvailable(): boolean {
  return !SERVER_URL_FROM_ENVIRONMENT && !serverSecret
}

export function getSupabasePublishableKey(): string {
  return SUPABASE_PUBLISHABLE_KEY
}

/** The caller still gets this 401; only the next request renews first. */
async function noteExpiredToken(response: Response, token: string): Promise<void> {
  try {
    if (/\bJWT expired\b/i.test(await response.clone().text())) desktopSession.expire(token)
  } catch { /* An unreadable body leaves renewal to the local deadline. */ }
}

/** Called only by the trusted, centrally operated App Server entry point.
 * The secret is provisioned on that host or in its private Server installer;
 * never included in Desktop or returned over IPC. */
export function configureTrustedServerSupabase(secret: string): void {
  if (_client) throw new Error('Phải cấu hình quyền máy chủ trước khi khởi động dịch vụ.')
  let elevated = /^sb_secret_[A-Za-z0-9_-]+$/.test(secret)
  if (!elevated) {
    try {
      const claims = JSON.parse(Buffer.from(secret.split('.')[1] || '', 'base64url').toString('utf8'))
      elevated = claims.role === 'service_role' && secret.split('.').length === 3
    } catch { /* Invalid credential; never print its value. */ }
  }
  if (!elevated) throw new Error('Khóa Supabase máy chủ không hợp lệ.')
  serverSecret = secret
}

export function isTrustedServerSupabaseConfigured(): boolean { return serverSecret !== null }

// App Server: mọi request của client DB chung (mọi staff, mọi tài khoản) qua một hàng giới hạn số request đồng thời
// (serverRequestLimiter.ts, sự cố 02/12/2026). Desktop không dùng.
const serverDbFetch = createLimitedFetch((input, init) => fetch(input, init), resolveServerDbMaxConcurrency())

/** Số liệu hàng request DB của App Server cho dòng [ServerHealth]; đọc xong là đặt lại phần "từ lần đọc trước". */
export function takeServerDbRequestStats(): RequestLimiterStats {
  return serverDbFetch.takeStats()
}

function createSupabaseClient(url: string, apiKey: string): SupabaseClient {
  // V666: hàm nhận lượt bộ cũ đọc header này (bản cũ không gửi gặp chiến dịch có cấu hình loại trừ mới thì DB tạm dừng chiến dịch).
  const headers = { [SEND_EXCLUSION_RUNNER_HEADER]: String(SEND_EXCLUSION_RUNNER_VERSION) }
  return createClient(url, apiKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: serverSecret ? { fetch: serverDbFetch.fetch, headers } : { fetch: desktopFetch, headers },
    realtime: {
      transport: realtimeTransport
    }
  })
}

export function getSupabaseClient(): SupabaseClient {
  if (!_client) {
    try {
      _client = createSupabaseClient(SUPABASE_URL, serverSecret ?? SUPABASE_PUBLISHABLE_KEY)
    } catch {
      if (serverSecret) throw new Error('Không khởi tạo được kết nối DB máy chủ.')
      console.error('Failed to initialize Supabase client')
      throw new Error('Không khởi tạo được kết nối dữ liệu Desktop.')
    }
  }
  return _client
}

export function getSupabaseUrl(): string {
  return SUPABASE_URL
}
