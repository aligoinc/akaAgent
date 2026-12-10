// Đăng tin BĐS lên các trang (Batdongsan, Nhà Tốt…): hợp đồng dùng chung cho main, renderer, bài kiểm và bộ sinh migration.
// Phương án: docs/BDS_LISTING_POST_PLAN.md. Form thật của từng trang (đợt 0): docs/BDS_LISTING_POST_DOT0.md.
// Hai lớp dữ liệu: "tin gốc" (không phụ thuộc trang) và "trường theo trang" (đổi từ tin gốc theo bộ trường của trang).
// Mọi hàm ở đây thuần logic, không đọc DB / mạng.

export const LISTING_POST_SETTING_KEY = 'web_post.campaigns'

export type ListingSite = 'batdongsan' | 'nhatot' | 'cafeland' | 'alonhadat' | 'muaban' | 'guland'
export const LISTING_SITES: readonly ListingSite[] = ['batdongsan', 'nhatot', 'cafeland', 'alonhadat', 'muaban', 'guland']

export const LISTING_SITE_LABELS: Readonly<Record<ListingSite, string>> = {
  batdongsan: 'Batdongsan',
  nhatot: 'Nhà Tốt',
  cafeland: 'Cafeland',
  alonhadat: 'Alonhadat',
  muaban: 'Mua Bán',
  guland: 'Guland'
}

/** Trang mở đầu của tab Trình duyệt khi tài khoản thuộc trang đó (khách tự đăng nhập ở đây). */
export const LISTING_SITE_HOME_URLS: Readonly<Record<ListingSite, string>> = {
  batdongsan: 'https://batdongsan.com.vn/',
  nhatot: 'https://www.nhatot.com/',
  cafeland: 'https://nhadat.cafeland.vn/',
  alonhadat: 'https://alonhadat.com.vn/',
  muaban: 'https://muaban.net/',
  guland: 'https://guland.vn/'
}

/** Trang đã có bộ trường để lưu tin (đợt 1: hai trang đầu theo thứ tự anh chốt). */
export const LISTING_SITES_READY: readonly ListingSite[] = ['batdongsan', 'nhatot', 'alonhadat', 'cafeland', 'guland', 'muaban']

export function isListingSite(value: unknown): value is ListingSite {
  return typeof value === 'string' && (LISTING_SITES as readonly string[]).includes(value)
}

/** Mã loại chiến dịch và mã thao tác tính hạn mức trùng nhau: mỗi tin gửi đi một lượt. */
export function listingPostActionId(site: ListingSite): string {
  return `web_post_${site}`
}

export const LISTING_POST_ACTION_NAMES: Readonly<Record<ListingSite, string>> = {
  batdongsan: 'Đăng tin Batdongsan',
  nhatot: 'Đăng tin Nhà Tốt',
  cafeland: 'Đăng tin Cafeland',
  alonhadat: 'Đăng tin Alonhadat',
  muaban: 'Đăng tin Mua Bán',
  guland: 'Đăng tin Guland'
}

export function getListingSiteByActionId(actionId: string | null | undefined): ListingSite | null {
  const match = /^web_post_([a-z]+)$/.exec(String(actionId || ''))
  return match && isListingSite(match[1]) ? match[1] : null
}

export function isListingPostAction(actionId: string | null | undefined): boolean {
  return getListingSiteByActionId(actionId) !== null
}

// ---------------------------------------------------------------------------
// Công tắc `web_post.campaigns`

export type ListingPostLimits = { defaultDaily: number; maxDaily: number; minSleepSeconds: number }
export const LISTING_POST_DEFAULT_LIMITS: ListingPostLimits = { defaultDaily: 5, maxDaily: 20, minSleepSeconds: 60 }
/** autoPost: DB đã có bộ chạy đăng tin (V740 đặt true); false thì Lưu chỉ lưu tin, chiến dịch tạm dừng chờ bản có tự đăng. */
export type ListingPostSetting = { organizationIds: number[] | null; limits: ListingPostLimits; autoPost: boolean }

function intIn(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
  return Number.isFinite(n) && Math.floor(n) >= min && Math.floor(n) <= max ? Math.floor(n) : fallback
}

/** Sai / thiếu = không tổ chức nào. `mode: all` = mọi tổ chức. */
export function parseListingPostSetting(raw: unknown): ListingPostSetting {
  let value = raw
  if (typeof raw === 'string') { try { value = JSON.parse(raw) } catch { value = null } }
  const obj = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  const organizationIds = obj.mode === 'all' ? null : Array.isArray(obj.organizationIds)
    ? obj.organizationIds.map(Number).filter(id => Number.isInteger(id) && id > 0) : []
  const l = obj.limits && typeof obj.limits === 'object' ? obj.limits as Record<string, unknown> : {}
  const maxDaily = intIn(l.maxDaily, LISTING_POST_DEFAULT_LIMITS.maxDaily, 1, 1000)
  return {
    organizationIds,
    autoPost: obj.autoPost === true,
    limits: {
      maxDaily,
      defaultDaily: Math.min(intIn(l.defaultDaily, LISTING_POST_DEFAULT_LIMITS.defaultDaily, 1, 1000), maxDaily),
      minSleepSeconds: intIn(l.minSleepSeconds, LISTING_POST_DEFAULT_LIMITS.minSleepSeconds, 0, 3600)
    }
  }
}

export function listingPostCoversOrganization(setting: ListingPostSetting, organizationId: number | null | undefined): boolean {
  if (!organizationId || organizationId <= 0) return false
  return setting.organizationIds === null || setting.organizationIds.includes(organizationId)
}

// ---------------------------------------------------------------------------
// Tin gốc

export const LISTING_DEALS = { sell: 'Bán', rent: 'Cho thuê' } as const
export const LISTING_PROPERTY_TYPES = {
  apartment: 'Căn hộ chung cư',
  mini_apartment: 'Chung cư mini, căn hộ dịch vụ',
  house: 'Nhà riêng, nhà trong hẻm',
  street_house: 'Nhà mặt phố',
  villa: 'Biệt thự, nhà liền kề',
  shophouse: 'Shophouse, nhà phố thương mại',
  land: 'Đất',
  project_land: 'Đất nền dự án',
  room: 'Phòng trọ',
  office: 'Văn phòng, mặt bằng kinh doanh',
  warehouse: 'Kho, nhà xưởng',
  farm: 'Trang trại, khu nghỉ dưỡng',
  condotel: 'Condotel',
  other: 'Loại khác'
} as const
export const LISTING_PRICE_UNITS = { total: 'Tổng giá', per_m2: 'Mỗi m²', per_month: 'Mỗi tháng', negotiable: 'Thoả thuận' } as const
export const LISTING_LEGAL = {
  red_book: 'Sổ đỏ / sổ hồng riêng',
  shared_book: 'Sổ chung / vi bằng',
  pending: 'Đang chờ sổ',
  contract: 'Hợp đồng mua bán',
  handwritten: 'Giấy tờ viết tay',
  none: 'Không có sổ'
} as const
export const LISTING_FURNITURE = { premium: 'Cao cấp', full: 'Đầy đủ', basic: 'Cơ bản', none: 'Không nội thất' } as const
export const LISTING_DIRECTIONS = {
  east: 'Đông', west: 'Tây', south: 'Nam', north: 'Bắc',
  north_east: 'Đông Bắc', north_west: 'Tây Bắc', south_east: 'Đông Nam', south_west: 'Tây Nam'
} as const

export type ListingFieldKey =
  | 'deal' | 'propertyType'
  | 'province' | 'ward' | 'district' | 'oldWard' | 'street' | 'houseNumber' | 'project'
  | 'area' | 'width' | 'length' | 'frontage' | 'roadWidth'
  | 'price' | 'priceUnit' | 'legal' | 'bedrooms' | 'bathrooms' | 'floors' | 'direction' | 'furniture'
  | 'title' | 'description'

export type ListingFieldKind = 'enum' | 'text' | 'number' | 'money' | 'longtext'

export interface ListingFieldDef {
  label: string
  kind: ListingFieldKind
  options?: Readonly<Record<string, string>>
  unit?: string
  min?: number
  max?: number
  /** Ghi chú cho AI: ô này nghĩa là gì. */
  hint?: string
}

export const LISTING_FIELDS: Readonly<Record<ListingFieldKey, ListingFieldDef>> = {
  deal: { label: 'Loại giao dịch', kind: 'enum', options: LISTING_DEALS },
  propertyType: { label: 'Loại BĐS', kind: 'enum', options: LISTING_PROPERTY_TYPES },
  province: { label: 'Tỉnh / Thành phố', kind: 'text', max: 100 },
  ward: { label: 'Phường / Xã (mới)', kind: 'text', max: 100, hint: 'tên phường / xã sau sáp nhập 07/2025' },
  district: { label: 'Quận / Huyện (cũ)', kind: 'text', max: 100, hint: 'quận / huyện trước sáp nhập 07/2025' },
  oldWard: { label: 'Phường / Xã (cũ)', kind: 'text', max: 100, hint: 'phường / xã trước sáp nhập 07/2025' },
  street: { label: 'Đường / Phố', kind: 'text', max: 150 },
  houseNumber: { label: 'Số nhà, hẻm', kind: 'text', max: 150 },
  project: { label: 'Dự án', kind: 'text', max: 200 },
  area: { label: 'Diện tích', kind: 'number', unit: 'm²', min: 1, max: 10_000_000 },
  width: { label: 'Chiều ngang', kind: 'number', unit: 'm', min: 0.1, max: 10_000 },
  length: { label: 'Chiều dài', kind: 'number', unit: 'm', min: 0.1, max: 10_000 },
  frontage: { label: 'Mặt tiền', kind: 'number', unit: 'm', min: 0.1, max: 10_000 },
  roadWidth: { label: 'Đường vào', kind: 'number', unit: 'm', min: 0.1, max: 1_000 },
  price: { label: 'Giá', kind: 'money', unit: 'đ', min: 1_000, max: 1e14 },
  priceUnit: { label: 'Kiểu giá', kind: 'enum', options: LISTING_PRICE_UNITS },
  legal: { label: 'Pháp lý', kind: 'enum', options: LISTING_LEGAL },
  bedrooms: { label: 'Số phòng ngủ', kind: 'number', min: 0, max: 100 },
  bathrooms: { label: 'Số WC', kind: 'number', min: 0, max: 100 },
  floors: { label: 'Số tầng', kind: 'number', min: 0, max: 200 },
  direction: { label: 'Hướng', kind: 'enum', options: LISTING_DIRECTIONS },
  furniture: { label: 'Nội thất', kind: 'enum', options: LISTING_FURNITURE },
  title: { label: 'Tiêu đề', kind: 'text', min: 1, max: 200 },
  description: { label: 'Mô tả', kind: 'longtext', min: 1, max: 5000 }
}

export const LISTING_FIELD_KEYS = Object.keys(LISTING_FIELDS) as ListingFieldKey[]
/** Ô AI đọc được từ dữ liệu khách (tiêu đề / mô tả do AI điều phối viết, không lấy nguyên văn từ nguồn). */
export const LISTING_FACT_FIELDS = LISTING_FIELD_KEYS.filter(key => key !== 'title' && key !== 'description')

/**
 * Dữ kiện chỉ một vài trang đòi (ô riêng của trang, tin gốc không có): AI đọc tin chỉ ghi khi dữ liệu ghi rõ. Copy từ nguồn dùng để điền ô riêng
 * của trang đích (anh chốt 09/12/2026: AI lấy khi nguồn ghi rõ, không có thì không đăng lên trang đó); form nhập tay chưa dùng.
 */
export const LISTING_SITE_FACT_FIELDS = ['landArea', 'builtYear', 'builtYears', 'minLeaseTerm', 'maxOccupants'] as const
export type ListingSiteFactField = typeof LISTING_SITE_FACT_FIELDS[number]
export function isListingSiteFactField(value: unknown): value is ListingSiteFactField {
  return typeof value === 'string' && (LISTING_SITE_FACT_FIELDS as readonly string[]).includes(value)
}

export function isListingFieldKey(value: unknown): value is ListingFieldKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(LISTING_FIELDS, value)
}

export type ListingSourceKind = 'user' | 'ai' | 'answer'
export interface ListingFieldSource {
  kind: ListingSourceKind
  /** Nguồn khách đọc được: "Tin nhắn", "Ảnh 3", "bang-gia.xlsx dòng 3", "Bạn trả lời aka". */
  ref?: string
  /** Đoạn gốc AI đọc ra (để khách đối chiếu khi AI đọc sai). */
  quote?: string
  /** Lượt AI đặt giá trị (để Hoàn tác từng lượt). */
  turn?: number
}
export interface ListingFieldState {
  value: string | number
  source: ListingFieldSource
}
export type ListingFields = Partial<Record<ListingFieldKey, ListingFieldState>>

export interface ListingPhoto {
  id: string
  name: string
  cloudUrl?: string | null
  localPath?: string | null
  /** Lấy từ thư viện media lúc thêm ảnh (ảnh cũ không có thì bỏ qua bước kiểm định dạng / dung lượng của trang). */
  mimeType?: string | null
  sizeBytes?: number | null
  source: ListingFieldSource
}

export interface ListingDraft {
  version: 1
  fields: ListingFields
  /** Ảnh sẽ đăng, theo thứ tự; ảnh đầu là ảnh bìa. Ảnh chỉ để lấy thông tin (ảnh sổ) không nằm ở đây. */
  photos: ListingPhoto[]
}

export function emptyListingDraft(): ListingDraft {
  return { version: 1, fields: {}, photos: [] }
}

export function listingValue(draft: ListingDraft, key: ListingFieldKey): string | number | null {
  const state = draft.fields[key]
  return state === undefined ? null : state.value
}

// ---------------------------------------------------------------------------
// Đọc giá trị gõ tay / AI trả (chữ) thành giá trị của ô

function fold(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

/** Số theo cách viết của người Việt: "62,5" = 62.5; "1.200" = 1200; "1.250,5" = 1250.5. */
export function parseVietnameseNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  const match = /-?\d[\d.,]*/.exec(String(raw ?? ''))
  if (!match) return null
  let text = match[0].replace(/[.,]+$/, '')
  const dots = (text.match(/\./g) || []).length, commas = (text.match(/,/g) || []).length
  if (dots && commas) {
    text = text.lastIndexOf(',') > text.lastIndexOf('.') ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '')
  } else if (dots + commas > 1) {
    text = text.replace(/[.,]/g, '')
  } else if (dots + commas === 1) {
    const [whole, part] = text.split(/[.,]/)
    // "1.200" / "12,000": nhóm hàng nghìn; "62,5" / "3.5": phần thập phân.
    text = part.length === 3 && whole.length <= 3 && whole !== '0' ? whole + part : `${whole}.${part}`
  }
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

const MONEY_UNITS: Array<[RegExp, number]> = [
  [/^(ty|ti)$/, 1e9],
  [/^(trieu|tr|cu)$/, 1e6],
  [/^(nghin|ngan|k)$/, 1e3]
]

function moneyUnit(word: string | undefined): number {
  return word ? MONEY_UNITS.find(([pattern]) => pattern.test(word))?.[1] ?? 0 : 0
}

/**
 * Tiền theo cách viết của người Việt, ra số đồng: "8,5 tỷ", "8 tỷ 5", "8 tỷ 500 triệu", "850tr", "15 triệu/tháng", "12.000.000".
 * Cách viết hai nghĩa ("8 tỷ 50") hoặc không đọc được thì null: không đoán.
 */
export function parseVietnameseMoney(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : null
  const text = String(raw ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/(\d)\s+(?=\d{3}\b)/g, '$1')
  const tokens = text.match(/\d[\d.,]*|[a-z]+/g) || []
  let total = 0, lastUnit = 0, started = false
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!/^\d/.test(token)) {
      if (started) break
      continue
    }
    if (started && !lastUnit) break
    const value = parseVietnameseNumber(token)
    if (value === null) return null
    const unit = moneyUnit(tokens[i + 1])
    if (unit) {
      total += value * unit
      lastUnit = unit
      started = true
      i++
    } else if (lastUnit) {
      // "8 tỷ 5" = 8,5 tỷ; "8 tỷ 500" = 8 tỷ 500 triệu; hai chữ số thì hai nghĩa.
      const digits = token.replace(/\D/g, '').length
      if (digits === 1) total += value * lastUnit / 10
      else if (digits === 3) total += value * lastUnit / 1000
      else return null
      lastUnit = 0
    } else {
      total = value
      started = true
    }
  }
  return started && total > 0 ? Math.round(total) : null
}

function parseEnum(key: ListingFieldKey, raw: unknown): string | null {
  const options = LISTING_FIELDS[key].options || {}
  const text = String(raw ?? '').trim()
  if (Object.prototype.hasOwnProperty.call(options, text)) return text
  const folded = fold(text)
  if (!folded) return null
  for (const [value, label] of Object.entries(options)) {
    if (fold(label) === folded || fold(value) === folded) return value
  }
  // Tên gọi hay gặp không trùng nhãn.
  const aliases: Partial<Record<ListingFieldKey, Record<string, string>>> = {
    deal: { 'can ban': 'sell', 'ban gap': 'sell', 'thue': 'rent', 'can cho thue': 'rent' },
    legal: { 'so do': 'red_book', 'so hong': 'red_book', 'so do so hong': 'red_book', 'so rieng': 'red_book', 'so chung': 'shared_book', 'vi bang': 'shared_book', 'cho so': 'pending', 'hdmb': 'contract', 'giay tay': 'handwritten', 'chua co so': 'none' },
    furniture: { 'full noi that': 'full', 'noi that day du': 'full', 'noi that co ban': 'basic', 'nha tho': 'none', 'ban giao tho': 'none', 'noi that cao cap': 'premium' },
    propertyType: { 'shophouse': 'shophouse', 'can ho': 'apartment', 'chung cu': 'apartment', 'nha rieng': 'house', 'nha hem': 'house', 'nha trong hem': 'house', 'nha ngo': 'house', 'nha mat tien': 'street_house', 'biet thu': 'villa', 'lien ke': 'villa', 'dat nen': 'project_land', 'phong tro': 'room', 'van phong': 'office', 'mat bang': 'office', 'kho': 'warehouse', 'nha xuong': 'warehouse' },
    priceUnit: { 'tong': 'total', 'm2': 'per_m2', 'tren m2': 'per_m2', 'thang': 'per_month', 'tren thang': 'per_month', 'thoa thuan': 'negotiable' },
    direction: { 'dong nam': 'south_east', 'tay nam': 'south_west', 'dong bac': 'north_east', 'tay bac': 'north_west' }
  }
  const alias = aliases[key]?.[folded]
  if (alias) return alias
  // Tên viết rút gọn ("Biệt thự / liền kề", "Trang trại", "Chung cư mini"): khớp khi mọi chữ nằm trong đúng một nhãn.
  const words = folded.split(' ')
  if (words.length >= 2) {
    const hits = Object.entries(options).filter(([, label]) => {
      const labelWords = new Set(fold(label).split(' '))
      return words.every(word => labelWords.has(word))
    })
    if (hits.length === 1) return hits[0][0]
  }
  return null
}

export type ListingParseResult = { ok: true; value: string | number } | { ok: false; reason: 'empty' | 'invalid' | 'out_of_range' }

/** Đọc một giá trị (chữ khách gõ hoặc AI trả) thành giá trị của ô tin gốc. Không đọc được thì báo, không đoán. */
export function parseListingFieldValue(key: ListingFieldKey, raw: unknown): ListingParseResult {
  const def = LISTING_FIELDS[key]
  if (raw === null || raw === undefined || String(raw).trim() === '') return { ok: false, reason: 'empty' }
  if (def.kind === 'enum') {
    const value = parseEnum(key, raw)
    return value === null ? { ok: false, reason: 'invalid' } : { ok: true, value }
  }
  if (def.kind === 'number' || def.kind === 'money') {
    const value = def.kind === 'money' ? parseVietnameseMoney(raw) : parseVietnameseNumber(raw)
    if (value === null) return { ok: false, reason: 'invalid' }
    if ((def.min !== undefined && value < def.min) || (def.max !== undefined && value > def.max)) return { ok: false, reason: 'out_of_range' }
    return { ok: true, value }
  }
  const value = String(raw).replace(/\r\n?/g, '\n').replace(def.kind === 'longtext' ? /[ \t]+$/gm : /\s+/g, def.kind === 'longtext' ? '' : ' ').trim()
  if (def.max !== undefined && value.length > def.max) return { ok: false, reason: 'out_of_range' }
  return value ? { ok: true, value } : { ok: false, reason: 'empty' }
}

/** Giá trị hiển thị trong form / xem trước. */
export function formatListingValue(key: ListingFieldKey, value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  const def = LISTING_FIELDS[key]
  if (def.kind === 'enum') return def.options?.[String(value)] ?? String(value)
  if (def.kind === 'money') return formatVnd(Number(value))
  if (def.kind === 'number') return `${String(value).replace('.', ',')}${def.unit ? ` ${def.unit}` : ''}`
  return String(value)
}

export function formatVnd(value: number): string {
  if (!Number.isFinite(value)) return ''
  const unit = (n: number, size: number, name: string) => `${String(Math.round(n / size * 100) / 100).replace('.', ',')} ${name}`
  if (value >= 1e9) return unit(value, 1e9, 'tỷ')
  if (value >= 1e6) return unit(value, 1e6, 'triệu')
  return `${Math.round(value).toLocaleString('vi-VN')} đ`
}

// ---------------------------------------------------------------------------
// Bộ trường của từng trang (mô tả bằng dữ liệu; bản trong DB thắng bản trong code khi đọc được)

export interface ListingWhen {
  field: ListingFieldKey
  in: string[]
  /** Thêm điều kiện phải cùng đúng (Guland: ô của phần "Đất" chỉ có khi Bán nhà). */
  and?: ListingWhen
  /** Hoặc điều kiện này đúng (xét sau cả cụm field / in / and). */
  or?: ListingWhen
}

export interface ListingSiteOption {
  /** Giá trị đặt vào ô của trang (chữ hiện trên trang; code chạy chọn theo chữ này). */
  value: string
  /** Mã của trang nếu đã đọc được (batdongsan có mã số cho loại BĐS). */
  code?: string
  /** Giá trị tin gốc đổi sang lựa chọn này. */
  from: string[]
  when?: ListingWhen
}

export interface ListingSiteField {
  key: string
  label: string
  /** Lấy từ ô nào của tin gốc; null = ô chỉ có ở trang (không có trong đợt 1). */
  from: ListingFieldKey | null
  type: 'text' | 'number' | 'select' | 'longtext'
  required?: boolean
  /** Ô chỉ có khi tin gốc thoả điều kiện (Loại hình chỉ có ở Nhà ở). */
  when?: ListingWhen
  /** text / longtext: độ dài; number: giá trị. */
  min?: number
  max?: number
  options?: ListingSiteOption[]
  /** Trang cho tự ghi khi không có lựa chọn hợp ("Thêm Giấy tờ pháp lý"). */
  allowCustom?: boolean
  /** Trang cấm SĐT trong ô này. 'strict': luật của Alonhadat (bỏ mọi ký tự khác chữ / số, thấy "0" + 9 chữ số liền là SĐT). */
  noPhone?: boolean | 'strict'
  /** Trang cấm đường dẫn / link trong ô này (Guland: "http://", "www.", hay tên miền .com / .vn…). */
  noLink?: boolean
  /** number: chỉ nhận số nguyên (Guland "Thời gian đã xây" chỉ nhận 1–50 năm, số nguyên). */
  integer?: boolean
  /** Ô giá của trang chỉ nhận tổng giá: giá mỗi m² nhân diện tích; thoả thuận thì để trống. */
  priceAsTotal?: boolean
  /** Giá theo m² cần diện tích: tin có giá theo m² mà thiếu diện tích thì báo thiếu (không để trống thành giá thỏa thuận). */
  priceNeedsArea?: boolean
}

export interface ListingSitePackage { value: string; label: string; paid: boolean }

export interface ListingSiteSpec {
  site: ListingSite
  version: number
  fields: ListingSiteField[]
  /** Phải đủ một trong các nhóm (theo khoá ô của trang). */
  requireOneOf?: Array<{ label: string; groups: string[][]; when?: ListingWhen }>
  /**
   * formats: đuôi ảnh trang nhận (chữ thường, "jpg" gồm cả jpeg); maxBytes: mỗi ảnh; maxTotalBytes: tổng ảnh của tin. Không ghi = không kiểm.
   */
  photos: { min: number; max: number | null; formats?: string[]; maxBytes?: number | null; maxTotalBytes?: number | null }
  packages: ListingSitePackage[]
  /** Số ngày cho chọn; rỗng = trang tự quyết (đọc ở bước thanh toán). */
  days: number[]
  /** Trang hỏi "Bạn là" (Nhà Tốt). */
  posterTypes?: Array<{ value: string; label: string }>
  /** Trang tính phí: bắt buộc khách đặt phí tối đa mỗi tin. */
  paid: boolean
}

const SELL_ONLY: ListingWhen = { field: 'deal', in: ['sell'] }
const RENT_ONLY: ListingWhen = { field: 'deal', in: ['rent'] }
const DIRECTION_OPTIONS: ListingSiteOption[] = Object.entries(LISTING_DIRECTIONS).map(([value, label]) => ({ value: label, from: [value] }))
/** Mã hướng của Batdongsan (giá trị nút chọn trong danh sách Hướng nhà / Hướng ban công, đọc 08/12/2026). */
const BDS_DIRECTION_CODES: Readonly<Record<string, string>> = {
  east: '1', west: '2', south: '3', north: '4', north_east: '5', north_west: '6', south_west: '7', south_east: '8'
}
const BDS_DIRECTION_OPTIONS: ListingSiteOption[] = Object.entries(LISTING_DIRECTIONS)
  .map(([value, label]) => ({ value: label, from: [value], ...(BDS_DIRECTION_CODES[value] ? { code: BDS_DIRECTION_CODES[value] } : {}) }))

/** Batdongsan, form "Tạo tin đăng" 3 bước (đợt 0 và khảo sát đợt 2, 08/12/2026). Mã = giá trị nút chọn của trang; code chạy chọn theo mã, không có mã thì theo chữ. */
export const BATDONGSAN_SPEC: ListingSiteSpec = {
  site: 'batdongsan',
  version: 1,
  paid: true,
  photos: { min: 3, max: 24, formats: ['jpg', 'png', 'gif'], maxBytes: 15 * 1024 * 1024 },
  packages: [{ value: 'normal', label: 'Tin thường', paid: true }],
  days: [15, 30, 60],
  requireOneOf: [{
    label: 'Địa chỉ',
    groups: [['province', 'district', 'oldWard'], ['province', 'newWard']]
  }],
  fields: [
    { key: 'demand', label: 'Nhu cầu', from: 'deal', type: 'select', required: true, options: [
      { value: 'Bán', from: ['sell'] }, { value: 'Cho thuê', from: ['rent'] }] },
    { key: 'province', label: 'Tỉnh / Thành', from: 'province', type: 'text' },
    { key: 'district', label: 'Quận / Huyện', from: 'district', type: 'text' },
    { key: 'oldWard', label: 'Phường / Xã', from: 'oldWard', type: 'text' },
    { key: 'newWard', label: 'Phường / Xã (địa chỉ mới)', from: 'ward', type: 'text' },
    { key: 'street', label: 'Đường / Phố', from: 'street', type: 'text' },
    { key: 'address', label: 'Địa chỉ chi tiết', from: 'houseNumber', type: 'text' },
    { key: 'project', label: 'Dự án', from: 'project', type: 'text' },
    { key: 'propertyType', label: 'Loại bất động sản', from: 'propertyType', type: 'select', required: true, options: [
      { value: 'Căn hộ chung cư', code: '324', from: ['apartment'], when: SELL_ONLY },
      { value: 'Chung cư mini, căn hộ dịch vụ', code: '650', from: ['mini_apartment'], when: SELL_ONLY },
      { value: 'Nhà riêng', code: '41', from: ['house'], when: SELL_ONLY },
      { value: 'Nhà biệt thự, liền kề', code: '325', from: ['villa'], when: SELL_ONLY },
      { value: 'Nhà mặt phố', code: '163', from: ['street_house'], when: SELL_ONLY },
      { value: 'Shophouse, nhà phố thương mại', code: '575', from: ['shophouse'], when: SELL_ONLY },
      { value: 'Đất nền dự án', code: '40', from: ['project_land'], when: SELL_ONLY },
      { value: 'Đất', code: '283', from: ['land'], when: SELL_ONLY },
      { value: 'Trang trại, khu nghỉ dưỡng', code: '44', from: ['farm'], when: SELL_ONLY },
      { value: 'Condotel', code: '562', from: ['condotel'], when: SELL_ONLY },
      { value: 'Kho, nhà xưởng', code: '45', from: ['warehouse'], when: SELL_ONLY },
      { value: 'Loại bất động sản khác', code: '48', from: ['other', 'room', 'office'], when: SELL_ONLY },
      { value: 'Căn hộ chung cư', code: '326', from: ['apartment', 'condotel'], when: RENT_ONLY },
      { value: 'Chung cư mini, căn hộ dịch vụ', code: '651', from: ['mini_apartment'], when: RENT_ONLY },
      { value: 'Nhà riêng', code: '52', from: ['house'], when: RENT_ONLY },
      { value: 'Nhà biệt thự, liền kề', code: '577', from: ['villa'], when: RENT_ONLY },
      { value: 'Nhà mặt phố', code: '51', from: ['street_house'], when: RENT_ONLY },
      { value: 'Shophouse, nhà phố thương mại', code: '576', from: ['shophouse'], when: RENT_ONLY },
      { value: 'Nhà trọ, phòng trọ', code: '57', from: ['room'], when: RENT_ONLY },
      { value: 'Văn phòng', code: '50', from: ['office'], when: RENT_ONLY },
      { value: 'Kho, nhà xưởng, đất', code: '53', from: ['warehouse', 'land', 'project_land', 'farm'], when: RENT_ONLY },
      { value: 'Loại bất động sản khác', code: '59', from: ['other'], when: RENT_ONLY }
    ] },
    { key: 'area', label: 'Diện tích (m²)', from: 'area', type: 'number', required: true, min: 1 },
    { key: 'price', label: 'Mức giá', from: 'price', type: 'number', required: true, min: 1,
      when: { field: 'priceUnit', in: ['total', 'per_m2', 'per_month'] } },
    { key: 'priceUnit', label: 'Đơn vị giá', from: 'priceUnit', type: 'select', required: true, options: [
      { value: 'VND', code: '1', from: ['total'], when: SELL_ONLY },
      { value: 'Giá / m²', code: '2', from: ['per_m2'] },
      { value: 'VND / tháng', code: '1', from: ['per_month', 'total'], when: RENT_ONLY },
      { value: 'Thoả thuận', code: '0', from: ['negotiable'] }
    ] },
    { key: 'legal', label: 'Giấy tờ pháp lý', from: 'legal', type: 'select', allowCustom: true, options: [
      { value: 'Sổ đỏ/ Sổ hồng', from: ['red_book'] },
      { value: 'Hợp đồng mua bán', from: ['contract'] },
      { value: 'Đang chờ sổ', from: ['pending'] }
    ] },
    { key: 'furniture', label: 'Nội thất', from: 'furniture', type: 'select', allowCustom: true, options: [
      { value: 'Đầy đủ', from: ['full', 'premium'] },
      { value: 'Cơ bản', from: ['basic'] },
      { value: 'Không nội thất', from: ['none'] }
    ] },
    { key: 'bedrooms', label: 'Số phòng ngủ', from: 'bedrooms', type: 'number', min: 0, max: 99 },
    { key: 'bathrooms', label: 'Số phòng tắm, vệ sinh', from: 'bathrooms', type: 'number', min: 0, max: 99 },
    { key: 'floors', label: 'Số tầng', from: 'floors', type: 'number', min: 0, max: 199 },
    { key: 'direction', label: 'Hướng nhà', from: 'direction', type: 'select', options: BDS_DIRECTION_OPTIONS },
    { key: 'roadWidth', label: 'Đường vào (m)', from: 'roadWidth', type: 'number', min: 0 },
    { key: 'frontage', label: 'Mặt tiền (m)', from: 'frontage', type: 'number', min: 0 },
    { key: 'title', label: 'Tiêu đề', from: 'title', type: 'text', required: true, min: 30, max: 99, noPhone: true },
    { key: 'description', label: 'Mô tả', from: 'description', type: 'longtext', required: true, min: 30, max: 3000 }
  ]
}

const NT_HOUSE: ListingWhen = { field: 'propertyType', in: ['house', 'street_house', 'villa', 'shophouse'] }

/** Nhà Tốt (chotot.com/dang-tin), nhóm Nhà ở đã đọc ô bắt buộc (đợt 0, 08/12/2026); các nhóm khác lấy cùng ô chung. */
export const NHATOT_SPEC: ListingSiteSpec = {
  site: 'nhatot',
  version: 1,
  paid: true,
  photos: { min: 3, max: null, formats: ['jpg', 'png', 'gif', 'webp'] },
  packages: [{ value: 'normal', label: 'Tin thường', paid: true }],
  days: [],
  posterTypes: [{ value: 'personal', label: 'Cá nhân' }, { value: 'broker', label: 'Môi giới' }],
  fields: [
    { key: 'category', label: 'Loại bất động sản', from: 'propertyType', type: 'select', required: true, options: [
      { value: 'Nhà ở', from: ['house', 'street_house', 'villa', 'shophouse'] },
      { value: 'Căn hộ/Chung cư', from: ['apartment', 'mini_apartment', 'condotel'] },
      { value: 'Phòng trọ', from: ['room'] },
      { value: 'Đất', from: ['land', 'project_land', 'farm'] },
      { value: 'Văn phòng, Mặt bằng kinh doanh', from: ['office', 'warehouse'] }
    ] },
    { key: 'want', label: 'Tôi muốn', from: 'deal', type: 'select', required: true, options: [
      { value: 'Bán', from: ['sell'] }, { value: 'Cho thuê', from: ['rent'] }] },
    { key: 'project', label: 'Tên toà nhà / khu dân cư / dự án', from: 'project', type: 'text' },
    { key: 'province', label: 'Tỉnh, thành phố', from: 'province', type: 'text', required: true },
    { key: 'district', label: 'Quận, huyện, thị xã', from: 'district', type: 'text', required: true },
    { key: 'ward', label: 'Phường, xã, thị trấn', from: 'oldWard', type: 'text', required: true },
    { key: 'street', label: 'Tên đường', from: 'street', type: 'text', required: true },
    { key: 'houseNumber', label: 'Số nhà', from: 'houseNumber', type: 'text' },
    { key: 'houseType', label: 'Loại hình', from: 'propertyType', type: 'select', required: true, when: NT_HOUSE, options: [
      { value: 'Nhà mặt phố, mặt tiền', from: ['street_house', 'shophouse'] },
      { value: 'Nhà ngõ, hẻm', from: ['house'] },
      { value: 'Nhà biệt thự', from: ['villa'] }
    ] },
    { key: 'area', label: 'Diện tích đất (m²)', from: 'area', type: 'number', required: true, min: 1, when: NT_HOUSE },
    { key: 'areaOther', label: 'Diện tích (m²)', from: 'area', type: 'number', min: 1,
      when: { field: 'propertyType', in: ['apartment', 'mini_apartment', 'condotel', 'room', 'land', 'project_land', 'farm', 'office', 'warehouse', 'other'] } },
    { key: 'bedrooms', label: 'Số phòng ngủ', from: 'bedrooms', type: 'number', required: true, min: 0, max: 99, when: NT_HOUSE },
    { key: 'bathrooms', label: 'Số phòng vệ sinh', from: 'bathrooms', type: 'number', min: 0, max: 99 },
    { key: 'width', label: 'Chiều ngang (m)', from: 'width', type: 'number', min: 0 },
    { key: 'length', label: 'Chiều dài (m)', from: 'length', type: 'number', min: 0 },
    { key: 'floors', label: 'Tổng số tầng', from: 'floors', type: 'number', min: 0, max: 199 },
    { key: 'direction', label: 'Hướng cửa chính', from: 'direction', type: 'select', options: DIRECTION_OPTIONS },
    { key: 'legal', label: 'Giấy tờ pháp lý', from: 'legal', type: 'select', options: [
      { value: 'Đã có sổ', from: ['red_book'] },
      { value: 'Đang chờ sổ', from: ['pending'] },
      { value: 'Không có sổ', from: ['none'] },
      { value: 'Sổ chung / công chứng vi bằng', from: ['shared_book'] },
      { value: 'Giấy tờ viết tay', from: ['handwritten', 'contract'] }
    ] },
    { key: 'furniture', label: 'Tình trạng nội thất', from: 'furniture', type: 'select', options: [
      { value: 'Nội thất cao cấp', from: ['premium'] },
      { value: 'Nội thất đầy đủ', from: ['full'] },
      { value: 'Hoàn thiện cơ bản', from: ['basic'] },
      { value: 'Bàn giao thô', from: ['none'] }
    ] },
    { key: 'title', label: 'Tiêu đề tin đăng', from: 'title', type: 'text', required: true, max: 100, noPhone: true },
    { key: 'price', label: 'Giá', from: 'price', type: 'number', required: true, min: 1, priceAsTotal: true },
    { key: 'description', label: 'Mô tả', from: 'description', type: 'longtext', required: true, max: 1500 }
  ]
}

const ALL_PROPERTY_TYPES = Object.keys(LISTING_PROPERTY_TYPES)
const propertyTypes = (types: string[], negate = false): ListingWhen =>
  ({ field: 'propertyType', in: negate ? ALL_PROPERTY_TYPES.filter(type => !types.includes(type)) : types })
/** Alonhadat: loại BĐS bắt buộc Số phòng ngủ + Số lầu (mã 1–4), Đường trước nhà (mã 1, 2, 3, 9–13), Dự án (mã 4). */
const ALO_ROOMS = ['street_house', 'shophouse', 'house', 'villa', 'apartment', 'condotel']
const ALO_ROAD = ['street_house', 'shophouse', 'house', 'villa', 'farm', 'land', 'project_land']
const ALO_PROJECT = ['apartment', 'condotel']
const ALO_DIRECTION_CODES: Readonly<Record<string, string>> = {
  east: '1', west: '2', south: '3', north: '4', south_east: '5', north_east: '6', south_west: '7', north_west: '8'
}

/**
 * Alonhadat (alonhadat.com.vn/dang-tin-nha-dat.html, đọc form và code kiểm tra của trang 08/12/2026, đợt 3). Mã = giá trị nút chọn của trang.
 * Trang đòi đủ Tỉnh, Quận / Huyện, Phường / Xã, Đường (đường không có trong danh sách thì chọn "Không có tên trong đây"); diện tích và giá chỉ
 * nhận số nguyên (giá theo nghìn đồng, block đổi); không có lựa chọn "Thoả thuận". Tin thường miễn phí; trang đòi mã an toàn lúc gửi.
 */
export const ALONHADAT_SPEC: ListingSiteSpec = {
  site: 'alonhadat',
  version: 1,
  paid: false,
  photos: { min: 0, max: null, formats: ['jpg', 'png', 'gif'], maxTotalBytes: 29 * 1024 * 1024 },
  packages: [{ value: 'normal', label: 'Tin thường', paid: false }],
  days: [],
  requireOneOf: [{ label: 'Phường / Xã', groups: [['oldWard'], ['newWard']] }],
  fields: [
    { key: 'deal', label: 'Loại tin', from: 'deal', type: 'select', required: true, options: [
      { value: 'Cần bán', code: '1', from: ['sell'] }, { value: 'Cho thuê', code: '2', from: ['rent'] }] },
    { key: 'propertyType', label: 'Loại BĐS', from: 'propertyType', type: 'select', required: true, options: [
      { value: 'Nhà mặt tiền', code: '1', from: ['street_house', 'shophouse'] },
      { value: 'Nhà trong hẻm', code: '2', from: ['house'] },
      { value: 'Biệt thự, nhà liền kề', code: '3', from: ['villa'] },
      { value: 'Căn hộ chung cư', code: '4', from: ['apartment', 'condotel'] },
      { value: 'Phòng trọ, nhà trọ', code: '8', from: ['room'] },
      { value: 'Văn phòng', code: '7', from: ['office'] },
      { value: 'Kho, xưởng', code: '5', from: ['warehouse'] },
      { value: 'Trang trại', code: '9', from: ['farm'] },
      { value: 'Đất thổ cư, đất ở', code: '11', from: ['land'] },
      { value: 'Đất nền, liền kề, đất dự án', code: '12', from: ['project_land'] },
      { value: 'Các loại khác', code: '14', from: ['mini_apartment', 'other'] }
    ] },
    { key: 'province', label: 'Tỉnh / Thành', from: 'province', type: 'text', required: true },
    { key: 'district', label: 'Quận / Huyện', from: 'district', type: 'text', required: true },
    { key: 'oldWard', label: 'Phường / Xã', from: 'oldWard', type: 'text' },
    { key: 'newWard', label: 'Phường / Xã (địa chỉ mới)', from: 'ward', type: 'text' },
    { key: 'street', label: 'Đường / Phố', from: 'street', type: 'text', required: true },
    { key: 'houseNumber', label: 'Số nhà', from: 'houseNumber', type: 'text', max: 100 },
    { key: 'project', label: 'Dự án', from: 'project', type: 'text', required: true, when: propertyTypes(ALO_PROJECT) },
    { key: 'projectOther', label: 'Dự án', from: 'project', type: 'text', when: propertyTypes(ALO_PROJECT, true) },
    { key: 'area', label: 'Diện tích (m², số nguyên)', from: 'area', type: 'number', required: true, min: 1 },
    { key: 'priceUnit', label: 'Cách tính giá', from: 'priceUnit', type: 'select', required: true, options: [
      { value: 'Tổng diện tích', code: '1', from: ['total', 'per_month'] }, { value: 'Theo m²', code: '2', from: ['per_m2'] }] },
    { key: 'price', label: 'Giá', from: 'price', type: 'number', required: true, min: 1000,
      when: { field: 'priceUnit', in: ['total', 'per_m2', 'per_month'] } },
    { key: 'width', label: 'Chiều ngang (m)', from: 'width', type: 'number', min: 0 },
    { key: 'length', label: 'Chiều dài (m)', from: 'length', type: 'number', min: 0 },
    { key: 'roadWidth', label: 'Đường trước nhà (m)', from: 'roadWidth', type: 'number', required: true, min: 0, when: propertyTypes(ALO_ROAD) },
    { key: 'roadWidthOther', label: 'Đường trước nhà (m)', from: 'roadWidth', type: 'number', min: 0, when: propertyTypes(ALO_ROAD, true) },
    { key: 'floors', label: 'Số lầu', from: 'floors', type: 'number', required: true, min: 0, max: 199, when: propertyTypes(ALO_ROOMS) },
    { key: 'floorsOther', label: 'Số lầu', from: 'floors', type: 'number', min: 0, max: 199, when: propertyTypes(ALO_ROOMS, true) },
    { key: 'bedrooms', label: 'Số phòng ngủ', from: 'bedrooms', type: 'number', required: true, min: 0, max: 99, when: propertyTypes(ALO_ROOMS) },
    { key: 'bedroomsOther', label: 'Số phòng ngủ', from: 'bedrooms', type: 'number', min: 0, max: 99, when: propertyTypes(ALO_ROOMS, true) },
    { key: 'direction', label: 'Hướng', from: 'direction', type: 'select', options: Object.entries(LISTING_DIRECTIONS)
      .map(([value, label]) => ({ value: label, code: ALO_DIRECTION_CODES[value], from: [value] })) },
    // Trang không có lựa chọn cho "Đang chờ sổ" / "Không có sổ" / "Giấy tờ viết tay": để trống (ô không bắt buộc).
    { key: 'legal', label: 'Pháp lý', from: 'legal', type: 'select', options: [
      { value: 'Sổ đỏ/ Sổ hồng', code: '1', from: ['red_book'] },
      { value: 'Giấy tờ hợp lệ', code: '2', from: ['shared_book', 'contract'] },
      { value: '', from: ['pending', 'none', 'handwritten'] }
    ] },
    { key: 'title', label: 'Tiêu đề', from: 'title', type: 'text', required: true, min: 30, max: 90, noPhone: 'strict' },
    { key: 'description', label: 'Nội dung', from: 'description', type: 'longtext', required: true, min: 200, max: 40000, noPhone: 'strict' }
  ]
}

/** Mã hướng của Cafeland (giá trị ô Hướng nhà, đọc 08/12/2026). */
const CAFELAND_DIRECTION_CODES: Readonly<Record<string, string>> = {
  east: '1', west: '2', south: '3', north: '4', north_east: '5', south_east: '6', north_west: '7', south_west: '8'
}

/** Cafeland bắt buộc phòng ngủ ở Bán căn hộ chung cư (1-5) và thuê Căn hộ chung cư (3-5, cả căn hộ mini); Bán căn hộ mini (1-56) thì không. */
const CF_APARTMENT = ['apartment', 'condotel']
const CF_BEDROOMS: ListingWhen = { field: 'propertyType', in: CF_APARTMENT, or: { field: 'propertyType', in: ['mini_apartment'], and: RENT_ONLY } }
const CF_BEDROOMS_OTHER: ListingWhen = {
  field: 'propertyType', in: ALL_PROPERTY_TYPES.filter(type => !CF_APARTMENT.includes(type) && type !== 'mini_apartment'),
  or: { field: 'propertyType', in: ['mini_apartment'], and: SELL_ONLY }
}
/** Ô bắt buộc riêng của tin cho thuê (đọc form 09/12/2026): Phòng trọ (3-15) "Số người tối đa"; Nhà phố, Nhà riêng, Biệt thự, Văn phòng
 * (3-1, 3-2, 3-3, 3-6) "Thời hạn thuê tối thiểu" (block chọn đơn vị Tháng). */
const CF_ROOM: ListingWhen = { field: 'propertyType', in: ['room'], and: RENT_ONLY }
const CF_LEASE_TERM: ListingWhen = { field: 'propertyType', in: ['street_house', 'shophouse', 'house', 'villa', 'office'], and: RENT_ONLY }

/**
 * Cafeland (id.cafeland.vn/tai-khoan/dang-tin, cho thuê ở .../dang-tin/cho-thue; đọc form và code của trang 08/12/2026, đợt 3). Form 6 bước,
 * chỉ địa chỉ mới (34 tỉnh → Phường / Xã → Đường; đường không có trong danh sách thì gõ tay; tỉnh cũ thì block đổi sang tỉnh mới). Mã loại
 * "<nhóm>-<loại>" = id nút chọn của trang (listingType-<nhóm>-<loại>). Giá bán là tổng giá, giá thuê theo tháng; không có giá thì đánh dấu
 * "Thương lượng". Tin Thường miễn phí 1 tuần (trang chọn sẵn gói "Tin Thường Ưu Tiên" có phí, block chọn lại); trang bắt ít nhất 1 ảnh.
 * Người liên hệ / SĐT lấy theo tài khoản (trang điền sẵn).
 */
export const CAFELAND_SPEC: ListingSiteSpec = {
  site: 'cafeland',
  version: 1,
  paid: false,
  photos: { min: 1, max: 16, formats: ['jpg', 'png'], maxBytes: 10 * 1024 * 1024 },
  packages: [{ value: 'normal', label: 'Tin Thường (miễn phí)', paid: false }],
  days: [],
  fields: [
    { key: 'deal', label: 'Nhu cầu', from: 'deal', type: 'select', required: true, options: [
      { value: 'Bán', code: 'sale', from: ['sell'] }, { value: 'Cho thuê', code: 'rent', from: ['rent'] }] },
    { key: 'category', label: 'Loại bất động sản', from: 'propertyType', type: 'select', required: true, options: [
      { value: 'Bán nhà riêng', code: '1-2', from: ['house', 'street_house'], when: SELL_ONLY },
      { value: 'Bán nhà phố dự án', code: '1-1', from: ['shophouse'], when: SELL_ONLY },
      { value: 'Bán biệt thự', code: '1-3', from: ['villa'], when: SELL_ONLY },
      { value: 'Bán căn hộ chung cư', code: '1-5', from: ['apartment', 'condotel'], when: SELL_ONLY },
      { value: 'Bán căn hộ Mini, Dịch vụ', code: '1-56', from: ['mini_apartment'], when: SELL_ONLY },
      { value: 'Bán đất nền dự án', code: '2-8', from: ['project_land'], when: SELL_ONLY },
      { value: 'Bán đất thổ cư', code: '2-11', from: ['land'], when: SELL_ONLY },
      { value: 'Bán đất nông, lâm nghiệp', code: '2-10', from: ['farm'], when: SELL_ONLY },
      { value: 'Bán kho, nhà xưởng', code: '1-14', from: ['warehouse'], when: SELL_ONLY },
      { value: 'Nhà phố', code: '3-1', from: ['street_house', 'shophouse'], when: RENT_ONLY },
      { value: 'Nhà riêng', code: '3-2', from: ['house'], when: RENT_ONLY },
      { value: 'Biệt thự', code: '3-3', from: ['villa'], when: RENT_ONLY },
      { value: 'Căn hộ chung cư', code: '3-5', from: ['apartment', 'condotel', 'mini_apartment'], when: RENT_ONLY },
      { value: 'Văn phòng', code: '3-6', from: ['office'], when: RENT_ONLY },
      { value: 'Nhà Kho - Xưởng', code: '3-14', from: ['warehouse'], when: RENT_ONLY },
      { value: 'Phòng trọ', code: '3-15', from: ['room'], when: RENT_ONLY }
    ] },
    { key: 'province', label: 'Tỉnh / Thành', from: 'province', type: 'text', required: true },
    { key: 'ward', label: 'Phường / Xã (địa chỉ mới)', from: 'ward', type: 'text', required: true },
    { key: 'street', label: 'Đường', from: 'street', type: 'text', required: true, max: 100 },
    { key: 'houseNumber', label: 'Số nhà', from: 'houseNumber', type: 'text', max: 100 },
    { key: 'area', label: 'Diện tích (m²)', from: 'area', type: 'number', required: true, min: 0.1 },
    { key: 'price', label: 'Giá', from: 'price', type: 'number', min: 1000, priceAsTotal: true,
      when: { field: 'priceUnit', in: ['total', 'per_m2', 'per_month'] } },
    { key: 'width', label: 'Chiều rộng (m)', from: 'width', type: 'number', min: 0 },
    { key: 'length', label: 'Chiều sâu (m)', from: 'length', type: 'number', min: 0 },
    { key: 'roadWidth', label: 'Đường / hẻm trước nhà (m)', from: 'roadWidth', type: 'number', min: 0 },
    { key: 'floors', label: 'Số tầng', from: 'floors', type: 'number', min: 1, max: 50 },
    { key: 'bedrooms', label: 'Phòng ngủ', from: 'bedrooms', type: 'number', required: true, min: 0, max: 99, when: CF_BEDROOMS },
    { key: 'bedroomsOther', label: 'Phòng ngủ', from: 'bedrooms', type: 'number', min: 0, max: 99, when: CF_BEDROOMS_OTHER },
    { key: 'bathrooms', label: 'Phòng tắm / WC', from: 'bathrooms', type: 'number', min: 0, max: 99 },
    { key: 'maxOccupants', label: 'Số người tối đa', from: null, type: 'number', required: true, min: 1, max: 999, when: CF_ROOM },
    { key: 'minLeaseTerm', label: 'Thời hạn thuê tối thiểu (tháng)', from: null, type: 'number', required: true, min: 1, max: 600, when: CF_LEASE_TERM },
    { key: 'direction', label: 'Hướng nhà', from: 'direction', type: 'select', options: Object.entries(LISTING_DIRECTIONS)
      .map(([value, label]) => ({ value: label, from: [value], code: CAFELAND_DIRECTION_CODES[value] })) },
    { key: 'legal', label: 'Pháp lý', from: 'legal', type: 'select', options: [
      { value: 'Sổ hồng', code: '1', from: ['red_book'] },
      { value: 'Giấy tay', code: '3', from: ['handwritten'] },
      { value: 'Đang hợp thức hóa', code: '5', from: ['pending'] },
      { value: 'Hợp đồng', code: '7', from: ['contract'] }
    ] },
    { key: 'furniture', label: 'Nội thất', from: 'furniture', type: 'select', options: [
      { value: 'Đầy đủ nội thất', code: '3', from: ['full', 'premium'] },
      { value: 'Nội thất cơ bản', code: '2', from: ['basic'] },
      { value: 'Không nội thất', code: '1', from: ['none'] }
    ] },
    { key: 'title', label: 'Tiêu đề', from: 'title', type: 'text', required: true, max: 100 },
    { key: 'description', label: 'Mô tả chi tiết', from: 'description', type: 'longtext', required: true, max: 2000 }
  ]
}

// Guland (guland.vn/ky-gui, đọc 08/12/2026): danh sách tỉnh cũ (63), "Quận / Huyện (cũ) - Phường / Xã (mới)" chung một ô; trang hiện / ẩn
// từng phần theo loại BĐS và Bán / Cho thuê, ô bắt buộc nằm theo phần (xem GULAND_* bên dưới).
const GL_HOUSE = ['house', 'street_house', 'villa', 'shophouse']
const GL_LAND = ['land', 'project_land', 'farm']
const GL_APARTMENT = ['apartment', 'mini_apartment', 'condotel']
/** Loại có phần "Xây dựng" (Nhà riêng, Kho, Nhà trọ, Văn phòng). */
const GL_BUILDING = [...GL_HOUSE, 'warehouse', 'room', 'office']
/** Phần "Đất": đất (cả bán lẫn thuê), loại có xây dựng chỉ khi Bán. */
const GL_LAND_SECTION: ListingWhen = { field: 'propertyType', in: GL_LAND, or: { field: 'propertyType', in: GL_BUILDING, and: SELL_ONLY } }
const GL_BUILD_SECTION: ListingWhen = { field: 'propertyType', in: GL_BUILDING }
const GL_APARTMENT_SECTION: ListingWhen = { field: 'propertyType', in: GL_APARTMENT }
/** Phần "Đường": trang bắt buộc "Vị trí so với đường". Nhà mặt phố / shophouse app tự chọn "Mặt đường chính". */
const GL_ROAD_ASK: ListingWhen = { field: 'propertyType', in: [...GL_LAND, 'house', 'villa', 'warehouse', 'room', 'office'] }

export const GULAND_SPEC: ListingSiteSpec = {
  site: 'guland',
  version: 1,
  paid: false,
  photos: { min: 1, max: null, formats: ['jpg', 'png', 'gif', 'webp'] },
  packages: [{ value: 'normal', label: 'Tin thường (miễn phí)', paid: false }],
  days: [],
  posterTypes: [{ value: 'personal', label: 'Chính chủ' }, { value: 'broker', label: 'Môi giới' }],
  requireOneOf: [
    { label: 'địa chỉ: Quận / Huyện cũ + Phường / Xã cũ, hoặc Phường / Xã mới', groups: [['district', 'oldWard'], ['ward']] },
    { label: 'vị trí so với đường (hoặc độ rộng đường / hẻm trước nhà)', groups: [['roadPosition'], ['roadWidth']], when: GL_ROAD_ASK }
  ],
  fields: [
    { key: 'deal', label: 'Danh mục', from: 'deal', type: 'select', required: true, options: [
      { value: 'Cần bán', code: '1', from: ['sell'] }, { value: 'Cho thuê', code: '2', from: ['rent'] }] },
    { key: 'category', label: 'Loại BĐS', from: 'propertyType', type: 'select', required: true, options: [
      { value: 'Nhà riêng', code: '34', from: GL_HOUSE },
      { value: 'Đất', code: '1', from: GL_LAND },
      { value: 'Căn hộ chung cư', code: '18', from: GL_APARTMENT },
      { value: 'Kho, nhà xưởng', code: '26', from: ['warehouse'] },
      { value: 'Nhà trọ', code: '25', from: ['room'], when: SELL_ONLY },
      { value: 'Nhà trọ/phòng trọ', code: '25', from: ['room'], when: RENT_ONLY },
      { value: 'Văn phòng', code: '52', from: ['office'], when: RENT_ONLY }
    ] },
    { key: 'province', label: 'Tỉnh / Thành phố', from: 'province', type: 'text', required: true },
    { key: 'district', label: 'Quận / Huyện (cũ)', from: 'district', type: 'text' },
    { key: 'oldWard', label: 'Phường / Xã (cũ)', from: 'oldWard', type: 'text' },
    { key: 'ward', label: 'Phường / Xã (mới)', from: 'ward', type: 'text' },
    // Bắt buộc ở form (anh chốt 09/12/2026): ở TP.HCM / Hà Nội Guland bắt chọn đường trong danh sách của trang; đường trang không có thì WP04.
    { key: 'street', label: 'Đường / Thông ra đường', from: 'street', type: 'text', required: true, max: 150 },
    { key: 'houseNumber', label: 'Số nhà, ngõ / hẻm', from: 'houseNumber', type: 'text', max: 150 },
    { key: 'area', label: 'Diện tích (m²)', from: 'area', type: 'number', required: true, min: 1 },
    // Mặc định bằng diện tích của tin, khách sửa riêng nếu khác (anh chốt 09/12/2026).
    { key: 'residentialArea', label: 'Diện tích thổ cư (m²)', from: 'area', type: 'number', required: true, min: 0, when: GL_LAND_SECTION },
    { key: 'width', label: 'Rộng mặt tiền (m)', from: 'width', type: 'number', required: true, min: 0.1, when: GL_LAND_SECTION },
    { key: 'length', label: 'Chiều dài (m)', from: 'length', type: 'number', min: 0.1, when: GL_LAND_SECTION },
    { key: 'buildArea', label: 'Diện tích xây dựng (m², để trống = bằng diện tích)', from: null, type: 'number', min: 1, when: GL_BUILD_SECTION },
    { key: 'floors', label: 'Số tầng', from: 'floors', type: 'number', required: true, min: 1, max: 200, when: GL_BUILD_SECTION },
    // Trang chỉ nhận số nguyên 1–50 (code trang 09/12/2026: /^\d+$/, 1 ≤ năm ≤ 50).
    { key: 'builtYears', label: 'Thời gian đã xây (năm)', from: null, type: 'number', required: true, min: 1, max: 50, integer: true, when: GL_BUILD_SECTION },
    { key: 'constructionType', label: 'Loại công trình (để trống = trang tự chọn theo số tầng)', from: null, type: 'select',
      when: { field: 'propertyType', in: GL_HOUSE }, options: [
        { value: 'Nhà đơn giản / Nhà ở xã hội', code: 'cap4-don-gian', from: [] },
        { value: 'Nhà mái dốc', code: 'cap4-mai-doc', from: [] },
        { value: 'Nhà mái bằng bê tông cốt thép', code: 'cap4-mai-bang-btct', from: [] },
        { value: 'Nhà phố 2 - 3 tầng', code: 'nha-pho-2-3-tang', from: [] },
        { value: 'Nhà phố 4 - 5 tầng', code: 'nha-pho-4-5-tang', from: [] },
        { value: 'Biệt thự hiện đại 2 - 3 tầng', code: 'biet-thu-hien-dai-2-3-tang', from: [] },
        { value: 'Biệt thự hiện đại 4 - 5 tầng', code: 'biet-thu-hien-dai-4-5-tang', from: [] },
        { value: 'Biệt thự cổ điển', code: 'biet-thu-co-dien', from: [] }
      ] },
    { key: 'bedrooms', label: 'Số phòng ngủ', from: 'bedrooms', type: 'number', min: 0, max: 99, when: GL_BUILD_SECTION },
    { key: 'bedroomsApartment', label: 'Số phòng ngủ', from: 'bedrooms', type: 'number', required: true, min: 0, max: 99, when: GL_APARTMENT_SECTION },
    { key: 'bathrooms', label: 'Số WC', from: 'bathrooms', type: 'number', min: 0, max: 99,
      when: { field: 'propertyType', in: [...GL_BUILDING, ...GL_APARTMENT] } },
    { key: 'direction', label: 'Hướng', from: 'direction', type: 'select', options: Object.entries(LISTING_DIRECTIONS)
      .map(([value, label]) => ({ value: label, from: [value], code: CAFELAND_DIRECTION_CODES[value] })) },
    { key: 'furniture', label: 'Nội thất', from: 'furniture', type: 'select', when: GL_BUILD_SECTION, options: [
      { value: 'Đầy đủ nội thất', code: 'day-du', from: ['full', 'premium'] },
      { value: 'Nội thất cơ bản', code: 'co-ban', from: ['basic'] },
      { value: 'Không có', code: 'khong-co', from: ['none'] }
    ] },
    { key: 'roadPositionFront', label: 'Vị trí so với đường', from: 'propertyType', type: 'select',
      when: { field: 'propertyType', in: ['street_house', 'shophouse'] }, options: [
        { value: 'Mặt đường chính', code: 'mat-tien', from: ['street_house', 'shophouse'] }] },
    { key: 'roadPosition', label: 'Vị trí so với đường', from: null, type: 'select', when: GL_ROAD_ASK, options: [
      { value: 'Mặt đường chính', code: 'mat-tien', from: [] },
      { value: 'Hẻm rất lớn (7 - 10 m)', code: 'hem-rat-lon', from: [] },
      { value: 'Hẻm xe tải (5 - 7 m)', code: 'hem-o-to-lon', from: [] },
      { value: 'Hẻm 1 xe hơi (3,5 - 5 m)', code: 'hem-thong', from: [] },
      { value: 'Hẻm xe máy (2,5 - 3,5 m)', code: 'hem-xe-may', from: [] },
      { value: 'Hẻm nhỏ, sâu, cụt (dưới 2,5 m)', code: 'hem-nho-cut', from: [] }
    ] },
    { key: 'roadWidth', label: 'Đường / hẻm rộng (m)', from: 'roadWidth', type: 'number', min: 0.1,
      when: { field: 'propertyType', in: [...GL_LAND, ...GL_BUILDING] } },
    { key: 'legal', label: 'Loại sổ', from: 'legal', type: 'select', required: true, when: SELL_ONLY, options: [
      { value: 'Sổ hồng', code: 'so-hong', from: ['red_book'] },
      { value: 'Sổ chung', code: 'so-chung', from: ['shared_book'] },
      { value: 'Chờ lấy sổ', code: 'cho-lay-so', from: ['pending'] },
      { value: 'Không có sổ', code: 'chua-co-so', from: ['none', 'contract', 'handwritten'] }
    ] },
    { key: 'priceSale', label: 'Tổng giá bán', from: 'price', type: 'number', required: true, min: 100_000_000, priceAsTotal: true, when: SELL_ONLY },
    { key: 'priceRent', label: 'Giá thuê theo tháng', from: 'price', type: 'number', required: true, min: 1000, priceAsTotal: true, when: RENT_ONLY },
    // Trang không nhận tiêu đề có link (code trang 09/12/2026, titleContainsLink).
    { key: 'title', label: 'Tiêu đề', from: 'title', type: 'text', required: true, min: 30, noLink: true },
    { key: 'description', label: 'Mô tả', from: 'description', type: 'longtext', required: true, min: 60 }
  ]
}

// Muaban (muaban.net/dang-tin, đọc 08/12/2026): danh mục 2 cấp (Mua bán: Nhà, Căn hộ, Đất; Cho thuê: Nhà, Căn hộ, Nhà trọ, Văn phòng, Nhà xưởng kho
// đất), địa điểm theo tỉnh / quận / phường cũ (trang tự gợi ý phường mới), ô theo danh mục. Chỉ "Tin miễn phí" (hiển thị 10 ngày).
const MB_HOUSE = ['house', 'street_house', 'villa', 'shophouse']
const MB_APARTMENT = ['apartment', 'mini_apartment', 'condotel']
const MB_LAND = ['land', 'project_land', 'farm']
/** Danh mục "Nhà": bán mọi loại nhà; thuê shophouse là "Văn phòng, mặt bằng". */
const MB_NHA: ListingWhen = { field: 'propertyType', in: ['house', 'street_house', 'villa'], or: { field: 'propertyType', in: ['shophouse'], and: SELL_ONLY } }
const MB_APT: ListingWhen = { field: 'propertyType', in: MB_APARTMENT }
const MB_LAND_SELL: ListingWhen = { field: 'propertyType', in: MB_LAND, and: SELL_ONLY }
/** Nhà hoặc Đất bán (ô ngang / dài). */
const MB_NHA_OR_LAND_SELL: ListingWhen = { field: 'propertyType', in: ['house', 'street_house', 'villa'], or: { field: 'propertyType', in: ['shophouse', ...MB_LAND], and: SELL_ONLY } }
/** Nhà hoặc Căn hộ (phòng ngủ, WC). */
const MB_NHA_OR_APT: ListingWhen = { field: 'propertyType', in: ['house', 'street_house', 'villa', ...MB_APARTMENT], or: { field: 'propertyType', in: ['shophouse'], and: SELL_ONLY } }
const MB_OFFICE_RENT: ListingWhen = { field: 'propertyType', in: ['office', 'shophouse'], and: RENT_ONLY }
const MB_WAREHOUSE_RENT: ListingWhen = { field: 'propertyType', in: ['warehouse', ...MB_LAND], and: RENT_ONLY }
/** Danh mục có ô "Kiểu bất động sản" (mọi danh mục trừ Nhà trọ). */
const MB_SUBTYPE: ListingWhen = { field: 'propertyType', in: [...MB_HOUSE, ...MB_APARTMENT, ...MB_LAND, 'office', 'warehouse'] }
/** Ô "Số nhà": không có ở Căn hộ (mã căn) và Đất bán (mã lô). */
const MB_STREET_NUMBER: ListingWhen = { field: 'propertyType', in: [...MB_HOUSE, 'room', 'office', 'warehouse'], or: { field: 'propertyType', in: MB_LAND, and: RENT_ONLY } }
/** "Diện tích sử dụng": mọi danh mục trừ Đất bán. */
const MB_LIVING_AREA: ListingWhen = { field: 'propertyType', in: [...MB_HOUSE, ...MB_APARTMENT, 'room', 'office', 'warehouse'], or: { field: 'propertyType', in: MB_LAND, and: RENT_ONLY } }

/** Muaban, form "Đăng tin và mua dịch vụ" bước 1 (khảo sát đợt 3, 08/12/2026). Mã = mã của trang đã đọc được; code chạy chọn theo chữ. */
export const MUABAN_SPEC: ListingSiteSpec = {
  site: 'muaban',
  version: 1,
  paid: false,
  photos: { min: 0, max: 30, formats: ['jpg', 'png', 'gif'], maxBytes: 6 * 1024 * 1024 },
  packages: [{ value: 'normal', label: 'Tin miễn phí (hiển thị 10 ngày)', paid: false }],
  days: [],
  fields: [
    { key: 'deal', label: 'Danh mục (Mua bán / Cho thuê)', from: 'deal', type: 'select', required: true, options: [
      { value: 'Mua bán', from: ['sell'] }, { value: 'Cho thuê', from: ['rent'] }] },
    { key: 'category', label: 'Danh mục', from: 'propertyType', type: 'select', required: true, options: [
      { value: 'Nhà', from: MB_HOUSE, when: SELL_ONLY },
      { value: 'Nhà', from: ['house', 'street_house', 'villa'], when: RENT_ONLY },
      { value: 'Căn hộ', from: MB_APARTMENT },
      { value: 'Đất', from: MB_LAND, when: SELL_ONLY },
      { value: 'Nhà trọ, phòng trọ', from: ['room'], when: RENT_ONLY },
      { value: 'Văn phòng, mặt bằng', from: ['office', 'shophouse'], when: RENT_ONLY },
      { value: 'Nhà xưởng, kho, đất', from: ['warehouse', ...MB_LAND], when: RENT_ONLY }
    ] },
    { key: 'subtype', label: 'Kiểu bất động sản', from: 'propertyType', type: 'select', required: true, when: MB_SUBTYPE, options: [
      { value: 'Biệt thự', from: ['villa'], when: MB_NHA },
      { value: 'Nhà hẻm ngõ', code: '2522', from: ['house'], when: MB_NHA },
      { value: 'Nhà mặt tiền', from: ['street_house', 'shophouse'], when: MB_NHA },
      { value: 'Chung cư', code: '2529', from: ['apartment'], when: MB_APT },
      { value: 'Căn hộ dịch vụ, mini', from: ['mini_apartment'], when: MB_APT },
      { value: 'Tập thể, cư xá', from: [], when: MB_APT },
      { value: 'Penthouse', from: [], when: MB_APT },
      { value: 'Officetel', from: [], when: { field: 'propertyType', in: MB_APARTMENT, and: SELL_ONLY, or: MB_OFFICE_RENT } },
      { value: 'Đất thổ cư', from: ['land'], when: MB_LAND_SELL },
      { value: 'Đất dự án', from: ['project_land'], when: MB_LAND_SELL },
      { value: 'Đất nông nghiệp', from: ['farm'], when: MB_LAND_SELL },
      { value: 'Văn phòng', from: ['office'], when: MB_OFFICE_RENT },
      { value: 'Cửa hàng, shophouse', from: ['shophouse'], when: MB_OFFICE_RENT },
      { value: 'Mặt bằng kinh doanh', from: [], when: MB_OFFICE_RENT },
      { value: 'Nhà xưởng, nhà kho', from: ['warehouse'], when: MB_WAREHOUSE_RENT },
      { value: 'Đất trống', from: MB_LAND, when: MB_WAREHOUSE_RENT },
      { value: 'Bãi để xe', from: [], when: MB_WAREHOUSE_RENT }
    ] },
    { key: 'province', label: 'Tỉnh / Thành phố', from: 'province', type: 'text', required: true },
    { key: 'district', label: 'Quận / Huyện (cũ)', from: 'district', type: 'text', required: true },
    { key: 'oldWard', label: 'Phường / Xã (cũ)', from: 'oldWard', type: 'text', required: true },
    { key: 'street', label: 'Tên đường', from: 'street', type: 'text', max: 150 },
    { key: 'houseNumber', label: 'Số nhà', from: 'houseNumber', type: 'text', max: 50, when: MB_STREET_NUMBER },
    { key: 'floors', label: 'Số tầng', from: 'floors', type: 'number', min: 1, max: 200, when: MB_NHA },
    { key: 'livingArea', label: 'Diện tích sử dụng (m²)', from: 'area', type: 'number', required: true, min: 1, when: MB_LIVING_AREA },
    // Bán nhà: diện tích đất khách nhập ở thẻ Mua Bán, không lấy bằng diện tích của tin (anh chốt 09/12/2026); bán đất thì diện tích tin là đất.
    { key: 'landArea', label: 'Diện tích đất (m²)', from: null, type: 'number', required: true, min: 1,
      when: { field: 'propertyType', in: MB_HOUSE, and: SELL_ONLY } },
    { key: 'landAreaLand', label: 'Diện tích đất (m²)', from: 'area', type: 'number', required: true, min: 1,
      when: { field: 'propertyType', in: MB_LAND, and: SELL_ONLY } },
    { key: 'landAreaRent', label: 'Diện tích đất (m²)', from: 'area', type: 'number', min: 1,
      when: { field: 'propertyType', in: ['house', 'street_house', 'villa'], and: RENT_ONLY } },
    { key: 'width', label: 'Chiều ngang (m)', from: 'width', type: 'number', min: 0.1, when: MB_NHA_OR_LAND_SELL },
    { key: 'length', label: 'Chiều dài (m)', from: 'length', type: 'number', min: 0.1, when: MB_NHA_OR_LAND_SELL },
    // Giá theo m² mà tin thiếu diện tích thì báo thiếu, không đăng thành "Giá thỏa thuận" (anh chốt 09/12/2026).
    { key: 'price', label: 'Giá (để trống = Giá thỏa thuận)', from: 'price', type: 'number', min: 1000, priceAsTotal: true, priceNeedsArea: true },
    { key: 'bedrooms', label: 'Số phòng ngủ', from: 'bedrooms', type: 'number', min: 0, max: 99, when: MB_NHA_OR_APT },
    { key: 'bathrooms', label: 'Số phòng vệ sinh', from: 'bathrooms', type: 'number', min: 0, max: 99, when: MB_NHA_OR_APT },
    { key: 'legal', label: 'Giấy tờ pháp lý', from: 'legal', type: 'select', required: true, when: SELL_ONLY, options: [
      { value: 'Sổ hồng', code: '402', from: ['red_book'], when: { field: 'propertyType', in: [...MB_HOUSE, ...MB_APARTMENT] } },
      { value: 'Sổ đỏ', from: ['red_book'], when: { field: 'propertyType', in: MB_LAND } },
      { value: 'Hợp đồng mua bán', from: ['contract'] },
      // Sổ chung / chờ sổ / giấy tay / không có sổ: khách chọn ở thẻ Mua Bán (anh chốt 09/12/2026 "Không khớp thì bắt khách chọn").
      { value: 'Giấy tờ hợp lệ', from: [] },
      { value: 'Giấy tờ khác', from: [] }
    ] },
    { key: 'direction', label: 'Hướng cửa chính', from: 'direction', type: 'select',
      when: { field: 'propertyType', in: ['house', 'street_house', 'villa', ...MB_APARTMENT], or: { field: 'propertyType', in: ['shophouse', ...MB_LAND], and: SELL_ONLY } },
      options: Object.entries(LISTING_DIRECTIONS).map(([value, label]) => ({ value: label, from: [value], ...(value === 'south_east' ? { code: '416' } : value === 'north_west' ? { code: '417' } : {}) })) },
    { key: 'roadWidth', label: 'Đường trước nhà (m)', from: 'roadWidth', type: 'number', min: 0.1,
      when: { field: 'propertyType', in: MB_HOUSE, and: SELL_ONLY, or: { field: 'propertyType', in: ['office', 'shophouse', 'warehouse', ...MB_LAND], and: RENT_ONLY } } },
    { key: 'furniture', label: 'Tình trạng nội thất', from: 'furniture', type: 'select',
      when: { field: 'propertyType', in: ['house', 'street_house', 'villa', ...MB_APARTMENT, 'room'], or: { field: 'propertyType', in: ['shophouse'], and: SELL_ONLY } }, options: [
        { value: 'Nội thất cao cấp', from: ['premium'] },
        { value: 'Đầy đủ nội thất', code: '420', from: ['full'] },
        { value: 'Hoàn thiện cơ bản', code: '421', from: ['basic'] },
        { value: 'Nhà thô', from: ['none'] }
      ] },
    { key: 'title', label: 'Tiêu đề', from: 'title', type: 'text', required: true, max: 70 },
    { key: 'description', label: 'Mô tả', from: 'description', type: 'longtext', required: true, max: 2000 }
  ]
}

export const DEFAULT_LISTING_SITE_SPECS: Readonly<Partial<Record<ListingSite, ListingSiteSpec>>> = {
  batdongsan: BATDONGSAN_SPEC,
  nhatot: NHATOT_SPEC,
  alonhadat: ALONHADAT_SPEC,
  cafeland: CAFELAND_SPEC,
  guland: GULAND_SPEC,
  muaban: MUABAN_SPEC
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function validWhen(value: unknown): boolean {
  return value === undefined || plainObject(value) && isListingFieldKey(value.field) && Array.isArray(value.in) && value.in.every(item => typeof item === 'string')
    && validWhen(value.and) && validWhen(value.or)
}

/** Kiểm bộ trường đọc từ DB; sai khuôn thì null (app dùng bản trong code). */
export function parseListingSiteSpec(raw: unknown): ListingSiteSpec | null {
  let value = raw
  if (typeof raw === 'string') { try { value = JSON.parse(raw) } catch { return null } }
  if (!plainObject(value) || !isListingSite(value.site) || !Number.isInteger(value.version) || !Array.isArray(value.fields)) return null
  const keys = new Set<string>()
  for (const field of value.fields) {
    if (!plainObject(field) || typeof field.key !== 'string' || !field.key || keys.has(field.key) || typeof field.label !== 'string') return null
    if (field.from !== null && !isListingFieldKey(field.from)) return null
    if (!['text', 'number', 'select', 'longtext'].includes(String(field.type))) return null
    if (!validWhen(field.when)) return null
    if (field.type === 'select' && (!Array.isArray(field.options) || !field.options.every(option => plainObject(option)
      && typeof option.value === 'string' && Array.isArray(option.from) && option.from.every(item => typeof item === 'string') && validWhen(option.when)))) return null
    keys.add(field.key)
  }
  if (value.requireOneOf !== undefined && (!Array.isArray(value.requireOneOf) || !value.requireOneOf.every(rule => plainObject(rule)
    && typeof rule.label === 'string' && Array.isArray(rule.groups) && rule.groups.every(group => Array.isArray(group) && group.every(key => keys.has(String(key))))
    && validWhen(rule.when)))) return null
  const photos = value.photos
  if (!plainObject(photos) || !Number.isInteger(photos.min) || !(photos.max === null || Number.isInteger(photos.max))) return null
  if (photos.formats !== undefined && (!Array.isArray(photos.formats) || !photos.formats.every(item => typeof item === 'string' && !!item))) return null
  for (const key of ['maxBytes', 'maxTotalBytes'] as const) {
    if (photos[key] !== undefined && photos[key] !== null && !(Number.isInteger(photos[key]) && Number(photos[key]) > 0)) return null
  }
  if (!Array.isArray(value.packages) || !value.packages.length || !value.packages.every(p => plainObject(p) && typeof p.value === 'string' && typeof p.label === 'string')) return null
  if (!Array.isArray(value.days) || !value.days.every(day => Number.isInteger(day) && day > 0)) return null
  if (typeof value.paid !== 'boolean') return null
  return value as unknown as ListingSiteSpec
}

// ---------------------------------------------------------------------------
// Đổi tin gốc sang trường của trang

/** Phần khách sửa riêng cho một trang: khoá ô của trang → giá trị. Ô đã sửa riêng thì thôi đổi theo tin gốc. */
export type ListingSiteOverrides = Record<string, string | number>

export interface ListingSiteSettings {
  packageCode: string
  /** null = ít nhất trang cho phép. */
  days: number | null
  /** Phí tối đa mỗi tin (đồng); null = chưa đặt. App không bao giờ tự nạp tiền. */
  maxFeeVnd: number | null
  posterType?: string | null
}

export function defaultListingSiteSettings(spec: ListingSiteSpec): ListingSiteSettings {
  return { packageCode: spec.packages[0]?.value ?? 'normal', days: null, maxFeeVnd: null, posterType: null }
}

/** Ô / lựa chọn / luật có áp cho tin này không (field ∈ in, cùng and; hoặc or). */
export function listingWhenMatches(draft: ListingDraft, when: ListingWhen | undefined): boolean {
  if (!when) return true
  const value = listingValue(draft, when.field)
  if (value !== null && when.in.includes(String(value)) && (!when.and || listingWhenMatches(draft, when.and))) return true
  return !!when.or && listingWhenMatches(draft, when.or)
}
const whenMatches = listingWhenMatches

/** Tổng giá (đồng) theo kiểu giá của tin; thoả thuận / thiếu diện tích khi giá theo m² thì null. */
export function listingTotalPrice(draft: ListingDraft): number | null {
  const price = listingValue(draft, 'price'), unit = listingValue(draft, 'priceUnit') ?? 'total'
  if (typeof price !== 'number' || unit === 'negotiable') return null
  if (unit !== 'per_m2') return price
  const area = listingValue(draft, 'area')
  return typeof area === 'number' ? Math.round(price * area) : null
}

export interface ListingSiteValue {
  key: string
  label: string
  value: string | number | null
  /** Giá trị hiển thị (đã đổi sang chữ của trang). */
  display: string
  origin: 'listing' | 'override' | 'none'
  from: ListingFieldKey | null
  /** Tin gốc có giá trị mà trang không có lựa chọn tương ứng. */
  unmapped?: boolean
  /** Trang có lựa chọn cho giá trị này nhưng còn tuỳ ô khác chưa điền (ví dụ "Nhà riêng" tuỳ Bán / Cho thuê). */
  waitingFor?: ListingFieldKey
  /** Ô trang cấm SĐT (`noPhone`) mà chữ chung của tin có số: giá trị của trang đã bỏ số (stripListingPhones). */
  phoneRemoved?: boolean
}

/** Ô của trang đang có (theo điều kiện `when`). */
export function activeSiteFields(draft: ListingDraft, spec: ListingSiteSpec): ListingSiteField[] {
  return spec.fields.filter(field => whenMatches(draft, field.when))
}

export function resolveListingSiteValues(draft: ListingDraft, spec: ListingSiteSpec, overrides: ListingSiteOverrides = {}): ListingSiteValue[] {
  return activeSiteFields(draft, spec).map(field => {
    const base = { key: field.key, label: field.label, from: field.from }
    if (Object.prototype.hasOwnProperty.call(overrides, field.key) && String(overrides[field.key]).trim() !== '') {
      const value = overrides[field.key]
      return { ...base, value, display: String(value), origin: 'override' as const }
    }
    const source = field.priceAsTotal ? listingTotalPrice(draft) : field.from ? listingValue(draft, field.from) : null
    if (source === null) return { ...base, value: null, display: '', origin: 'none' as const }
    if (field.type === 'select') {
      const candidates = (field.options || []).filter(item => item.from.includes(String(source)))
      const option = candidates.find(item => whenMatches(draft, item.when))
      if (option) return { ...base, value: option.value, display: option.value, origin: 'listing' as const }
      const waiting = candidates.find(item => item.when && listingValue(draft, item.when.field) === null)
      if (waiting?.when) return { ...base, value: null, display: '', origin: 'none' as const, waitingFor: waiting.when.field }
      if (field.allowCustom && field.from) {
        const label = formatListingValue(field.from, source)
        return { ...base, value: label, display: label, origin: 'listing' as const }
      }
      return { ...base, value: null, display: '', origin: 'none' as const, unmapped: true }
    }
    // Ô trang cấm SĐT (Alonhadat tiêu đề + mô tả, Batdongsan / Nhà Tốt tiêu đề): bỏ số ở bản của trang này, các trang khác giữ nguyên chữ của tin
    // (anh: "làm tính năng tự bỏ sđt luôn đi" 10/12/2026). Giá trị khách sửa riêng cho trang (override) giữ nguyên, bộ kiểm vẫn báo nếu còn số.
    if (field.noPhone && (field.type === 'text' || field.type === 'longtext')) {
      const text = String(source), stripped = stripListingPhones(text)
      if (stripped !== text) {
        if (!stripped.trim()) return { ...base, value: null, display: '', origin: 'none' as const, phoneRemoved: true }
        return { ...base, value: stripped, display: stripped, origin: 'listing' as const, phoneRemoved: true }
      }
    }
    const display = field.from && field.type === 'number' ? formatListingValue(field.from, source) : String(source)
    return { ...base, value: source, display, origin: 'listing' as const }
  })
}

// ---------------------------------------------------------------------------
// Bộ kiểm (chốt cuối trước khi lưu; AI báo "đủ" nhầm thì vẫn bị chặn ở đây)

export type ListingIssueCode =
  | 'missing' | 'too_short' | 'too_long' | 'out_of_range' | 'not_in_options' | 'has_phone' | 'has_link'
  | 'too_few_photos' | 'too_many_photos' | 'photo_format' | 'photo_too_large' | 'photos_too_large' | 'setting_missing' | 'site_check'

export interface ListingIssue {
  site: ListingSite
  /** Khoá ô của trang, hoặc `photos` / `settings.<khoá>`. */
  field: string
  listingField: ListingFieldKey | null
  code: ListingIssueCode
  message: string
}

const PHONE_PATTERN = /(?:\+?84|0)(?:[\s.-]?\d){8,10}/

export function textHasPhoneNumber(text: string): boolean {
  return PHONE_PATTERN.test(text)
}

/**
 * Số điện thoại Việt Nam trong chữ: 0 / 84 / +84, rồi 9–10 chữ số (có thể cách bằng khoảng trắng, chấm, gạch, ngoặc). Không nhận số nằm trong
 * số dài hơn ("10.000.000.000" là giá, không phải SĐT): trước số không được là chữ số / dấu chấm / dấu phẩy.
 */
const LISTING_PHONE_SPAN = /(?<![\d.,])\(?(?:\+84|84|0)[\s.\-()]{0,2}[1-9](?:[\s.\-()]{0,2}\d){7,9}(?!\d)/g

/**
 * Bỏ số điện thoại khỏi chữ (anh chốt 09/12/2026: tin nguồn đăng lên trang cấm SĐT thì xoá số, phần chữ khác giữ nguyên; liên hệ lấy từ tài
 * khoản đăng; 10/12/2026 áp cả tin nhập tay: ô trang cấm SĐT thì bỏ số ở bản của trang đó, xem resolveListingSiteValues). Chỉ bỏ số đúng dạng SĐT; chữ vẫn bị trang coi là SĐT (số viết lẫn chữ, giá dài) thì để nguyên, bộ kiểm báo như form nhập tay.
 */
export function stripListingPhones(text: string): string {
  const value = String(text || '')
  const marked = value.replace(LISTING_PHONE_SPAN, PHONE_MARK)
  if (marked === value) return value
  const lines: string[] = []
  for (const raw of marked.replace(PHONE_RUN, PHONE_MARK).split('\n')) {
    if (!raw.includes(PHONE_MARK)) { lines.push(raw); continue }
    // Số đứng cuối dòng (sau "LH:", "Liên hệ :", "Tel."…): bỏ cả nhãn liên hệ và dấu treo, không để trơ "LH: -" / "Liên hệ :".
    // Số giữa câu: nhãn dính liền số ("sđt0909…", "Zalo: 0909…") bỏ cùng số; bỏ cả dấu chấm / phẩy dính sau số khi câu còn tiếp
    // ("Gọi 0909…. để xem nhà" → "Gọi để xem nhà").
    const line = raw.replace(PHONE_AT_END, '').replace(/[ \t]*[:\-–—,;/|]+[ \t]*$/, '').replace(PHONE_LABEL_GLUED, PHONE_MARK).replace(PHONE_MID_PUNCT, '').replace(new RegExp(PHONE_MARK, 'g'), '')
      .replace(/\(\s*\)/g, '').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([.,;:!?])/g, '$1').replace(/[ \t]+$/, '')
      // Nhãn liên hệ còn trơ cuối dòng ("liên hệ điện thoại", "SĐT/Zalo") thì bỏ; nhãn + tên trong ngoặc thì bỏ ngoặc
      // ("Hotline: (Mr. Long)" → "Hotline: Mr. Long"). Kiểm bằng tin thật 10/12/2026 (scripts/listing-post/source-logic-smoke.cjs).
      .replace(CONTACT_LABEL_TAIL, '').replace(CONTACT_LABEL_PAREN_NAME, '$1$2')
    if (line.trim() && !CONTACT_LABEL_ONLY.test(line)) lines.push(line)
  }
  return lines.join('\n').trim()
}

const PHONE_MARK = '\u0001'
/** Nhiều số liền nhau ("0909… - 0378…", "0909… hoặc 0912…"): gộp thành một chỗ. */
const PHONE_RUN = new RegExp('\\u0001(?:[ \\t]*(?:[-–—/,;|&+]|hoặc|và)[ \\t]*\\u0001)+', 'giu')
const CONTACT_LABEL = '(?:liên hệ|lh|sđt|sdt|đt|điện thoại|hotline|zalo|tel|phone|mobile|di động|gọi|call)'
/** Chuỗi nhãn liền nhau: "liên hệ điện thoại/zalo", "SĐT/Zalo", "Hotline và Zalo". */
const CONTACT_LABEL_CHAIN = `${CONTACT_LABEL}(?:[ \\t]*(?:[/,&+]|và|hoặc)?[ \\t]*${CONTACT_LABEL})*`
const PHONE_AT_END = new RegExp(`[ \\t]*(?:(?<![\\p{L}\\p{N}])${CONTACT_LABEL_CHAIN}\\.?[ \\t]*[:.\\-]?[ \\t]*)?\\u0001[\\s.,;:!\\-–—]*$`, 'iu')
/** Nhãn dính liền số giữa câu ("sđt0909…", "Zalo: 0909…"); sau số là tên trong ngoặc thì giữ nhãn ("Hotline: 0909… (Mr. Long)" → "Hotline: Mr. Long"). */
const PHONE_LABEL_GLUED = new RegExp(`(?<![\\p{L}\\p{N}])${CONTACT_LABEL}(?:[ \\t]*:[ \\t]*)?\\u0001(?![.,;:]?[ \\t]*\\()`, 'giu')
const PHONE_MID_PUNCT = new RegExp('\\u0001[.,;:]?(?=[ \\t]+[\\p{Ll}(])', 'gu')
/** Nhãn liên hệ còn trơ ở cuối dòng sau khi bỏ số (dòng vẫn còn chữ khác). */
const CONTACT_LABEL_TAIL = new RegExp(`[ \\t,;]*(?<![\\p{L}\\p{N}])${CONTACT_LABEL_CHAIN}[\\s.:\\-–—/]*$`, 'iu')
const CONTACT_LABEL_PAREN_NAME = new RegExp(`((?<![\\p{L}\\p{N}])${CONTACT_LABEL}[ \\t]*:?[ \\t]*)\\(([^()\\d]{1,40})\\)`, 'iu')
/** Dòng chỉ còn nhãn liên hệ ("Zalo", "LH:", "SĐT/Zalo"): bỏ cả dòng. */
const CONTACT_LABEL_ONLY = new RegExp(`^[\\s\\p{Extended_Pictographic}\\-–—•*]*${CONTACT_LABEL_CHAIN}[\\s.:\\-–—/]*$`, 'iu')

/** Luật SĐT của Alonhadat (FindPhoneInString của trang): bỏ thẻ HTML và mọi ký tự khác a-z / 0-9 (cả chữ có dấu), thấy "0" + 9 chữ số là SĐT. */
export function textHasPhoneStrict(text: string): boolean {
  const compact = String(text).replace(/<\/?[^>]+(>|$)/g, '').replace(/[^a-zA-Z0-9]/g, '')
  for (let index = compact.indexOf('0'); index !== -1; index = compact.indexOf('0', index + 1)) {
    if (compact.length - index <= 9) return false
    if (/^\d{10}$/.test(compact.slice(index, index + 10))) return true
  }
  return false
}

/** Đuôi ảnh (chữ thường, jpeg / jpe → jpg) theo loại tệp, không có thì theo tên / đường dẫn. Không biết thì null. */
export function listingPhotoFormat(photo: Pick<ListingPhoto, 'name' | 'cloudUrl' | 'localPath' | 'mimeType'>): string | null {
  const fromMime = String(photo.mimeType || '').toLowerCase().match(/^image\/(?:x-)?([a-z0-9.+-]+)$/)
  const raw = fromMime ? fromMime[1]
    : [photo.name, photo.localPath, photo.cloudUrl].map(value => String(value || '').split(/[?#]/)[0].match(/\.([a-z0-9]{2,5})$/i)?.[1]).find(Boolean) || ''
  const ext = raw.toLowerCase().replace(/^svg\+xml$/, 'svg')
  if (!ext) return null
  return ext === 'jpeg' || ext === 'jpe' || ext === 'pjpeg' ? 'jpg' : ext
}

const formatMb = (bytes: number): string => (Math.ceil(bytes / (1024 * 1024) * 10) / 10).toLocaleString('vi-VN')

/** Ảnh trang không nhận (định dạng, dung lượng một ảnh, tổng dung lượng). Ảnh không rõ định dạng / dung lượng thì bỏ qua. Câu anh duyệt 09/12/2026. */
export function listingPhotoIssues(photos: readonly ListingPhoto[], spec: ListingSiteSpec): Array<{ code: ListingIssueCode; message: string }> {
  const name = LISTING_SITE_LABELS[spec.site]
  const out: Array<{ code: ListingIssueCode; message: string }> = []
  const formats = (spec.photos.formats || []).map(item => item.toLowerCase().replace(/^jpeg$/, 'jpg'))
  if (formats.length) {
    const bad = photos.filter(photo => { const format = listingPhotoFormat(photo); return !!format && !formats.includes(format) })
    if (bad.length) {
      const list = formats.map(item => item.toUpperCase()).join(', ')
      const first = bad[0]
      out.push({ code: 'photo_format', message: bad.length === 1
        ? `${name} chỉ nhận ảnh ${list}; ảnh "${first.name}" là ${String(listingPhotoFormat(first)).toUpperCase()}.`
        : `${name} chỉ nhận ảnh ${list}; ${bad.length} ảnh của tin không đúng định dạng (ví dụ "${first.name}").` })
    }
  }
  const sized = photos.filter(photo => typeof photo.sizeBytes === 'number' && Number.isFinite(photo.sizeBytes) && photo.sizeBytes > 0)
  const maxBytes = spec.photos.maxBytes
  if (maxBytes) {
    const big = sized.filter(photo => photo.sizeBytes! > maxBytes)
    if (big.length) {
      const first = big[0]
      out.push({ code: 'photo_too_large', message: big.length === 1
        ? `${name} nhận mỗi ảnh tối đa ${formatMb(maxBytes)} MB; ảnh "${first.name}" nặng ${formatMb(first.sizeBytes!)} MB.`
        : `${name} nhận mỗi ảnh tối đa ${formatMb(maxBytes)} MB; ${big.length} ảnh của tin nặng hơn (ví dụ "${first.name}" ${formatMb(first.sizeBytes!)} MB).` })
    }
  }
  const maxTotal = spec.photos.maxTotalBytes
  if (maxTotal) {
    const total = sized.reduce((sum, photo) => sum + photo.sizeBytes!, 0)
    if (total > maxTotal) {
      out.push({ code: 'photos_too_large', message: `${name} nhận tổng dung lượng ảnh tối đa ${formatMb(maxTotal)} MB; ảnh của tin nặng ${formatMb(total)} MB.` })
    }
  }
  return out
}

/**
 * Số của ô trang (tin gốc hoặc khách gõ ở phần của trang): chuỗi đọc theo cách viết của người Việt ("1.200" = 1200, "62,5"), ô giá đọc
 * như tiền ("8,5 tỷ", "15 triệu"). Không đọc được thì null.
 */
/** Có đường dẫn / link không: đúng luật titleContainsLink của Guland (http(s)://, "www.", tên miền .com / .vn / .net…). */
export function textHasLink(text: string): boolean {
  if (/https?:\/\//i.test(text) || /www\./i.test(text)) return true
  return /\b[a-z0-9][-a-z0-9]*\.(?:com|vn|net|org|io|me|link|xyz|info|biz|online|site|shop|store|app|top|asia|pro|tv|cc|co)(?:\/[^\s]*)?/i.test(text)
}

export function listingSiteNumber(field: Pick<ListingSiteField, 'from' | 'priceAsTotal'>, value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  return field.from === 'price' || field.priceAsTotal ? parseVietnameseMoney(value) : parseVietnameseNumber(value)
}

export function validateListingForSite(
  draft: ListingDraft,
  spec: ListingSiteSpec,
  overrides: ListingSiteOverrides = {},
  settings: ListingSiteSettings | null = null
): ListingIssue[] {
  const site = spec.site, name = LISTING_SITE_LABELS[site]
  const issues: ListingIssue[] = []
  const add = (field: string, listingField: ListingFieldKey | null, code: ListingIssueCode, message: string) =>
    issues.push({ site, field, listingField, code, message })
  const values = resolveListingSiteValues(draft, spec, overrides)
  const byKey = new Map(values.map(item => [item.key, item]))
  const present = (key: string) => {
    const item = byKey.get(key)
    return !!item && item.value !== null && String(item.value).trim() !== ''
  }
  for (const field of activeSiteFields(draft, spec)) {
    const item = byKey.get(field.key)!
    if (item.unmapped) {
      // Ô chọn nằm ngay ở phần của trang (ListingSiteCard), câu chỉ chỗ chọn (anh duyệt 09/12/2026).
      add(field.key, field.from, 'not_in_options',
        `${name} không có lựa chọn "${item.from ? formatListingValue(item.from, listingValue(draft, item.from)) : ''}" cho ${field.label}. Chọn ở phần ${name}.`)
      continue
    }
    // Chờ ô khác (Bán / Cho thuê…): ô đó tự báo thiếu, không báo thêm ở đây.
    if (item.waitingFor) continue
    if (!present(field.key)) {
      // Giá ghi theo m² mà tin thiếu diện tích: không tính được tổng giá, báo thiếu diện tích (không để trống thành giá thỏa thuận).
      if (field.priceNeedsArea && typeof listingValue(draft, 'price') === 'number' && listingValue(draft, 'priceUnit') === 'per_m2') {
        add(field.key, 'area', 'missing', `${name} cần diện tích để tính tổng giá vì giá của tin ghi theo m².`)
        continue
      }
      // Ô riêng của trang (tin không có ô này): ô nhập nằm ngay ở phần của trang, câu chỉ chỗ nhập (anh duyệt 09/12/2026).
      if (field.required) {
        add(field.key, field.from, 'missing', field.from === null
          ? `${name} cần ${field.label}. ${field.type === 'select' ? 'Chọn' : 'Nhập'} ở phần ${name}.`
          : `${name} cần ${field.label}.`)
      }
      continue
    }
    const value = item.value!
    if (field.type === 'text' || field.type === 'longtext') {
      const length = String(value).trim().length
      if (field.min !== undefined && length < field.min) add(field.key, field.from, 'too_short', `${field.label} cho ${name} có ${length} ký tự, trang cần ít nhất ${field.min}.`)
      if (field.max !== undefined && length > field.max) add(field.key, field.from, 'too_long', `${field.label} cho ${name} dài ${length} ký tự, trang cho tối đa ${field.max}.`)
      if (field.noPhone && (field.noPhone === 'strict' ? textHasPhoneStrict(String(value)) : textHasPhoneNumber(String(value)))) add(field.key, field.from, 'has_phone', `${name} không cho ghi số điện thoại ở ${field.label.toLowerCase()}.`)
      if (field.noLink && textHasLink(String(value))) add(field.key, field.from, 'has_link', `${name} không cho ghi đường dẫn hoặc link ở ${field.label.toLowerCase()}.`)
    } else if (field.type === 'number') {
      const n = listingSiteNumber(field, value)
      if (n === null || (field.integer && !Number.isInteger(n)) || (field.min !== undefined && n < field.min) || (field.max !== undefined && n > field.max)) {
        add(field.key, field.from, 'out_of_range', `${field.label} cho ${name} không hợp lệ.`)
      }
    } else if (item.origin === 'override' && !field.allowCustom && !(field.options || []).some(option => option.value === String(value))) {
      add(field.key, field.from, 'not_in_options', `${field.label} "${value}" không có trong lựa chọn của ${name}.`)
    }
  }
  for (const rule of spec.requireOneOf || []) {
    if (!whenMatches(draft, rule.when)) continue
    if (!rule.groups.some(group => group.every(present))) {
      const firstMissing = rule.groups[0].find(key => !present(key)) || rule.groups[0][0]
      const field = spec.fields.find(item => item.key === firstMissing)
      add(firstMissing, field?.from ?? null, 'missing', `${name} cần đủ ${rule.label}.`)
    }
  }
  const photos = draft.photos.length
  if (photos < spec.photos.min) add('photos', null, 'too_few_photos', `${name} cần ít nhất ${spec.photos.min} ảnh, tin đang có ${photos}.`)
  if (spec.photos.max !== null && photos > spec.photos.max) add('photos', null, 'too_many_photos', `${name} nhận tối đa ${spec.photos.max} ảnh, tin đang có ${photos}.`)
  for (const issue of listingPhotoIssues(draft.photos, spec)) add('photos', null, issue.code, issue.message)
  if (settings) {
    if (!spec.packages.some(item => item.value === settings.packageCode)) add('settings.packageCode', null, 'setting_missing', `Chưa chọn gói đăng cho ${name}.`)
    if (spec.paid && (settings.maxFeeVnd === null || !Number.isFinite(settings.maxFeeVnd) || settings.maxFeeVnd < 0)) {
      add('settings.maxFeeVnd', null, 'setting_missing', `Chưa đặt phí tối đa mỗi tin cho ${name}.`)
    }
    if (settings.days !== null && spec.days.length && !spec.days.includes(settings.days)) add('settings.days', null, 'setting_missing', `Số ngày đăng không có trong lựa chọn của ${name}.`)
    if (spec.posterTypes?.length && !spec.posterTypes.some(item => item.value === settings.posterType)) {
      add('settings.posterType', null, 'setting_missing', `Chưa chọn "Bạn là" cho ${name}.`)
    }
  }
  return issues
}

// ---------------------------------------------------------------------------
// Khách gõ tay, AI điền, Hoàn tác

/** Khách gõ vào ô: nguồn thành "bạn nhập". Ô trống thì bỏ giá trị. */
export function setListingFieldByUser(draft: ListingDraft, key: ListingFieldKey, raw: unknown): { draft: ListingDraft; result: ListingParseResult } {
  const result = parseListingFieldValue(key, raw)
  const fields = { ...draft.fields }
  if (result.ok) fields[key] = { value: result.value, source: { kind: 'user' } }
  else if (result.reason === 'empty') delete fields[key]
  return { draft: { ...draft, fields }, result }
}

/** Khách trả lời câu hỏi của aka bằng một lựa chọn có giá trị cho ô. */
export function setListingFieldByAnswer(draft: ListingDraft, key: ListingFieldKey, raw: unknown): { draft: ListingDraft; result: ListingParseResult } {
  const result = parseListingFieldValue(key, raw)
  if (!result.ok) return { draft, result }
  return { draft: { ...draft, fields: { ...draft.fields, [key]: { value: result.value, source: { kind: 'answer', ref: 'Bạn trả lời aka' } } } }, result }
}

export interface ListingAiUpdate {
  field: ListingFieldKey
  value: string
  /** Nguồn khách đọc được. */
  source: string
  quote?: string
}

export interface ListingTurnUndo {
  turn: number
  /** Giá trị trước lượt AI; null = ô trước đó trống. */
  before: Partial<Record<ListingFieldKey, ListingFieldState | null>>
}

export interface ListingAiSkipped {
  field: ListingFieldKey
  value: string
  /** user_value: ô khách tự nhập / đã trả lời, AI không ghi đè; invalid: giá trị AI trả không đọc được. */
  reason: 'user_value' | 'invalid'
  current?: string | number
}

function sameValue(a: string | number, b: string | number): boolean {
  return typeof a === 'number' || typeof b === 'number' ? Number(a) === Number(b) : a.trim() === b.trim()
}

/**
 * Gộp kết quả AI theo từng ô. Ô khách tự nhập / đã trả lời không bị ghi đè: giá trị khác thì trả về `skipped`
 * để form thành mục "Khác với ô bạn nhập". Tiêu đề / mô tả khách đã sửa tay cũng giữ.
 */
export function applyListingAiUpdates(draft: ListingDraft, updates: ListingAiUpdate[], turn: number): {
  draft: ListingDraft; undo: ListingTurnUndo; changed: ListingFieldKey[]; skipped: ListingAiSkipped[]
} {
  const fields = { ...draft.fields }
  const undo: ListingTurnUndo = { turn, before: {} }
  const changed: ListingFieldKey[] = [], skipped: ListingAiSkipped[] = []
  for (const update of updates) {
    if (!isListingFieldKey(update.field)) continue
    const key = update.field
    const parsed = parseListingFieldValue(key, update.value)
    if (!parsed.ok) {
      if (parsed.reason !== 'empty') skipped.push({ field: key, value: update.value, reason: 'invalid' })
      continue
    }
    const current = fields[key]
    if (current && current.source.kind !== 'ai') {
      if (!sameValue(current.value, parsed.value)) skipped.push({ field: key, value: update.value, reason: 'user_value', current: current.value })
      continue
    }
    if (current && sameValue(current.value, parsed.value)) continue
    if (!Object.prototype.hasOwnProperty.call(undo.before, key)) undo.before[key] = current ?? null
    fields[key] = { value: parsed.value, source: { kind: 'ai', ref: update.source.slice(0, 120), ...(update.quote ? { quote: update.quote.slice(0, 300) } : {}), turn } }
    if (!changed.includes(key)) changed.push(key)
  }
  return { draft: { ...draft, fields }, undo, changed, skipped }
}

/** Hoàn tác một lượt AI: chỉ trả lại các ô lượt đó đổi mà khách chưa sửa sau đó. */
export function undoListingAiTurn(draft: ListingDraft, undo: ListingTurnUndo): ListingDraft {
  const fields = { ...draft.fields }
  for (const [key, before] of Object.entries(undo.before) as Array<[ListingFieldKey, ListingFieldState | null]>) {
    const current = fields[key]
    if (!current || current.source.kind !== 'ai' || current.source.turn !== undo.turn) continue
    if (before) fields[key] = before
    else delete fields[key]
  }
  return { ...draft, fields }
}

// ---------------------------------------------------------------------------
// Mục cần khách xem (AI điều phối trả về, code thêm mục "Khác với ô bạn nhập")

export type ListingReviewKind = 'missing' | 'conflict' | 'suspect' | 'unclear' | 'site_rule' | 'unusable' | 'user_conflict' | 'not_listing' | 'need_more'
export const LISTING_REVIEW_KINDS: readonly ListingReviewKind[] = ['missing', 'conflict', 'suspect', 'unclear', 'site_rule', 'unusable', 'user_conflict', 'not_listing', 'need_more']
export const LISTING_REVIEW_LABELS: Readonly<Record<ListingReviewKind, string>> = {
  missing: 'Còn thiếu',
  conflict: 'Hai nguồn khác nhau',
  suspect: 'Nghi sai',
  unclear: 'Không đọc rõ',
  site_rule: 'Không hợp quy định của trang',
  unusable: 'Ảnh không dùng được',
  user_conflict: 'Khác với ô bạn nhập',
  not_listing: 'Dữ liệu không dùng được',
  need_more: 'Cần thêm dữ liệu'
}

export interface ListingReviewItem {
  id: string
  kind: ListingReviewKind
  /** Ô tin gốc liên quan (nếu có); khách điền thẳng vào ô thì mục tự đóng. */
  field: ListingFieldKey | null
  question: string
  options: string[]
  blocking: boolean
}

export function listingReviewItemId(kind: ListingReviewKind, field: string | null, question: string): string {
  let hash = 0
  const text = `${kind}|${field || ''}|${question}`
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0
  return `r${(hash >>> 0).toString(36)}`
}

/**
 * Diện tích lệch ngang × dài quá 20% (tin "4x15 diện tích 80m2"): code tạo mục "Nghi sai", không chờ AI (đo 08/12/2026, AI bắt được 1/4 lượt).
 * Lệch ít hơn thường là đất không vuông / công nhận khác thực tế, không hỏi.
 */
export function listingSizeMismatchItem(draft: ListingDraft): ListingReviewItem | null {
  const area = listingValue(draft, 'area'), width = listingValue(draft, 'width'), length = listingValue(draft, 'length')
  if (typeof area !== 'number' || typeof width !== 'number' || typeof length !== 'number' || area <= 0) return null
  const product = Math.round(width * length * 10) / 10
  if (Math.abs(product - area) / area <= 0.2) return null
  const stated = formatListingValue('area', area), computed = formatListingValue('area', product)
  const question = `Diện tích: tin ghi ${stated}, nhưng ngang × dài là ${formatListingValue('width', width)} × ${formatListingValue('length', length)} = ${computed}. Dùng số nào?`
  return { id: listingReviewItemId('suspect', 'area', question), kind: 'suspect', field: 'area', question, options: [stated, computed], blocking: true }
}

/**
 * AI điều phối trả về dở dang cả hai lần gọi: điền thẳng dữ kiện AI đọc được (ô có hai giá trị khác nhau thì thành mục "Hai nguồn khác nhau"),
 * giữ các mục có câu hỏi của lần gọi dở dang (thường là câu hỏi địa chỉ đúng mà thiếu phần điền), tiêu đề / mô tả để lượt sau.
 * Ô khách nhập vẫn không bị đè (applyListingAiTurnResult).
 */
export function listingCoordinatorFromFacts(facts: ListingReadAiResult['facts'], cut?: ListingCoordinatorAiResult | null): ListingCoordinatorAiResult {
  const byField = new Map<ListingFieldKey, Array<{ fact: ListingReadAiResult['facts'][number]; value: string | number }>>()
  for (const fact of facts) {
    if (!isListingFieldKey(fact.field) || fact.field === 'title' || fact.field === 'description') continue
    const parsed = parseListingFieldValue(fact.field, fact.value)
    if (!parsed.ok) continue
    const list = byField.get(fact.field) ?? []
    if (!list.some(entry => sameValue(entry.value, parsed.value))) list.push({ fact, value: parsed.value })
    byField.set(fact.field, list)
  }
  const updates: ListingCoordinatorAiResult['updates'] = [], items: ListingCoordinatorAiResult['items'] = []
  // forEach thay vì for…of: tsconfig.web.json không đặt target nên for…of trên Map ra kiểu any.
  byField.forEach((list, field) => {
    if (list.length === 1) { updates.push({ field, value: list[0].fact.value, source: list[0].fact.source }); return }
    const shown = list.slice(0, 4)
    items.push({ kind: 'conflict', field, blocking: true, options: shown.map(entry => formatListingValue(field, entry.value)),
      question: `${LISTING_FIELDS[field].label}: ${shown.map(entry => `${entry.fact.source || 'dữ liệu'} ghi ${formatListingValue(field, entry.value)}`).join(', ')}. Dùng giá trị nào?` })
  })
  const conflictFields = new Set(items.map(item => item.field))
  for (const item of cut?.items || []) {
    if (String(item.question || '').trim() && !conflictFields.has(item.field)) items.push(item)
  }
  return { updates, title: '', description: '', items, status: 'need_info' }
}

/** Câu cho mục "Khác với ô bạn nhập" (code tạo, không qua AI). */
export function userConflictItem(skip: ListingAiSkipped): ListingReviewItem {
  const label = LISTING_FIELDS[skip.field].label
  const current = formatListingValue(skip.field, skip.current ?? null)
  const parsed = parseListingFieldValue(skip.field, skip.value)
  const incoming = parsed.ok ? formatListingValue(skip.field, parsed.value) : skip.value
  const question = `${label}: bạn nhập ${current}, dữ liệu gửi sau ghi ${incoming}.`
  return { id: listingReviewItemId('user_conflict', skip.field, question), kind: 'user_conflict', field: skip.field, question, options: [current, incoming], blocking: true }
}

// ---------------------------------------------------------------------------
// Lưu

export interface ListingTarget {
  site: ListingSite
  accountId: number
}

export interface ListingSaveInput {
  draft: ListingDraft
  targets: ListingTarget[]
  specs: Partial<Record<ListingSite, ListingSiteSpec>>
  overrides: Partial<Record<ListingSite, ListingSiteOverrides>>
  settings: Partial<Record<ListingSite, ListingSiteSettings>>
  openItems: ListingReviewItem[]
}

/** Lý do chưa lưu được (rỗng = lưu được). Câu ghi cạnh nút Lưu. */
export function listingSaveBlockers(input: ListingSaveInput): { reasons: string[]; issues: ListingIssue[] } {
  const reasons: string[] = []
  if (!input.targets.length) reasons.push('Chưa chọn tài khoản nào.')
  const seen = new Set<ListingSite>()
  for (const target of input.targets) {
    if (seen.has(target.site)) reasons.push(`Chọn hai tài khoản ${LISTING_SITE_LABELS[target.site]}: một tin chỉ đăng một lần trên mỗi trang.`)
    seen.add(target.site)
  }
  const issues: ListingIssue[] = []
  for (const site of Array.from(seen)) {
    const spec = input.specs[site]
    if (!spec) { reasons.push(`${LISTING_SITE_LABELS[site]} chưa hỗ trợ đăng tin.`); continue }
    issues.push(...validateListingForSite(input.draft, spec, input.overrides[site], input.settings[site] ?? defaultListingSiteSettings(spec)))
  }
  if (issues.length) reasons.push(issues.length === 1 ? issues[0].message : `Còn ${issues.length} mục chưa đủ theo yêu cầu của trang.`)
  const blocking = input.openItems.filter(item => item.blocking).length
  if (blocking) reasons.push(`Còn ${blocking} mục aka cần bạn xác nhận.`)
  return { reasons: Array.from(new Set(reasons)), issues }
}

/** Tên chiến dịch: "<tiêu đề tin> · <trang> · <tài khoản>". */
export function listingCampaignName(title: string, site: ListingSite, accountName: string): string {
  const head = title.trim().replace(/\s+/g, ' ').slice(0, 80) || 'Tin đăng'
  return `${head} · ${LISTING_SITE_LABELS[site]} · ${accountName}`.slice(0, 200)
}

/** `extra_settings.listingPost` của một chiến dịch đăng tin. Không chứa nội dung tin (nội dung ở auto_listing_posts). */
export interface ListingCampaignSettings {
  site: ListingSite
  groupId: string
  listingPostId: number
  specVersion: number
  overrides: ListingSiteOverrides
  settings: ListingSiteSettings
  /**
   * Chiến dịch của nguồn Copy từ nguồn (đợt 4, src/shared/listingSource.ts): mỗi tin lấy về là một dòng data "listing:<mã tin gốc>",
   * listingPostId = 0, giá trị riêng của trang nằm trong tin gốc (siteOverrides).
   */
  source?: boolean
}

/** Dòng data của chiến dịch: mỗi tin cần đăng một dòng. */
export function listingInputUid(listingPostId: number): string {
  return `listing:${listingPostId}`
}

// ---------------------------------------------------------------------------
// Khuôn JSON cho AI (contract; bản trong DB chỉ được thêm mô tả / ràng buộc, không đổi khuôn)

export const LISTING_IMAGE_KINDS = ['photo', 'info', 'unusable', 'other'] as const
export type ListingImageKind = typeof LISTING_IMAGE_KINDS[number]

export const LISTING_READ_AI_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['facts', 'images', 'notListing'],
  properties: {
    facts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['field', 'value', 'source', 'quote'],
        properties: {
          field: { type: 'string', enum: [...LISTING_FACT_FIELDS, ...LISTING_SITE_FACT_FIELDS] },
          value: { type: 'string' },
          source: { type: 'string' },
          quote: { type: 'string' }
        }
      }
    },
    images: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['index', 'kind', 'note'],
        properties: {
          index: { type: 'integer' },
          kind: { type: 'string', enum: [...LISTING_IMAGE_KINDS] },
          note: { type: 'string' }
        }
      }
    },
    notListing: { type: 'boolean' }
  }
} as const

export const LISTING_COORDINATOR_AI_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['updates', 'title', 'description', 'items', 'status'],
  properties: {
    updates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['field', 'value', 'source'],
        properties: {
          field: { type: 'string', enum: LISTING_FACT_FIELDS },
          value: { type: 'string' },
          source: { type: 'string' }
        }
      }
    },
    title: { type: 'string' },
    description: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'field', 'question', 'options', 'blocking'],
        properties: {
          kind: { type: 'string', enum: LISTING_REVIEW_KINDS.filter(kind => kind !== 'user_conflict') },
          field: { type: 'string' },
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          blocking: { type: 'boolean' }
        }
      }
    },
    status: { type: 'string', enum: ['need_info', 'ready'] }
  }
} as const

export interface ListingReadAiResult {
  facts: Array<{ field: ListingFieldKey; value: string; source: string; quote: string }>
  /** Dữ kiện ô riêng của trang (LISTING_SITE_FACT_FIELDS); AI trả chung mảng facts, normalizeReadResult tách ra. */
  siteFacts?: Array<{ field: ListingSiteFactField; value: string; source: string; quote: string }>
  images: Array<{ index: number; kind: ListingImageKind; note: string }>
  notListing: boolean
}

export interface ListingCoordinatorAiResult {
  updates: ListingAiUpdate[]
  title: string
  description: string
  items: Array<Omit<ListingReviewItem, 'id' | 'field'> & { field: string }>
  status: 'need_info' | 'ready'
}

/** Mục AI điều phối trả về → mục trong form (ô lạ thành null; mục trùng gộp). */
export function normalizeCoordinatorItems(items: ListingCoordinatorAiResult['items']): ListingReviewItem[] {
  const out = new Map<string, ListingReviewItem>()
  for (const item of items.slice(0, 30)) {
    if (!(LISTING_REVIEW_KINDS as readonly string[]).includes(item.kind)) continue
    const question = String(item.question || '').trim().slice(0, 400)
    if (!question) continue
    const field = isListingFieldKey(item.field) ? item.field : null
    const options = Array.from(new Set((item.options || []).map(option => String(option).trim()).filter(Boolean))).slice(0, 6).map(option => option.slice(0, 120))
    const id = listingReviewItemId(item.kind, field, question)
    // Quy định trang (số ảnh, phí, "Bạn là"…) do bộ kiểm của phần mềm chặn lưu; mục AI nêu chỉ để khách biết, không tự đóng được.
    out.set(id, { id, kind: item.kind, field, question, options, blocking: item.kind === 'site_rule' ? false : !!item.blocking })
  }
  const all = Array.from(out.values())
  // Đã xin thêm dữ liệu trong một mục need_more thì không hỏi thêm từng ô thiếu.
  const list = all.some(item => item.kind === 'need_more') ? all.filter(item => item.kind !== 'missing') : all
  return list.sort((a, b) => Number(b.blocking) - Number(a.blocking))
}

// ---------------------------------------------------------------------------
// Kênh IPC của form Đăng tin BĐS và ngữ cảnh gửi AI

export const LISTING_POST_IPC = 'listing-post:call'
export const LISTING_POST_IPC_ACTIONS = ['access', 'draft_latest', 'draft_save', 'draft_delete', 'save', 'get', 'ai_turn', 'read_link', 'group', 'update', 'history',
  'campaign_index', 'source_check', 'source_save', 'source_view', 'source_update', 'source_decide', 'source_run_now'] as const

/** Nhóm tin + trạng thái trên trang của các chiến dịch đăng tin đang hiện ở danh sách chiến dịch (gom dòng theo nhóm tin). */
export interface ListingCampaignIndexItem {
  campaignId: number
  groupId: string | null
  /** Chiến dịch của nguồn Copy từ nguồn. */
  source: boolean
  createdAt: string
  /** Lần đọc Quản lý tin gần nhất của tin đã đăng (không có: chưa đăng / chưa đọc). */
  review: { status: string; label: string; link: string | null; reason: string | null } | null
}

/** Số chiến dịch tối đa mỗi lần đọc nhóm tin. */
export const LISTING_CAMPAIGN_INDEX_MAX = 200
export type ListingPostIpcAction = typeof LISTING_POST_IPC_ACTIONS[number]
export type ListingPostIpcResult<T = unknown> = { ok: true; data: T } | { ok: false; code: string; message: string }

export function isListingPostIpcAction(value: unknown): value is ListingPostIpcAction {
  return typeof value === 'string' && (LISTING_POST_IPC_ACTIONS as readonly string[]).includes(value)
}

export interface ListingPostAccess {
  enabled: boolean
  /** DB đã có bộ chạy đăng tin: Lưu tạo chiến dịch chờ chạy (không thì tạm dừng, chờ bản có tự đăng). */
  autoPost: boolean
  limits: ListingPostLimits
  specs: Partial<Record<ListingSite, ListingSiteSpec>>
}

export interface ListingSaveSchedule { mode: 'now' | 'at'; at?: string | null }

export interface ListingSaveRequest {
  /** Mã của lần bấm Lưu; bấm Lưu lại sau khi lưu dở dùng lại mã cũ để không tạo trùng. */
  requestId: string
  groupId: string
  draft: ListingDraft
  targets: ListingTarget[]
  overrides: Partial<Record<ListingSite, ListingSiteOverrides>>
  settings: Partial<Record<ListingSite, ListingSiteSettings>>
  schedule: ListingSaveSchedule
}

export interface ListingSaveResult {
  listingPostId: number
  groupId: string
  campaigns: Array<{ campaignId: number; accountId: number; site: ListingSite; created: boolean }>
}

/**
 * Sửa tin đã lưu (đợt 2): một chiến dịch hoặc cả nhóm tạo cùng lúc (cùng groupId). Chiến dịch đã chạy tin (dòng data không còn chờ) không
 * đổi theo: tin có thể đã lên trang, muốn sửa tin đã đăng phải sửa trên trang đó. Phương án docs/BDS_LISTING_POST_PLAN.md mục 3.8.
 */
export type ListingEditScope = 'one' | 'group'
/** locked: đã chạy tin (đã đăng / trang đã từ chối / không rõ kết quả); busy: đang đăng ngay lúc này. */
export type ListingMemberState = 'editable' | 'locked' | 'busy'

export interface ListingGroupMember {
  campaignId: number
  site: ListingSite
  accountId: number
  status: string
  state: ListingMemberState
  /** Câu cho khách khi chiến dịch không sửa được. */
  reason: string | null
  listingPostId: number
  overrides: ListingSiteOverrides
  settings: ListingSiteSettings
  schedule: string | null
  /** Trạng thái duyệt mới nhất đọc từ Quản lý tin của trang (đợt 3); null = chưa đăng / chưa đọc / trang không theo dõi được. */
  review?: ListingMemberReview | null
}

export interface ListingMemberReview {
  listingId: string
  status: string
  /** Nhãn cho khách (LISTING_REVIEW_STATUS_LABELS). */
  label: string
  link: string | null
  reason: string | null
  checkedAt: string | null
}

/** Tin cùng tiêu đề tài khoản đã đăng / đang chờ đăng lên trang (form báo, không chặn lưu). */
export interface ListingHistoryRequest {
  title: string
  targets: Array<{ site: ListingSite; accountId: number }>
  /** Nhóm đang sửa: không tính chính nó. */
  excludeGroupId?: string | null
}

export interface ListingHistoryItem {
  site: ListingSite
  accountId: number
  campaignId: number
  /** true = trang đã có tin (theo dõi Quản lý tin); false = chiến dịch đang chờ đăng. */
  posted: boolean
  postedAt: string | null
  link: string | null
}

/** Câu báo ở phần của trang (không chặn lưu). */
export function listingHistoryNote(site: ListingSite, items: readonly ListingHistoryItem[]): string | null {
  const mine = items.filter(item => item.site === site)
  if (!mine.length) return null
  const name = LISTING_SITE_LABELS[site]
  const posted = mine.filter(item => item.posted).sort((a, b) => String(b.postedAt || '').localeCompare(String(a.postedAt || '')))[0]
  if (posted) {
    const at = posted.postedAt ? new Date(posted.postedAt) : null
    const day = at && !Number.isNaN(at.getTime()) ? at.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
    return `Tài khoản này đã đăng tin cùng tiêu đề lên ${name}${day ? ` ngày ${day}` : ''}.`
  }
  return `Tài khoản này đã có chiến dịch đăng tin cùng tiêu đề lên ${name} đang chờ đăng.`
}

export interface ListingGroupInfo {
  groupId: string
  campaignId: number
  members: ListingGroupMember[]
}

export interface ListingUpdateRequest {
  /** Chiến dịch khách mở để sửa. */
  campaignId: number
  scope: ListingEditScope
  /** Mã của lần bấm Lưu (tin gốc mới của lần sửa); bấm Lưu lại khi tin chưa đổi dùng lại mã cũ. */
  requestId: string
  draft: ListingDraft
  /** Chiến dịch sửa được + trang mới thêm vào nhóm (chỉ khi sửa cả nhóm). Không gồm chiến dịch đã khoá. */
  targets: ListingTarget[]
  overrides: Partial<Record<ListingSite, ListingSiteOverrides>>
  settings: Partial<Record<ListingSite, ListingSiteSettings>>
  schedule: ListingSaveSchedule
}

export interface ListingUpdateResult {
  listingPostId: number
  groupId: string
  campaigns: Array<{ campaignId: number | null; accountId: number; site: ListingSite; result: 'updated' | 'created' | 'locked' | 'busy'; reason: string | null }>
}

/** Câu cho khách theo trạng thái chiến dịch trong nhóm (bản nháp, chờ anh duyệt). */
export const LISTING_EDIT_TEXT = {
  locked: 'Tin đã chạy (đã đăng hoặc trang đã trả kết quả), không đổi theo. Muốn sửa tin đã đăng phải sửa trên trang đó.',
  busy: 'Chiến dịch đang đăng tin, chưa sửa được. Bạn thử lại sau vài phút.',
  resumeFailed: 'Đã sửa nhưng chưa bật lại được, bấm Tiếp tục ở chiến dịch.'
} as const

/** Chiến dịch trong nhóm còn sửa được không, theo trạng thái chiến dịch và trạng thái dòng data. */
export function listingMemberState(campaignStatus: string, dataStatuses: readonly string[]): ListingMemberState {
  if (campaignStatus === 'đang chạy' || dataStatuses.includes('đang chạy')) return 'busy'
  if (campaignStatus === 'hoàn thành' || campaignStatus === 'lỗi') return 'locked'
  if (dataStatuses.some(status => status !== 'chờ xử lý' && status !== 'tạm dừng')) return 'locked'
  return 'editable'
}

export interface ListingAiSource { name: string; text: string }
export interface ListingAiImage { name: string; dataUrl: string }

export interface ListingAiTurnRequest {
  draft: ListingDraft
  sites: ListingSite[]
  photoCount: number
  answered: Array<{ question: string; answer: string }>
  /** Điều khách vừa nhắn (có thể rỗng khi chỉ trả lời nút / kiểm trước khi lưu). */
  message: string
  sources: ListingAiSource[]
  images: ListingAiImage[]
  /** Lỗi bộ kiểm của code (theo trang) tại lúc gửi. */
  issues: Array<{ site: ListingSite; field: string; message: string }>
}

export interface ListingAiTurnResult {
  read: ListingReadAiResult | null
  coordinator: ListingCoordinatorAiResult
}

export const LISTING_AI_MAX_IMAGES_PER_CALL = 5
export const LISTING_AI_MAX_IMAGES_PER_TURN = 15
export const LISTING_AI_MAX_SOURCE_CHARS = 30_000

// ---- Đọc link (AI nhập liệu, đợt 3): khách dán link tin, app mở trang trong cửa sổ ẩn rồi đưa chữ + ảnh của tin vào lượt AI như dữ liệu khách gửi.

export const LISTING_LINK_MAX_PER_TURN = 2
export const LISTING_LINK_MAX_IMAGES = 10
/** Chữ của một link gửi cho AI (trong ngân sách chung LISTING_AI_MAX_SOURCE_CHARS). */
export const LISTING_LINK_MAX_TEXT_CHARS = 12_000

export interface ListingLinkReadRequest {
  url: string
  /** Tài khoản Website của trang (khách đã chọn trong form): mở bằng hồ sơ của tài khoản đó (đã qua Cloudflare). */
  accountId?: number | null
}
export interface ListingLinkImage { name: string; dataUrl: string }
export interface ListingLinkReadResult {
  url: string
  site: ListingSite | null
  title: string
  text: string
  images: ListingLinkImage[]
  /** Ảnh của tin không lấy được (lỗi tải, quá lớn, không phải PNG / JPEG / WebP, quá số ảnh). */
  skippedImages: number
  /** Ngày đăng đọc được ở trang tin (mili giây, chuỗi ISO, hoặc chữ "Hôm nay" / "dd/mm/yyyy"); Copy từ nguồn dùng để lấy tin hôm nay. */
  posted?: string | number | null
  /** Mô tả của tin (khi trang tách được khối mô tả); Copy từ nguồn giữ nguyên mô tả của nguồn. */
  description?: string | null
}

const LISTING_LINK_HOSTS: ReadonlyArray<[RegExp, ListingSite]> = [
  [/(^|\.)batdongsan\.com\.vn$/, 'batdongsan'], [/(^|\.)(nhatot|chotot)\.com$/, 'nhatot'], [/(^|\.)muaban\.net$/, 'muaban'],
  [/(^|\.)alonhadat\.com\.vn$/, 'alonhadat'], [/(^|\.)cafeland\.vn$/, 'cafeland'], [/(^|\.)guland\.vn$/, 'guland']
]
const LISTING_LINK_SOCIAL = /(^|\.)(facebook\.com|fb\.com|fb\.watch|m\.me|messenger\.com|instagram\.com|zalo\.me|zaloapp\.com|tiktok\.com)$/

/** Các link trong tin khách nhắn (bỏ dấu câu dính cuối link), không trùng, theo thứ tự. */
export function extractListingLinks(text: string): string[] {
  const out: string[] = []
  for (const raw of String(text || '').match(/https?:\/\/[^\s<>"'`]+/gi) || []) {
    let url = raw.replace(/[.,;:!?)\]}>»"']+$/, '')
    if (url.includes('(') && !url.includes(')') && raw.charAt(url.length) === ')') url += ')'
    if (!out.includes(url)) out.push(url)
  }
  return out
}

/** Link thuộc trang nào trong 6 trang (null: trang khác). */
export function listingLinkSite(url: string): ListingSite | null {
  let host = ''
  try { host = new URL(url).hostname.toLowerCase() } catch { return null }
  return LISTING_LINK_HOSTS.find(([pattern]) => pattern.test(host))?.[1] ?? null
}

/** Lý do không mở link (null: mở được). Chỉ mở trang web công khai (http / https, không phải máy trong mạng nội bộ). */
export function listingLinkRefusal(url: string): string | null {
  let parsed: URL
  try { parsed = new URL(url) } catch { return `Link không hợp lệ: ${url.slice(0, 120)}` }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return `Link không hợp lệ: ${url.slice(0, 120)}`
  if (parsed.username || parsed.password) return 'aka không mở link có kèm tên đăng nhập / mật khẩu.'
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (LISTING_LINK_SOCIAL.test(host)) return 'aka chưa đọc được link Facebook / Zalo / TikTok. Bạn chép nội dung tin rồi dán vào đây.'
  const privateHost = host === 'localhost' || /\.(localhost|local|internal|lan|home)$/.test(host) || !host.includes('.')
    || /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host.includes(':')
  if (privateHost) return 'aka chỉ mở link trang web công khai.'
  return null
}

/** Tên nguồn của link trong lượt AI ("Link Batdongsan", "Link example.com"). */
export function listingLinkSourceName(result: Pick<ListingLinkReadResult, 'url' | 'site'>): string {
  if (result.site) return `Link ${LISTING_SITE_LABELS[result.site]}`
  try { return `Link ${new URL(result.url).hostname.replace(/^www\./, '')}` } catch { return 'Link' }
}

/**
 * Chữ của link gửi cho AI: tiêu đề và nội dung trang đọc được. Đường dẫn chỉ gửi với trang khác (6 trang có bộ đọc riêng đã có loại tin, danh mục):
 * trang giữ đường dẫn cũ khi người đăng sửa tin (Batdongsan: đường dẫn "90m2", tin đã sửa thành 80m2), AI đọc cả đường dẫn thì hỏi lại số đã cũ.
 */
export function listingLinkSourceText(result: Pick<ListingLinkReadResult, 'url' | 'site' | 'title' | 'text'>): string {
  return [result.site ? '' : `Link (chữ trong đường dẫn có thể là tên cũ của tin, khác nội dung bên dưới thì theo nội dung): ${result.url}`,
    result.title ? `Tiêu đề: ${result.title}` : '', result.text].filter(Boolean).join('\n').slice(0, LISTING_LINK_MAX_TEXT_CHARS)
}

/** Tin nhắn gửi AI: link đã đọc được thay bằng tên nguồn (chữ trong đường dẫn có thể là tên cũ của tin, nội dung link đã gửi ở nguồn). */
export function listingMessageWithoutLinks(text: string, read: ReadonlyArray<{ url: string; name: string }>): string {
  return read.reduce((message, link) => message.split(link.url).join(`[${link.name}]`), text)
}

/** Yêu cầu của một trang gửi cho AI điều phối: ô tin gốc trang bắt buộc (theo tin hiện tại), độ dài tiêu đề / mô tả, số ảnh. */
export function listingSiteRequirements(draft: ListingDraft, spec: ListingSiteSpec) {
  const fields = activeSiteFields(draft, spec)
  const required = new Set<string>()
  for (const field of fields) if (field.required && field.from) required.add(field.from)
  // Ô chỉ bắt buộc khi ô khác có giá trị nhất định (Nhà Tốt cần số phòng ngủ khi là nhà ở) mà ô kia còn trống: báo trước để AI hỏi luôn ở
  // lượt này (AI có thể đang điền ô kia).
  for (const field of spec.fields) {
    if (!field.required || !field.from || !field.when || required.has(field.from) || listingValue(draft, field.when.field) !== null) continue
    const labels = field.when.in.map(value => formatListingValue(field.when!.field, value)).join(' / ')
    required.add(`${field.from} (khi ${LISTING_FIELDS[field.when.field].label} là ${labels})`)
  }
  for (const rule of spec.requireOneOf || []) {
    if (!whenMatches(draft, rule.when)) continue
    const groups = rule.groups.map(group => group.map(key => spec.fields.find(item => item.key === key)?.from).filter(Boolean).join(' + ')).filter(Boolean)
    required.add(`${rule.label}: một trong (${groups.join(') hoặc (')})`)
  }
  const title = fields.find(field => field.from === 'title')
  const description = fields.find(field => field.from === 'description')
  return {
    site: spec.site,
    required: Array.from(required),
    titleMin: title?.min ?? 0,
    titleMax: title?.max ?? null,
    descriptionMin: description?.min ?? 0,
    descriptionMax: description?.max ?? null,
    photosMin: spec.photos.min
  }
}

/** Tin gốc gửi AI điều phối: giá trị + loại nguồn (không kèm đoạn gốc dài). */
export function listingFieldsForAi(draft: ListingDraft): Record<string, { value: string | number; source: ListingSourceKind }> {
  const out: Record<string, { value: string | number; source: ListingSourceKind }> = {}
  for (const key of LISTING_FIELD_KEYS) {
    const state = draft.fields[key]
    if (state) out[key] = { value: LISTING_FIELDS[key].kind === 'enum' ? formatListingValue(key, state.value) : state.value, source: state.source.kind }
  }
  return out
}

/** Số lần đọc lại tối đa khi AI đọc trả về dở dang (listingReadLooksCut). */
export const LISTING_AI_READ_RETRIES = 2

/**
 * Lượt AI đọc trả về dở dang: đo 08/12/2026 trên mô hình thật, khoảng 1/20 lượt chỉ ra một dữ kiện có quote trống (thường "deal") rồi dừng,
 * kể cả khi tin có hàng chục dữ kiện, và bỏ qua ảnh đính kèm. Service đọc lại (tối đa LISTING_AI_READ_RETRIES lần) khi gặp dấu hiệu này.
 */
export function listingReadLooksCut(raw: ListingReadAiResult, imageCount: number, textChars = 0): boolean {
  if (raw.notListing === true) return false
  const facts = raw.facts || []
  if (imageCount > 0 && (raw.images || []).length < imageCount) return true
  if (facts.length === 1 && !String(facts[0]?.quote || '').trim()) return true
  // Nguồn chữ từ 80 ký tự mà chỉ ra 0–1 dữ kiện (đo 08/12/2026: tệp CSV ra 0 dữ kiện, tin 100 ký tự chỉ ra "Bán"). Tệp nhiều dòng chưa chỉ
  // dòng cũng ra 0 dữ kiện: đọc lại vẫn vậy, tốn thêm một lượt.
  return textChars >= 80 && facts.length <= 1
}

/** Tóm tắt dữ liệu khách gửi lượt này cho AI điều phối (AI đọc ra 0 dữ kiện thì AI điều phối vẫn biết đã nhận tệp / ảnh). */
export function listingReceivedSummary(message: string, sources: ListingAiSource[], imageCount: number) {
  return {
    message: !!message.trim(),
    files: sources.map(source => ({ name: source.name, lines: source.text.split('\n').filter(line => line.trim()).length, preview: source.text.slice(0, 1200) })),
    images: imageCount
  }
}

/** AI điều phối trả về dở dang: mục có câu hỏi trống, hoặc có dữ kiện mới mà không điền / viết gì (đo 08/12/2026, khoảng 1/16 lượt). */
export function listingCoordinatorLooksCut(raw: ListingCoordinatorAiResult, factCount: number): boolean {
  if ((raw.items || []).some(item => !String(item.question || '').trim())) return true
  return factCount >= 3 && !(raw.updates || []).length && !String(raw.title || '').trim() && !String(raw.description || '').trim()
}

/** Kết quả AI đọc → chỉ giữ dữ kiện có ô hợp lệ và ảnh trong phạm vi. */
export function normalizeReadResult(raw: ListingReadAiResult, imageCount: number, indexOffset = 0): ListingReadAiResult {
  const clean = <T extends string>(fact: { field: T; value: string; source: string; quote: string }) => ({
    field: fact.field, value: String(fact.value).slice(0, 300), source: String(fact.source || '').slice(0, 120), quote: String(fact.quote || '').slice(0, 300)
  })
  const raws = (raw.facts || []) as Array<{ field: string; value: string; source: string; quote: string }>
  return {
    facts: raws.filter((fact): fact is ListingReadAiResult['facts'][number] => isListingFieldKey(fact.field) && fact.field !== 'title' && fact.field !== 'description'
      && !!String(fact.value || '').trim()).slice(0, 80).map(clean),
    siteFacts: raws.filter((fact): fact is NonNullable<ListingReadAiResult['siteFacts']>[number] => isListingSiteFactField(fact.field)
      && !!String(fact.value || '').trim()).slice(0, 20).map(clean),
    images: (raw.images || []).filter(image => Number.isInteger(image.index) && image.index >= 1 && image.index <= imageCount
      && (LISTING_IMAGE_KINDS as readonly string[]).includes(image.kind)).map(image => ({ index: image.index + indexOffset, kind: image.kind, note: String(image.note || '').slice(0, 120) })),
    notListing: raw.notListing === true
  }
}

// ---------------------------------------------------------------------------
// Gộp kết quả một lượt AI vào form (thuần logic, dùng ở renderer và bài kiểm)

export interface ListingTurnApplied {
  draft: ListingDraft
  undo: ListingTurnUndo
  /** Ô lượt này đổi (gồm tiêu đề / mô tả). */
  changed: ListingFieldKey[]
  /** Mục cần khách xem sau lượt này (AI điều phối + "Khác với ô bạn nhập"), đã bỏ mục khách đã đóng. */
  items: ListingReviewItem[]
  /** Ảnh của lượt (đánh số từ 1 theo thứ tự gửi) AI xếp là ảnh để đăng. */
  photoIndexes: number[]
  unusableImages: Array<{ index: number; note: string }>
}

const AI_WRITER_REF = 'aka viết'

/** Tiêu đề / mô tả do AI viết: chỉ đặt khi ô trống hoặc đang là bản AI viết (khách sửa tay thì giữ). */
function applyAiText(
  fields: ListingFields, undo: ListingTurnUndo, changed: ListingFieldKey[], key: 'title' | 'description', text: string, turn: number
): void {
  const value = text.trim()
  if (!value) return
  const current = fields[key]
  if (current && current.source.kind !== 'ai') return
  const parsed = parseListingFieldValue(key, value)
  if (!parsed.ok || (current && sameValue(current.value, parsed.value))) return
  if (!Object.prototype.hasOwnProperty.call(undo.before, key)) undo.before[key] = current ?? null
  fields[key] = { value: parsed.value, source: { kind: 'ai', ref: AI_WRITER_REF, turn } }
  changed.push(key)
}

export function applyListingAiTurnResult(draft: ListingDraft, result: ListingAiTurnResult, turn: number, dismissed: readonly string[] = []): ListingTurnApplied {
  const facts = result.read?.facts ?? []
  // Đoạn gốc của dữ kiện đi kèm ô AI điền (để khách đối chiếu khi AI đọc sai).
  const updates: ListingAiUpdate[] = (result.coordinator.updates || []).filter(update => isListingFieldKey(update.field)).map(update => {
    const fact = facts.find(item => item.field === update.field && item.source === update.source) ?? facts.find(item => item.field === update.field)
    return { field: update.field, value: String(update.value ?? ''), source: String(update.source || 'aka'), ...(fact?.quote ? { quote: fact.quote } : {}) }
  })
  const applied = applyListingAiUpdates(draft, updates, turn)
  const fields = { ...applied.draft.fields }
  const changed = [...applied.changed]

  // Dữ kiện mới khác ô khách tự nhập / đã trả lời: AI điều phối không điền ô đó, phần mềm hỏi khách (mục "Khác với ô bạn nhập").
  const conflicts: ListingAiSkipped[] = applied.skipped.filter(entry => entry.reason === 'user_value')
  for (const fact of facts) {
    if (!isListingFieldKey(fact.field)) continue
    const current = draft.fields[fact.field]
    if (!current || current.source.kind === 'ai') continue
    const parsed = parseListingFieldValue(fact.field, fact.value)
    if (!parsed.ok || sameValue(current.value, parsed.value)) continue
    if (conflicts.some(entry => entry.field === fact.field && parseListingFieldValue(fact.field, entry.value).ok
      && sameValue((parseListingFieldValue(fact.field, entry.value) as { value: string | number }).value, parsed.value))) continue
    conflicts.push({ field: fact.field, value: fact.value, reason: 'user_value', current: current.value })
  }
  const skip = new Set(dismissed)
  const conflictItems = conflicts.map(userConflictItem).filter(item => !skip.has(item.id))
  // Còn mục "Khác với ô bạn nhập" thì chưa viết tiêu đề / mô tả lượt này: AI hay đưa giá trị đang chờ chọn vào bài (đo 08/12/2026).
  // Khách chọn xong, lượt kiểm lại sẽ viết.
  if (!conflictItems.length) {
    applyAiText(fields, applied.undo, changed, 'title', String(result.coordinator.title || ''), turn)
    applyAiText(fields, applied.undo, changed, 'description', String(result.coordinator.description || ''), turn)
  }
  const nextDraft: ListingDraft = { ...applied.draft, fields }
  const sizeItem = listingSizeMismatchItem(nextDraft)
  const codeItems = [...conflictItems, ...(sizeItem && !skip.has(sizeItem.id) ? [sizeItem] : [])]
  const items = new Map<string, ListingReviewItem>()
  const conflictFields = new Set(conflictItems.map(item => item.field))
  for (const item of [...codeItems, ...normalizeCoordinatorItems(result.coordinator.items || [])]) {
    if (skip.has(item.id) || items.has(item.id)) continue
    // Ô đã có mục "Khác với ô bạn nhập": bỏ mục AI hỏi cùng ô (AI hay hỏi lại đúng việc đó, khách thấy hai câu hỏi).
    if (item.kind !== 'user_conflict' && item.field && conflictFields.has(item.field)) continue
    // Code đã hỏi diện tích lệch ngang × dài: bỏ mục AI hỏi cùng việc.
    if (sizeItem && item !== sizeItem && item.field && ['area', 'width', 'length'].includes(item.field) && ['suspect', 'conflict'].includes(item.kind)) continue
    // Ô đã có giá trị thì mục "Còn thiếu" của ô đó không còn đúng.
    if (item.kind === 'missing' && item.field && nextDraft.fields[item.field]) continue
    items.set(item.id, item)
  }
  const images = result.read?.images ?? []
  return {
    draft: nextDraft,
    undo: applied.undo,
    changed,
    items: Array.from(items.values()).sort((a, b) => Number(b.blocking) - Number(a.blocking)),
    photoIndexes: images.filter(image => image.kind === 'photo').map(image => image.index),
    unusableImages: images.filter(image => image.kind === 'unusable').map(image => ({ index: image.index, note: image.note }))
  }
}

/** Đổi lựa chọn trả lời nhanh thành giá trị ô (nếu đọc được). */
export function listingAnswerValue(field: ListingFieldKey | null, option: string): ListingParseResult | null {
  if (!field) return null
  const result = parseListingFieldValue(field, option)
  return result.ok ? result : null
}
