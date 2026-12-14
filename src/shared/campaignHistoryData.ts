// Canonical in control-api. Keep akaAgent src/shared/campaignHistoryData.ts byte-identical.
// Form "Lấy data từ chiến dịch cũ": hợp đồng giữa form (Desktop, Web), API Web và hàm DB
// public.aka_agent_campaign_history_v1 (V786).

export const CAMPAIGN_HISTORY_MAX_CAMPAIGNS = 200
export const CAMPAIGN_HISTORY_MAX_ROWS = 10_000
export const CAMPAIGN_HISTORY_PAGE_SIZE = 200
export const CAMPAIGN_HISTORY_MAX_DAYS = 120
export const CAMPAIGN_HISTORY_DEFAULT_DAYS = 30
/** Ô "Đã gửi lần cuối cách hôm nay ít nhất N ngày" (xem theo khách). Khác CAMPAIGN_HISTORY_MAX_DAYS (khoảng ngày lọc). */
export const CAMPAIGN_HISTORY_CUSTOMER_MAX_DAYS = 3650
/** Ô "Đã gửi tối đa N lần" (xem theo khách). */
export const CAMPAIGN_HISTORY_CUSTOMER_MAX_SENDS = 10_000
/** Ô tìm kiếm: số ký tự (code point) tối đa được dùng để lọc. */
export const CAMPAIGN_HISTORY_MAX_SEARCH = 100

/**
 * Ô số của form (chỉ chữ số, số nguyên 0..max): bỏ mọi ký tự không phải chữ số ASCII; không còn chữ số = trống (không lọc);
 * lớn hơn max = max. Ô hiện đúng số này và gửi đúng số này.
 */
export function campaignHistoryNumberInput(raw: string, max: number): number | null {
  const digits = String(raw ?? '').replace(/[^0-9]/g, '')
  if (!digits) return null
  if (digits.length > 6) return max
  return Math.min(max, Number(digits))
}

export const CAMPAIGN_HISTORY_KINDS = [
  'zalo_message_phone',
  'zalo_message_friend',
  'zalo_message_group_member',
  'zalo_message_remarketing_customer',
  'zalo_message_friend_recommendation',
  'zalo_message_group_realtime',
] as const
export type CampaignHistoryKind = (typeof CAMPAIGN_HISTORY_KINDS)[number]

export const CAMPAIGN_HISTORY_RESULTS = [
  'pending',
  'held',
  'success',
  'no_zalo',
  'failed',
  'unknown',
  'closed',
] as const
export type CampaignHistoryResult = (typeof CAMPAIGN_HISTORY_RESULTS)[number]

export const CAMPAIGN_HISTORY_ENGAGEMENTS = ['seen', 'replied', 'friend_accepted', 'friend_rejected', 'none'] as const
export type CampaignHistoryEngagement = (typeof CAMPAIGN_HISTORY_ENGAGEMENTS)[number]

/** Chiến dịch đích mở form. */
export type CampaignHistoryTarget = 'zalo_message_phone' | 'zalo_message_friend' | 'zalo_message_remarketing_customer'

export type CampaignHistoryMode = 'catalog' | 'summary' | 'page' | 'ids'

export interface CampaignHistoryQuery {
  accountIds: number[]
  kinds: CampaignHistoryKind[]
  /** yyyy-mm-dd theo giờ Việt Nam, ngày tạo chiến dịch. */
  from: string
  to: string
  campaignIds: number[]
  results: CampaignHistoryResult[]
  codes: string[]
  engagements: CampaignHistoryEngagement[]
  search: string
  requirePhone: boolean
  requireUid: boolean
  groupBy: 'data' | 'customer'
  /** Chỉ khi groupBy = customer. */
  minDaysSinceLast: number | null
  maxSends: number | null
  friend: 'yes' | 'no' | null
}

export interface CampaignHistoryRequest extends CampaignHistoryQuery {
  mode: CampaignHistoryMode
  cursor?: string | null
  limit?: number
  catalogSearch?: string
}

export interface CampaignHistoryAccount {
  id: number
  name: string
  deleted: boolean
}

export interface CampaignHistoryCampaign {
  id: number
  name: string
  accountId: number
  kind: string
  createdAt: string
  size: number
  deleted: boolean
}

export interface CampaignHistoryCatalog {
  accounts: CampaignHistoryAccount[]
  campaigns: CampaignHistoryCampaign[]
  /** Số chiến dịch khớp (có thể nhiều hơn số trả về). */
  campaignTotal: number
}

export interface CampaignHistoryCodeCount {
  code: string
  title: string
  count: number
}

export interface CampaignHistorySummary {
  results: Record<CampaignHistoryResult, number>
  codes: CampaignHistoryCodeCount[]
  total: number
  campaigns: number
}

export interface CampaignHistoryRow {
  /** data id, hoặc UID khi xem theo khách. */
  key: string
  dataId: number | null
  campaignId: number
  campaignName: string
  campaignKind: string
  accountId: number
  name: string
  phone: string
  uid: string
  dataStatus: string
  result: CampaignHistoryResult
  code: string
  codeTitle: string
  lastAt: string | null
  engagement: CampaignHistoryEngagement[]
  /** Chỉ khi xem theo khách. */
  sends?: number
  campaignCount?: number
  isFriend?: boolean | null
  dataIds?: number[]
}

export interface CampaignHistoryPage {
  rows: CampaignHistoryRow[]
  cursor: string | null
  /** Chỉ khi xem theo khách: tổng số khách khớp bộ lọc. */
  total?: number
}

export interface CampaignHistoryIds {
  rows: CampaignHistoryRow[]
  truncated: boolean
  /** Chỉ khi xem theo khách: tổng số khách khớp bộ lọc. */
  total?: number
}

export type CampaignHistoryResponse =
  | ({ mode: 'catalog' } & CampaignHistoryCatalog)
  | ({ mode: 'summary' } & CampaignHistorySummary)
  | ({ mode: 'page' } & CampaignHistoryPage)
  | ({ mode: 'ids' } & CampaignHistoryIds)

const nf = (n: number) => n.toLocaleString('vi-VN')

export const campaignHistoryText = {
  open: 'Từ chiến dịch cũ',
  openWeb: 'Lấy từ chiến dịch cũ',
  remarketingOpen: 'Chọn khách hàng cũ Zalo',
  title: 'Lấy data từ chiến dịch cũ',
  addingTo: (name: string) => `Thêm vào chiến dịch: ${name}`,
  accounts: 'Tài khoản',
  allAccounts: 'Tất cả tài khoản Zalo',
  deletedAccount: '(đã xoá)',
  kinds: 'Loại chiến dịch',
  from: 'Từ ngày',
  to: 'Đến ngày',
  dateHint: 'Theo ngày tạo chiến dịch',
  search: 'Tìm tên, SĐT, UID',
  campaigns: 'Chiến dịch',
  campaignSearch: 'Tìm chiến dịch',
  allCampaigns: (n: number) => `Mọi chiến dịch đang lọc (${nf(n)})`,
  campaignLimit: `Chỉ hiện ${nf(CAMPAIGN_HISTORY_MAX_CAMPAIGNS)} chiến dịch mới nhất. Thu hẹp ngày hoặc tài khoản để xem chiến dịch cũ hơn.`,
  results: 'Kết quả',
  codes: 'Lý do',
  engagements: 'Tương tác',
  engagementGap: 'Lượt gửi trong 06/10–12/11/2026 không có dữ liệu tương tác.',
  hasPhone: 'Có SĐT',
  hasUid: 'Có UID',
  byCustomer: 'Theo khách',
  byData: 'Theo data',
  minDays: 'Gửi lần cuối cách đây ít nhất',
  maxSends: 'Đã gửi tối đa',
  friend: 'Bạn bè',
  friendYes: 'Đang là bạn bè',
  friendNo: 'Chưa là bạn bè',
  friendAny: 'Tất cả',
  days: 'ngày',
  times: 'lần',
  col: {
    name: 'Tên',
    phone: 'SĐT',
    uid: 'UID',
    account: 'Tài khoản',
    campaign: 'Chiến dịch',
    kind: 'Loại',
    status: 'Trạng thái data',
    result: 'Kết quả',
    last: 'Lần chạy cuối',
    engagement: 'Tương tác',
    customer: 'Khách',
    lastSent: 'Gửi lần cuối',
    sends: 'Số lần gửi',
    lastResult: 'Kết quả gần nhất',
    lastCampaign: 'Chiến dịch gần nhất',
  },
  moreCampaigns: (n: number) => `+${nf(n)} chiến dịch khác`,
  daysAgo: (n: number) => (n <= 0 ? 'hôm nay' : `${nf(n)} ngày trước`),
  selected: (n: number) => `Đã chọn ${nf(n)}`,
  selectAll: (n: number) => `Chọn cả ${nf(n)} data theo bộ lọc`,
  selectAllCustomers: (n: number) => `Chọn cả ${nf(n)} khách theo bộ lọc`,
  clear: 'Bỏ chọn',
  loading: 'Đang đọc…',
  loadMore: 'Tải thêm',
  empty: 'Không có data nào khớp bộ lọc.',
  partial: 'Đang đọc số đếm…',
  continue: 'Tiếp tục',
  back: 'Quay lại',
  cancel: 'Đóng',
  add: 'Thêm vào chiến dịch',
  exportExcel: 'Xuất Excel',
  confirmTitle: 'Xác nhận thêm data',
  confirmSelected: (n: number) => `Đã chọn: ${nf(n)}`,
  confirmMissing: (n: number, what: string) => `Bỏ ${nf(n)} dòng vì thiếu ${what}`,
  confirmDuplicate: (n: number) => `Gộp ${nf(n)} dòng trùng`,
  confirmExisting: (n: number) => `Bỏ ${nf(n)} dòng đã có trong chiến dịch`,
  confirmAdd: (n: number) => `Sẽ thêm: ${nf(n)}`,
  confirmWithUid: (n: number) => `${nf(n)} dòng thêm tên + SĐT + UID (cùng tài khoản)`,
  confirmPhoneOnly: (n: number) => `${nf(n)} dòng thêm tên + SĐT (tài khoản khác)`,
  confirmUnknown: (n: number) =>
    `${nf(n)} data "Không rõ kết quả": khách có thể đã nhận tin. Gửi lại có thể bị trùng.`,
  dropUnknown: 'Bỏ các data này',
  confirmLimit: `Mỗi lần thêm tối đa ${nf(CAMPAIGN_HISTORY_MAX_ROWS)} dòng.`,
  truncated: `Chỉ lấy ${nf(CAMPAIGN_HISTORY_MAX_ROWS)} dòng đầu theo bộ lọc.`,
  needAccount: 'Chọn một tài khoản cho chiến dịch trước.',
  error: 'Không đọc được data từ chiến dịch cũ. Vui lòng thử lại.',
  notReady: 'Tính năng đang được cập nhật. Vui lòng thử lại sau.',
  // Bốn câu dưới chờ anh duyệt chữ.
  busy: 'Đang có nhiều lượt đọc cùng lúc. Vui lòng thử lại sau ít giây.',
  timeout: 'Đọc data quá lâu. Hãy chọn khoảng ngày ngắn hơn hoặc ít chiến dịch hơn rồi thử lại.',
  denied: 'Bạn không có quyền đọc data của tài khoản hoặc chiến dịch này.',
  confirmOtherAccount: (n: number) => `Bỏ ${nf(n)} dòng thuộc tài khoản Zalo khác.`,
  // Hai câu dưới chờ anh duyệt chữ.
  retry: 'Thử lại',
  selectAllSkipped: (n: number) => `${nf(n)} dòng không chọn được.`,
  kindLabel: {
    zalo_message_phone: 'Nhắn tin theo SĐT',
    zalo_message_friend: 'Nhắn tin bạn bè',
    zalo_message_group_member: 'Nhắn tin thành viên nhóm',
    zalo_message_remarketing_customer: 'Khách hàng cũ',
    zalo_message_friend_recommendation: 'Đề xuất Zalo',
    zalo_message_group_realtime: 'Group thời gian thực',
  } as Record<CampaignHistoryKind, string>,
  resultLabel: {
    pending: 'Chưa chạy',
    held: 'Đang giữ lại',
    success: 'Thành công',
    no_zalo: 'Không có Zalo',
    failed: 'Thất bại',
    unknown: 'Không rõ kết quả',
    closed: 'Đóng khi chưa chạy',
  } as Record<CampaignHistoryResult, string>,
  engagementLabel: {
    seen: 'Đã xem',
    replied: 'Đã phản hồi',
    friend_accepted: 'Đồng ý kết bạn',
    friend_rejected: 'Từ chối kết bạn',
    none: 'Chưa có',
  } as Record<CampaignHistoryEngagement, string>,
  unknownWarning: 'Khách có thể đã nhận tin',
}

export const campaignHistoryCount = nf

const ymd = (d: Date) => {
  const vn = new Date(d.getTime() + 7 * 3600_000)
  return vn.toISOString().slice(0, 10)
}

export function campaignHistoryToday(now = new Date()): string {
  return ymd(now)
}

export function campaignHistoryDaysAgo(days: number, now = new Date()): string {
  return ymd(new Date(now.getTime() - days * 86_400_000))
}

/** Cấu hình mở form theo chiến dịch đích. */
export interface CampaignHistoryOpenConfig {
  target: CampaignHistoryTarget
  /** Tài khoản bị khoá (bạn bè, khách hàng cũ). null = mọi tài khoản. */
  lockedAccountId: number | null
  lockKinds: boolean
  lockRequirePhone: boolean
  lockRequireUid: boolean
  allowGroupByCustomer: boolean
  /** Ô Kết quả không chọn được. */
  disabledResults: CampaignHistoryResult[]
  dedupeBy: 'phone' | 'uid'
  /** Bạn bè / khách hàng cũ mà chiến dịch chưa có tài khoản hợp lệ: form chỉ báo "Chọn một tài khoản…", không đọc gì. */
  needsAccount: boolean
  initial: CampaignHistoryQuery
}

export function campaignHistoryOpenConfig(
  target: CampaignHistoryTarget,
  accountId: number | null,
  now = new Date(),
): CampaignHistoryOpenConfig {
  const validAccount = typeof accountId === 'number' && Number.isSafeInteger(accountId) && accountId > 0
  const lockedAccountId = validAccount ? (accountId as number) : null
  const base: CampaignHistoryQuery = {
    accountIds: [],
    kinds: [...CAMPAIGN_HISTORY_KINDS],
    from: campaignHistoryDaysAgo(CAMPAIGN_HISTORY_DEFAULT_DAYS - 1, now),
    to: campaignHistoryToday(now),
    campaignIds: [],
    results: CAMPAIGN_HISTORY_RESULTS.filter((r) => r !== 'no_zalo'),
    codes: [],
    engagements: [],
    search: '',
    requirePhone: false,
    requireUid: false,
    groupBy: 'data',
    minDaysSinceLast: null,
    maxSends: null,
    friend: null,
  }
  if (target === 'zalo_message_phone') {
    return {
      target,
      lockedAccountId: null,
      lockKinds: false,
      lockRequirePhone: true,
      lockRequireUid: false,
      allowGroupByCustomer: false,
      disabledResults: [],
      dedupeBy: 'phone',
      needsAccount: false,
      initial: { ...base, requirePhone: true },
    }
  }
  if (target === 'zalo_message_friend') {
    return {
      target,
      lockedAccountId,
      lockKinds: true,
      lockRequirePhone: false,
      lockRequireUid: true,
      allowGroupByCustomer: false,
      disabledResults: ['no_zalo'],
      dedupeBy: 'uid',
      needsAccount: lockedAccountId === null,
      initial: {
        ...base,
        accountIds: lockedAccountId === null ? [] : [lockedAccountId],
        kinds: ['zalo_message_friend'],
        requireUid: true,
      },
    }
  }
  return {
    target,
    lockedAccountId,
    lockKinds: false,
    lockRequirePhone: false,
    lockRequireUid: true,
    allowGroupByCustomer: true,
    disabledResults: ['no_zalo'],
    dedupeBy: 'uid',
    needsAccount: lockedAccountId === null,
    initial: {
      ...base,
      accountIds: lockedAccountId === null ? [] : [lockedAccountId],
      results: ['success', 'failed', 'unknown'],
      requireUid: true,
      groupBy: 'customer',
    },
  }
}

export class CampaignHistoryRequestError extends Error {
  constructor(public code: string) {
    super(code)
  }
}

const requestError = (code: string) => new CampaignHistoryRequestError(code)

/**
 * Danh sách id: thiếu (undefined / null) = rỗng; phần tử phải là số nguyên dương an toàn hoặc chuỗi chữ số không có 0 đầu. Phần tử sai thì
 * báo lỗi chứ không bỏ (bỏ một id tài khoản / chiến dịch là âm thầm đọc rộng ra mọi tài khoản / chiến dịch mới nhất).
 */
const strictIds = (xs: unknown, max: number, overCode?: string): number[] => {
  if (xs === undefined || xs === null) return []
  if (!Array.isArray(xs)) throw requestError('campaign_history_request')
  const out: number[] = []
  for (const x of xs) {
    let n: number
    if (typeof x === 'number') n = x
    else if (typeof x === 'string' && /^[1-9][0-9]{0,15}$/.test(x)) n = Number(x)
    else throw requestError('campaign_history_request')
    if (!Number.isSafeInteger(n) || n <= 0) throw requestError('campaign_history_request')
    if (!out.includes(n)) out.push(n)
  }
  if (out.length > max) {
    if (overCode) throw requestError(overCode)
    return out.slice(0, max)
  }
  return out
}

const pick = <T extends string>(xs: unknown, allowed: readonly T[]): T[] =>
  Array.isArray(xs) ? allowed.filter((a) => xs.includes(a)) : []

/** yyyy-mm-dd là ngày có thật (không nhận 30/02, năm 0000). */
const isDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s) || s.startsWith('0000')) return false
  const t = Date.parse(`${s}T00:00:00Z`)
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s
}

/** Số lọc theo khách: trống = không lọc; số nguyên trong khoảng (số hoặc chuỗi chữ số); còn lại báo lỗi. */
const customerNumber = (v: unknown, max: number): number | null => {
  if (v === null || v === undefined) return null
  if (typeof v === 'string') {
    if (!v.trim()) return null
    if (!/^\d{1,4}$/.test(v)) throw requestError('campaign_history_request')
    const n = Number(v)
    if (n > max) throw requestError('campaign_history_request')
    return n
  }
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max) return v
  throw requestError('campaign_history_request')
}

/**
 * Chữ tìm kiếm: bỏ nửa cặp surrogate lẻ, ký tự điều khiển (kể cả NUL) / ngắt dòng thành dấu cách, tối đa 100 ký tự (theo code point).
 * Không chữ nào sau bước này làm hàm DB lỗi khi đọc jsonb.
 */
const cleanText = (v: unknown): string => {
  if (typeof v !== 'string') return ''
  let out = ''
  for (const ch of v) {
    const cp = ch.codePointAt(0) as number
    if (cp >= 0xd800 && cp <= 0xdfff) continue
    out += cp < 0x20 || cp === 0x7f || cp === 0x85 || cp === 0x2028 || cp === 0x2029 ? ' ' : ch
  }
  return Array.from(out.trim()).slice(0, CAMPAIGN_HISTORY_MAX_SEARCH).join('').trim()
}

const CUSTOMER_CURSOR = /^(0|[1-9][0-9]{0,6})$/
const DATA_CURSOR = /^[1-9][0-9]{0,17}:[1-9][0-9]{0,17}$/

/** Kiểm và chuẩn hoá yêu cầu trước khi gửi DB (API Web, tiến trình chính Desktop). */
export function normalizeCampaignHistoryRequest(raw: unknown): CampaignHistoryRequest {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const mode = r.mode
  if (mode !== 'catalog' && mode !== 'summary' && mode !== 'page' && mode !== 'ids') {
    throw requestError('campaign_history_mode')
  }
  if (!isDate(r.from) || !isDate(r.to)) throw requestError('campaign_history_dates')
  const span = (Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86_400_000
  if (span < 0 || span >= CAMPAIGN_HISTORY_MAX_DAYS) throw requestError('campaign_history_dates')
  const accountIds = strictIds(r.accountIds, 500)
  const campaignIds = strictIds(r.campaignIds, CAMPAIGN_HISTORY_MAX_CAMPAIGNS, 'campaign_history_campaigns')
  const kinds = pick(r.kinds, CAMPAIGN_HISTORY_KINDS)
  const groupBy: 'data' | 'customer' = r.groupBy === 'customer' ? 'customer' : 'data'
  if (groupBy === 'customer' && accountIds.length !== 1) throw requestError('campaign_history_customer_account')
  let limit = CAMPAIGN_HISTORY_PAGE_SIZE
  if (mode === 'ids') limit = CAMPAIGN_HISTORY_MAX_ROWS
  else {
    const n =
      typeof r.limit === 'number' && Number.isSafeInteger(r.limit)
        ? r.limit
        : typeof r.limit === 'string' && /^\d{1,3}$/.test(r.limit)
          ? Number(r.limit)
          : null
    if (n !== null) limit = Math.min(500, Math.max(20, n))
  }
  let cursor: string | null = null
  if (mode === 'page' && r.cursor !== null && r.cursor !== undefined && r.cursor !== '') {
    if (typeof r.cursor !== 'string' || !(groupBy === 'customer' ? CUSTOMER_CURSOR : DATA_CURSOR).test(r.cursor)) {
      throw requestError('campaign_history_cursor')
    }
    cursor = r.cursor
  }
  const codes = Array.isArray(r.codes)
    ? [...new Set(r.codes.filter((c): c is string => typeof c === 'string' && /^[A-Z]{1,5}[0-9]{2,3}$/.test(c)))].slice(0, 100)
    : []
  return {
    mode,
    accountIds,
    kinds: kinds.length ? kinds : [...CAMPAIGN_HISTORY_KINDS],
    from: r.from,
    to: r.to,
    campaignIds,
    results: pick(r.results, CAMPAIGN_HISTORY_RESULTS),
    codes,
    engagements: pick(r.engagements, CAMPAIGN_HISTORY_ENGAGEMENTS),
    search: cleanText(r.search),
    requirePhone: r.requirePhone === true,
    requireUid: r.requireUid === true,
    groupBy,
    minDaysSinceLast: groupBy === 'customer' ? customerNumber(r.minDaysSinceLast, CAMPAIGN_HISTORY_CUSTOMER_MAX_DAYS) : null,
    maxSends: groupBy === 'customer' ? customerNumber(r.maxSends, CAMPAIGN_HISTORY_CUSTOMER_MAX_SENDS) : null,
    friend: groupBy === 'customer' && (r.friend === 'yes' || r.friend === 'no') ? r.friend : null,
    cursor,
    limit,
    catalogSearch: cleanText(r.catalogSearch),
  }
}

/** Tham số gửi cho hàm DB (khoá camelCase giữ nguyên). */
export function campaignHistoryRpcPayload(req: CampaignHistoryRequest): Record<string, unknown> {
  return { ...req }
}

// Chép nguyên văn normalizeVietnamMobilePhone của form (akaAgent src/shared/phone.ts = control-api phoneCheckNormalization.ts) để lọc trùng
// khớp với form; file này không import gì (tên file khác nhau ở hai repo).
const HISTORY_OLD_VN_MOBILE_PREFIX_MAP: Record<string, string> = {
  '0162': '032',
  '0163': '033',
  '0164': '034',
  '0165': '035',
  '0166': '036',
  '0167': '037',
  '0168': '038',
  '0169': '039',
  '0120': '070',
  '0121': '079',
  '0122': '077',
  '0126': '076',
  '0128': '078',
  '0123': '083',
  '0124': '084',
  '0125': '085',
  '0127': '081',
  '0129': '082',
  '0186': '056',
  '0188': '058',
  '0199': '059',
}

function historyPhoneInputText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.trunc(value).toString() : ''
  }
  const text = String(value).trim()
  if (/^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(text)) {
    const parsed = Number(text)
    return Number.isFinite(parsed) ? Math.trunc(parsed).toString() : text
  }
  return text
}

export function normalizeCampaignHistoryPhone(raw: unknown): string {
  let digits = historyPhoneInputText(raw).replace(/\D+/g, '')
  if (!digits) return ''

  if (digits.startsWith('0084') && digits.length >= 13) {
    digits = `0${digits.slice(4)}`
  } else if (digits.startsWith('84') && digits.length >= 11) {
    digits = `0${digits.slice(2)}`
  }
  if (digits.length === 9 && /^[35789]/.test(digits)) {
    digits = `0${digits}`
  }
  if (digits.length === 10) {
    const mappedPrefix = HISTORY_OLD_VN_MOBILE_PREFIX_MAP[`0${digits.slice(0, 3)}`]
    if (mappedPrefix) digits = `${mappedPrefix}${digits.slice(3)}`
  }
  if (digits.length === 11) {
    const mappedPrefix = HISTORY_OLD_VN_MOBILE_PREFIX_MAP[digits.slice(0, 4)]
    if (mappedPrefix) digits = `${mappedPrefix}${digits.slice(4)}`
  }

  return /^0[35789]\d{8}$/.test(digits) ? digits : ''
}

// Khoảng trắng như normalizeGuardUid (campaignUidAccountGuard.ts) cộng các ký tự không độ rộng U+200C, U+200D, U+2060.
const HISTORY_UID_SPACE = new RegExp('[\\s\\u001c-\\u001f\\u0085\\u00a0\\u1680\\u2000-\\u200d\\u2028\\u2029\\u202f\\u205f\\u2060\\u3000\\ufeff]+', 'g')

/** UID Zalo dùng để lọc trùng / thêm vào chiến dịch: bỏ khoảng trắng, một đuôi "_0"; chỉ 5–30 chữ số. Không hợp lệ thì ''. */
export function campaignHistoryUidKey(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const cleaned = String(value).replace(HISTORY_UID_SPACE, '').replace(/_0$/, '')
  return /^[0-9]{5,30}$/.test(cleaned) ? cleaned : ''
}

export interface CampaignHistoryPickRow {
  name: string
  phone: string
  uid: string
  /** Tài khoản đã chạy data đó. */
  accountId: number
  result: CampaignHistoryResult
}

export interface CampaignHistoryPlan {
  rows: { name: string; phone: string; uid: string; sourceAccountId: number }[]
  selected: number
  missing: number
  duplicates: number
  existing: number
  unknown: number
  /** Chiến dịch theo UID: dòng của tài khoản Zalo khác tài khoản của chiến dịch (UID gắn theo tài khoản), bị bỏ. */
  otherAccount: number
  withUid: number
  phoneOnly: number
  overLimit: boolean
}

/**
 * Bước xác nhận: lọc trùng, bỏ dòng thiếu thông tin, bỏ dòng đã có trong chiến dịch.
 * Chiến dịch SĐT: giữ UID chỉ khi tài khoản gốc trùng tài khoản của chiến dịch (một tài khoản).
 * Chiến dịch nhiều tài khoản: giữ sourceAccountId để form quyết định sau khi chia đều (campaignHistoryUidForAccount).
 * Chiến dịch theo UID (bạn bè, khách hàng cũ): chỉ giữ dòng của đúng tài khoản của chiến dịch.
 * existing nhận giá trị thô của form (hàm tự chuẩn hoá SĐT / UID).
 */
export function planCampaignHistoryAdd(
  target: CampaignHistoryTarget,
  picked: CampaignHistoryPickRow[],
  campaignAccountIds: number[],
  existing: { phones: Iterable<string>; uids: Iterable<string> },
  options: { dropUnknown?: boolean } = {},
): CampaignHistoryPlan {
  const byPhone = target === 'zalo_message_phone'
  const havePhones = new Set<string>()
  for (const x of existing.phones) {
    const v = normalizeCampaignHistoryPhone(x)
    if (v) havePhones.add(v)
  }
  const haveUids = new Set<string>()
  for (const x of existing.uids) {
    const v = campaignHistoryUidKey(x)
    if (v) haveUids.add(v)
  }
  const oneAccount = campaignAccountIds.length === 1 ? campaignAccountIds[0] : null
  const seen = new Set<string>()
  const rows: CampaignHistoryPlan['rows'] = []
  let missing = 0
  let duplicates = 0
  let existingCount = 0
  let unknown = 0
  let otherAccount = 0
  for (const p of picked) {
    if (p.result === 'unknown') {
      unknown += 1
      if (options.dropUnknown) continue
    }
    const phone = normalizeCampaignHistoryPhone(p.phone)
    const uid = campaignHistoryUidKey(p.uid)
    if (byPhone ? !phone : !uid) {
      missing += 1
      continue
    }
    if (!byPhone && (oneAccount === null || p.accountId !== oneAccount)) {
      otherAccount += 1
      continue
    }
    const key = byPhone ? phone : uid
    if (seen.has(key)) {
      duplicates += 1
      continue
    }
    seen.add(key)
    if (byPhone ? havePhones.has(phone) : haveUids.has(uid)) {
      existingCount += 1
      continue
    }
    const keptUid = byPhone && oneAccount !== null && p.accountId !== oneAccount ? '' : uid
    rows.push({ name: String(p.name ?? '').trim(), phone, uid: keptUid, sourceAccountId: p.accountId })
  }
  const overLimit = rows.length > CAMPAIGN_HISTORY_MAX_ROWS
  const kept = overLimit ? rows.slice(0, CAMPAIGN_HISTORY_MAX_ROWS) : rows
  let withUid = 0
  let phoneOnly = 0
  if (byPhone && oneAccount !== null) {
    for (const row of kept) {
      if (row.uid) withUid += 1
      else phoneOnly += 1
    }
  }
  return {
    rows: kept,
    selected: picked.length,
    missing,
    duplicates,
    existing: existingCount,
    unknown,
    otherAccount,
    withUid,
    phoneOnly,
    overLimit,
  }
}

/** Chiến dịch SĐT nhiều tài khoản: sau khi chia đều, dòng về đúng tài khoản gốc mới giữ UID. */
export function campaignHistoryUidForAccount(
  row: { uid: string; sourceAccountId?: number | null },
  assignedAccountId: number | null,
): string {
  if (!row.uid || !row.sourceAccountId || !assignedAccountId) return ''
  return row.sourceAccountId === assignedAccountId ? row.uid : ''
}

export function campaignHistoryResultTone(r: CampaignHistoryResult): 'ok' | 'warn' | 'bad' | 'muted' {
  if (r === 'success') return 'ok'
  if (r === 'unknown' || r === 'held') return 'warn'
  if (r === 'failed' || r === 'no_zalo') return 'bad'
  return 'muted'
}

// ---- Lỗi: một bảng mã cho Desktop và API Web ----------------------------------------------------------------------------

/** Lượt đọc bị lượt mới cùng loại thay thế, người dùng đóng form hoặc phiên đăng nhập đổi: giao diện bỏ qua, không báo lỗi. */
export const CAMPAIGN_HISTORY_CANCELLED = 'campaign_history_cancelled'

/** Mã lỗi → HTTP status (API Web). Desktop dùng cùng mã. */
export const CAMPAIGN_HISTORY_STATUS: Readonly<Record<string, number>> = Object.freeze({
  campaign_history_not_ready: 503,
  campaign_history_busy: 503,
  campaign_history_timeout: 504,
  campaign_history_cancelled: 499,
  campaign_history_failed: 502,
  campaign_history_denied: 403,
  campaign_history_scope: 403,
  campaign_history_account: 403,
  campaign_history_campaign: 403,
  campaign_history_mode: 400,
  campaign_history_dates: 400,
  campaign_history_campaigns: 400,
  campaign_history_customer_account: 400,
  campaign_history_cursor: 400,
  campaign_history_request: 400,
})

/** Mã do hàm DB V786 ném (RAISE … USING ERRCODE 22023 / 42501). Chỉ các mã này được lấy từ câu lỗi của DB. */
const CAMPAIGN_HISTORY_DB_CODES: readonly string[] = [
  'campaign_history_scope',
  'campaign_history_account',
  'campaign_history_campaign',
  'campaign_history_mode',
  'campaign_history_dates',
  'campaign_history_campaigns',
  'campaign_history_customer_account',
  'campaign_history_cursor',
  'campaign_history_request',
]

export function campaignHistoryHttpStatus(code: string | null | undefined): number {
  return (code && CAMPAIGN_HISTORY_STATUS[code]) || 502
}

/**
 * Lỗi của hàm DB / PostgREST → mã của form. Chỉ đọc code (SQLSTATE) và đầu câu message, không đọc details / hint; không bao giờ đưa
 * ra một tên ngoài bảng mã (ví dụ "campaign_history_v1 does not exist").
 */
export function campaignHistoryDbFailure(
  error: { code?: unknown; message?: unknown } | null | undefined,
): { code: string; status: number } {
  const sqlState = error && typeof error === 'object' ? error.code : undefined
  const message = error && typeof error === 'object' && typeof error.message === 'string' ? error.message : ''
  const done = (code: string) => ({ code, status: campaignHistoryHttpStatus(code) })
  if (sqlState === 'PGRST202' || sqlState === '42883') return done('campaign_history_not_ready')
  const match = /^(campaign_history_[a-z]+(?:_[a-z]+)*)(?![A-Za-z0-9_])/.exec(message)
  if (match && CAMPAIGN_HISTORY_DB_CODES.includes(match[1])) return done(match[1])
  if (sqlState === '42501') return done('campaign_history_denied')
  if (sqlState === '22023') return done('campaign_history_request')
  if (sqlState === '57014') return done('campaign_history_timeout')
  return done('campaign_history_failed')
}

/** Lượt đọc bị báo bận (hàng đợi đầy): giao diện tự thử lại sau 1,5 giây, tối đa 2 lần. */
export const CAMPAIGN_HISTORY_BUSY_RETRY_MS = 1500
export const CAMPAIGN_HISTORY_BUSY_RETRIES = 2

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Một dòng của page / ids: thiếu khoá, id không phải số, kết quả lạ thì cả câu trả lời bị từ chối (null); trường khác lấy mặc định. */
function cleanRow(v: unknown): CampaignHistoryRow | null {
  if (!isObj(v)) return null
  if (typeof v.key !== 'string' || !v.key) return null
  if (!isNum(v.campaignId) || !isNum(v.accountId)) return null
  if (typeof v.result !== 'string' || !(CAMPAIGN_HISTORY_RESULTS as readonly string[]).includes(v.result)) return null
  const row: CampaignHistoryRow = {
    key: v.key,
    dataId: isNum(v.dataId) ? v.dataId : null,
    campaignId: v.campaignId,
    campaignName: str(v.campaignName),
    campaignKind: str(v.campaignKind),
    accountId: v.accountId,
    name: str(v.name),
    phone: str(v.phone),
    uid: str(v.uid),
    dataStatus: str(v.dataStatus),
    result: v.result as CampaignHistoryResult,
    code: str(v.code),
    codeTitle: str(v.codeTitle),
    lastAt: typeof v.lastAt === 'string' ? v.lastAt : null,
    engagement: Array.isArray(v.engagement)
      ? (v.engagement.filter((e) => typeof e === 'string' && (CAMPAIGN_HISTORY_ENGAGEMENTS as readonly string[]).includes(e)) as CampaignHistoryEngagement[])
      : [],
  }
  if (isNum(v.sends)) row.sends = v.sends
  if (isNum(v.campaignCount)) row.campaignCount = v.campaignCount
  if (typeof v.isFriend === 'boolean' || v.isFriend === null) row.isFriend = v.isFriend
  if (Array.isArray(v.dataIds)) row.dataIds = v.dataIds.filter(isNum)
  return row
}

/** Áp hàm làm sạch cho cả mảng; một phần tử sai thì null. */
function cleanList<T>(v: unknown, clean: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v)) return null
  const out: T[] = []
  for (const x of v) {
    const item = clean(x)
    if (item === null) return null
    out.push(item)
  }
  return out
}

const cleanAccount = (v: unknown): CampaignHistoryAccount | null =>
  isObj(v) && isNum(v.id) && typeof v.name === 'string' ? { id: v.id, name: v.name, deleted: v.deleted === true } : null

const cleanCampaign = (v: unknown): CampaignHistoryCampaign | null =>
  isObj(v) && isNum(v.id) && typeof v.name === 'string'
    ? {
        id: v.id,
        name: v.name,
        accountId: isNum(v.accountId) ? v.accountId : 0,
        kind: str(v.kind),
        createdAt: str(v.createdAt),
        size: isNum(v.size) ? v.size : 0,
        deleted: v.deleted === true,
      }
    : null

const cleanCode = (v: unknown): CampaignHistoryCodeCount | null =>
  isObj(v) && typeof v.code === 'string' && v.code && isNum(v.count) ? { code: v.code, title: str(v.title), count: v.count } : null

/** Kiểm hình dạng câu trả lời của hàm DB theo chế độ; trả bản mới chỉ có các trường đã khai, sai hình dạng thì null. */
export function parseCampaignHistoryResponse(mode: CampaignHistoryMode, data: unknown): CampaignHistoryResponse | null {
  if (!isObj(data)) return null
  if (mode === 'catalog') {
    const accounts = cleanList(data.accounts, cleanAccount)
    const campaigns = cleanList(data.campaigns, cleanCampaign)
    if (!accounts || !campaigns || !isNum(data.campaignTotal)) return null
    return { mode, accounts, campaigns, campaignTotal: data.campaignTotal }
  }
  if (mode === 'summary') {
    if (!isObj(data.results) || !isNum(data.total) || !isNum(data.campaigns)) return null
    const codes = cleanList(data.codes, cleanCode)
    if (!codes) return null
    const results = {} as Record<CampaignHistoryResult, number>
    for (const key of CAMPAIGN_HISTORY_RESULTS) {
      const n = data.results[key]
      if (!isNum(n)) return null
      results[key] = n
    }
    return { mode, results, codes, total: data.total, campaigns: data.campaigns }
  }
  const rows = cleanList(data.rows, cleanRow)
  if (!rows) return null
  if (data.total !== undefined && data.total !== null && !isNum(data.total)) return null
  const total = isNum(data.total) ? { total: data.total } : {}
  if (mode === 'page') {
    const cursor = data.cursor === undefined ? null : data.cursor
    if (cursor !== null && (typeof cursor !== 'string' || cursor.length > 200)) return null
    return { mode, rows, cursor, ...total }
  }
  if (typeof data.truncated !== 'boolean') return null
  return { mode, rows, truncated: data.truncated, ...total }
}

/**
 * Số dòng (theo data) khớp bộ lọc, tính từ số đếm: có lọc Lý do thì cộng số của các lý do đã tick (số lý do đếm trong các Kết quả
 * đang tick); không thì cộng các Kết quả đang tick; không tick gì thì tổng. Chưa có số đếm: null.
 */
export function campaignHistoryFilterCount(
  summary: CampaignHistorySummary | null | undefined,
  query: Pick<CampaignHistoryQuery, 'results' | 'codes'>,
): number | null {
  if (!summary) return null
  if (query.codes.length) {
    return query.codes.reduce((sum, code) => sum + (summary.codes.find((c) => c.code === code)?.count ?? 0), 0)
  }
  if (query.results.length) return query.results.reduce((sum, r) => sum + (summary.results[r] ?? 0), 0)
  return summary.total
}

/** Dòng chọn được: không thuộc Kết quả bị tắt; chiến dịch SĐT cần SĐT di động hợp lệ; chiến dịch UID cần UID hợp lệ của đúng tài khoản. */
export function campaignHistorySelectable(
  config: Pick<CampaignHistoryOpenConfig, 'disabledResults' | 'dedupeBy' | 'lockedAccountId'>,
  row: Pick<CampaignHistoryRow, 'result' | 'phone' | 'uid' | 'accountId'>,
): boolean {
  if (config.disabledResults.includes(row.result)) return false
  if (config.dedupeBy === 'phone') return !!normalizeCampaignHistoryPhone(row.phone)
  return !!campaignHistoryUidKey(row.uid) && (config.lockedAccountId == null || row.accountId === config.lockedAccountId)
}

export function campaignHistoryErrorMessage(code: string | null | undefined): string {
  if (code === 'campaign_history_not_ready') return campaignHistoryText.notReady
  if (code === 'campaign_history_busy') return campaignHistoryText.busy
  if (code === 'campaign_history_timeout') return campaignHistoryText.timeout
  if (
    code === 'campaign_history_denied' ||
    code === 'campaign_history_scope' ||
    code === 'campaign_history_account' ||
    code === 'campaign_history_campaign'
  ) {
    return campaignHistoryText.denied
  }
  return campaignHistoryText.error
}
