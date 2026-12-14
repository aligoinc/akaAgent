/**
 * "Nhắn tin theo SĐT" chạy bằng UID có sẵn trong data (docs/CAMPAIGN_HISTORY_DATA_PICKER_PLAN.md mục 5.1): data có UID không phải dạng
 * SĐT và UID nằm trong danh bạ (zalo_users) của chính tài khoản đang gửi thì bỏ bước Tìm SĐT, xác định người nhận bằng hồ sơ đọc theo
 * UID như nhắn thành viên nhóm. Mọi điều kiện kiểm lúc chạy; không chắc (thiếu cổng, lỗi, quá hạn, hồ sơ không ra) thì tra số như cũ.
 *
 * Công tắc `auto_system_settings` `campaign.phone_reuse_uid` = {"mode":"off"|"orgs"|"all","organizationIds":[...]}; thiếu dòng = tắt.
 * Mỗi nơi chạy tự đọc công tắc (cổng phoneReuseUidEnabled) và tự tra danh bạ (cổng uidBelongsToAccount); nơi chạy chưa cài hai cổng
 * (Fly tới khi ChatApi làm) thì như tắt.
 */

export const CAMPAIGN_PHONE_REUSE_UID_SETTING_KEY = 'campaign.phone_reuse_uid'
/** Thời gian giữ bản công tắc đã đọc ở nơi chạy (đổi công tắc có hiệu lực sau tối đa chừng này). */
export const CAMPAIGN_PHONE_REUSE_UID_SETTING_TTL_MS = 60_000
/** Hạn của một lần hỏi cổng (công tắc / danh bạ): quá hạn thì tra số như cũ. */
export const PHONE_REUSE_UID_CHECK_TIMEOUT_MS = 5_000
/** Hạn đọc hồ sơ theo UID ở cổng: quá hạn thì tra số như cũ. */
export const PHONE_REUSE_UID_PROFILE_TIMEOUT_MS = 10_000
/** Chừa lại trước hạn của bước: cổng không bao giờ chạm hạn bước (chạm hạn là bước lỗi, data bị đốt). */
export const PHONE_REUSE_UID_MARGIN_MS = 1_000

export type PhoneReuseUidMode = 'off' | 'orgs' | 'all'
export interface PhoneReuseUidSetting {
  mode: PhoneReuseUidMode
  organizationIds: readonly number[]
}

export const PHONE_REUSE_UID_OFF: PhoneReuseUidSetting = Object.freeze({ mode: 'off', organizationIds: Object.freeze([]) as readonly number[] })

/**
 * Dòng `auto_system_settings` → công tắc. Thiếu dòng, dòng tắt, giá trị hỏng hay chế độ lạ đều là tắt. Chỉ bật khi is_active đúng
 * kiểu true và is_secret đúng kiểu false (chuỗi "true" / "false", null, thiếu cột đều là tắt).
 */
export function parsePhoneReuseUidSetting(row: { value?: unknown; is_active?: unknown; is_secret?: unknown } | null | undefined): PhoneReuseUidSetting {
  if (!row || row.is_active !== true || row.is_secret !== false) return PHONE_REUSE_UID_OFF
  let value: unknown = row.value
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return PHONE_REUSE_UID_OFF
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return PHONE_REUSE_UID_OFF
  const record = value as { mode?: unknown; organizationIds?: unknown }
  if (record.mode === 'all') return { mode: 'all', organizationIds: [] }
  if (record.mode !== 'orgs' || !Array.isArray(record.organizationIds)) return PHONE_REUSE_UID_OFF
  // Chỉ nhận số nguyên dương hoặc chuỗi chữ số; không ép kiểu true / mảng / đối tượng thành số.
  const ids: number[] = []
  for (const item of record.organizationIds as unknown[]) {
    if (typeof item === 'number' && Number.isSafeInteger(item) && item > 0) ids.push(item)
    else if (typeof item === 'string' && /^[1-9][0-9]{0,15}$/.test(item) && Number.isSafeInteger(Number(item))) ids.push(Number(item))
  }
  return ids.length > 0 ? { mode: 'orgs', organizationIds: Array.from(new Set(ids)) } : PHONE_REUSE_UID_OFF
}

/** Tổ chức có được dùng không. Không biết tổ chức thì chỉ bật khi chế độ "all". */
export function phoneReuseUidEnabledFor(setting: PhoneReuseUidSetting, organizationId: number | null | undefined): boolean {
  if (setting.mode === 'all') return true
  if (setting.mode !== 'orgs') return false
  const id = Number(organizationId)
  return Number.isSafeInteger(id) && id > 0 && setting.organizationIds.includes(id)
}

/**
 * UID của data đủ dạng để thử: chuỗi chỉ chữ số (bỏ hậu tố "_0" của Zalo), 12–25 chữ số, không bắt đầu bằng 0. UID Zalo thật dài
 * 14–19 chữ số; SĐT Việt Nam (kể cả mất số 0, kèm 84) dài 9–12 nên không lọt. Không phải chuỗi hay không đủ dạng thì tra số như cũ.
 */
export function phoneReuseUidCandidate(uid: unknown): string | null {
  if (typeof uid !== 'string') return null
  const value = uid.trim()
  if (!value) return null
  const digits = value.replace(/_0$/, '')
  if (!/^[1-9][0-9]{11,24}$/.test(digits)) return null
  // Dạng SĐT (0 / 84 / +84 đầu, 9–11 chữ số): không bao giờ coi là UID.
  if (/^(?:84|0)\d{8,10}$/.test(digits)) return null
  return value
}
