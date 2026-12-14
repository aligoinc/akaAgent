/**
 * Công tắc "Nhắn tin theo SĐT chạy bằng UID có sẵn" của engine v2 (`auto_system_settings` `campaign.phone_reuse_uid`,
 * packages/campaign-engine/src/zalo/phoneReuseUid.ts). Dùng chung cho app Desktop và App Server. Không có vòng hỏi định kỳ: chỉ đọc khi
 * engine hỏi (data Nhắn tin theo SĐT có UID đủ dạng) và bản đã đọc cũ hơn 60 giây; nhiều lần hỏi cùng lúc dùng chung một lần đọc. Đọc lỗi
 * thì giữ bản cũ (lần đầu: tắt, như thiếu dòng) và thử lại sau 60 giây.
 */
import { getSupabaseClient } from '../data/supabaseClient'
import { monotonicNow } from '../../shared/monotonicNow'
import {
  CAMPAIGN_PHONE_REUSE_UID_SETTING_KEY, CAMPAIGN_PHONE_REUSE_UID_SETTING_TTL_MS, PHONE_REUSE_UID_OFF, parsePhoneReuseUidSetting,
  phoneReuseUidEnabledFor, type PhoneReuseUidSetting
} from '../../../packages/campaign-engine/src/index'

const READ_TIMEOUT_MS = 5_000

let current: PhoneReuseUidSetting = PHONE_REUSE_UID_OFF
let nextReadAt = 0
let pending: Promise<void> | null = null

async function readSetting(): Promise<void> {
  try {
    const { data, error } = await getSupabaseClient().from('auto_system_settings')
      .select('key,value,is_active,is_secret').eq('key', CAMPAIGN_PHONE_REUSE_UID_SETTING_KEY)
      .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS))
    if (error) throw error
    current = parsePhoneReuseUidSetting(Array.isArray(data) ? data[0] ?? null : null)
  } catch (error) {
    console.warn('[CampaignEngine] phone_reuse_uid setting read failed', { message: error instanceof Error ? error.message : String(error) })
  } finally {
    nextReadAt = monotonicNow() + CAMPAIGN_PHONE_REUSE_UID_SETTING_TTL_MS
    pending = null
  }
}

/** Công tắc có bật cho tổ chức này không; bản cũ hơn 60 giây thì đọc lại trước khi trả lời. */
export async function isPhoneReuseUidEnabled(organizationId: number | null | undefined): Promise<boolean> {
  if (monotonicNow() >= nextReadAt) {
    pending ??= readSetting()
    await pending
  }
  return phoneReuseUidEnabledFor(current, organizationId)
}

/** Chỉ cho bài kiểm: đặt sẵn công tắc, không đọc DB trong 60 giây (null: quên bản đang có). */
export function setPhoneReuseUidSettingForTest(setting: PhoneReuseUidSetting | null): void {
  current = setting ?? PHONE_REUSE_UID_OFF
  nextReadAt = setting ? monotonicNow() + CAMPAIGN_PHONE_REUSE_UID_SETTING_TTL_MS : 0
}
