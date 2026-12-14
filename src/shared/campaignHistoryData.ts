// Canonical in control-api. Keep akaAgent src/shared/campaignHistoryData.ts byte-identical.
// Form "Lấy data từ chiến dịch cũ": hợp đồng giữa form (Desktop, Web), API Web và hàm DB
// public.aka_agent_campaign_history_v1 (V786).

export const CAMPAIGN_HISTORY_MAX_CAMPAIGNS = 200
export const CAMPAIGN_HISTORY_MAX_ROWS = 10_000
export const CAMPAIGN_HISTORY_PAGE_SIZE = 200
export const CAMPAIGN_HISTORY_MAX_DAYS = 120
export const CAMPAIGN_HISTORY_DEFAULT_DAYS = 30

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
  initial: CampaignHistoryQuery
}

export function campaignHistoryOpenConfig(
  target: CampaignHistoryTarget,
  accountId: number | null,
  now = new Date(),
): CampaignHistoryOpenConfig {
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
      initial: { ...base, requirePhone: true },
    }
  }
  if (target === 'zalo_message_friend') {
    return {
      target,
      lockedAccountId: accountId,
      lockKinds: true,
      lockRequirePhone: false,
      lockRequireUid: true,
      allowGroupByCustomer: false,
      disabledResults: ['no_zalo'],
      dedupeBy: 'uid',
      initial: {
        ...base,
        accountIds: accountId ? [accountId] : [],
        kinds: ['zalo_message_friend'],
        requireUid: true,
      },
    }
  }
  return {
    target,
    lockedAccountId: accountId,
    lockKinds: false,
    lockRequirePhone: false,
    lockRequireUid: true,
    allowGroupByCustomer: true,
    disabledResults: ['no_zalo'],
    dedupeBy: 'uid',
    initial: {
      ...base,
      accountIds: accountId ? [accountId] : [],
      results: ['success', 'failed', 'unknown'],
      requireUid: true,
      groupBy: 'customer',
    },
  }
}

const uniqNums = (xs: unknown, max: number) => {
  const out: number[] = []
  if (!Array.isArray(xs)) return out
  for (const x of xs) {
    const n = Number(x)
    if (Number.isSafeInteger(n) && n > 0 && !out.includes(n)) out.push(n)
    if (out.length > max) break
  }
  return out
}

const pick = <T extends string>(xs: unknown, allowed: readonly T[]): T[] =>
  Array.isArray(xs) ? allowed.filter((a) => xs.includes(a)) : []

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))

export class CampaignHistoryRequestError extends Error {
  constructor(public code: string) {
    super(code)
  }
}

/** Kiểm và chuẩn hoá yêu cầu trước khi gửi DB (API Web, tiến trình chính Desktop). */
export function normalizeCampaignHistoryRequest(raw: unknown): CampaignHistoryRequest {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const mode = r.mode
  if (mode !== 'catalog' && mode !== 'summary' && mode !== 'page' && mode !== 'ids') {
    throw new CampaignHistoryRequestError('campaign_history_mode')
  }
  if (!isDate(r.from) || !isDate(r.to)) throw new CampaignHistoryRequestError('campaign_history_dates')
  const span = (Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86_400_000
  if (span < 0 || span >= CAMPAIGN_HISTORY_MAX_DAYS) throw new CampaignHistoryRequestError('campaign_history_dates')
  const accountIds = uniqNums(r.accountIds, 500)
  const campaignIds = uniqNums(r.campaignIds, CAMPAIGN_HISTORY_MAX_CAMPAIGNS)
  if (campaignIds.length > CAMPAIGN_HISTORY_MAX_CAMPAIGNS) throw new CampaignHistoryRequestError('campaign_history_campaigns')
  const kinds = pick(r.kinds, CAMPAIGN_HISTORY_KINDS)
  const groupBy = r.groupBy === 'customer' ? 'customer' : 'data'
  if (groupBy === 'customer' && accountIds.length !== 1) throw new CampaignHistoryRequestError('campaign_history_customer_account')
  const num = (v: unknown, max: number) => {
    if (v === null || v === undefined || v === '') return null
    const n = Number(v)
    return Number.isInteger(n) && n >= 0 && n <= max ? n : null
  }
  const limitRaw = Number(r.limit)
  const limit =
    mode === 'ids'
      ? CAMPAIGN_HISTORY_MAX_ROWS
      : Number.isInteger(limitRaw) && limitRaw >= 20 && limitRaw <= 500
        ? limitRaw
        : CAMPAIGN_HISTORY_PAGE_SIZE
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
    search: typeof r.search === 'string' ? r.search.trim().slice(0, 100) : '',
    requirePhone: r.requirePhone === true,
    requireUid: r.requireUid === true,
    groupBy,
    minDaysSinceLast: groupBy === 'customer' ? num(r.minDaysSinceLast, 3650) : null,
    maxSends: groupBy === 'customer' ? num(r.maxSends, 10_000) : null,
    friend: groupBy === 'customer' && (r.friend === 'yes' || r.friend === 'no') ? r.friend : null,
    cursor: typeof r.cursor === 'string' && r.cursor.length <= 200 ? r.cursor : null,
    limit,
    catalogSearch: typeof r.catalogSearch === 'string' ? r.catalogSearch.trim().slice(0, 100) : '',
  }
}

/** Tham số gửi cho hàm DB (khoá camelCase giữ nguyên). */
export function campaignHistoryRpcPayload(req: CampaignHistoryRequest): Record<string, unknown> {
  return { ...req }
}

const PHONE_RE = /^0[35789][0-9]{8}$/

export function normalizeCampaignHistoryPhone(raw: string | null | undefined): string {
  let s = String(raw ?? '').replace(/[^0-9+]/g, '')
  if (s.startsWith('+84')) s = `0${s.slice(3)}`
  else if (s.startsWith('84') && s.length === 11) s = `0${s.slice(2)}`
  return PHONE_RE.test(s) ? s : ''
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
  withUid: number
  phoneOnly: number
  overLimit: boolean
}

/**
 * Bước xác nhận: lọc trùng, bỏ dòng thiếu thông tin, bỏ dòng đã có trong chiến dịch.
 * Chiến dịch SĐT: giữ UID chỉ khi tài khoản gốc trùng tài khoản của chiến dịch (một tài khoản).
 * Chiến dịch nhiều tài khoản: giữ sourceAccountId để form quyết định sau khi chia đều (campaignHistoryUidForAccount).
 */
export function planCampaignHistoryAdd(
  target: CampaignHistoryTarget,
  picked: CampaignHistoryPickRow[],
  campaignAccountIds: number[],
  existing: { phones: Iterable<string>; uids: Iterable<string> },
  options: { dropUnknown?: boolean } = {},
): CampaignHistoryPlan {
  const byPhone = target === 'zalo_message_phone'
  const havePhones = new Set(existing.phones)
  const haveUids = new Set(existing.uids)
  const seen = new Set<string>()
  const rows: CampaignHistoryPlan['rows'] = []
  let missing = 0
  let duplicates = 0
  let existingCount = 0
  let unknown = 0
  let withUid = 0
  let phoneOnly = 0
  for (const p of picked) {
    if (p.result === 'unknown') {
      unknown += 1
      if (options.dropUnknown) continue
    }
    const phone = normalizeCampaignHistoryPhone(p.phone)
    const uid = String(p.uid ?? '').trim()
    if (byPhone ? !phone : !uid) {
      missing += 1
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
    let keptUid = uid
    if (byPhone) {
      const same = campaignAccountIds.length === 1 && campaignAccountIds[0] === p.accountId
      if (campaignAccountIds.length === 1 && !same) keptUid = ''
      if (campaignAccountIds.length === 1) {
        if (keptUid) withUid += 1
        else phoneOnly += 1
      }
    }
    rows.push({ name: String(p.name ?? '').trim(), phone, uid: keptUid, sourceAccountId: p.accountId })
  }
  const overLimit = rows.length > CAMPAIGN_HISTORY_MAX_ROWS
  return {
    rows: overLimit ? rows.slice(0, CAMPAIGN_HISTORY_MAX_ROWS) : rows,
    selected: picked.length,
    missing,
    duplicates,
    existing: existingCount,
    unknown,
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

export function campaignHistoryErrorMessage(code: string | null | undefined): string {
  if (code === 'campaign_history_not_ready') return campaignHistoryText.notReady
  return campaignHistoryText.error
}
