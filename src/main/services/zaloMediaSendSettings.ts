/**
 * Công tắc gửi tệp của engine v2 (V10, docs/ZALO_VIDEO_SEND_PLAN.md): dòng `auto_system_settings` `zalo.media_send`. Dùng chung cho
 * app Desktop và App Server. Không có vòng hỏi định kỳ: chỉ đọc khi có lượt gửi tệp của engine và bản đã đọc cũ hơn 5 phút. Lần gửi tệp
 * đầu tiên của tiến trình chờ lần đọc đầu (zaloMediaSendSwitchesReady, tự cắt sau 5 giây) để công tắc đã tắt có hiệu lực ngay; các lần
 * sau không chờ (dùng bản đang có). Đọc lỗi thì giữ bản cũ (lần đầu: mặc định BẬT như khi thiếu dòng) và thử lại sau 1 phút.
 */
import { getSupabaseClient } from '../data/supabaseClient'
import { monotonicNow } from '../../shared/monotonicNow'
import {
  ZALO_MEDIA_SEND_DEFAULT_SWITCHES, ZALO_MEDIA_SEND_SETTING_KEY, ZALO_MEDIA_SEND_SETTING_TTL_MS, parseZaloMediaSendSwitches,
  type ZaloMediaSendSwitches
} from '../../../packages/campaign-engine/src/index'

const RETRY_AFTER_FAILURE_MS = 60_000
const READ_TIMEOUT_MS = 5_000

let current: ZaloMediaSendSwitches = { ...ZALO_MEDIA_SEND_DEFAULT_SWITCHES }
let nextReadAt = 0
let pending: Promise<void> | null = null
let attempted = false

async function readSwitches(): Promise<void> {
  try {
    const { data, error } = await getSupabaseClient().from('auto_system_settings')
      .select('key,value,is_active,is_secret').eq('key', ZALO_MEDIA_SEND_SETTING_KEY)
      .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS))
    if (error) throw error
    // Dòng đánh dấu bí mật coi như thiếu dòng, như worker Fly (aka_agent_chat_aux_settings phạm vi media_send chỉ trả dòng không bí mật).
    const row = Array.isArray(data) ? data[0] : null
    current = parseZaloMediaSendSwitches(row && row.is_secret !== true ? row : null)
    nextReadAt = monotonicNow() + ZALO_MEDIA_SEND_SETTING_TTL_MS
  } catch (error) {
    nextReadAt = monotonicNow() + RETRY_AFTER_FAILURE_MS
    console.warn('[ZaloMedia] media_send setting read failed', { message: error instanceof Error ? error.message : String(error) })
  } finally {
    attempted = true
    pending = null
  }
}

/** Chờ lần đọc đầu tiên của tiến trình (thành công hay lỗi); đã đọc ít nhất một lần thì trả về ngay. */
export async function zaloMediaSendSwitchesReady(): Promise<void> {
  if (attempted) return
  zaloMediaSendSwitches()
  if (pending) await pending
}

/** Bản công tắc đang có (không chờ IO); bản cũ quá 5 phút thì đọc lại ở nền cho lượt sau. */
export function zaloMediaSendSwitches(): ZaloMediaSendSwitches {
  if (!pending && monotonicNow() >= nextReadAt) pending = readSwitches()
  return current
}

/** Chỉ cho bài kiểm: đặt sẵn công tắc, không đọc DB trong 5 phút. */
export function setZaloMediaSendSwitchesForTest(switches: Partial<ZaloMediaSendSwitches> | null): void {
  current = { ...ZALO_MEDIA_SEND_DEFAULT_SWITCHES, ...(switches ?? {}) }
  nextReadAt = switches ? monotonicNow() + ZALO_MEDIA_SEND_SETTING_TTL_MS : 0
  attempted = Boolean(switches)
}
