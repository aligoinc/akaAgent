/**
 * Công tắc gửi tệp của engine v2 (V10, docs/ZALO_VIDEO_SEND_PLAN.md): dòng `auto_system_settings` `zalo.media_send`. Dùng chung cho
 * app Desktop và App Server. Không có vòng hỏi định kỳ: chỉ đọc khi có lượt gửi tệp của engine và bản đã đọc cũ hơn 5 phút; lượt gửi
 * không chờ lần đọc (dùng bản đang có, chưa có thì mặc định BẬT như khi thiếu dòng). Đọc lỗi thì giữ bản cũ và thử lại sau 1 phút.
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

async function readSwitches(): Promise<void> {
  try {
    const { data, error } = await getSupabaseClient().from('auto_system_settings')
      .select('key,value,is_active').eq('key', ZALO_MEDIA_SEND_SETTING_KEY)
      .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS))
    if (error) throw error
    current = parseZaloMediaSendSwitches(Array.isArray(data) ? data[0] : null)
    nextReadAt = monotonicNow() + ZALO_MEDIA_SEND_SETTING_TTL_MS
  } catch (error) {
    nextReadAt = monotonicNow() + RETRY_AFTER_FAILURE_MS
    console.warn('[ZaloMedia] media_send setting read failed', { message: error instanceof Error ? error.message : String(error) })
  } finally {
    pending = null
  }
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
}
