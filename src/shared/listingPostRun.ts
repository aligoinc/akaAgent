/**
 * Chạy đăng tin BĐS (đợt 2, phương án docs/BDS_LISTING_POST_PLAN.md mục 3.10–3.12): tên block, mã lỗi, và bộ đổi tin gốc sang dữ liệu cho
 * block của từng trang. Thuần logic (không Electron, không DB): bộ chạy ở main, bộ sinh migration V740 và bài kiểm dùng chung.
 */
import {
  LISTING_SITE_LABELS, activeSiteFields, isListingSite, listingSiteNumber, listingWhenMatches, parseVietnameseNumber, resolveListingSiteValues,
  validateListingForSite, type ListingCampaignSettings, type ListingDraft, type ListingSite, type ListingSiteOverrides, type ListingSiteSettings, type ListingSiteSpec,
  type ListingWhen
} from './listingPost'

/** Trang đã có bộ chạy đăng tin. */
export const LISTING_POST_RUNNABLE_SITES: readonly ListingSite[] = ['batdongsan', 'nhatot', 'alonhadat', 'cafeland', 'guland', 'muaban']

/** Trang đòi mã an toàn lúc gửi tin: app hiện ảnh mã để khách gõ (anh chốt 06/12/2026, phương án mục 9a câu 6), không tự đọc mã. */
export const LISTING_POST_CAPTCHA_SITES: readonly ListingSite[] = ['alonhadat']
/** Chờ khách gõ mã an toàn tối đa (rồi giữ tin, thử lại sau). */
export const LISTING_CAPTCHA_WAIT_MS = 180_000
/** Gõ sai mấy lần thì thôi hỏi (trang đổi mã sau mỗi lần sai). */
export const LISTING_CAPTCHA_MAX_ATTEMPTS = 3

export const LISTING_CAPTCHA_EVENT = 'listing-post:captcha'
export const LISTING_CAPTCHA_CLOSE_EVENT = 'listing-post:captcha-close'
export const LISTING_CAPTCHA_ANSWER = 'listing-post:captcha-answer'

/** Hỏi khách mã an toàn (main → giao diện). Ảnh là data URL PNG đọc từ ảnh trang đang hiện. */
export interface ListingCaptchaPrompt {
  requestId: string
  site: ListingSite
  image: string
  /** 0 = lần đầu; > 0 = khách vừa gõ sai, trang đã đổi mã. */
  attempt: number
  campaignId: number | null
  campaignName: string
  accountName: string
  /** Hết giờ (ms, giờ máy) thì giữ tin, thử lại sau. */
  expiresAt: number
}

export const LISTING_POST_BLOCKS = {
  batdongsanFill: '[engine] web_post_batdongsan_fill',
  batdongsanPhotos: '[engine] web_post_batdongsan_photos',
  batdongsanConfig: '[engine] web_post_batdongsan_config',
  batdongsanSubmit: '[engine] web_post_batdongsan_submit',
  nhatotFill: '[engine] web_post_nhatot_fill',
  nhatotSubmit: '[engine] web_post_nhatot_submit',
  alonhadatFill: '[engine] web_post_alonhadat_fill',
  alonhadatCaptcha: '[engine] web_post_alonhadat_captcha',
  alonhadatSubmit: '[engine] web_post_alonhadat_submit',
  cafelandFill: '[engine] web_post_cafeland_fill',
  cafelandSubmit: '[engine] web_post_cafeland_submit',
  gulandFill: '[engine] web_post_guland_fill',
  gulandSubmit: '[engine] web_post_guland_submit',
  muabanFill: '[engine] web_post_muaban_fill',
  muabanSubmit: '[engine] web_post_muaban_submit'
} as const

export const LISTING_POST_BLOCK_NAMES: Readonly<Partial<Record<ListingSite, readonly string[]>>> = {
  batdongsan: [LISTING_POST_BLOCKS.batdongsanFill, LISTING_POST_BLOCKS.batdongsanPhotos, LISTING_POST_BLOCKS.batdongsanConfig, LISTING_POST_BLOCKS.batdongsanSubmit],
  nhatot: [LISTING_POST_BLOCKS.nhatotFill, LISTING_POST_BLOCKS.nhatotSubmit],
  alonhadat: [LISTING_POST_BLOCKS.alonhadatFill, LISTING_POST_BLOCKS.alonhadatCaptcha, LISTING_POST_BLOCKS.alonhadatSubmit],
  cafeland: [LISTING_POST_BLOCKS.cafelandFill, LISTING_POST_BLOCKS.cafelandSubmit],
  guland: [LISTING_POST_BLOCKS.gulandFill, LISTING_POST_BLOCKS.gulandSubmit],
  muaban: [LISTING_POST_BLOCKS.muabanFill, LISTING_POST_BLOCKS.muabanSubmit]
}

/**
 * Mã lỗi đăng tin (V740). Câu cho khách là bản nháp chờ anh duyệt. WB01 (trang đòi xác minh truy cập) dùng lại mã quét data.
 * pause = tạm dừng chiến dịch, tin giữ lại; close = đóng tin, không gửi lại.
 */
export const LISTING_POST_ERRORS = {
  loginRequired: { code: 'err_web_post_login_required', publicCode: 'WP01' },
  balance: { code: 'err_web_post_balance', publicCode: 'WP02' },
  feeOverMax: { code: 'err_web_post_fee_over_max', publicCode: 'WP03' },
  siteRejected: { code: 'err_web_post_site_rejected', publicCode: 'WP04' },
  layoutChanged: { code: 'err_web_post_layout_changed', publicCode: 'WP05' },
  listingInvalid: { code: 'err_web_post_listing_invalid', publicCode: 'WP06' },
  payStep: { code: 'err_web_post_payment_step', publicCode: 'WP07' },
  photos: { code: 'err_web_post_photos', publicCode: 'WP08' },
  captcha: { code: 'err_web_post_captcha', publicCode: 'WP09' },
  siteQuota: { code: 'err_web_post_site_quota', publicCode: 'WP10' }
} as const
export type ListingPostErrorKey = keyof typeof LISTING_POST_ERRORS

/** Batdongsan: mã gói của trang (data-tracking-label "type=N" của thẻ gói). */
export const BATDONGSAN_PACKAGE_TYPES: Readonly<Record<string, string>> = { normal: '5' }

export interface ListingPostBlockValue { value: string | number; code?: string }

export interface ListingPostRunInput {
  site: ListingSite
  /** Khoá ô của trang → giá trị (chữ trên trang) và mã nút chọn nếu trang có. */
  values: Record<string, ListingPostBlockValue>
  /** Khoá ô → chữ block gõ thật vào ô (số đã định dạng theo trang, tiêu đề, mô tả, số nhà). */
  typed: Record<string, string>
  /** Batdongsan: mã gói của trang; Nhà Tốt: không dùng. */
  packageType: string | null
  /** Số ngày đăng; null = trang tự chọn ít nhất. */
  days: number | null
  /** Nhà Tốt "Bạn là": chữ trên nút. */
  poster: string | null
  maxFeeVnd: number | null
  /** Câu lỗi của bộ kiểm (tin không còn đủ để đăng trên trang này, ví dụ bộ trường của trang đổi sau khi lưu). */
  issues: string[]
}

const whenMatches = (draft: ListingDraft, when: ListingWhen | undefined): boolean => listingWhenMatches(draft, when)

/** Số gõ vào ô của trang: số nguyên giữ nguyên; số lẻ theo dấu thập phân của trang. */
export function listingTypedNumber(value: unknown, decimal: ',' | '.'): string {
  // Chuỗi (khách gõ ở phần của trang) đọc theo cách viết của người Việt: "1.200" là 1200, không phải 1,2.
  const n = typeof value === 'number' ? value : parseVietnameseNumber(value) ?? NaN
  if (!Number.isFinite(n)) return ''
  if (Number.isInteger(n)) return String(n)
  return String(Math.round(n * 100) / 100).replace('.', decimal)
}

/** int: số nguyên (làm tròn); thousand: nghìn đồng, số nguyên (Alonhadat nhập giá theo nghìn đồng). */
const TYPED_KEYS: Readonly<Partial<Record<ListingSite, Record<string, 'number' | 'money' | 'text' | 'int' | 'thousand'>>>> = {
  batdongsan: { area: 'number', price: 'money', roadWidth: 'number', frontage: 'number', title: 'text', description: 'text' },
  nhatot: { area: 'number', areaOther: 'number', width: 'number', length: 'number', floors: 'number', title: 'text', price: 'money', description: 'text', houseNumber: 'text' },
  alonhadat: { title: 'text', description: 'text', houseNumber: 'text', area: 'int', price: 'thousand', width: 'number', length: 'number',
    roadWidth: 'number', roadWidthOther: 'number', floors: 'int', floorsOther: 'int', bedrooms: 'int', bedroomsOther: 'int' },
  cafeland: { title: 'text', description: 'text', houseNumber: 'text', area: 'number', price: 'money', width: 'number', length: 'number', bedrooms: 'int',
    bedroomsOther: 'int', bathrooms: 'int', maxOccupants: 'int', minLeaseTerm: 'int' },
  guland: { title: 'text', description: 'text', houseNumber: 'text', area: 'number', residentialArea: 'number', width: 'number', length: 'number',
    buildArea: 'number', floors: 'int', builtYears: 'int', bedrooms: 'int', bedroomsApartment: 'int', bathrooms: 'int', roadWidth: 'number',
    priceSale: 'money', priceRent: 'money' },
  muaban: { title: 'text', description: 'text', houseNumber: 'text', floors: 'int', livingArea: 'number', landArea: 'number', landAreaLand: 'number', landAreaRent: 'number',
    width: 'number', length: 'number', price: 'money', bedrooms: 'int', bathrooms: 'int', roadWidth: 'number' }
}
const DECIMAL: Readonly<Partial<Record<ListingSite, ',' | '.'>>> = { batdongsan: ',', nhatot: ',', alonhadat: '.', cafeland: '.', guland: '.', muaban: ',' }

/** Đổi tin gốc (+ phần sửa riêng của trang, cài đặt đăng) thành dữ liệu cho block của trang. */
export function buildListingPostRunInput(
  draft: ListingDraft, spec: ListingSiteSpec, overrides: ListingSiteOverrides = {}, settings: ListingSiteSettings | null = null
): ListingPostRunInput {
  const site = spec.site
  const fields = new Map(activeSiteFields(draft, spec).map(field => [field.key, field]))
  const values: Record<string, ListingPostBlockValue> = {}
  for (const item of resolveListingSiteValues(draft, spec, overrides)) {
    if (item.value === null || String(item.value).trim() === '') continue
    const field = fields.get(item.key)
    const option = field?.type === 'select'
      ? (field.options || []).find(opt => opt.value === String(item.value) && whenMatches(draft, opt.when)) : undefined
    values[item.key] = { value: item.value, ...(option?.code ? { code: option.code } : {}) }
  }
  const typed: Record<string, string> = {}
  for (const [key, kind] of Object.entries(TYPED_KEYS[site] || {})) {
    const item = values[key]
    if (!item) continue
    const field = fields.get(key)
    // Số đọc như bộ kiểm (ô giá đọc như tiền); không đọc được thì bỏ ô (bộ kiểm đã báo).
    const n = kind === 'text' ? NaN : field ? listingSiteNumber(field, item.value) ?? NaN
      : typeof item.value === 'number' ? item.value : parseVietnameseNumber(item.value) ?? NaN
    typed[key] = kind === 'text' ? String(item.value).trim()
      : kind === 'money' ? String(Math.round(n))
      : kind === 'int' ? String(Math.round(n))
      : kind === 'thousand' ? String(Math.round(n / 1000))
      : listingTypedNumber(n, DECIMAL[site] || ',')
    if (!typed[key] || typed[key] === 'NaN') delete typed[key]
  }
  const days = settings?.days ?? (spec.days.length ? Math.min(...spec.days) : null)
  const poster = settings?.posterType ? spec.posterTypes?.find(item => item.value === settings.posterType)?.label ?? null : null
  const issues = validateListingForSite(draft, spec, overrides, settings).map(issue => issue.message)
  return {
    site,
    values,
    typed,
    packageType: site === 'batdongsan' ? BATDONGSAN_PACKAGE_TYPES[settings?.packageCode || 'normal'] ?? null : null,
    days,
    poster,
    maxFeeVnd: settings?.maxFeeVnd ?? null,
    issues
  }
}

/** Đọc extraSettings.listingPost của chiến dịch; sai khuôn thì null (bộ chạy báo tin không hợp lệ). */
export function parseListingCampaignSettings(raw: unknown): ListingCampaignSettings | null {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null
  if (!o || !isListingSite(o.site)) return null
  const listingPostId = Number(o.listingPostId)
  // Chiến dịch Copy từ nguồn: listingPostId = 0, tin theo từng dòng data.
  const source = o.source === true
  if (!Number.isSafeInteger(listingPostId) || (source ? listingPostId < 0 : listingPostId <= 0)) return null
  const overrides: ListingSiteOverrides = {}
  if (o.overrides && typeof o.overrides === 'object' && !Array.isArray(o.overrides)) {
    for (const [key, value] of Object.entries(o.overrides as Record<string, unknown>)) {
      if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) overrides[key] = value
    }
  }
  const st = o.settings && typeof o.settings === 'object' && !Array.isArray(o.settings) ? o.settings as Record<string, unknown> : {}
  const num = (value: unknown): number | null => value === null || value === undefined || value === '' ? null
    : Number.isFinite(Number(value)) ? Number(value) : null
  return {
    site: o.site,
    groupId: String(o.groupId ?? ''),
    listingPostId,
    specVersion: Number(o.specVersion) || 1,
    overrides,
    ...(source ? { source: true } : {}),
    settings: {
      packageCode: typeof st.packageCode === 'string' && st.packageCode ? st.packageCode : 'normal',
      days: num(st.days),
      maxFeeVnd: num(st.maxFeeVnd),
      posterType: typeof st.posterType === 'string' ? st.posterType : null
    }
  }
}

/** Phí trang báo có được trả không: chỉ khi khách đã đặt phí tối đa và phí không vượt. */
export function listingFeeAllowed(fee: number | null, maxFeeVnd: number | null): boolean {
  return fee !== null && Number.isFinite(fee) && fee >= 0 && maxFeeVnd !== null && Number.isFinite(maxFeeVnd) && fee <= maxFeeVnd
}

/** Câu tiến trình / lịch sử (bản nháp, chờ anh duyệt). */
export const LISTING_POST_TEXT = {
  // Câu anh duyệt 09/12/2026.
  posted: (site: ListingSite, link: string) => `📝 Đã đăng tin lên ${LISTING_SITE_LABELS[site]}, đang chờ duyệt${link ? `: ${link}` : ''}`,
  fee: (site: ListingSite, fee: number) => `ℹ️ Phí đăng tin trên ${LISTING_SITE_LABELS[site]}: ${fee.toLocaleString('vi-VN')} đ`
}
