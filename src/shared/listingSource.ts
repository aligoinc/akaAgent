/**
 * Đăng tin BĐS, đợt 4: Copy từ nguồn (docs/BDS_LISTING_POST_DOT4.md). Phần dùng chung (main + giao diện + bài kiểm): nhận link nguồn và link tin
 * của 6 trang, đọc ngày đăng, cài đặt của nguồn, chia tin cho tài khoản, cắt tiêu đề / mô tả cho vừa giới hạn của trang.
 *
 * Anh chốt 09/12/2026: nguồn chỉ là link dán vào (trang cá nhân / trang môi giới / trang danh sách công khai), lấy cả ảnh có dấu / logo của trang
 * nguồn, cho phép trang đích trùng trang nguồn.
 */
import {
  LISTING_SITES, LISTING_SITE_LABELS, activeSiteFields, isListingSite, listingLinkRefusal, listingLinkSite, listingSiteNumber, resolveListingSiteValues,
  type ListingDraft, type ListingImageKind, type ListingReadAiResult, type ListingSite, type ListingSiteFactField, type ListingSiteOverrides,
  type ListingSiteSettings, type ListingSiteSpec
} from './listingPost'

// ---------------------------------------------------------------------------
// Link tin của từng trang (đọc trang thật 09/12/2026)

/** Đường dẫn một tin: [tên máy, đường dẫn (nhóm 1 = mã tin)]. Chuỗi RegExp để chép sang script trong trang. */
export const LISTING_SOURCE_ITEM_PATTERNS: Readonly<Record<ListingSite, { host: string; path: string }>> = {
  batdongsan: { host: '(^|\\.)batdongsan\\.com\\.vn$', path: '-pr(\\d{5,})/?$' },
  nhatot: { host: '(^|\\.)(nhatot|chotot)\\.com$', path: '(?:^|/)(\\d{6,})\\.htm$' },
  // Chỉ chuyên mục Bất động sản (trang cá nhân có cả tin việc làm, xe...).
  muaban: { host: '(^|\\.)muaban\\.net$', path: '^/bat-dong-san/.+-id(\\d{5,})/?$' },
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

function fromDayMonthYear(day: number, month: number, year: number): number | null {
  if (!(year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31)) return null
  // Giữa trưa giờ Việt Nam của ngày đó.
  return Date.UTC(year, month - 1, day, 12) - VN_OFFSET_MS
}

const AGO_MS: Readonly<Record<string, number>> = { phút: 60_000, giờ: 3600_000, tiếng: 3600_000, ngày: DAY_MS, tuần: 7 * DAY_MS, tháng: 30 * DAY_MS, năm: 365 * DAY_MS }

/**
 * Lúc đăng (gần đúng, mili giây) đọc được ở trang danh sách: số mili giây / giây, chuỗi ISO, "Hôm nay", "Đăng hôm nay", "N phút / giờ / ngày /
 * tuần / tháng / năm trước", "hôm qua", "dd/mm/yyyy", "dd-mm-yyyy". Không đọc được thì null. Chỉ dùng để xếp tin mới nhất trước.
 */
export function listingPostedMs(value: unknown, now: number): number | null {
  if (typeof value === 'string' && /^\d{9,13}$/.test(value.trim())) value = Number(value.trim())
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value < 1e11 ? value * 1000 : value
  const text = String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!text) return null
  if (/^\d{4}-\d{2}-\d{2}t\d{2}:\d{2}/.test(text)) {
    const ms = Date.parse(text)
    if (Number.isFinite(ms)) return ms
  }
  if (/vừa xong|vừa đăng|giây trước/.test(text)) return now
  const ago = text.match(/(\d+)\s*(phút|giờ|tiếng|ngày|tuần|tháng|năm)\s*trước/)
  if (ago) return now - Number(ago[1]) * AGO_MS[ago[2]]
  if (/hôm nay/.test(text)) return now
  if (/hôm qua/.test(text)) return now - DAY_MS
  const dmy = text.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/)
  return dmy ? fromDayMonthYear(Number(dmy[1]), Number(dmy[2]), Number(dmy[3])) : null
}

/**
 * Thứ tự lấy tin: mới nhất trước. Trang ghi lúc đăng cho mọi tin thì xếp theo lúc đăng (trang môi giới hay đẩy tin VIP lên đầu); thiếu ở tin nào
 * thì giữ thứ tự của trang (trang danh sách tin của người đăng xếp tin mới trước).
 */
export function orderListingSourceEntries<T extends { posted: unknown }>(entries: readonly T[], now: number): T[] {
  const ms = entries.map(entry => listingPostedMs(entry.posted, now))
  if (!entries.length || ms.some(value => value === null)) return [...entries]
  return entries.map((entry, index) => ({ entry, index, at: ms[index]! }))
    .sort((x, y) => y.at - x.at || x.index - y.index).map(item => item.entry)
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
  const mode: ListingSourceMode = input?.mode === 'auto' ? 'auto' : 'review'
  const siteSettings: Partial<Record<ListingSite, ListingSiteSettings>> = {}
  for (const target of targets) {
    const value = input?.siteSettings?.[target.site]
    if (value && typeof value === 'object') siteSettings[target.site] = value
  }
  if (reasons.length || !site) return { ok: false, reasons: Array.from(new Set(reasons)) }
  return { ok: true, settings: { url, site, targets, mode, perRun, perDay, times, siteSettings } }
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
 * Số điện thoại Việt Nam trong chữ: 0 / 84 / +84, rồi 9–10 chữ số (có thể cách bằng khoảng trắng, chấm, gạch, ngoặc). Không nhận số nằm trong
 * số dài hơn ("10.000.000.000" là giá, không phải SĐT): trước số không được là chữ số / dấu chấm / dấu phẩy.
 */
const LISTING_PHONE_SPAN = /(?<![\d.,])\(?(?:\+84|84|0)[\s.\-()]{0,2}[1-9](?:[\s.\-()]{0,2}\d){7,9}(?!\d)/g

/**
 * Bỏ số điện thoại khỏi chữ (anh chốt 09/12/2026: tin nguồn đăng lên trang cấm SĐT thì xoá số, phần chữ khác giữ nguyên; liên hệ lấy từ tài
 * khoản đăng). Chỉ bỏ số đúng dạng SĐT; chữ vẫn bị trang coi là SĐT (số viết lẫn chữ, giá dài) thì để nguyên, bộ kiểm báo như form nhập tay.
 */
export function stripListingPhones(text: string): string {
  const value = String(text || '')
  const marked = value.replace(LISTING_PHONE_SPAN, PHONE_MARK)
  if (marked === value) return value
  const lines: string[] = []
  for (const raw of marked.replace(PHONE_RUN, PHONE_MARK).split('\n')) {
    if (!raw.includes(PHONE_MARK)) { lines.push(raw); continue }
    // Số đứng cuối dòng (sau "LH:", "Liên hệ :", "Tel."…): bỏ cả nhãn liên hệ và dấu treo, không để trơ "LH: -" / "Liên hệ :".
    const line = raw.replace(PHONE_AT_END, '').replace(/[ \t]*[:\-–—,;/|]+[ \t]*$/, '').replace(new RegExp(PHONE_MARK, 'g'), '')
      .replace(/\(\s*\)/g, '').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([.,;:!?])/g, '$1').replace(/[ \t]+$/, '')
    if (line.trim() && !CONTACT_LABEL_ONLY.test(line)) lines.push(line)
  }
  return lines.join('\n').trim()
}

const PHONE_MARK = '\u0001'
/** Nhiều số liền nhau ("0909… - 0378…", "0909… hoặc 0912…"): gộp thành một chỗ. */
const PHONE_RUN = new RegExp('\\u0001(?:[ \\t]*(?:[-–—/,;|&+]|hoặc|và)[ \\t]*\\u0001)+', 'giu')
const CONTACT_LABEL = '(?:liên hệ|lh|sđt|sdt|đt|điện thoại|hotline|zalo|tel|phone|mobile|di động|gọi|call)'
const PHONE_AT_END = new RegExp(`[ \\t]*(?:(?<![\\p{L}\\p{N}])${CONTACT_LABEL}\\.?[ \\t]*[:.\\-]?[ \\t]*)?\\u0001[\\s.,;:!\\-–—]*$`, 'iu')
/** Dòng chỉ còn nhãn liên hệ ("Zalo", "LH:"): bỏ cả dòng. */
const CONTACT_LABEL_ONLY = new RegExp(`^[\\s\\p{Extended_Pictographic}\\-–—•*]*${CONTACT_LABEL}[\\s.:\\-–—/]*$`, 'iu')

/**
 * Ô chữ của trang (tiêu đề, mô tả…) cho tin lấy từ nguồn: trang cấm SĐT ở ô đó thì bỏ số điện thoại; dài hơn trang cho thì cắt cho vừa (không viết
 * lại, chỉ cắt; anh chốt 06/12 AI chỉ được chỉnh cho vừa giới hạn). Trả giá trị riêng của trang để lưu kèm tin.
 */
/**
 * Ô chữ trang không ghi cấm SĐT trong bộ trường nhưng thực tế chặn số lạ: Batdongsan chỉ cho số đã xác thực của tài khoản trong nội dung, số khác thì
 * hiện hộp "SĐT chưa xác thực" và không cho sang bước 2 (chạy thật 09/12/2026). Số trong tin nguồn là của người đăng gốc nên bỏ khi đăng.
 */
const SOURCE_STRIP_PHONE_FIELDS: Partial<Record<string, readonly string[]>> = { batdongsan: ['description'] }

export function fitListingTextForSite(draft: ListingDraft, spec: ListingSiteSpec): ListingSiteOverrides {
  const overrides: ListingSiteOverrides = {}
  const fields = new Map(spec.fields.map(field => [field.key, field]))
  for (const item of resolveListingSiteValues(draft, spec)) {
    const field = fields.get(item.key)
    if (!field || (field.type !== 'text' && field.type !== 'longtext') || item.value === null) continue
    const original = String(item.value)
    let value = field.noPhone || SOURCE_STRIP_PHONE_FIELDS[spec.site]?.includes(field.key) ? stripListingPhones(original) : original
    if (field.max !== undefined && value.trim().length > field.max) value = fitListingText(value, field.max)
    if (value !== original) overrides[field.key] = value
  }
  return overrides
}

/**
 * Ô riêng của trang (tin gốc không có) điền từ dữ kiện AI đọc của tin nguồn: [trang] → ô của trang → dữ kiện. Guland "Thời gian đã xây" lấy số
 * năm đã xây, không có thì tính từ năm xây.
 */
export const LISTING_SITE_FACT_TARGETS: Readonly<Partial<Record<ListingSite, Readonly<Record<string, ListingSiteFactField>>>>> = {
  muaban: { landArea: 'landArea' },
  guland: { builtYears: 'builtYears' },
  cafeland: { minLeaseTerm: 'minLeaseTerm', maxOccupants: 'maxOccupants' }
}

const factText = (text: string) => String(text || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * Điền ô riêng của trang cho tin lấy từ nguồn (anh chốt 09/12/2026: AI lấy khi nguồn ghi rõ, không có thì không đăng lên trang đó). Chỉ nhận dữ kiện
 * có đoạn trích nằm nguyên văn trong tin nguồn; hai dữ kiện khác giá trị cho cùng ô thì bỏ (không chọn hộ). Chỉ điền ô đang dùng theo loại tin.
 */
export function listingSourceSiteFactOverrides(draft: ListingDraft, spec: ListingSiteSpec, facts: ListingReadAiResult['siteFacts'], sourceText: string,
  year: number): ListingSiteOverrides {
  const targets = LISTING_SITE_FACT_TARGETS[spec.site]
  if (!targets || !facts?.length) return {}
  const source = factText(sourceText)
  const quoted = facts.filter(fact => { const quote = factText(fact.quote); return quote.length >= 3 && source.includes(quote) })
  const numbers = (field: ListingSiteFactField, read: (value: string) => number | null) => {
    const values = Array.from(new Set(quoted.filter(fact => fact.field === field).map(fact => read(fact.value)).filter((n): n is number => n !== null)))
    return values.length === 1 ? values[0] : null
  }
  const overrides: ListingSiteOverrides = {}
  for (const field of activeSiteFields(draft, spec)) {
    const fact = field.from === null ? targets[field.key] : undefined
    if (!fact) continue
    const plain = (value: string) => listingSiteNumber(field, value)
    let value = numbers(fact, plain)
    if (value === null && fact === 'builtYears') {
      const built = numbers('builtYear', raw => { const y = Number(String(raw).trim()); return Number.isInteger(y) && y >= 1900 && y <= year ? y : null })
      // Xây trong năm nay: trang chỉ nhận từ 1 năm.
      if (built !== null) value = Math.max(1, year - built)
    }
    if (value !== null) overrides[field.key] = value
  }
  return overrides
}

/** Lý do không đăng của tin lấy từ nguồn: bỏ đuôi chỉ chỗ nhập của form nhập tay ("Nhập ở phần Guland."), khách không nhập được cho tin nguồn. */
export function listingSourceIssueText(message: string): string {
  return String(message || '').replace(/\s*(?:Nhập|Chọn) ở phần [^.]+\.\s*$/, '')
}

/** Tin gốc lưu kèm giá trị riêng từng trang (tiêu đề / mô tả đã cắt cho vừa). */
export type ListingSourceDraft = ListingDraft & { siteOverrides?: Partial<Record<ListingSite, ListingSiteOverrides>> }

// ---------------------------------------------------------------------------
// Sổ tin đã lấy, hàng chờ duyệt

export type ListingSourceItemStatus = 'review' | 'queued' | 'approved' | 'rejected' | 'skipped'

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
  /** Số tin đọc được trên trang nguồn / số tin chưa lấy. */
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
  /** Số tin đọc được trên trang. */
  listed: number
  /** Tin mới nhất đọc thử (null: trang không có tin nào). */
  sample: null | {
    url: string
    title: string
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
  listEmpty: 'Không thấy tin nào trên trang này.',
  notListing: 'Trang này không phải một tin bất động sản.',
  noSiteFits: 'Tin thiếu thông tin cho mọi trang đã chọn.'
} as const

export const LISTING_SOURCE_STATUS_LABELS: Readonly<Record<ListingSourceItemStatus, string>> = {
  review: 'Chờ duyệt',
  queued: 'Đã đưa vào hàng đăng',
  approved: 'Đã duyệt',
  rejected: 'Đã bỏ',
  skipped: 'Bỏ qua'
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
