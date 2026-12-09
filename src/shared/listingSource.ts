/**
 * Đăng tin BĐS, đợt 4: Copy từ nguồn (docs/BDS_LISTING_POST_DOT4.md). Phần dùng chung (main + giao diện + bài kiểm): nhận link nguồn và link tin
 * của 6 trang, đọc ngày đăng, cài đặt của nguồn, chia tin cho tài khoản, cắt tiêu đề / mô tả cho vừa giới hạn của trang.
 *
 * Anh chốt 09/12/2026: nguồn chỉ là link dán vào (trang cá nhân / trang môi giới / trang danh sách công khai), lấy cả ảnh có dấu / logo của trang
 * nguồn, cho phép trang đích trùng trang nguồn.
 */
import {
  LISTING_SITES, LISTING_SITE_LABELS, isListingSite, listingLinkRefusal, listingLinkSite, resolveListingSiteValues,
  type ListingDraft, type ListingImageKind, type ListingSite, type ListingSiteOverrides, type ListingSiteSettings, type ListingSiteSpec
} from './listingPost'

// ---------------------------------------------------------------------------
// Link tin của từng trang (đọc trang thật 09/12/2026)

/** Đường dẫn một tin: [tên máy, đường dẫn (nhóm 1 = mã tin)]. Chuỗi RegExp để chép sang script trong trang. */
export const LISTING_SOURCE_ITEM_PATTERNS: Readonly<Record<ListingSite, { host: string; path: string }>> = {
  batdongsan: { host: '(^|\\.)batdongsan\\.com\\.vn$', path: '-pr(\\d{5,})/?$' },
  nhatot: { host: '(^|\\.)(nhatot|chotot)\\.com$', path: '(?:^|/)(\\d{6,})\\.htm$' },
  muaban: { host: '(^|\\.)muaban\\.net$', path: '-id(\\d{5,})/?$' },
  // Một tầng đường dẫn: bỏ /tin-tuc-c4/..., /nha-moi-gioi.html.
  alonhadat: { host: '(^|\\.)alonhadat\\.com\\.vn$', path: '^/[^/]+-(\\d{5,})\\.html$' },
  // Một tầng đường dẫn: bỏ /moi-gioi/<tên>-<mã>.html.
  cafeland: { host: '^nhadat\\.cafeland\\.vn$', path: '^/[^/]+-(\\d{5,})\\.html$' },
  guland: { host: '(^|\\.)guland\\.vn$', path: '^/post/[^/]+-(\\d{3,})/?$' }
}

export interface ListingSourceItemRef {
  site: ListingSite
  /** Mã tin của trang. */
  id: string
  /** Khoá trong sổ tin đã lấy: "<trang>:<mã tin>". */
  key: string
  url: string
}

/** Link là một tin của 6 trang (null: không phải). */
export function listingSourceItemOf(url: string): ListingSourceItemRef | null {
  let parsed: URL
  try { parsed = new URL(url) } catch { return null }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  const host = parsed.hostname.toLowerCase()
  for (const site of LISTING_SITES) {
    const pattern = LISTING_SOURCE_ITEM_PATTERNS[site]
    if (!new RegExp(pattern.host).test(host)) continue
    const match = parsed.pathname.match(new RegExp(pattern.path))
    if (!match) return null
    const clean = `${parsed.origin}${parsed.pathname}`
    return { site, id: match[1], key: `${site}:${match[1]}`, url: clean }
  }
  return null
}

/** Trang nguồn thuộc trang nào (null: không phải 6 trang). */
export function listingSourceSiteOf(url: string): ListingSite | null {
  return listingLinkSite(url)
}

/** Lý do không nhận link nguồn (luật biết sẵn, không mở trang). Câu chờ anh duyệt (docs/BDS_LISTING_POST_DOT4.md mục 5). */
export function listingSourceUrlProblem(url: string): string | null {
  const text = String(url || '').trim()
  if (!text) return LISTING_SOURCE_TEXT.urlMissing
  let parsed: URL
  try { parsed = new URL(text) } catch { return LISTING_SOURCE_TEXT.urlInvalid }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return LISTING_SOURCE_TEXT.urlInvalid
  if (listingLinkRefusal(text)) return LISTING_SOURCE_TEXT.urlInvalid
  if (!listingSourceSiteOf(text)) return LISTING_SOURCE_TEXT.urlNotSite
  if (listingSourceItemOf(text)) return LISTING_SOURCE_TEXT.urlIsItem
  return null
}

// ---------------------------------------------------------------------------
// Ngày đăng

const VN_OFFSET_MS = 7 * 3600_000
const DAY_MS = 86_400_000

/** Ngày theo giờ Việt Nam ("2026-12-09"). */
export function listingVnDateKey(ms: number): string {
  return new Date(ms + VN_OFFSET_MS).toISOString().slice(0, 10)
}

export type ListingPostedState = 'today' | 'older' | 'unknown'

function fromDayMonthYear(day: number, month: number, year: number): string | null {
  if (!(year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31)) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * Ngày đăng đọc được ở trang danh sách / trang tin → hôm nay, ngày trước, chưa rõ. Nhận: số mili giây, chuỗi ISO, "Hôm nay", "Đăng hôm nay",
 * "N phút / giờ trước", "hôm qua", "N ngày / tuần / tháng / năm trước", "dd/mm/yyyy", "dd-mm-yyyy".
 */
export function listingPostedState(value: unknown, now: number): ListingPostedState {
  const today = listingVnDateKey(now)
  // Mốc thời gian dạng chuỗi số (mili giây / giây) như dạng số.
  if (typeof value === 'string' && /^\d{9,13}$/.test(value.trim())) value = Number(value.trim())
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const ms = value < 1e11 ? value * 1000 : value
    return listingVnDateKey(ms) === today ? 'today' : ms < now ? 'older' : 'today'
  }
  const text = String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!text) return 'unknown'
  if (/^\d{4}-\d{2}-\d{2}t\d{2}:\d{2}/.test(text)) {
    const ms = Date.parse(text)
    if (Number.isFinite(ms)) return listingVnDateKey(ms) === today ? 'today' : 'older'
  }
  if (/hôm nay|vừa xong|vừa đăng|giây trước/.test(text)) return 'today'
  if (/hôm qua/.test(text)) return 'older'
  const ago = text.match(/(\d+)\s*(phút|giờ|tiếng|ngày|tuần|tháng|năm)\s*trước/)
  if (ago) {
    const n = Number(ago[1])
    const unit = ago[2]
    if (unit === 'phút') return listingVnDateKey(now - n * 60_000) === today ? 'today' : 'older'
    if (unit === 'giờ' || unit === 'tiếng') return listingVnDateKey(now - n * 3600_000) === today ? 'today' : 'older'
    return n === 0 && unit === 'ngày' ? 'today' : 'older'
  }
  const dmy = text.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/)
  if (dmy) {
    const key = fromDayMonthYear(Number(dmy[1]), Number(dmy[2]), Number(dmy[3]))
    if (key) return key === today ? 'today' : key < today ? 'older' : 'today'
  }
  return 'unknown'
}

// ---------------------------------------------------------------------------
// Cài đặt của nguồn

export interface ListingSourceTarget { site: ListingSite; accountId: number }

export type ListingSourceMode = 'review' | 'auto'

export interface ListingSourceSettings {
  url: string
  /** Trang của link nguồn. */
  site: ListingSite
  /** Tài khoản đăng; nhiều tài khoản cùng trang thì mỗi tin giao cho một tài khoản (chia lần lượt). */
  targets: ListingSourceTarget[]
  /** review: tin lấy về chờ khách duyệt; auto: tự đăng không cần duyệt. */
  mode: ListingSourceMode
  /** Số tin lấy tối đa mỗi lượt / mỗi ngày. */
  perRun: number
  perDay: number
  /** Giờ lấy tin mỗi ngày (giờ Việt Nam, "HH:MM"), tăng dần. */
  times: string[]
  /** Cài đặt đăng theo trang đích (gói, số ngày, phí tối đa, Bạn là). */
  siteSettings: Partial<Record<ListingSite, ListingSiteSettings>>
  /** Khách tích "Tôi có quyền đăng các tin từ nguồn này". */
  committed: boolean
}

export const LISTING_SOURCE_LIMITS = { perRunMax: 20, perDayMax: 50, timesMax: 6, targetsMax: 12 } as const
export const LISTING_SOURCE_DEFAULTS = { perRun: 5, perDay: 10, times: ['08:00'] as string[] }

export function normalizeListingSourceTime(value: unknown): string | null {
  const match = String(value ?? '').trim().match(/^(\d{1,2})[:hH](\d{2})?$/)
  if (!match) return null
  const hour = Number(match[1]), minute = Number(match[2] || 0)
  if (hour > 23 || minute > 59) return null
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

/**
 * Kiểm cài đặt trước khi lưu (luật biết sẵn, không mở trang). Trả cài đặt đã chuẩn hoá hoặc danh sách lý do (câu chờ anh duyệt).
 * Cài đặt đăng của từng trang đích được kiểm riêng bằng validateListingForSite (cùng câu với form nhập tay).
 */
export function normalizeListingSourceSettings(input: Partial<ListingSourceSettings> | null | undefined):
  { ok: true; settings: ListingSourceSettings } | { ok: false; reasons: string[] } {
  const reasons: string[] = []
  const url = String(input?.url || '').trim()
  const urlProblem = listingSourceUrlProblem(url)
  if (urlProblem) reasons.push(urlProblem)
  const site = listingSourceSiteOf(url)
  const targets: ListingSourceTarget[] = []
  const seen = new Set<number>()
  for (const target of Array.isArray(input?.targets) ? input!.targets : []) {
    const accountId = Math.floor(Number(target?.accountId))
    if (!isListingSite(target?.site) || !Number.isSafeInteger(accountId) || accountId <= 0 || seen.has(accountId)) continue
    seen.add(accountId)
    targets.push({ site: target.site, accountId })
  }
  if (!targets.length) reasons.push(LISTING_SOURCE_TEXT.noTargets)
  if (targets.length > LISTING_SOURCE_LIMITS.targetsMax) reasons.push(LISTING_SOURCE_TEXT.tooManyTargets(LISTING_SOURCE_LIMITS.targetsMax))
  const perRun = Math.floor(Number(input?.perRun))
  const perDay = Math.floor(Number(input?.perDay))
  if (!(perRun >= 1 && perRun <= LISTING_SOURCE_LIMITS.perRunMax)) reasons.push(LISTING_SOURCE_TEXT.perRunInvalid(LISTING_SOURCE_LIMITS.perRunMax))
  if (!(perDay >= 1 && perDay <= LISTING_SOURCE_LIMITS.perDayMax)) reasons.push(LISTING_SOURCE_TEXT.perDayInvalid(LISTING_SOURCE_LIMITS.perDayMax))
  else if (perRun >= 1 && perRun > perDay) reasons.push(LISTING_SOURCE_TEXT.perRunOverDay)
  const rawTimes = Array.isArray(input?.times) ? input!.times : []
  const parsedTimes = rawTimes.map(normalizeListingSourceTime)
  // Giờ trùng nhau (8h và 08:00) gộp làm một; giờ không đọc được thì báo.
  const times = Array.from(new Set(parsedTimes.filter((t): t is string => t !== null))).sort()
  if (!times.length || parsedTimes.some(t => t === null)) reasons.push(LISTING_SOURCE_TEXT.timesInvalid)
  if (times.length > LISTING_SOURCE_LIMITS.timesMax) reasons.push(LISTING_SOURCE_TEXT.tooManyTimes(LISTING_SOURCE_LIMITS.timesMax))
  if (input?.committed !== true) reasons.push(LISTING_SOURCE_TEXT.notCommitted)
  const mode: ListingSourceMode = input?.mode === 'auto' ? 'auto' : 'review'
  const siteSettings: Partial<Record<ListingSite, ListingSiteSettings>> = {}
  for (const target of targets) {
    const value = input?.siteSettings?.[target.site]
    if (value && typeof value === 'object') siteSettings[target.site] = value
  }
  if (reasons.length || !site) return { ok: false, reasons: Array.from(new Set(reasons)) }
  return { ok: true, settings: { url, site, targets, mode, perRun, perDay, times, siteSettings, committed: true } }
}

/** Các trang đích (không trùng), theo thứ tự tài khoản đã chọn. */
export function listingSourceTargetSites(targets: readonly ListingSourceTarget[]): ListingSite[] {
  return Array.from(new Set(targets.map(target => target.site)))
}

/**
 * Chia tin cho tài khoản: mỗi trang đích một tài khoản, lần lượt theo vòng (rotation[site] = số tin đã giao cho trang đó). Trả tài khoản được giao
 * và vòng mới.
 */
export function pickListingSourceAccounts(targets: readonly ListingSourceTarget[], sites: readonly ListingSite[], rotation: Partial<Record<ListingSite, number>>):
  { picks: ListingSourceTarget[]; rotation: Partial<Record<ListingSite, number>> } {
  const next = { ...rotation }
  const picks: ListingSourceTarget[] = []
  for (const site of sites) {
    const accounts = targets.filter(target => target.site === site)
    if (!accounts.length) continue
    const index = Math.max(0, Math.floor(Number(next[site]) || 0))
    picks.push(accounts[index % accounts.length])
    next[site] = index + 1
  }
  return { picks, rotation: next }
}

// ---------------------------------------------------------------------------
// Tin lấy từ nguồn → tin gốc

/** Ảnh của tin nguồn được đăng: ảnh nhà / đất, cả ảnh có dấu / logo của trang nguồn (anh chốt 09/12/2026); bỏ ảnh giấy tờ, ảnh khác. */
export function listingSourcePhotoKind(kind: ListingImageKind): boolean {
  return kind === 'photo' || kind === 'unusable'
}

/** Cắt chữ cho vừa tối đa ký tự: cắt ở khoảng trắng gần nhất, bỏ dấu câu treo cuối. */
export function fitListingText(text: string, max: number): string {
  const value = String(text || '').trim()
  if (value.length <= max) return value
  const head = value.slice(0, max + 1)
  const cut = head.lastIndexOf(' ')
  const out = (cut >= Math.floor(max * 0.6) ? head.slice(0, cut) : value.slice(0, max)).replace(/[\s,;:.\-–—/(]+$/, '')
  return out.slice(0, max)
}

/**
 * Ô chữ của trang (tiêu đề, mô tả…) dài hơn trang cho: cắt cho vừa (không viết lại, chỉ cắt; anh chốt 06/12 AI chỉ được chỉnh cho vừa giới hạn).
 * Trả giá trị riêng của trang để lưu kèm tin.
 */
export function fitListingTextForSite(draft: ListingDraft, spec: ListingSiteSpec): ListingSiteOverrides {
  const overrides: ListingSiteOverrides = {}
  const fields = new Map(spec.fields.map(field => [field.key, field]))
  for (const item of resolveListingSiteValues(draft, spec)) {
    const field = fields.get(item.key)
    if (!field || (field.type !== 'text' && field.type !== 'longtext') || field.max === undefined || item.value === null) continue
    const value = String(item.value)
    if (value.trim().length > field.max) overrides[field.key] = fitListingText(value, field.max)
  }
  return overrides
}

/** Tin gốc lưu kèm giá trị riêng từng trang (tiêu đề / mô tả đã cắt cho vừa). */
export type ListingSourceDraft = ListingDraft & { siteOverrides?: Partial<Record<ListingSite, ListingSiteOverrides>> }

// ---------------------------------------------------------------------------
// Sổ tin đã lấy, hàng chờ duyệt

export type ListingSourceItemStatus = 'review' | 'queued' | 'approved' | 'rejected' | 'skipped' | 'old'

export interface ListingSourceItemTarget { site: ListingSite; accountId: number; campaignId: number }

export interface ListingSourceItemRow {
  id: number
  sourceId: number
  key: string
  url: string
  status: ListingSourceItemStatus
  reason: string | null
  title: string
  listingPostId: number | null
  targets: ListingSourceItemTarget[]
  /** Lý do từng trang không đăng được (thiếu thông tin theo yêu cầu của trang). */
  siteIssues: Partial<Record<ListingSite, string>>
  createdAt: string
}

export interface ListingSourceRow {
  id: number
  groupId: string
  settings: ListingSourceSettings
  active: boolean
  nextRunAt: string | null
  lastRunAt: string | null
  lastResult: ListingSourceRunResult | null
  /** Tin đã lấy hôm nay (chờ duyệt / đã đưa vào hàng đăng / đã duyệt). */
  todayTaken: number
  rotation: Partial<Record<ListingSite, number>>
  createdAt: string
}

export interface ListingSourceRunResult {
  /** Đọc được trang nguồn không; lỗi thì câu lỗi. */
  error: string | null
  /** Số tin đọc được trên trang nguồn / số tin hôm nay chưa lấy. */
  listed: number
  fresh: number
  taken: number
  review: number
  queued: number
  skipped: number
  at: string
}

/** Kết quả "Kiểm nguồn" trong form. */
export interface ListingSourceCheckResult {
  url: string
  site: ListingSite
  /** Số tin đọc được trên trang, số tin đăng hôm nay, số tin chưa rõ ngày (phải mở tin mới biết). */
  listed: number
  today: number
  unknown: number
  /** Tin mới nhất đọc thử (null: trang không có tin nào). */
  sample: null | {
    url: string
    title: string
    posted: ListingPostedState
    photos: number
    /** Theo từng trang đích: đủ để đăng hay thiếu gì. */
    sites: Array<{ site: ListingSite; ok: boolean; issues: string[] }>
  }
}

export interface ListingSourceSaveRequest {
  requestId: string
  groupId: string
  settings: ListingSourceSettings
}

export interface ListingSourceSaveResult {
  sourceId: number
  groupId: string
  campaigns: Array<{ campaignId: number; accountId: number; site: ListingSite; created: boolean }>
}

export interface ListingSourceView {
  source: ListingSourceRow
  campaigns: Array<{ campaignId: number; accountId: number; site: ListingSite; status: string }>
  review: ListingSourceItemRow[]
  recent: ListingSourceItemRow[]
}

// ---------------------------------------------------------------------------
// Câu cho khách (chờ anh duyệt: docs/BDS_LISTING_POST_DOT4.md mục 5)

export const LISTING_SOURCE_TEXT = {
  urlMissing: 'Dán link trang danh sách tin của bạn.',
  urlInvalid: 'Link không hợp lệ.',
  urlNotSite: `Chỉ nhận link trên ${LISTING_SITES.map(site => LISTING_SITE_LABELS[site]).join(', ')}.`,
  urlIsItem: 'Đây là link một tin. Dán link trang cá nhân hoặc trang danh sách tin.',
  noTargets: 'Chưa chọn tài khoản đăng.',
  tooManyTargets: (max: number) => `Chọn tối đa ${max} tài khoản.`,
  perRunInvalid: (max: number) => `Số tin mỗi lượt từ 1 đến ${max}.`,
  perDayInvalid: (max: number) => `Số tin mỗi ngày từ 1 đến ${max}.`,
  perRunOverDay: 'Số tin mỗi lượt không được lớn hơn số tin mỗi ngày.',
  timesInvalid: 'Giờ lấy tin không hợp lệ.',
  tooManyTimes: (max: number) => `Chọn tối đa ${max} giờ lấy tin mỗi ngày.`,
  notCommitted: 'Tích ô xác nhận bạn có quyền đăng các tin từ nguồn này.',
  listEmpty: 'Không thấy tin nào trên trang này.',
  notToday: 'Không phải tin đăng hôm nay.',
  notListing: 'Trang này không phải một tin bất động sản.',
  noSiteFits: 'Tin thiếu thông tin cho mọi trang đã chọn.'
} as const

export const LISTING_SOURCE_STATUS_LABELS: Readonly<Record<ListingSourceItemStatus, string>> = {
  review: 'Chờ duyệt',
  queued: 'Đã đưa vào hàng đăng',
  approved: 'Đã duyệt',
  rejected: 'Đã bỏ',
  skipped: 'Bỏ qua',
  old: 'Không phải tin hôm nay'
}

/** `extra_settings.listingPost.source` của chiến dịch đăng tin tạo từ nguồn. */
export function isListingSourceCampaignSettings(value: unknown): boolean {
  return !!value && typeof value === 'object' && (value as { source?: unknown }).source === true
}

/** Mã tin gốc từ mã data của chiến dịch ("listing:<mã>"). */
export function listingPostIdFromInputUid(uid: unknown): number | null {
  const match = String(uid ?? '').match(/^listing:(\d+)$/)
  const id = match ? Number(match[1]) : NaN
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export { DAY_MS as LISTING_DAY_MS }
