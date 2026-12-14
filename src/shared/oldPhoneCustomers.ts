// Canonical in control-api. Keep src/shared/oldPhoneCustomers.ts byte-identical.
export const OLD_PHONE_LIMIT = 20_000
export const oldPhoneCount = (n: number) => n.toLocaleString('vi-VN')
const n = oldPhoneCount
export const oldPhoneText = {
  title: 'Chọn khách hàng cũ',
  short: 'Khách hàng cũ',
  source: 'Khách đã nhận tin ở chiến dịch Zalo cũ',
  subtitle: 'Khách đã nhận tin thành công ở chiến dịch Zalo cũ · chỉ lấy SĐT',
  origin: 'Nguồn',
  sourceTotal: (a: number) => `${n(a)} từ khách hàng cũ`,
  chosenCampaigns: (a: number) => `${n(a)} chiến dịch đã chọn`,
  campaignsCount: (a: number) => `${n(a)} chiến dịch`,
  accountLoading: 'Đang đọc tài khoản…',
  dest: 'Thêm vào chiến dịch Nhắn tin theo SĐT',
  sendBy: 'gửi bằng',
  accounts: 'Tài khoản Zalo',
  campaigns: 'Chiến dịch',
  allCampaigns: 'Mọi chiến dịch',
  allAccounts: 'Tất cả tài khoản Zalo',
  allZalo: 'Tất cả Zalo',
  chosen: 'đã chọn',
  conditions: 'Điều kiện',
  success: 'Kết quả: Đã gửi thành công',
  phoneOnly: 'Có SĐT',
  tag: 'Tag',
  days: 'ngày',
  dates: 'Khoảng ngày',
  from: 'Từ ngày',
  to: 'Đến ngày',
  dateRange: 'ngày gần nhất (tối đa 90 ngày)',
  campaignSearch: 'Tìm chiến dịch',
  campaignName: 'Tên chiến dịch',
  kinds: {
    all: 'Mọi loại',
    zalo_message_phone: 'Nhắn tin theo SĐT',
    zalo_message_friend: 'Bạn bè',
    other: 'Loại khác',
    deleted: 'Đã xoá',
  },
  types: {
    zalo_message_group_member: 'Thành viên group',
    zalo_message_birthday: 'Sinh nhật',
    zalo_message_remarketing_customer: 'Khách hàng cũ',
    zalo_message_group: 'Group',
    zalo_message_group_realtime: 'Group',
    zalo_message_friend_recommendation: 'Gợi ý kết bạn',
  },
  shown: 'Tất cả chiến dịch đang hiện',
  data: 'data',
  more: 'cuộn để tải thêm',
  apply: 'Áp dụng',
  showing: (a: number, b: number) => `Hiện ${n(a)} / ${n(b)} chiến dịch`,
  search: 'Tìm tên, SĐT',
  mobileSearch: 'Tìm tên hoặc SĐT',
  name: 'Tên',
  phone: 'SĐT',
  by: 'Đã gửi bằng',
  times: 'Số lần nhận',
  last: 'Lần nhận cuối',
  latest: 'Chiến dịch gần nhất',
  timesShort: 'lần',
  all: 'Chọn tất cả',
  none: 'Bỏ chọn tất cả',
  selected: (a: number) => `Đã chọn ${n(a)} SĐT`,
  first: 'Chọn 20.000 SĐT mới nhất',
  add: 'Thêm vào chiến dịch',
  addWeb: 'Thêm vào danh sách',
  confirm: (a: number) => `Thêm ${n(a)} SĐT vào chiến dịch?`,
  accept: (a: number) => `Thêm ${n(a)} SĐT`,
  skip: (a: number, b: number) =>
    b === 0 ? `Đã chọn ${n(a)} khách.` : `Đã chọn ${n(a)} khách, bỏ ${n(b)} SĐT đã có trong data của chiến dịch.`,
  split: (a: number) => `Data được chia đều cho ${n(a)} tài khoản gửi.`,
  sender: 'Tài khoản gửi',
  amount: 'Số SĐT',
  sum: 'Cộng',
  close: 'Đóng',
  back: 'Quay lại',
  cancel: 'Huỷ',
  done: 'Xong',
  previous: 'Trang trước',
  next: 'Trang sau',
  page: (a: number, b: number) => `Trang ${n(a)} / ${n(b)} · 100 SĐT mỗi trang`,
  cooldown: (a: number) => `Chưa nhận tin trong ${a} ngày`,
  reading: (a: number) => (a ? `Đang đọc khách từ ${n(a)} chiến dịch…` : 'Đang đọc…'),
  info: 'Đang đọc khách hàng cũ. Bạn có thể dừng và sử dụng các SĐT đã đọc.',
  waiting: 'Đang chờ lượt đọc…',
  stopping: 'Đang dừng…',
  eta: (a: number) => `khoảng ${n(a)} phút nữa`,
  stop: 'Dừng',
  resume: 'Đọc tiếp',
  stopped: 'Đã dừng ở',
  read: 'Đã đọc xong',
  use: (a: number) => `Dùng ${n(a)} SĐT đã đọc`,
  remaining: (a: number) => `Còn ${n(a)} chiến dịch chưa đọc. Dùng ngay các SĐT đã đọc, hoặc đọc tiếp từ chỗ đã dừng.`,
  progress: (a: number, b: number, c: number, d: number) =>
    `${n(a)} / ${n(b)} chiến dịch · ${n(c)} lượt nhắn tin · ${n(d)} SĐT`,
  webSummary: (a: number, b: number, c: number, d: number, e: number, days: number) =>
    `Đã đọc xong ${n(a)} chiến dịch · ${n(b)} SĐT (gộp từ ${n(c)} lượt nhắn tin)` +
    (d ? ` · ẩn ${n(d)} lượt không có SĐT` : '') +
    (days ? ` · ẩn ${n(e)} khách đã nhận tin trong ${days} ngày` : ''),
  summary: (a: number, b: number, c: number, d: number, e: number, f: number, days: number) =>
    `${n(a)} SĐT gộp từ ${n(b)} lượt nhắn tin thành công (${n(c)} chiến dịch, ${n(d)} tài khoản) · ẩn ${n(e)} lượt không có SĐT` +
    (days ? `, ${n(f)} khách đã nhận tin trong ${days} ngày` : ''),
  empty: 'Không có khách hàng phù hợp.',
  noAccounts: 'Chưa có tài khoản Zalo.',
  retry: 'Đọc lại',
  limit: 'Mỗi lần thêm tối đa 20.000 SĐT.',
  invalidDates: 'Khoảng ngày tối đa 90 ngày và không quá hôm nay.',
  failed: 'Không thể đọc khách hàng cũ. Vui lòng thử lại.',
  expired: 'Kết quả đã hết hạn. Vui lòng đọc lại.',
  capacityReached: 'Đã đọc tới mức tối đa của một lần đọc. Bạn có thể dùng các SĐT đã đọc.',
  denied: 'Không thể truy cập tài khoản hoặc chiến dịch đã chọn.',
}
export type OldPhoneRecipient = { phone: string; name: string }
export type OldPhoneRow = OldPhoneRecipient & {
  senderIds: number[]
  count: number
  lastAt: string
  lastId: string
  campaign: string
  tags: string[]
}
export type OldPhoneAccount = { id: number; name: string }
export type OldPhoneCampaign = OldPhoneAccount & { accountId: number; kind: string; status: string; size: number }
export type OldPhoneScope = { from: string; to: string; accountIds?: number[]; campaignIds: number[] }
type Filter = { search: string; days: number; tag: string; sender: number }
export type OldPhoneRequest = { id: string } & (
  | { op: 'campaigns'; scope: OldPhoneScope; search: string; kind: string; offset: number }
  | { op: 'release' }
  | { op: 'step'; step: number; scope: OldPhoneScope }
  | { op: 'page'; filter: Filter; page: number }
  | { op: 'select'; filter: Filter }
)
export type OldPhoneCatalog = { accounts: OldPhoneAccount[]; rows: OldPhoneCampaign[]; total: number }
export type OldPhoneBatch = {
  accounts: OldPhoneAccount[]
  rows: OldPhoneRow[]
  cursor: unknown
  asOf: string
  total: number
  done: number
  customerCampaigns: number
  messages: number
  missing: number
}
type Progress = Omit<OldPhoneBatch, 'rows' | 'cursor'> & { step: number; more: boolean; size: number; capped: boolean }
type OldPhonePage = { rows: OldPhoneRow[]; total: number; recent: number; tags: string[] }
export type OldPhoneResponse = {
  waiting?: true
  catalog?: OldPhoneCatalog
  progress?: Progress
  page?: OldPhonePage
  recipients?: OldPhoneRecipient[]
  error?: string
}
export type OldPhonePort = (request: OldPhoneRequest, signal?: AbortSignal) => Promise<OldPhoneResponse>
export const oldPhoneDate = (ago = 0) => new Date(Date.now() + 7 * 3600000 - ago * 86400000).toISOString().slice(0, 10)
export function oldPhoneDateRange({ from, to }: Pick<OldPhoneScope, 'from' | 'to'>) {
  const format = (date: string) => date.split('-').reverse().join('/')
  return `${format(from)} – ${format(to)}`
}
export function oldPhoneDays({ from, to }: Pick<OldPhoneScope, 'from' | 'to'>) {
  if (
    ![from, to].every(
      (s) => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s)
    )
  )
    return 0
  const days = 1 + (Date.parse(to) - Date.parse(from)) / 86400000
  return days >= 1 && days <= 90 && to <= oldPhoneDate() ? days : 0
}
export function oldPhoneStamp(iso: string) {
  const s = new Date(Date.parse(iso) + 7 * 3600000).toISOString()
  return s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16)
}
export const oldCampaignKind = (kind: string) =>
  (({ ...oldPhoneText.kinds, ...oldPhoneText.types }) as Record<string, string>)[kind] ?? oldPhoneText.kinds.other
export const oldPhoneDisplay = (s: string) => s.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1 $2 $3')
const union = <T>(a: T[], b: T[]) => Array.from(new Set([...a, ...b]))
const order = (r: OldPhoneRow) =>
  String(Date.parse(r.lastAt)).padStart(16, '0') +
  (r.lastAt.split('.')[1] ?? '').split(/[+Z-]/)[0].padEnd(6, '0') +
  r.lastId.padStart(20, '0')
function merge(a: OldPhoneRow, b: OldPhoneRow): OldPhoneRow {
  const [latest, other] = order(a) > order(b) ? [a, b] : [b, a]
  return {
    ...latest,
    name: latest.name || other.name,
    count: a.count + b.count,
    senderIds: union(a.senderIds, b.senderIds),
    tags: union(a.tags, b.tags),
  }
}
type Item = { packed: string; phone: string; name: string; at: number; tags: string[]; senderIds: number[] }
// Rows parsed and ranked once per batch, so filters and pages only scan.
type Index = { items: Item[]; tags: string[]; view?: { key: string; matches: Item[]; recent: number } }
type Entry = {
  owner: string
  scope: string
  progress: Progress
  cursor: unknown
  rows: Map<string, string>
  expires: number
  bytes: number
  index?: Index
}
function indexOf(entry: Entry): Index {
  if (entry.index) return entry.index
  const tags = new Set<string>()
  const ranked: { item: Item; rank: string }[] = []
  for (const packed of entry.rows.values()) {
    const r: OldPhoneRow = JSON.parse(packed)
    for (const label of r.tags) tags.add(label)
    ranked.push({
      item: {
        packed,
        phone: r.phone,
        name: r.name.toLowerCase(),
        at: Date.parse(r.lastAt),
        tags: r.tags,
        senderIds: r.senderIds,
      },
      rank: order(r),
    })
  }
  ranked.sort((a, b) => (a.rank === b.rank ? 0 : a.rank > b.rank ? -1 : 1))
  return (entry.index = { items: ranked.map((r) => r.item), tags: Array.from(tags).sort() })
}
const validIds = (a: number[]) =>
  Array.isArray(a) && a.every((i) => Number.isSafeInteger(i) && i > 0) && new Set(a).size === a.length
function scopeOf(s: OldPhoneScope) {
  if (
    !s ||
    !oldPhoneDays(s) ||
    !validIds(s.campaignIds) ||
    (s.accountIds !== undefined && (!validIds(s.accountIds) || !s.accountIds.length))
  )
    throw new Error()
  return { from: s.from, to: s.to, accountIds: s.accountIds, campaignIds: s.campaignIds }
}
type Rpc = (name: string, params: object) => Promise<unknown>
const weight = (value: unknown) => (value == null ? 0 : JSON.stringify(value).length * 2 + 512)
const ttl = 600_000
export const OLD_PHONE_CACHE_BYTES = 64 * 1024 * 1024
export const OLD_PHONE_SESSION_BYTES = 16 * 1024 * 1024
// Store one string per phone. Count two bytes per code unit and allow for the phone key and Map entry.
const rowBytes = (packed: string) => packed.length * 2 + 160

export class OldPhoneCache {
  private entries = new Map<string, Entry>()
  private busy = new Map<string, { owner: string }>()

  constructor(
    private readonly maxBytes = OLD_PHONE_CACHE_BYTES,
    private readonly sessionBytes = Math.min(maxBytes, OLD_PHONE_SESSION_BYTES)
  ) {
    if (sessionBytes <= 0 || sessionBytes > maxBytes) throw new RangeError()
  }

  private prune() {
    const now = Date.now()
    for (const [key, e] of this.entries) if (e.expires <= now && !this.busy.has(key)) this.entries.delete(key)
  }

  // Reserve the whole share before an owner's first RPC. Completed reads only need their actual bytes.
  // Multiple tabs, retries and changes of scope cannot multiply one authenticated session's share.
  private hasRoom(owner: string) {
    const active = new Set([owner])
    for (const job of this.busy.values()) active.add(job.owner)
    for (const e of this.entries.values()) if (e.progress.more) active.add(e.owner)
    let used = active.size * this.sessionBytes
    for (const e of this.entries.values()) if (!active.has(e.owner)) used += e.bytes
    return used <= this.maxBytes
  }

  clear() {
    this.entries.clear()
    this.busy.clear()
  }
  async read(owner: string, req: OldPhoneRequest, rpc: Rpc, signal?: AbortSignal): Promise<OldPhoneResponse> {
    this.prune()
    if (!req || typeof req.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(req.id)) throw new Error()
    const key = JSON.stringify([owner, req.id])
    if (req.op === 'release') {
      this.entries.delete(key)
      this.busy.delete(key)
      return {}
    }
    if (req.op === 'campaigns') {
      if (
        typeof req.search !== 'string' ||
        !Number.isSafeInteger(req.offset) ||
        req.offset < 0 ||
        !Object.prototype.hasOwnProperty.call(oldPhoneText.kinds, req.kind)
      )
        throw new Error()
      const catalog = (await rpc('aka_agent_old_phone_campaigns_v1', {
        ...scopeOf(req.scope),
        search: req.search,
        kind: req.kind,
        offset: req.offset,
      })) as OldPhoneCatalog
      if (!Array.isArray(catalog?.rows) || !Array.isArray(catalog.accounts)) throw new Error()
      return { catalog }
    }
    const entry = this.entries.get(key)
    if (req.op === 'step') {
      const scope = scopeOf(req.scope),
        signature = JSON.stringify(scope)
      if (entry && entry.scope !== signature) throw new Error()
      if (entry?.progress.capped || (entry && req.step === entry.progress.step - 1)) return { progress: entry.progress }
      if ((entry?.progress.step ?? 0) !== req.step || (entry && !entry.progress.more))
        return { error: oldPhoneText.expired }
      // No DB work or pending HTTP request until a full share is available.
      if (!this.hasRoom(owner)) return { waiting: true }
      if (signal?.aborted || this.busy.has(key) || this.entries.get(key) !== entry) throw new Error()
      const job = { owner }
      this.busy.set(key, job)
      try {
        const batch = (await rpc('aka_agent_old_phone_batch_v1', { ...scope, cursor: entry?.cursor })) as OldPhoneBatch
        if (
          !Array.isArray(batch?.rows) ||
          batch.rows.length > 5000 ||
          !Array.isArray(batch.accounts) ||
          !Number.isFinite(Date.parse(batch.asOf)) ||
          !Number.isInteger(batch.customerCampaigns) ||
          batch.customerCampaigns < 0 ||
          batch.customerCampaigns > batch.total ||
          !Number.isInteger(batch.messages)
        )
          throw new Error()
        if (this.busy.get(key) !== job || signal?.aborted) return { error: oldPhoneText.expired }
        const rows = entry?.rows ?? new Map<string, string>()
        if (entry) entry.index = undefined
        let budget = this.sessionBytes
        for (const e of this.entries.values()) if (e.owner === owner && e !== entry) budget -= e.bytes

        const baseline = entry
          ? entry.bytes - weight(entry.progress.accounts) - weight(entry.cursor)
          : weight(signature) + weight(key)
        let bytes = baseline + weight(batch.accounts) + weight(batch.cursor)
        let capped = bytes > budget
        const accounts = capped ? (entry?.progress.accounts ?? []) : batch.accounts
        if (capped) bytes = baseline + weight(accounts)

        // SQL orders a batch newest first. Keep the prefix that fits, including when the first batch is large.
        if (!capped) {
          for (const row of batch.rows) {
            const prior = rows.get(row.phone)
            const packed = JSON.stringify(prior ? merge(JSON.parse(prior), row) : row)
            const next = bytes + rowBytes(packed) - (prior ? rowBytes(prior) : 0)
            if (next > budget) {
              capped = true
              break
            }
            rows.set(row.phone, packed)
            bytes = next
          }
          if (batch.cursor != null && bytes >= budget) capped = true
          if (capped) bytes -= weight(batch.cursor)
        }
        const progress: Progress = {
          accounts,
          step: req.step + 1,
          capped,
          more: !capped && batch.cursor != null,
          asOf: batch.asOf,
          done: batch.done,
          customerCampaigns: batch.customerCampaigns,
          total: batch.total,
          size: rows.size,
          messages: (entry?.progress.messages ?? 0) + batch.messages,
          missing: (entry?.progress.missing ?? 0) + batch.missing,
        }
        if (bytes <= budget) {
          this.entries.set(key, {
            owner,
            scope: signature,
            progress,
            cursor: capped ? null : batch.cursor,
            rows,
            bytes,
            expires: Date.now() + ttl,
          })
        }
        return { progress }
      } finally {
        if (this.busy.get(key) === job) this.busy.delete(key)
      }
    }
    if (!entry) return { error: oldPhoneText.expired }
    if (req.op !== 'page' && req.op !== 'select') throw new Error()
    const { search, days, tag, sender } = req.filter
    if (
      !Number.isSafeInteger(days) ||
      days < 0 ||
      !Number.isSafeInteger(sender) ||
      typeof tag !== 'string' ||
      typeof search !== 'string'
    )
      throw new Error()
    const q = search.trim().toLowerCase(),
      digits = q.replace(/\D/g, '')
    const index = indexOf(entry)
    const viewKey = JSON.stringify([q, days, tag, sender])
    if (index.view?.key !== viewKey) {
      const since = Date.parse(entry.progress.asOf) - days * 86400000
      let recent = 0
      const matches: Item[] = []
      for (const r of index.items) {
        if (days && r.at >= since) {
          recent++
          continue
        }
        if ((tag && !r.tags.includes(tag)) || (sender && !r.senderIds.includes(sender))) continue
        if (q && !r.name.includes(q) && !(digits && r.phone.includes(digits))) continue
        matches.push(r)
      }
      index.view = { key: viewKey, matches, recent }
    }
    const { matches, recent } = index.view
    const row = (r: Item): OldPhoneRow => JSON.parse(r.packed)
    if (req.op === 'select')
      return {
        recipients: matches.slice(0, OLD_PHONE_LIMIT).map((r) => {
          const { phone, name } = row(r)
          return { phone, name }
        }),
      }
    if (!Number.isSafeInteger(req.page) || req.page < 0) throw new Error()
    return {
      page: {
        rows: matches.slice(req.page * 100, req.page * 100 + 100).map(row),
        total: matches.length,
        recent,
        tags: [...index.tags],
      },
    }
  }
}

const oldPrefixes: Record<string, string> = {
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
export function oldPhoneKey(value: unknown) {
  let d = String(value ?? '')
    .replace(/\D/g, '')
    .replace(/^(?:00)?84(?=\d{9,}$)/, '0')
  if (/^[35789]\d{8}$/.test(d)) d = '0' + d
  return d.length === 11 && oldPrefixes[d.slice(0, 4)] ? oldPrefixes[d.slice(0, 4)] + d.slice(4) : d
}
export function oldPhonePreview(
  picked: OldPhoneRecipient[],
  existing: readonly { phone?: unknown }[],
  senders: string[],
  split: boolean
) {
  const seen = new Set(existing.map((r) => oldPhoneKey(r.phone)).filter((s) => /^0[35789]\d{8}$/.test(s)))
  const counts = senders.map(() => 0)
  const rows: OldPhoneRecipient[] = []
  for (const { phone, name } of picked) {
    if (seen.has(phone)) continue
    if (counts.length && split) counts[seen.size % counts.length]++
    seen.add(phone)
    rows.push({ phone, name })
  }
  return { rows, skipped: picked.length - rows.length, counts }
}

const emptyPage = (): OldPhonePage => ({ rows: [], total: 0, recent: 0, tags: [] })
const emptyCatalog = (): OldPhoneCatalog => ({ rows: [], total: 0, accounts: [] })
export const oldAccountName = (accounts: OldPhoneAccount[], id: number) =>
  accounts.find((a) => a.id === id)?.name || String(id)
export const oldPhonePageCount = (count: number) => Math.max(1, Math.ceil(count / 100))

// One instance per mounted form. A stop lets the current batch finish, then leaves its cursor untouched.
export class OldPhonePicker {
  private version = 0
  private listeners = new Set<() => void>()
  private run?: AbortController
  private lookup?: AbortController
  private query = 0
  private searchTimer?: ReturnType<typeof setTimeout>
  private id = ''
  private paused = false
  scope: OldPhoneScope = { from: oldPhoneDate(29), to: oldPhoneDate(), campaignIds: [] }
  private catalogScope: OldPhoneScope = this.scope
  filter: Filter
  accounts: OldPhoneAccount[] = []
  campaigns: OldPhoneCampaign[] = []
  draft: OldPhoneCampaign[] = []
  catalog = emptyCatalog()
  kind = 'all'
  term = ''
  loadingCatalog = false
  catalogError = ''
  progress?: Progress
  page = emptyPage()
  index = 0
  selected = new Map<string, OldPhoneRecipient>()
  etaMinutes = 0
  reading = false
  waiting = false
  retryAfterWait = false
  loading = false
  stopped = false
  error = ''
  constructor(
    private port: OldPhonePort,
    readonly cooldown = 0
  ) {
    this.filter = { search: '', days: cooldown, tag: '', sender: 0 }
  }
  subscribe = (cb: () => void) => {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }
  snapshot = () => this.version
  private emit() {
    this.version++
    this.listeners.forEach((cb) => cb())
  }
  dispose = () => {
    clearTimeout(this.searchTimer)
    if (this.id) {
      const id = this.id
      this.id = ''
      void this.port({ op: 'release', id }).catch(() => {})
    }
    this.run?.abort()
    this.waiting = false
    this.lookup?.abort()
    this.query++
  }
  get ids() {
    return this.scope.accountIds ?? this.accounts.map((a) => a.id)
  }
  get pages() {
    return oldPhonePageCount(this.page.total)
  }
  get busy() {
    return this.reading || this.loading
  }
  async start() {
    this.dispose()
    const run = (this.run = new AbortController())
    this.id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
    this.selected.clear()
    this.filter = { ...this.filter, tag: '', sender: 0 }
    this.index = 0
    this.page = emptyPage()
    this.progress = undefined
    this.retryAfterWait = false
    this.loading = false
    this.stopped = false
    this.paused = false
    this.error = ''
    await this.read(run)
  }
  private async read(run: AbortController) {
    let started = Date.now()
    const before = this.progress?.done ?? 0
    this.etaMinutes = 0
    this.reading = true
    this.stopped = false
    this.error = ''
    this.emit()
    try {
      while (!run.signal.aborted) {
        const res = await this.port(
          { op: 'step', scope: this.scope, step: this.progress?.step ?? 0, id: this.id },
          run.signal
        )
        if (run.signal.aborted) return
        if (res.waiting) {
          this.waiting = true
          if (this.paused) {
            this.stop()
            return
          }
          this.emit()
          if (run.signal.aborted) return
          // Only one request at a time. Stop and unmount cancel both the timer and any retry in flight.
          await new Promise<void>((resolve) => {
            const finish = () => {
              clearTimeout(timer)
              run.signal.removeEventListener('abort', finish)
              resolve()
            }
            const timer = setTimeout(finish, 2000)
            run.signal.addEventListener('abort', finish, { once: true })
          })
          started = Date.now()
          continue
        }
        this.waiting = false
        if (!res.progress) {
          this.error = res.error || oldPhoneText.failed
          break
        }
        this.progress = res.progress
        const { done, total, more } = res.progress
        this.etaMinutes =
          more && done > before ? Math.ceil(((Date.now() - started) * (total - done)) / (done - before) / 60000) : 0
        if (!this.scope.accountIds) this.accounts = res.progress.accounts
        if (res.progress.capped && !res.progress.size) this.page = emptyPage()
        else await this.show(0, undefined, true)
        if (run.signal.aborted) return
        if (this.error || this.paused || !this.progress.more) break
      }
    } catch {
      if (!run.signal.aborted) this.error = oldPhoneText.failed
    } finally {
      if (!run.signal.aborted) {
        this.waiting = false
        this.stopped = Boolean(this.progress?.capped || this.progress?.more)
        this.reading = false
        this.emit()
      }
    }
  }
  stop() {
    if (this.waiting) {
      // Keep the form id for catalog filters. A fresh read will use a new id.
      this.run?.abort()
      void this.port({ op: 'release', id: this.id }).catch(() => {})
      this.waiting = false
      this.reading = false
      this.paused = false
      this.retryAfterWait = true
      this.emit()
      return
    }
    this.paused = true
    this.emit()
  }
  get stopping() {
    return this.reading && this.paused
  }
  resume() {
    if (!this.busy && this.run && this.stopped && !this.progress?.capped) {
      this.selected.clear()
      this.paused = false
      void this.read(this.run)
    }
  }
  usePartial() {
    this.stopped = false
    this.emit()
  }
  // Show the typed text at once and query once typing pauses.
  type(search: string) {
    if (!this.progress || this.reading || (this.progress.capped && !this.progress.size)) return
    this.filter = { ...this.filter, search }
    this.selected.clear()
    this.emit()
    clearTimeout(this.searchTimer)
    this.searchTimer = setTimeout(() => void this.show(0), 250)
  }
  async show(page: number, change?: Partial<Filter>, fromBatch = false) {
    clearTimeout(this.searchTimer)
    if (!this.progress || (this.reading && !fromBatch) || (this.progress.capped && !this.progress.size)) return
    if (change) {
      this.filter = { ...this.filter, ...change }
      this.selected.clear()
    }
    this.index = page
    this.loading = true
    this.error = ''
    this.emit()
    const seq = ++this.query
    try {
      const res = await this.port({ op: 'page', filter: this.filter, page, id: this.id }, this.run?.signal)
      if (seq !== this.query) return
      if (!res.page) this.error = res.error || oldPhoneText.failed
      this.page = res.page ?? emptyPage()
    } catch {
      if (seq === this.query) this.error = oldPhoneText.failed
    } finally {
      if (seq === this.query) {
        this.loading = false
        this.emit()
      }
    }
  }
  choose(row: OldPhoneRecipient) {
    if (this.busy) return
    this.error = ''
    if (this.selected.has(row.phone)) this.selected.delete(row.phone)
    else if (this.selected.size >= OLD_PHONE_LIMIT) this.error = oldPhoneText.limit
    else this.selected.set(row.phone, { phone: row.phone, name: row.name })
    this.emit()
  }
  get all() {
    return this.selected.size > 0 && this.selected.size === Math.min(this.page.total, OLD_PHONE_LIMIT)
  }
  // Rows numbered from 1 in table order. Selection keeps the 20,000 cap.
  async select(range?: { start: number; end: number }) {
    if (this.busy || !this.progress || (this.progress.capped && !this.progress.size)) return
    this.error = ''
    if (this.all && !range) {
      this.selected.clear()
      this.emit()
      return
    }
    const seq = ++this.query
    this.loading = true
    this.emit()
    try {
      const res = await this.port({ op: 'select', id: this.id, filter: this.filter }, this.run?.signal)
      if (seq !== this.query) return
      if (!res.recipients || res.recipients.length > OLD_PHONE_LIMIT) this.error = res.error || oldPhoneText.failed
      else {
        const rows = range ? res.recipients.slice(range.start - 1, range.end) : res.recipients
        this.selected = new Map(rows.map(({ phone, name }) => [phone, { phone, name }]))
      }
    } catch {
      if (seq === this.query) this.error = oldPhoneText.failed
    } finally {
      if (seq === this.query) {
        this.loading = false
        this.emit()
      }
    }
  }
  setScope(ids: number[], from: string, to: string) {
    if ((!ids.length && this.accounts.length) || !oldPhoneDays({ from, to })) return
    const sameDates = from === this.scope.from && to === this.scope.to
    this.campaigns = sameDates ? this.campaigns.filter((c) => ids.includes(c.accountId)) : []
    this.scope = {
      from,
      to,
      accountIds: ids.length === this.accounts.length ? undefined : ids,
      campaignIds: this.campaigns.map((c) => c.id),
    }
    void this.start()
  }
  openCatalog() {
    this.draft = [...this.campaigns]
    void this.find('', 'all')
  }
  toggleCampaign(c: OldPhoneCampaign) {
    this.draft = this.draft.some((a) => a.id === c.id) ? this.draft.filter((a) => a.id !== c.id) : [...this.draft, c]
    this.emit()
  }
  toggleShown(checked: boolean) {
    const ids = new Set(this.catalog.rows.map((c) => c.id))
    this.draft = this.draft.filter((c) => !ids.has(c.id))
    if (checked) this.draft.push(...this.catalog.rows)
    this.emit()
  }
  apply() {
    this.campaigns = this.draft
    this.scope = { ...this.scope, campaignIds: this.draft.map((c) => c.id) }
    void this.start()
  }
  // Commit the drafts of a form that applies accounts, dates and campaigns together.
  load(ids: number[], from: string, to: string) {
    this.campaigns = this.draft.filter((c) => !ids.length || ids.includes(c.accountId))
    this.setScope(ids, from, to)
  }
  clearDraft() {
    this.draft = []
    this.emit()
  }
  // A form may list campaigns for its draft accounts and dates before they are read.
  async find(search: string, kind: string, next = false, scope?: OldPhoneScope) {
    if (next && (search !== this.term || this.loadingCatalog || this.catalog.rows.length >= this.catalog.total)) return
    this.lookup?.abort()
    const lookup = (this.lookup = new AbortController())
    this.catalogScope = next ? this.catalogScope : (scope ?? this.scope)
    this.term = search
    this.kind = kind
    this.catalogError = ''
    if (!next) this.catalog = emptyCatalog()
    this.loadingCatalog = true
    this.emit()
    try {
      const res = await this.port(
        { op: 'campaigns', scope: this.catalogScope, id: this.id, search, kind, offset: this.catalog.rows.length },
        lookup.signal
      )
      if (lookup.signal.aborted) return
      if (!res.catalog) this.catalogError = res.error || oldPhoneText.failed
      else {
        if (!this.catalogScope.accountIds) this.accounts = res.catalog.accounts
        this.catalog = { ...res.catalog, rows: [...this.catalog.rows, ...res.catalog.rows] }
      }
    } catch {
      if (!lookup.signal.aborted) this.catalogError = oldPhoneText.failed
    } finally {
      if (!lookup.signal.aborted) {
        this.loadingCatalog = false
        this.emit()
      }
    }
  }
}
