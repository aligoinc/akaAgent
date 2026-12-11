/**
 * Lời giới thiệu "akaBiz đã có trên iPhone" (docs/AKA_ASSISTANT_WEB_FLOAT_AND_IOS_PROMO_PLAN.md mục 3).
 *
 * Dùng chung Web và Desktop: Desktop chép nguyên văn sang `src/shared/iosAppPromo.ts` (bài kiểm so md5), nên sửa ở đây
 * trước rồi chép lại. Không đọc DOM, không đọc bộ nhớ trình duyệt: nơi gọi đưa user agent, cài đặt thông báo và chuỗi đã lưu.
 *
 * - Ai thấy: Desktop, Web trên máy tính, Web trên trình duyệt iPhone. Không thấy: người đã có iPhone nhận thông báo đẩy
 *   của akaBiz, Android, iPad, máy không nhận ra.
 * - "Đã có app iPhone": cài đặt thông báo có thiết bị nhận thông báo đẩy đang bật (`enabled` và `hasToken`).
 * - "Để sau" hoặc đóng: 30 ngày sau mới hiện lại. Bấm "Mở App Store" / "Tải app": thôi hẳn.
 */

export const IOS_APP_STORE_URL = 'https://apps.apple.com/vn/app/akabiz-agent/id6814697156'
export const IOS_APP_NAME = 'akaBiz Agent'
export const IOS_APP_PROMO_HIDE_DAYS = 30
const DAY_MS = 86_400_000

/** Câu chữ anh duyệt ngày 11/12/2026 (mục 3.4 của phương án). */
export const IOS_APP_PROMO_COPY = {
  title: 'akaBiz đã có trên iPhone',
  body: 'Xem chiến dịch, nhận báo ngay khi chiến dịch dừng hoặc khách hỏi giá, và hỏi Trợ lý aka ngay trên điện thoại.',
  qrHint: 'Quét mã bằng camera iPhone để tải app akaBiz Agent.',
  qrAlt: 'Mã QR tải app akaBiz Agent trên App Store',
  openStore: 'Mở App Store',
  later: 'Để sau',
  close: 'Đóng',
  menuItem: 'Tải app iPhone',
  newBadge: 'Mới',
  safariTitle: 'akaBiz đã có app trên iPhone',
  safariBody: 'Báo ngay khi chiến dịch dừng, trả lời khách nhanh hơn.',
  safariAction: 'Tải app'
} as const

/** `desktop`: app akaAgent trên máy tính; `web-computer`: Web trên máy tính; `web-iphone`: Web trên trình duyệt iPhone. */
export type IosAppPromoPlace = 'desktop' | 'web-computer' | 'web-iphone' | 'none'

export interface IosAppPromoPlaceInput {
  userAgent: string
  /** `navigator.maxTouchPoints`: iPad đời mới báo user agent của máy Mac, chỉ phân biệt được bằng màn hình cảm ứng. */
  maxTouchPoints?: number
  /** Đang chạy trong app Desktop. */
  desktopApp?: boolean
}

export function iosAppPromoPlace(input: IosAppPromoPlaceInput): IosAppPromoPlace {
  if (input.desktopApp) return 'desktop'
  const ua = input.userAgent || ''
  if (/iphone|ipod/i.test(ua)) return 'web-iphone'
  // iPad, Android và máy cảm ứng khác: app chỉ có cho iPhone, không mời.
  if (/ipad|android|mobile|silk|kindle|playbook|bb10|windows phone/i.test(ua)) return 'none'
  if (/macintosh/i.test(ua) && (input.maxTouchPoints ?? 0) > 1) return 'none'
  return 'web-computer'
}

export interface IosAppPromoDeviceLike { enabled: boolean; hasToken: boolean }
export interface IosAppPromoSettingsLike { channels: { push: { devices: readonly IosAppPromoDeviceLike[] } } }

/** true: đã có iPhone nhận thông báo đẩy đang bật; false: chưa có; null: chưa đọc được cài đặt (không mời). */
export function iosAppPromoHasApp(settings: IosAppPromoSettingsLike | null | undefined): boolean | null {
  const devices = settings?.channels?.push?.devices
  if (!Array.isArray(devices)) return null
  return devices.some(device => device.enabled === true && device.hasToken === true)
}

/** Nhớ theo tổ chức + nhân viên trên máy này. `dismissedAt` / `storeOpenedAt`: mốc ms; `menuSeen`: đã mở menu của nút. */
export interface IosAppPromoState {
  dismissedAt: number | null
  storeOpenedAt: number | null
  menuSeen: boolean
}

export const IOS_APP_PROMO_EMPTY_STATE: IosAppPromoState = Object.freeze({ dismissedAt: null, storeOpenedAt: null, menuSeen: false })

export function iosAppPromoStorageKey(scope: string): string {
  return `aka.iosAppPromo.v1:${scope}`
}

const positiveMs = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : null

/** Chuỗi hỏng / không có: coi như chưa từng hiện. */
export function parseIosAppPromoState(raw: string | null | undefined): IosAppPromoState {
  if (!raw) return IOS_APP_PROMO_EMPTY_STATE
  try {
    const value = JSON.parse(raw) as Record<string, unknown> | null
    if (!value || typeof value !== 'object') return IOS_APP_PROMO_EMPTY_STATE
    return { dismissedAt: positiveMs(value.dismissedAt), storeOpenedAt: positiveMs(value.storeOpenedAt), menuSeen: value.menuSeen === true }
  } catch {
    return IOS_APP_PROMO_EMPTY_STATE
  }
}

export function serializeIosAppPromoState(state: IosAppPromoState): string {
  return JSON.stringify({ dismissedAt: state.dismissedAt, storeOpenedAt: state.storeOpenedAt, menuSeen: state.menuSeen })
}

export const iosAppPromoAfterDismiss = (state: IosAppPromoState, nowMs: number): IosAppPromoState => ({ ...state, dismissedAt: Math.floor(nowMs) })
export const iosAppPromoAfterStoreOpen = (state: IosAppPromoState, nowMs: number): IosAppPromoState => ({ ...state, storeOpenedAt: Math.floor(nowMs) })
export const iosAppPromoAfterMenuSeen = (state: IosAppPromoState): IosAppPromoState => state.menuSeen ? state : ({ ...state, menuSeen: true })

/** Đã mở App Store (thôi hẳn) hoặc vừa bấm "Để sau" / đóng chưa đủ 30 ngày. Giờ máy bị kéo lùi về trước mốc thì vẫn coi là đang ẩn. */
export function iosAppPromoSnoozed(state: IosAppPromoState, nowMs: number): boolean {
  if (state.storeOpenedAt !== null) return true
  if (state.dismissedAt === null) return false
  return nowMs - state.dismissedAt < IOS_APP_PROMO_HIDE_DAYS * DAY_MS
}

export interface IosAppPromoInput {
  place: IosAppPromoPlace
  hasApp: boolean | null
  state: IosAppPromoState
  nowMs: number
}

/** Thẻ giới thiệu có mã QR cạnh nút Trợ lý (Desktop, Web trên máy tính). */
export function iosAppPromoCardVisible(input: IosAppPromoInput): boolean {
  return (input.place === 'desktop' || input.place === 'web-computer') && input.hasApp === false && !iosAppPromoSnoozed(input.state, input.nowMs)
}

/** Dòng "akaBiz đã có app trên iPhone" trên Web mở bằng trình duyệt iPhone. */
export function iosAppPromoBannerVisible(input: IosAppPromoInput): boolean {
  return input.place === 'web-iphone' && input.hasApp === false && !iosAppPromoSnoozed(input.state, input.nowMs)
}

/** Mục "Tải app iPhone" trong menu của nút: luôn có, trừ khi đã có app iPhone hoặc máy không phải nơi mời. */
export function iosAppPromoMenuItemVisible(place: IosAppPromoPlace, hasApp: boolean | null): boolean {
  return place !== 'none' && hasApp !== true
}

/** Chấm "Mới" trên nút tới khi khách mở menu lần đầu (chỉ khi chắc chắn chưa có app). */
export function iosAppPromoMenuDot(place: IosAppPromoPlace, hasApp: boolean | null, state: IosAppPromoState): boolean {
  return (place === 'desktop' || place === 'web-computer') && hasApp === false && !state.menuSeen && state.storeOpenedAt === null
}

/** Có cần đọc cài đặt thông báo không: không đọc khi máy không phải nơi mời hoặc đã mở App Store. */
export function iosAppPromoNeedsSettings(place: IosAppPromoPlace, state: IosAppPromoState): boolean {
  return place !== 'none' && state.storeOpenedAt === null
}
