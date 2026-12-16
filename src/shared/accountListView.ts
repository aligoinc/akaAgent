// Lọc và sắp xếp cột tài khoản của trang Chiến dịch (Desktop).
// Luật ở docs/ACCOUNT_CAMPAIGN_LIST_SORT_PLAN.md mục 2. Hàm thuần: không đọc DB, không đụng React / Electron.
import { LISTING_SITES_READY, isListingSite, type ListingSite } from './listingPost'

export interface AccountListItem {
  id: number
  name: string
  flatformType: string
  webSite?: ListingSite | null
  isZaloShowWeb?: boolean | null
  isZaloServer?: boolean | null
  loginStatus: string
  status: string
  isActive: boolean
  mobileDeviceId?: string | null
  hasDisabledActions?: boolean | null
  accountGroupId?: number | null
  createdAt?: string | null
  zaloDisplayName?: string | null
  zaloPhone?: string | null
}

export type AccountPlatformFilter = 'all' | 'zalo' | 'facebook' | 'sms' | 'email' | 'bds' | 'web' | 'tiktok'
export type AccountLoginFilter = 'all' | 'logged' | 'not_logged' | 'checkpoint'
export type AccountRunFilter = 'all' | 'running' | 'pending' | 'paused' | 'disabled' | 'restricted'
export type AccountSortKey = 'activity_desc' | 'activity_asc' | 'created_desc' | 'created_asc' | 'name'

export interface AccountListFilters {
  platform: AccountPlatformFilter
  login: AccountLoginFilter
  run: AccountRunFilter
  /** Mã nhóm tài khoản, hoặc 'all'. */
  group: 'all' | number
}

export interface AccountListView {
  filters: AccountListFilters
  sort: AccountSortKey
}

export const ACCOUNT_LIST_PLATFORMS: readonly Exclude<AccountPlatformFilter, 'all'>[] = ['zalo', 'facebook', 'sms', 'email', 'bds', 'web', 'tiktok']
export const ACCOUNT_LIST_LOGIN_FILTERS: readonly AccountLoginFilter[] = ['all', 'logged', 'not_logged', 'checkpoint']
export const ACCOUNT_LIST_RUN_FILTERS: readonly AccountRunFilter[] = ['all', 'running', 'pending', 'paused', 'disabled', 'restricted']
export const ACCOUNT_LIST_SORTS: readonly AccountSortKey[] = ['activity_desc', 'activity_asc', 'created_desc', 'created_asc', 'name']
export const ACCOUNT_LIST_ACTIVITY_SORTS: readonly AccountSortKey[] = ['activity_desc', 'activity_asc']

export const DEFAULT_ACCOUNT_LIST_FILTERS: AccountListFilters = { platform: 'all', login: 'all', run: 'all', group: 'all' }
export const DEFAULT_ACCOUNT_LIST_VIEW: AccountListView = { filters: DEFAULT_ACCOUNT_LIST_FILTERS, sort: 'activity_desc' }

/** Chữ cho khách (mục 6 của phương án và bản thiết kế; anh chưa duyệt, đổi ở đây). */
export const ACCOUNT_LIST_TEXT = {
  search: 'Tìm tài khoản',
  filter: 'Lọc',
  filterWithCount: (count: number) => `Lọc (${count})`,
  filterTitle: 'Lọc tài khoản',
  clear: 'Bỏ lọc',
  done: 'Xong',
  sort: 'Sắp xếp',
  all: 'Tất cả',
  platform: 'Nền tảng',
  login: 'Đăng nhập',
  run: 'Trạng thái chạy',
  group: 'Nhóm tài khoản',
  filtering: (shown: number, total: number) => `Đang lọc · ${shown}/${total} tài khoản`,
  empty: 'Không có tài khoản phù hợp bộ lọc',
  platforms: { zalo: 'Zalo', facebook: 'Facebook', sms: 'SMS', email: 'Email', bds: 'BĐS', web: 'Web', tiktok: 'TikTok' },
  logins: { logged: 'Đã đăng nhập', not_logged: 'Chưa đăng nhập', checkpoint: 'Checkpoint' },
  runs: { running: 'Đang chạy', pending: 'Chờ chạy', paused: 'Tạm dừng', disabled: 'Vô hiệu hóa', restricted: 'Bị hạn chế hành động' },
  sorts: {
    activity_desc: 'Hoạt động gần nhất',
    activity_asc: 'Hoạt động lâu nhất',
    created_desc: 'Tạo gần nhất',
    created_asc: 'Tạo cũ nhất',
    name: 'Tên A → Z'
  },
  smsDevice: 'Có máy gửi',
  smsNoDevice: 'Chưa có máy gửi',
  ranAgo: (text: string) => `Chạy ${text}`,
  neverRan: 'Chưa chạy',
  createdOn: (date: string) => `Tạo ${date}`
} as const

const LOGGED_IN = 'đã đăng nhập'
const CHECKPOINT = 'checkpoint'

const isGeneralWebsite = (account: AccountListItem): boolean => (
  account.flatformType === 'web' && !(account.webSite && isListingSite(account.webSite))
)

/** Nhóm nền tảng của ô lọc "Nền tảng". */
export function accountPlatformOf(account: AccountListItem): string {
  if (account.flatformType === 'web') return isGeneralWebsite(account) ? 'web' : 'bds'
  return account.flatformType
}

/** Nhóm con trên danh sách (khóa nhóm) và thứ tự của nó. */
export function accountGroupKeyOf(account: AccountListItem): string {
  if (account.flatformType === 'web') return isGeneralWebsite(account) ? 'web:general' : `web:${account.webSite}`
  if (account.flatformType === 'zalo') {
    if (account.isZaloShowWeb === true) return 'zalo_web'
    if (account.isZaloServer === true) return 'zalo_server'
    return 'zalo_qr'
  }
  return account.flatformType
}

const FIXED_GROUP_ORDER: Record<string, number> = {
  zalo_qr: 0, zalo_web: 1, zalo_server: 2, facebook: 10, sms: 20, email: 30, 'web:general': 60, tiktok: 70
}

/** Zalo (QR, trình duyệt, Server) → Facebook → SMS → Email → BĐS theo trang → Website chung → TikTok → loại lạ. */
export function accountGroupOrder(key: string): number {
  if (key in FIXED_GROUP_ORDER) return FIXED_GROUP_ORDER[key]
  if (key.startsWith('web:')) {
    const site = key.slice(4)
    const index = LISTING_SITES_READY.indexOf(site as ListingSite)
    return 40 + (index >= 0 ? index : LISTING_SITES_READY.length)
  }
  return 90
}

/** "Đã đăng nhập" theo loại: SMS là có máy gửi, Website chung luôn đã đăng nhập. */
export function isAccountLoggedIn(account: AccountListItem): boolean {
  if (account.flatformType === 'sms') return Boolean(account.mobileDeviceId)
  if (isGeneralWebsite(account)) return true
  return account.loginStatus === LOGGED_IN
}

const isCheckpoint = (account: AccountListItem): boolean => account.flatformType !== 'sms' && account.loginStatus === CHECKPOINT

/**
 * Bậc trạng thái trong nhóm (mục 2.1): 1 đang chạy, 2 chờ chạy, 3 tạm dừng, 4 khác (đều đã đăng nhập),
 * 5 checkpoint, 6 chưa đăng nhập, 7 vô hiệu hóa. `running` gồm cả lúc tài khoản đang làm giàu lịch sử Web.
 */
export function accountStatusTier(account: AccountListItem, running = false): number {
  if (!account.isActive) return 7
  if (isCheckpoint(account)) return 5
  if (!isAccountLoggedIn(account)) return 6
  if (running || account.status === 'đang chạy') return 1
  if (account.status === 'chờ xử lý') return 2
  if (account.status === 'tạm dừng') return 3
  return 4
}

export function matchesAccountLoginFilter(account: AccountListItem, filter: AccountLoginFilter): boolean {
  switch (filter) {
    case 'logged': return !isCheckpoint(account) && isAccountLoggedIn(account)
    case 'not_logged': return !isCheckpoint(account) && !isAccountLoggedIn(account)
    case 'checkpoint': return isCheckpoint(account)
    default: return true
  }
}

export function matchesAccountRunFilter(account: AccountListItem, filter: AccountRunFilter, running = false): boolean {
  switch (filter) {
    case 'running': return account.isActive && (running || account.status === 'đang chạy')
    case 'pending': return account.isActive && !running && account.status === 'chờ xử lý'
    case 'paused': return account.isActive && account.status === 'tạm dừng'
    case 'disabled': return !account.isActive
    case 'restricted': return account.isActive && account.hasDisabledActions === true
    default: return true
  }
}

export type AccountPanelGroup = 'running' | 'ready' | 'attention' | 'paused' | 'disabled'

/**
 * Tình trạng của tài khoản trên nút "Tài khoản" khi khung tài khoản đang ẩn. Thứ tự xét như Web
 * (akaAgentWebApp packages/campaign-core/src/accountPanel.ts): đang chạy → vô hiệu hóa → cần xử lý (chưa đăng nhập,
 * chưa có máy gửi) → tạm dừng → sẵn sàng. `running` gồm cả tài khoản đang có chiến dịch chạy.
 */
export function accountPanelGroupOf(account: AccountListItem, running = false): AccountPanelGroup {
  if (running || account.status === 'đang chạy') return 'running'
  if (!account.isActive) return 'disabled'
  if (!isAccountLoggedIn(account)) return 'attention'
  if (account.status === 'tạm dừng') return 'paused'
  return 'ready'
}

export function countAccountPanelGroups(accounts: readonly AccountListItem[], isRunning: (accountId: number) => boolean = () => false): Record<AccountPanelGroup, number> {
  const counts: Record<AccountPanelGroup, number> = { running: 0, ready: 0, attention: 0, paused: 0, disabled: 0 }
  for (const account of accounts) counts[accountPanelGroupOf(account, isRunning(account.id))] += 1
  return counts
}

/** Bỏ dấu, chữ thường: dùng cho tìm kiếm và xếp theo tên. */
export function plainAccountText(value: string | null | undefined): string {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
}

/** Số điện thoại chỉ giữ chữ số, bỏ đầu 84 / 0 để "0909…" khớp "84909…". */
const phoneDigits = (value: string | null | undefined): string => String(value || '').replace(/\D/g, '').replace(/^(84|0)/, '')

export function matchesAccountSearch(account: AccountListItem, search: string): boolean {
  const query = plainAccountText(search).trim()
  if (!query) return true
  if (plainAccountText(account.name).includes(query) || plainAccountText(account.zaloDisplayName).includes(query)) return true
  const digits = query.replace(/\D/g, '')
  return digits.length > 0 && digits.length === query.replace(/[\s.+-]/g, '').length
    && phoneDigits(account.zaloPhone).includes(phoneDigits(digits))
}

export function countActiveAccountFilters(filters: AccountListFilters): number {
  return (['platform', 'login', 'run', 'group'] as const).filter(key => filters[key] !== 'all').length
}

export function matchesAccountFilters(account: AccountListItem, filters: AccountListFilters, running = false): boolean {
  if (filters.platform !== 'all' && accountPlatformOf(account) !== filters.platform) return false
  if (!matchesAccountLoginFilter(account, filters.login)) return false
  if (!matchesAccountRunFilter(account, filters.run, running)) return false
  if (filters.group !== 'all' && account.accountGroupId !== filters.group) return false
  return true
}

const parseTime = (value: string | null | undefined): number | null => {
  if (!value) return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : null
}

/** Mốc "hoạt động": lần chạy chiến dịch gần nhất, chưa chạy thì ngày tạo. */
export function accountActivityTime(account: AccountListItem, lastRunAt: string | null | undefined): number | null {
  return parseTime(lastRunAt) ?? parseTime(account.createdAt)
}

/** Cách sắp thật sự áp dụng: chưa có số liệu hoạt động (DB cũ) thì "Hoạt động…" xếp theo ngày tạo. */
export function effectiveAccountSort(sort: AccountSortKey, activityAvailable: boolean): AccountSortKey {
  if (activityAvailable || !ACCOUNT_LIST_ACTIVITY_SORTS.includes(sort)) return sort
  return sort === 'activity_asc' ? 'created_asc' : 'created_desc'
}

export interface AccountSortContext {
  sort: AccountSortKey
  /** accountId → lần chạy chiến dịch gần nhất; null khi chưa có số liệu. */
  lastRunAt: ReadonlyMap<number, string | null> | null
  isRunning?: (accountId: number) => boolean
}

/** So sánh trong cùng một nhóm con: bậc trạng thái trước, rồi mốc của cách sắp; bằng nhau thì id lớn trước. */
export function compareAccounts(left: AccountListItem, right: AccountListItem, context: AccountSortContext): number {
  const running = context.isRunning ?? (() => false)
  const tier = accountStatusTier(left, running(left.id)) - accountStatusTier(right, running(right.id))
  if (tier) return tier
  const sort = effectiveAccountSort(context.sort, context.lastRunAt !== null)
  if (sort === 'name') {
    const byName = plainAccountText(left.name).localeCompare(plainAccountText(right.name), 'en')
    return byName || right.id - left.id
  }
  const timeOf = (account: AccountListItem): number | null => sort.startsWith('activity')
    ? accountActivityTime(account, context.lastRunAt?.get(account.id))
    : parseTime(account.createdAt)
  const leftTime = timeOf(left)
  const rightTime = timeOf(right)
  if (leftTime !== rightTime) {
    if (leftTime === null) return 1
    if (rightTime === null) return -1
    return sort.endsWith('_asc') ? leftTime - rightTime : rightTime - leftTime
  }
  return right.id - left.id
}

export interface AccountListGroup<T extends AccountListItem> {
  key: string
  order: number
  accounts: T[]
}

/** Lọc + tìm + gom nhóm + sắp. */
export function buildAccountListGroups<T extends AccountListItem>(
  accounts: readonly T[],
  view: AccountListView,
  options: { search?: string; lastRunAt: ReadonlyMap<number, string | null> | null; isRunning?: (accountId: number) => boolean }
): AccountListGroup<T>[] {
  const running = options.isRunning ?? (() => false)
  const groups = new Map<string, AccountListGroup<T>>()
  for (const account of accounts) {
    if (!matchesAccountFilters(account, view.filters, running(account.id))) continue
    if (!matchesAccountSearch(account, options.search ?? '')) continue
    const key = accountGroupKeyOf(account)
    let group = groups.get(key)
    if (!group) { group = { key, order: accountGroupOrder(key), accounts: [] }; groups.set(key, group) }
    group.accounts.push(account)
  }
  const context: AccountSortContext = { sort: view.sort, lastRunAt: options.lastRunAt, isRunning: options.isRunning }
  return [...groups.values()]
    .map(group => ({ ...group, accounts: [...group.accounts].sort((left, right) => compareAccounts(left, right, context)) }))
    .sort((left, right) => left.order - right.order || left.key.localeCompare(right.key))
}

const VN_OFFSET_MS = 7 * 3600_000
const pad = (value: number): string => String(value).padStart(2, '0')
const vnParts = (time: number) => {
  const date = new Date(time + VN_OFFSET_MS)
  return { day: date.getUTCDate(), month: date.getUTCMonth() + 1, year: date.getUTCFullYear() }
}

/** Ngày theo giờ Việt Nam, dd/mm/yyyy (không dùng Intl: vi-VN của ICU in dạng dd-mm). */
export function formatAccountDate(time: number): string {
  const { day, month, year } = vnParts(time)
  return `${pad(day)}/${pad(month)}/${year}`
}

function formatRunAgo(time: number, now: number): string {
  const minutes = Math.max(1, Math.floor((now - time) / 60_000))
  if (minutes < 60) return `${minutes} phút trước`
  const today = vnParts(now)
  const then = vnParts(time)
  if (today.day === then.day && today.month === then.month && today.year === then.year) {
    return `${Math.floor(minutes / 60)} giờ trước`
  }
  return then.year === today.year ? `${pad(then.day)}/${pad(then.month)}` : formatAccountDate(time)
}

/** Dòng mốc trên thẻ: chỉ khi xếp theo hoạt động hoặc ngày tạo, để khách hiểu vì sao tài khoản đứng ở đó. */
export function accountTimeLine(
  account: AccountListItem,
  sort: AccountSortKey,
  lastRunAt: ReadonlyMap<number, string | null> | null,
  now: number
): string {
  const effective = effectiveAccountSort(sort, lastRunAt !== null)
  if (effective.startsWith('activity')) {
    const runAt = parseTime(lastRunAt?.get(account.id))
    return runAt === null ? ACCOUNT_LIST_TEXT.neverRan : ACCOUNT_LIST_TEXT.ranAgo(formatRunAgo(runAt, now))
  }
  if (effective.startsWith('created')) {
    const createdAt = parseTime(account.createdAt)
    return createdAt === null ? '' : ACCOUNT_LIST_TEXT.createdOn(formatAccountDate(createdAt))
  }
  return ''
}

export function accountListStorageKey(organizationId: number, staffId: number): string {
  return `aka.accountListView.v1:${organizationId}:${staffId}`
}

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : fallback
)

/** Đọc lựa chọn đã lưu; giá trị lạ / hỏng thì về mặc định. Nhóm đã xóa thì bỏ điều kiện nhóm. */
export function parseAccountListView(raw: string | null | undefined, existingGroupIds?: ReadonlySet<number>): AccountListView {
  let data: unknown = null
  try { data = raw ? JSON.parse(raw) : null } catch { data = null }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return DEFAULT_ACCOUNT_LIST_VIEW
  const record = data as Record<string, unknown>
  const filters = record.filters && typeof record.filters === 'object' && !Array.isArray(record.filters)
    ? record.filters as Record<string, unknown>
    : {}
  const group = typeof filters.group === 'number' && Number.isInteger(filters.group) && filters.group > 0
    && (!existingGroupIds || existingGroupIds.has(filters.group))
    ? filters.group
    : 'all'
  return {
    sort: pick(record.sort, ACCOUNT_LIST_SORTS, DEFAULT_ACCOUNT_LIST_VIEW.sort),
    filters: {
      platform: pick(filters.platform, ['all', ...ACCOUNT_LIST_PLATFORMS] as AccountPlatformFilter[], 'all'),
      login: pick(filters.login, ACCOUNT_LIST_LOGIN_FILTERS, 'all'),
      run: pick(filters.run, ACCOUNT_LIST_RUN_FILTERS, 'all'),
      group
    }
  }
}

export function serializeAccountListView(view: AccountListView): string {
  return JSON.stringify({ v: 1, sort: view.sort, filters: view.filters })
}
