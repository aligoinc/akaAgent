import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ChevronDown, Download, Lock, Search, X } from 'lucide-react'
import { writeFile } from 'xlsx'
import {
  CAMPAIGN_HISTORY_BUSY_RETRIES,
  CAMPAIGN_HISTORY_BUSY_RETRY_MS,
  CAMPAIGN_HISTORY_CUSTOMER_MAX_DAYS,
  CAMPAIGN_HISTORY_CUSTOMER_MAX_SENDS,
  CAMPAIGN_HISTORY_ENGAGEMENTS,
  CAMPAIGN_HISTORY_KINDS,
  CAMPAIGN_HISTORY_MAX_CAMPAIGNS,
  CAMPAIGN_HISTORY_MAX_DAYS,
  CAMPAIGN_HISTORY_MAX_SEARCH,
  CAMPAIGN_HISTORY_PAGE_SIZE,
  CAMPAIGN_HISTORY_RESULTS,
  campaignHistoryCount as nf,
  campaignHistoryErrorMessage,
  campaignHistoryFilterCount,
  campaignHistoryNumberInput,
  campaignHistoryOpenConfig,
  campaignHistoryResultTone,
  campaignHistorySelectable,
  campaignHistoryText as t,
  campaignHistoryToday,
  campaignHistoryUidKey,
  normalizeCampaignHistoryPhone,
  parseCampaignHistoryResponse,
  planCampaignHistoryAdd,
  type CampaignHistoryAccount,
  type CampaignHistoryCampaign,
  type CampaignHistoryEngagement,
  type CampaignHistoryKind,
  type CampaignHistoryMode,
  type CampaignHistoryQuery,
  type CampaignHistoryRequest,
  type CampaignHistoryResponse,
  type CampaignHistoryResult,
  type CampaignHistoryRow,
  type CampaignHistorySummary,
  type CampaignHistoryTarget,
} from '../../../../shared/campaignHistoryData'
import { CAMPAIGN_HISTORY_CANCELLED, type CampaignHistoryIpcResult } from '../../../../shared/campaignHistoryDataDesktop'
import { createImportMatrixWorkbook } from '../../../../shared/campaignImportWorkbook'
import './CampaignHistoryDataModal.css'

export interface CampaignHistoryPickedRow {
  name: string
  phone: string
  /** UID sẽ lưu vào data (đã áp quy tắc cùng tài khoản khi chiến dịch có một tài khoản). */
  uid: string
  /** Tài khoản đã chạy data đó. */
  sourceAccountId: number
  /** UID gốc của data (chiến dịch SĐT): form dùng để tính lại UID theo tài khoản lúc lưu. */
  sourceUid: string
}

export interface CampaignHistoryDataModalProps {
  open: boolean
  target: CampaignHistoryTarget
  campaignName: string
  campaignAccountIds: number[]
  existingPhones: string[]
  existingUids: string[]
  onClose: () => void
  onConfirm: (rows: CampaignHistoryPickedRow[]) => void
  zIndex?: number
  /** Thay IPC (bài kiểm giao diện). */
  read?: (request: CampaignHistoryRequest) => Promise<CampaignHistoryIpcResult>
}

const DEBOUNCE_MS = 300
const ipcRead = (request: CampaignHistoryRequest) => window.electronAPI.campaignHistoryRead(request)

const formatDateTime = (value: string | null) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
const formatDate = (value: string) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
}
const daysSince = (value: string | null) => {
  if (!value) return null
  const at = Date.parse(value)
  if (Number.isNaN(at)) return null
  const day = (ms: number) => Math.floor((ms + 7 * 3600_000) / 86_400_000)
  return day(Date.now()) - day(at)
}
const spanDays = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000
const shiftDate = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const exportTimestamp = (date = new Date()) => {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}
const DATE_VALUE = /^\d{4}-\d{2}-\d{2}$/
const toggle = <T,>(list: T[], value: T): T[] => (list.includes(value) ? list.filter(item => item !== value) : [...list, value])

function MultiPick<T extends string | number>(props: {
  label: string
  allLabel: string
  options: { value: T; label: string }[]
  value: T[]
  locked?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onChange: (value: T[]) => void
  testId: string
}) {
  const { open, onOpenChange } = props
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) onOpenChange(false) }
    // Pha bắt: khung ngoài chặn mousedown nổi lên để form phía dưới không tự đóng.
    document.addEventListener('mousedown', close, true)
    return () => document.removeEventListener('mousedown', close, true)
  }, [open, onOpenChange])
  const summary = props.value.length === 0 || props.value.length === props.options.length
    ? props.allLabel
    : props.options.filter(option => props.value.includes(option.value)).map(option => option.label).join(', ')
  return (
    <div className="chd-field chd-multi" ref={box} data-testid={props.testId}>
      <span className="chd-label">{props.label}</span>
      <button type="button" className="chd-select" disabled={props.locked} onClick={() => onOpenChange(!open)} title={summary}>
        <span className="chd-select-text">{summary}</span>
        {props.locked ? <Lock size={13} /> : <ChevronDown size={14} />}
      </button>
      {open && !props.locked && (
        <div className="chd-menu" role="listbox">
          {props.options.map(option => (
            <label key={String(option.value)} className="chd-check">
              <input type="checkbox" checked={props.value.includes(option.value)} onChange={() => props.onChange(toggle(props.value, option.value))} />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

export default function CampaignHistoryDataModal(props: CampaignHistoryDataModalProps) {
  if (!props.open) return null
  return createPortal(<HistoryPicker {...props} />, document.body)
}

/** Từng việc đọc của form có trạng thái riêng: đang đọc / lỗi (câu cho khách). */
type Slot = 'catalog' | 'summary' | 'page' | 'more' | 'ids' | 'export'
type SlotState = { loading: boolean; error: string }
type SendResult =
  | { kind: 'ok'; data: CampaignHistoryResponse }
  | { kind: 'stale' }
  | { kind: 'error'; code: string; message: string }
const IDLE: SlotState = { loading: false, error: '' }
const LOADING: SlotState = { loading: true, error: '' }
const SLOTS: Slot[] = ['catalog', 'summary', 'page', 'more', 'ids', 'export']
const RETRY_SLOTS = ['catalog', 'summary', 'page'] as const
type RetrySlot = (typeof RETRY_SLOTS)[number]

/** Sau "Chọn cả N": số dòng khớp, số dòng chọn được, đã cắt ở 10.000 chưa (gắn với bộ lọc lúc bấm). */
interface SelectAllInfo { key: string; matched: number; selected: number; truncated: boolean }

// Cột của bảng: rộng cố định, tên dài không làm cột khác co lại.
const DATA_COLS = [36, 200, 110, 160, 130, 200, 130, 120, 160, 130, 140]
const CUSTOMER_COLS = [36, 220, 260, 150, 100, 160, 220, 140]
const colsWidth = (cols: number[]) => cols.reduce((sum, width) => sum + width, 0)

function HistoryPicker({
  target, campaignName, campaignAccountIds, existingPhones, existingUids, onClose, onConfirm, zIndex = 5200, read = ipcRead,
}: CampaignHistoryDataModalProps) {
  const lockedAccount = target === 'zalo_message_phone' ? null : campaignAccountIds.length === 1 ? campaignAccountIds[0] : null
  const config = useMemo(() => campaignHistoryOpenConfig(target, lockedAccount), [target, lockedAccount])
  const needsAccount = config.needsAccount
  const [query, setQuery] = useState<CampaignHistoryQuery>(config.initial)
  const [catalogSearch, setCatalogSearch] = useState('')
  const [searchText, setSearchText] = useState('')
  const [accounts, setAccounts] = useState<CampaignHistoryAccount[]>([])
  const [campaigns, setCampaigns] = useState<CampaignHistoryCampaign[]>([])
  const [campaignTotal, setCampaignTotal] = useState(0)
  const [summary, setSummary] = useState<CampaignHistorySummary | null>(null)
  const [rows, setRows] = useState<CampaignHistoryRow[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [exportTruncated, setExportTruncated] = useState(false)
  // Theo khách: DB trả tổng số khách khớp bộ lọc ngay ở trang đầu.
  const [customerTotal, setCustomerTotal] = useState<number | null>(null)
  const [slots, setSlots] = useState<Record<Slot, SlotState>>(() => Object.fromEntries(SLOTS.map(slot => [slot, IDLE])) as Record<Slot, SlotState>)
  const setSlot = (slot: Slot, value: SlotState) => setSlots(current => ({ ...current, [slot]: value }))
  const [nonce, setNonce] = useState<Record<RetrySlot, number>>({ catalog: 0, summary: 0, page: 0 })
  const [selected, setSelected] = useState<Map<string, CampaignHistoryRow>>(() => new Map())
  const [selectAllInfo, setSelectAllInfo] = useState<SelectAllInfo | null>(null)
  const [step, setStep] = useState<'pick' | 'confirm'>('pick')
  const [dropUnknown, setDropUnknown] = useState(false)
  const [openMenu, setOpenMenu] = useState<string | null>(null)
  const seq = useRef<Record<string, number>>({})
  const disposed = useRef(false)
  useEffect(() => () => { disposed.current = true }, [])

  const byCustomer = query.groupBy === 'customer'
  const dedupePhone = config.dedupeBy === 'phone'
  const pageKey = JSON.stringify(query)
  const pageKeyRef = useRef(pageKey)
  pageKeyRef.current = pageKey

  // Lượt đang chạy của một việc thành cũ (bộ lọc đổi): kết quả của nó bị bỏ.
  const invalidate = (slot: Slot) => { seq.current[slot] = (seq.current[slot] ?? 0) + 1 }

  // Gửi một lượt. stale = có lượt mới hơn cùng việc / form đã đóng. Báo bận thì tự thử lại (tối đa 2 lần, cách 1,5 giây).
  const send = async (mode: CampaignHistoryMode, extra: Partial<CampaignHistoryRequest> = {}, slot: Slot = mode): Promise<SendResult> => {
    const id = (seq.current[slot] = (seq.current[slot] ?? 0) + 1)
    const current = () => !disposed.current && id === seq.current[slot]
    let result: CampaignHistoryIpcResult
    for (let attempt = 0; ; attempt++) {
      try {
        result = await read({ ...query, mode, ...extra })
      } catch {
        result = { ok: false, code: 'campaign_history_failed', message: t.error }
      }
      if (!current()) return { kind: 'stale' }
      if (result.ok || result.code !== 'campaign_history_busy' || attempt >= CAMPAIGN_HISTORY_BUSY_RETRIES) break
      await new Promise(resolve => window.setTimeout(resolve, CAMPAIGN_HISTORY_BUSY_RETRY_MS))
      if (!current()) return { kind: 'stale' }
    }
    if (!result.ok) {
      // Bị huỷ mà vẫn là lượt mới nhất (phiên đổi, tiến trình chính huỷ): báo lỗi chung, không để trống.
      if (result.code === CAMPAIGN_HISTORY_CANCELLED) return { kind: 'error', code: result.code, message: t.error }
      return { kind: 'error', code: result.code, message: result.message || campaignHistoryErrorMessage(result.code) }
    }
    const parsed = parseCampaignHistoryResponse(mode, result.data)
    if (!parsed || parsed.mode !== mode) return { kind: 'error', code: 'campaign_history_failed', message: campaignHistoryErrorMessage('campaign_history_failed') }
    return { kind: 'ok', data: parsed }
  }

  // Danh sách chiến dịch: theo tài khoản, loại, ngày, ô tìm chiến dịch.
  const catalogKey = JSON.stringify([query.accountIds, query.kinds, query.from, query.to, catalogSearch])
  useEffect(() => {
    if (needsAccount) return
    invalidate('catalog')
    setSlot('catalog', LOADING)
    const search = catalogSearch
    const timer = window.setTimeout(() => {
      void send('catalog', { catalogSearch: search }).then(res => {
        if (res.kind === 'stale') return
        if (res.kind === 'error') {
          setSlot('catalog', { loading: false, error: res.message })
          setCampaigns([])
          setCampaignTotal(0)
          return
        }
        setSlot('catalog', IDLE)
        if (res.data.mode !== 'catalog') return
        const data = res.data
        setAccounts(data.accounts)
        setCampaigns(data.campaigns)
        setCampaignTotal(data.campaignTotal)
        // Danh sách đầy đủ (không tìm, không bị cắt ở 200): bỏ chiến dịch đã chọn không còn trong phạm vi.
        if (!search && data.campaignTotal <= data.campaigns.length) {
          const inScope = new Set(data.campaigns.map(campaign => campaign.id))
          setQuery(current => {
            const kept = current.campaignIds.filter(id => inScope.has(id))
            return kept.length === current.campaignIds.length ? current : { ...current, campaignIds: kept }
          })
        }
      })
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogKey, needsAccount, nonce.catalog])

  // Số đếm: mọi bộ lọc trừ cách xem.
  const summaryKey = JSON.stringify({ ...query, groupBy: undefined })
  useEffect(() => {
    if (needsAccount) return
    invalidate('summary')
    setSlot('summary', LOADING)
    const timer = window.setTimeout(() => {
      void send('summary').then(res => {
        if (res.kind === 'stale') return
        if (res.kind === 'error') {
          setSlot('summary', { loading: false, error: res.message })
          setSummary(null)
          return
        }
        setSlot('summary', IDLE)
        if (res.data.mode === 'summary') setSummary(res.data)
      })
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summaryKey, needsAccount, nonce.summary])

  // Bảng: mọi bộ lọc. Đổi bộ lọc thì bỏ trang thêm và lượt "Chọn cả" đang chạy.
  useEffect(() => {
    if (needsAccount) return
    invalidate('page')
    invalidate('more')
    invalidate('ids')
    setSlots(current => ({ ...current, page: LOADING, more: IDLE, ids: IDLE }))
    setRows([])
    setCursor(null)
    setSelectAllInfo(null)
    setExportTruncated(false)
    setCustomerTotal(null)
    const timer = window.setTimeout(() => {
      void send('page', { limit: CAMPAIGN_HISTORY_PAGE_SIZE, cursor: null }).then(res => {
        if (res.kind === 'stale') return
        if (res.kind === 'error') {
          setSlot('page', { loading: false, error: res.message })
          setRows([])
          setCursor(null)
          setCustomerTotal(null)
          return
        }
        setSlot('page', IDLE)
        if (res.data.mode !== 'page') return
        setRows(res.data.rows)
        setCursor(res.data.cursor)
        setCustomerTotal(typeof res.data.total === 'number' ? res.data.total : null)
      })
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey, needsAccount, nonce.page])

  // Ô tìm kiếm: chờ ngừng gõ.
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(current => current.search === searchText.trim() ? current : { ...current, search: searchText.trim() }), DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [searchText])

  // Esc: đóng danh sách chọn đang mở, không thì đóng form (như nút X).
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (openMenu) { setOpenMenu(null); return }
      onCloseRef.current()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [openMenu])

  /** Đọc lại mọi việc đang lỗi (danh sách chiến dịch, số đếm, bảng). */
  const retryFailed = () => setNonce(current => {
    const next = { ...current }
    for (const slot of RETRY_SLOTS) if (slots[slot].error) next[slot] += 1
    return next
  })

  // Đổi cách xem thì bỏ chọn (khoá dòng khác nhau giữa theo data và theo khách).
  const setGroupBy = (groupBy: 'data' | 'customer') => {
    if (groupBy === query.groupBy) return
    setSelected(new Map())
    setQuery(current => ({ ...current, groupBy, minDaysSinceLast: null, maxSends: null, friend: null }))
  }

  const loadMore = async () => {
    if (!cursor || slots.page.loading || slots.more.loading) return
    setSlot('more', LOADING)
    const res = await send('page', { limit: CAMPAIGN_HISTORY_PAGE_SIZE, cursor }, 'more')
    if (res.kind === 'stale') return
    if (res.kind === 'error') { setSlot('more', { loading: false, error: res.message }); return }
    setSlot('more', IDLE)
    if (res.data.mode !== 'page') return
    const data = res.data
    setRows(current => {
      const seen = new Set(current.map(row => row.key))
      return [...current, ...data.rows.filter(row => !seen.has(row.key))]
    })
    setCursor(data.cursor)
  }

  const selectable = (row: CampaignHistoryRow) => campaignHistorySelectable(config, row)

  // "Chọn cả N": một lượt ids, thay toàn bộ lựa chọn bằng các dòng chọn được.
  const selectAll = async () => {
    if (slots.ids.loading || slots.export.loading) return
    const key = pageKey
    setSlot('ids', LOADING)
    const res = await send('ids', {}, 'ids')
    if (res.kind === 'stale') return
    if (res.kind === 'error') { setSlot('ids', { loading: false, error: res.message }); return }
    setSlot('ids', IDLE)
    if (res.data.mode !== 'ids' || key !== pageKeyRef.current) return
    const pickable = res.data.rows.filter(selectable)
    setSelected(new Map(pickable.map(row => [row.key, row])))
    setSelectAllInfo({ key, matched: res.data.rows.length, selected: pickable.length, truncated: res.data.truncated })
    if (typeof res.data.total === 'number') setCustomerTotal(res.data.total)
  }

  // Xuất Excel: mọi dòng khớp bộ lọc (chế độ ids, tối đa CAMPAIGN_HISTORY_MAX_ROWS), cột như bảng đang xem.
  const exportExcel = async () => {
    if (slots.export.loading || slots.ids.loading) return
    setSlot('export', LOADING)
    const res = await send('ids', {}, 'export')
    if (res.kind === 'stale') return
    if (res.kind === 'error') { setSlot('export', { loading: false, error: res.message }); return }
    setSlot('export', IDLE)
    if (res.data.mode !== 'ids') return
    const data = res.data
    setExportTruncated(data.truncated)
    const resultText = (row: CampaignHistoryRow) => `${t.resultLabel[row.result] ?? row.result}${row.code ? ` (${row.code})` : ''}`
    const engagementText = (row: CampaignHistoryRow) => row.engagement.filter(item => item !== 'none').map(item => t.engagementLabel[item as CampaignHistoryEngagement]).join(', ')
    const matrix: string[][] = byCustomer
      ? [
          [t.col.customer, t.col.phone, t.col.uid, t.friend, t.col.lastSent, t.col.sends, t.col.lastResult, t.col.lastCampaign, t.col.engagement],
          ...data.rows.map(row => [
            row.name,
            row.phone,
            row.uid,
            row.isFriend === true ? t.friendYes : row.isFriend === false ? t.friendNo : '',
            formatDateTime(row.lastAt),
            row.sends != null ? String(row.sends) : '',
            resultText(row),
            (row.campaignCount ?? 1) > 1 ? `${row.campaignName} (${t.moreCampaigns((row.campaignCount ?? 1) - 1)})` : row.campaignName,
            engagementText(row),
          ]),
        ]
      : [
          [t.col.name, t.col.phone, t.col.uid, t.col.account, t.col.campaign, t.col.kind, t.col.status, t.col.result, t.col.last, t.col.engagement],
          ...data.rows.map(row => [
            row.name,
            row.phone,
            row.uid,
            accountName(row.accountId),
            row.campaignName,
            kindLabel(row.campaignKind),
            row.dataStatus,
            resultText(row),
            formatDateTime(row.lastAt),
            engagementText(row),
          ]),
        ]
    writeFile(createImportMatrixWorkbook(matrix.map(line => line.map(value => String(value ?? ''))), 'Data'), `chien-dich-cu-${exportTimestamp()}.xlsx`)
  }

  const toggleRow = (row: CampaignHistoryRow) => {
    if (!selectable(row)) return
    setSelectAllInfo(null)
    setSelected(current => {
      const next = new Map(current)
      if (next.has(row.key)) next.delete(row.key)
      else next.set(row.key, row)
      return next
    })
  }
  const pageSelectable = rows.filter(selectable)
  const pageAllSelected = pageSelectable.length > 0 && pageSelectable.every(row => selected.has(row.key))
  const togglePage = () => {
    setSelectAllInfo(null)
    setSelected(current => {
      const next = new Map(current)
      if (pageAllSelected) pageSelectable.forEach(row => next.delete(row.key))
      else pageSelectable.forEach(row => next.set(row.key, row))
      return next
    })
  }
  const clearSelection = () => { setSelected(new Map()); setSelectAllInfo(null) }

  // Kết quả: luôn còn ít nhất một ô được tick (ô cuối cùng bị khoá).
  const tickedResults = query.results.filter(result => !config.disabledResults.includes(result))
  const toggleResult = (result: CampaignHistoryResult) => setQuery(current => {
    const next = toggle(current.results, result)
    if (!next.some(item => !config.disabledResults.includes(item))) return current
    return { ...current, results: next }
  })

  const setDates = (from: string, to: string, changed: 'from' | 'to') => {
    // Ô ngày gõ dở (năm 5 chữ số, chưa đủ ngày) thì bỏ qua, không gửi khoảng ngày sai.
    if (!DATE_VALUE.test(from) || !DATE_VALUE.test(to)) return
    let nextFrom = from
    let nextTo = to
    if (spanDays(nextFrom, nextTo) < 0) {
      if (changed === 'from') nextTo = nextFrom
      else nextFrom = nextTo
    }
    if (spanDays(nextFrom, nextTo) >= CAMPAIGN_HISTORY_MAX_DAYS) {
      if (changed === 'from') nextTo = shiftDate(nextFrom, CAMPAIGN_HISTORY_MAX_DAYS - 1)
      else nextFrom = shiftDate(nextTo, -(CAMPAIGN_HISTORY_MAX_DAYS - 1))
    }
    setQuery(current => ({ ...current, from: nextFrom, to: nextTo, campaignIds: [] }))
  }

  const accountName = (id: number) => {
    const account = accounts.find(item => item.id === id)
    if (!account) return `#${id}`
    return account.deleted ? `${account.name} ${t.deletedAccount}` : account.name
  }
  const kindLabel = (kind: string) => t.kindLabel[kind as CampaignHistoryKind] || kind

  const plan = useMemo(() => step !== 'confirm' ? null : planCampaignHistoryAdd(
    target,
    [...selected.values()].map(row => ({ name: row.name, phone: row.phone, uid: row.uid, accountId: row.accountId, result: row.result })),
    campaignAccountIds,
    { phones: existingPhones, uids: existingUids },
    { dropUnknown },
  ), [step, selected, target, campaignAccountIds, existingPhones, existingUids, dropUnknown])

  const confirm = () => {
    if (!plan || plan.rows.length === 0) return
    // UID gốc theo đúng thứ tự của bước xác nhận: dòng đầu tiên còn giữ của mỗi SĐT.
    const sourceUid = new Map<string, string>()
    if (dedupePhone) {
      for (const row of selected.values()) {
        if (dropUnknown && row.result === 'unknown') continue
        const phone = normalizeCampaignHistoryPhone(row.phone)
        if (phone && !sourceUid.has(phone)) sourceUid.set(phone, campaignHistoryUidKey(row.uid))
      }
    }
    onConfirm(plan.rows.map(row => ({ ...row, sourceUid: dedupePhone ? sourceUid.get(row.phone) ?? '' : row.uid })))
  }

  const results = summary?.results
  const selectedCount = selected.size
  const unknownSelected = [...selected.values()].filter(row => row.result === 'unknown').length
  const kindOptions = CAMPAIGN_HISTORY_KINDS.map(kind => ({ value: kind, label: t.kindLabel[kind] }))
  const accountOptions = accounts.map(account => ({ value: account.id, label: account.deleted ? `${account.name} ${t.deletedAccount}` : account.name }))
  // N = số data (theo data) / số khách (theo khách) khớp bộ lọc.
  const selectAllCount = byCustomer
    ? (customerTotal != null ? customerTotal : cursor ? null : rows.length)
    : campaignHistoryFilterCount(summary, query)
  const selectAllLabel = selectAllCount ? (byCustomer ? t.selectAllCustomers(selectAllCount) : t.selectAll(selectAllCount)) : ''
  const selectAllBusy = slots.page.loading || (!byCustomer && slots.summary.loading) || slots.export.loading
  // Lý do: lý do đã tick mà số đếm không còn trả về vẫn hiện (số 0) để bỏ tick được.
  const codeList = summary
    ? [...summary.codes, ...query.codes.filter(code => !summary.codes.some(item => item.code === code)).map(code => ({ code, title: '', count: 0 }))]
    : query.codes.map(code => ({ code, title: '', count: null as number | null }))
  // Một câu lỗi chỉ hiện một lần (bảng, số đếm, danh sách chiến dịch thường báo cùng một câu).
  const pageError = slots.page.error
  const summaryError = slots.summary.error && slots.summary.error !== pageError ? slots.summary.error : ''
  const catalogError = slots.catalog.error && slots.catalog.error !== pageError && slots.catalog.error !== slots.summary.error ? slots.catalog.error : ''
  const retryButton = <button type="button" className="btn btn-secondary btn-sm chd-retry" onClick={retryFailed}>{t.retry}</button>
  const cols = byCustomer ? CUSTOMER_COLS : DATA_COLS

  return (
    <div className="modal-overlay chd-overlay" style={{ zIndex }} onMouseDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
      <div className="modal chd-modal" role="dialog" aria-label={t.title} onKeyDown={event => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="modal-title">{step === 'confirm' ? t.confirmTitle : t.title}</div>
            <div className="chd-subtitle" title={campaignName}>{t.addingTo(campaignName)}</div>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} title={t.cancel}><X size={18} /></button>
        </div>

        {needsAccount ? (
          <div className="modal-body"><div className="chd-error" role="alert">{t.needAccount}</div></div>
        ) : step === 'confirm' && plan ? (
          <div className="modal-body chd-confirm" data-testid="chd-confirm">
            <ul className="chd-confirm-lines">
              <li>{t.confirmSelected(plan.selected)}</li>
              {plan.missing > 0 && <li>{t.confirmMissing(plan.missing, dedupePhone ? t.col.phone : t.col.uid)}</li>}
              {plan.duplicates > 0 && <li>{t.confirmDuplicate(plan.duplicates)}</li>}
              {plan.existing > 0 && <li>{t.confirmExisting(plan.existing)}</li>}
              {plan.otherAccount > 0 && <li>{t.confirmOtherAccount(plan.otherAccount)}</li>}
              {dedupePhone && campaignAccountIds.length === 1 && plan.withUid > 0 && <li>{t.confirmWithUid(plan.withUid)}</li>}
              {dedupePhone && campaignAccountIds.length === 1 && plan.phoneOnly > 0 && <li>{t.confirmPhoneOnly(plan.phoneOnly)}</li>}
              <li className="chd-confirm-add"><strong>{t.confirmAdd(plan.rows.length)}</strong></li>
            </ul>
            {plan.unknown > 0 && (
              <div className="chd-warning" role="alert">
                <AlertTriangle size={15} />
                <span>{t.confirmUnknown(plan.unknown)}</span>
                <label className="chd-check">
                  <input type="checkbox" checked={dropUnknown} onChange={event => setDropUnknown(event.target.checked)} />
                  <span>{t.dropUnknown}</span>
                </label>
              </div>
            )}
            {plan.overLimit && <div className="chd-note">{t.confirmLimit}</div>}
          </div>
        ) : (
          <div className="modal-body chd-body">
            <div className="chd-filters">
              <MultiPick testId="chd-accounts" label={t.accounts} allLabel={lockedAccount ? accountName(lockedAccount) : t.allAccounts}
                options={accountOptions} value={query.accountIds} locked={config.lockedAccountId !== null}
                open={openMenu === 'accounts'} onOpenChange={open => setOpenMenu(open ? 'accounts' : null)}
                onChange={accountIds => setQuery(current => ({ ...current, accountIds, campaignIds: [] }))} />
              <MultiPick testId="chd-kinds" label={t.kinds} allLabel={query.kinds.length === 1 ? t.kindLabel[query.kinds[0]] : kindOptions.map(o => o.label).join(', ')}
                options={kindOptions} value={query.kinds} locked={config.lockKinds}
                open={openMenu === 'kinds'} onOpenChange={open => setOpenMenu(open ? 'kinds' : null)}
                onChange={kinds => setQuery(current => ({ ...current, kinds: kinds.length ? kinds : [...CAMPAIGN_HISTORY_KINDS], campaignIds: [] }))} />
              <label className="chd-field" title={t.dateHint}>
                <span className="chd-label">{t.from}</span>
                <input type="date" className="chd-input" value={query.from} max={campaignHistoryToday()} onChange={event => setDates(event.target.value, query.to, 'from')} />
              </label>
              <label className="chd-field" title={t.dateHint}>
                <span className="chd-label">{t.to}</span>
                <input type="date" className="chd-input" value={query.to} max={campaignHistoryToday()} onChange={event => setDates(query.from, event.target.value, 'to')} />
              </label>
              <label className="chd-field chd-search">
                <span className="chd-label">{t.search}</span>
                <span className="chd-input-icon"><Search size={14} />
                  <input type="search" className="chd-input" value={searchText} placeholder={t.search} maxLength={CAMPAIGN_HISTORY_MAX_SEARCH} onChange={event => setSearchText(event.target.value)} />
                </span>
              </label>
              {config.allowGroupByCustomer && (
                <div className="chd-toggle" role="group">
                  <button type="button" className={byCustomer ? 'active' : ''} onClick={() => setGroupBy('customer')}>{t.byCustomer}</button>
                  <button type="button" className={!byCustomer ? 'active' : ''} onClick={() => setGroupBy('data')}>{t.byData}</button>
                </div>
              )}
            </div>
            <div className="chd-main">
              <aside className="chd-side">
                <section data-testid="chd-campaigns">
                  <h4>{t.campaigns}</h4>
                  <input type="search" className="chd-input" placeholder={t.campaignSearch} value={catalogSearch} maxLength={CAMPAIGN_HISTORY_MAX_SEARCH} onChange={event => setCatalogSearch(event.target.value)} />
                  <label className="chd-check">
                    <input type="checkbox" checked={query.campaignIds.length === 0} onChange={() => setQuery(current => ({ ...current, campaignIds: [] }))} />
                    <span>{t.allCampaigns(campaignTotal)}</span>
                  </label>
                  <div className="chd-campaign-list">
                    {slots.catalog.loading && campaigns.length === 0 && <div className="chd-muted">{t.loading}</div>}
                    {catalogError && <div className="chd-error chd-error-small" role="alert">{catalogError} {retryButton}</div>}
                    {campaigns.map(campaign => (
                      <label key={campaign.id} className="chd-check chd-campaign" title={campaign.name}>
                        <input type="checkbox" checked={query.campaignIds.includes(campaign.id)}
                          disabled={!query.campaignIds.includes(campaign.id) && query.campaignIds.length >= CAMPAIGN_HISTORY_MAX_CAMPAIGNS}
                          onChange={() => setQuery(current => ({ ...current, campaignIds: toggle(current.campaignIds, campaign.id) }))} />
                        <span>
                          <span className="chd-campaign-name">{campaign.name}</span>
                          <span className="chd-muted">{accountName(campaign.accountId)} · {formatDate(campaign.createdAt)} · {nf(campaign.size)}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {campaignTotal > campaigns.length && <div className="chd-note">{t.campaignLimit}</div>}
                </section>
                <section data-testid="chd-results">
                  <h4>{t.results}</h4>
                  {CAMPAIGN_HISTORY_RESULTS.map(result => {
                    const off = config.disabledResults.includes(result)
                    const last = tickedResults.length === 1 && tickedResults[0] === result
                    return (
                      <label key={result} className={`chd-check chd-tone-${campaignHistoryResultTone(result)}`}>
                        <input type="checkbox" disabled={off || last} checked={!off && query.results.includes(result)}
                          onChange={() => toggleResult(result)} />
                        <span>{t.resultLabel[result]}</span>
                        <span className="chd-count">{results ? nf(results[result] ?? 0) : slots.summary.loading ? '…' : ''}</span>
                        {result === 'unknown' && <span className="chd-hint" title={t.unknownWarning}><AlertTriangle size={12} /></span>}
                      </label>
                    )
                  })}
                  {slots.summary.loading && <div className="chd-muted">{t.partial}</div>}
                  {summaryError && <div className="chd-error chd-error-small" role="alert">{summaryError} {retryButton}</div>}
                </section>
                <section data-testid="chd-codes">
                  <h4>{t.codes}</h4>
                  {codeList.map(code => (
                    <label key={code.code} className="chd-check" title={code.title}>
                      <input type="checkbox" checked={query.codes.includes(code.code)} onChange={() => setQuery(current => ({ ...current, codes: toggle(current.codes, code.code) }))} />
                      <span>{code.code} {code.title}</span>
                      <span className="chd-count">{code.count != null ? nf(code.count) : ''}</span>
                    </label>
                  ))}
                </section>
                <section data-testid="chd-engagements">
                  <h4>{t.engagements}</h4>
                  {CAMPAIGN_HISTORY_ENGAGEMENTS.map(engagement => (
                    <label key={engagement} className="chd-check">
                      <input type="checkbox" checked={query.engagements.includes(engagement)}
                        onChange={() => setQuery(current => ({ ...current, engagements: toggle(current.engagements, engagement) }))} />
                      <span>{t.engagementLabel[engagement]}</span>
                    </label>
                  ))}
                  <div className="chd-note">{t.engagementGap}</div>
                </section>
                <section>
                  <label className="chd-check">
                    <input type="checkbox" checked={query.requirePhone} disabled={config.lockRequirePhone}
                      onChange={() => setQuery(current => ({ ...current, requirePhone: !current.requirePhone }))} />
                    <span>{t.hasPhone}</span>{config.lockRequirePhone && <Lock size={12} />}
                  </label>
                  <label className="chd-check">
                    <input type="checkbox" checked={query.requireUid} disabled={config.lockRequireUid}
                      onChange={() => setQuery(current => ({ ...current, requireUid: !current.requireUid }))} />
                    <span>{t.hasUid}</span>{config.lockRequireUid && <Lock size={12} />}
                  </label>
                </section>
                {byCustomer && (
                  <section data-testid="chd-customer-filters">
                    <label className="chd-field">
                      <span className="chd-label">{t.minDays}</span>
                      <span className="chd-inline"><input type="text" inputMode="numeric" pattern="[0-9]*"
                        data-testid="chd-min-days" className="chd-input chd-number" value={query.minDaysSinceLast ?? ''}
                        onChange={event => {
                          const minDaysSinceLast = campaignHistoryNumberInput(event.target.value, CAMPAIGN_HISTORY_CUSTOMER_MAX_DAYS)
                          setQuery(current => ({ ...current, minDaysSinceLast }))
                        }} /> {t.days}</span>
                    </label>
                    <label className="chd-field">
                      <span className="chd-label">{t.maxSends}</span>
                      <span className="chd-inline"><input type="text" inputMode="numeric" pattern="[0-9]*"
                        data-testid="chd-max-sends" className="chd-input chd-number" value={query.maxSends ?? ''}
                        onChange={event => {
                          const maxSends = campaignHistoryNumberInput(event.target.value, CAMPAIGN_HISTORY_CUSTOMER_MAX_SENDS)
                          setQuery(current => ({ ...current, maxSends }))
                        }} /> {t.times}</span>
                    </label>
                    <div className="chd-field">
                      <span className="chd-label">{t.friend}</span>
                      {([[null, t.friendAny], ['yes', t.friendYes], ['no', t.friendNo]] as const).map(([value, label]) => (
                        <label key={String(value)} className="chd-check">
                          <input type="radio" name="chd-friend" checked={query.friend === value} onChange={() => setQuery(current => ({ ...current, friend: value }))} />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </section>
                )}
              </aside>
              <div className="chd-table-wrap">
                <table className="chd-table" data-testid="chd-table" style={{ width: colsWidth(cols) }}>
                  <colgroup>{cols.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
                  <thead>
                    <tr>
                      <th><input type="checkbox" aria-label={t.selectAll(rows.length)} checked={pageAllSelected} disabled={!pageSelectable.length} onChange={togglePage} /></th>
                      {(byCustomer
                        ? [t.col.customer, `${t.col.phone} · ${t.col.uid}`, t.col.lastSent, t.col.sends, t.col.lastResult, t.col.lastCampaign, t.col.engagement]
                        : [t.col.name, t.col.phone, t.col.uid, t.col.account, t.col.campaign, t.col.kind, t.col.status, t.col.result, t.col.last, t.col.engagement]
                      ).map(header => <th key={header} title={header}>{header}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(row => {
                      const can = selectable(row)
                      const resultLine = `${t.resultLabel[row.result] ?? row.result}${row.code ? ` (${row.code})` : ''}`
                      const result = (
                        <span className={`chd-result chd-tone-${campaignHistoryResultTone(row.result)}`}>{resultLine}</span>
                      )
                      const resultTitle = row.codeTitle ? `${resultLine}: ${row.codeTitle}` : resultLine
                      const engagement = row.engagement.filter(item => item !== 'none').map(item => t.engagementLabel[item as CampaignHistoryEngagement]).join(', ')
                      return (
                        <tr key={row.key} className={(selected.has(row.key) ? 'selected ' : '') + (can ? '' : 'disabled')} onClick={() => toggleRow(row)}>
                          <td><input type="checkbox" checked={selected.has(row.key)} disabled={!can} onChange={() => toggleRow(row)} onClick={event => event.stopPropagation()} /></td>
                          {byCustomer ? (
                            <>
                              <td title={row.name}>{row.name}{row.isFriend === true && <span className="chd-tag">{t.friendYes}</span>}</td>
                              <td title={[row.phone, row.uid].filter(Boolean).join(' · ')}>{[row.phone, row.uid].filter(Boolean).join(' · ')}</td>
                              <td>{formatDateTime(row.lastAt)}{row.lastAt && <div className="chd-muted">{t.daysAgo(daysSince(row.lastAt) ?? 0)}</div>}</td>
                              <td>{row.sends != null ? nf(row.sends) : ''}</td>
                              <td title={resultTitle}>{result}</td>
                              <td title={row.campaignName}>{row.campaignName}{(row.campaignCount ?? 1) > 1 && <div className="chd-muted">{t.moreCampaigns((row.campaignCount ?? 1) - 1)}</div>}</td>
                              <td title={engagement}>{engagement}</td>
                            </>
                          ) : (
                            <>
                              <td title={row.name}>{row.name}</td><td>{row.phone}</td><td className="chd-mono" title={row.uid}>{row.uid}</td>
                              <td title={accountName(row.accountId)}>{accountName(row.accountId)}</td>
                              <td title={row.campaignName}>{row.campaignName}</td><td>{kindLabel(row.campaignKind)}</td><td>{row.dataStatus}</td>
                              <td title={resultTitle}>{result}</td>
                              <td>{formatDateTime(row.lastAt)}</td><td title={engagement}>{engagement}</td>
                            </>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {slots.page.loading && <div className="chd-muted chd-center">{t.loading}</div>}
                {!slots.page.loading && pageError && <div className="chd-error" role="alert">{pageError} {retryButton}</div>}
                {!slots.page.loading && !pageError && rows.length === 0 && <div className="chd-muted chd-center">{t.empty}</div>}
                {!slots.page.loading && !pageError && cursor && (
                  <div className="chd-center">
                    <button type="button" className="btn btn-secondary btn-sm" disabled={slots.more.loading} onClick={() => void loadMore()}>
                      {slots.more.loading ? t.loading : t.loadMore}
                    </button>
                    {slots.more.error && <div className="chd-error chd-error-small" role="alert">{slots.more.error}</div>}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="modal-footer chd-footer">
          {step === 'pick' && !needsAccount && (
            <>
              <span className="chd-selected" data-testid="chd-selected">{t.selected(selectedCount)}</span>
              {unknownSelected > 0 && <span className="chd-warn-inline" title={t.unknownWarning}><AlertTriangle size={13} /> {t.resultLabel.unknown}: {nf(unknownSelected)}</span>}
              {(selectAllInfo?.truncated || exportTruncated) && <span className="chd-note">{t.truncated}</span>}
              {selectAllInfo && selectAllInfo.matched > selectAllInfo.selected && (
                <span className="chd-note" data-testid="chd-skipped">{t.selectAllSkipped(selectAllInfo.matched - selectAllInfo.selected)}</span>
              )}
              {selectedCount > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={clearSelection}>{t.clear}</button>}
              {selectAllLabel && (
                <button type="button" className="btn btn-secondary btn-sm" disabled={slots.ids.loading || selectAllBusy} onClick={() => void selectAll()}>
                  {slots.ids.loading ? t.loading : selectAllLabel}
                </button>
              )}
              {slots.ids.error && <span className="chd-error chd-error-inline" role="alert">{slots.ids.error}</span>}
              <span className="chd-spacer" />
              {slots.export.error && <span className="chd-error chd-error-inline" role="alert">{slots.export.error}</span>}
              <button type="button" className="btn btn-secondary btn-sm" data-testid="chd-export"
                disabled={slots.export.loading || slots.ids.loading || slots.page.loading || rows.length === 0} onClick={() => void exportExcel()}>
                <Download size={14} /> {slots.export.loading ? t.loading : t.exportExcel}
              </button>
              <button type="button" className="btn btn-secondary" onClick={onClose}>{t.cancel}</button>
              <button type="button" className="btn btn-primary" disabled={selectedCount === 0} onClick={() => { setDropUnknown(false); setStep('confirm') }}>{t.continue}</button>
            </>
          )}
          {step === 'confirm' && (
            <>
              <span className="chd-spacer" />
              <button type="button" className="btn btn-secondary" onClick={() => setStep('pick')}>{t.back}</button>
              <button type="button" className="btn btn-primary" disabled={!plan || plan.rows.length === 0} onClick={confirm}>{t.add}</button>
            </>
          )}
          {needsAccount && <button type="button" className="btn btn-secondary" onClick={onClose}>{t.cancel}</button>}
        </div>
      </div>
    </div>
  )
}
