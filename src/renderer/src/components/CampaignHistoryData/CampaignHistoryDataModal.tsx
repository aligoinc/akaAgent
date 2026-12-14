import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ChevronDown, Download, Lock, Search, X } from 'lucide-react'
import { writeFile } from 'xlsx'
import {
  CAMPAIGN_HISTORY_BUSY_RETRIES,
  CAMPAIGN_HISTORY_BUSY_RETRY_MS,
  CAMPAIGN_HISTORY_ENGAGEMENTS,
  CAMPAIGN_HISTORY_KINDS,
  CAMPAIGN_HISTORY_MAX_CAMPAIGNS,
  CAMPAIGN_HISTORY_MAX_DAYS,
  CAMPAIGN_HISTORY_PAGE_SIZE,
  CAMPAIGN_HISTORY_RESULTS,
  campaignHistoryCount as nf,
  campaignHistoryOpenConfig,
  campaignHistoryResultTone,
  campaignHistoryText as t,
  campaignHistoryUidKey,
  normalizeCampaignHistoryPhone,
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
const toggle = <T,>(list: T[], value: T): T[] => (list.includes(value) ? list.filter(item => item !== value) : [...list, value])

function MultiPick<T extends string | number>(props: {
  label: string
  allLabel: string
  options: { value: T; label: string }[]
  value: T[]
  locked?: boolean
  onChange: (value: T[]) => void
  testId: string
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false) }
    // Pha bắt: khung ngoài chặn mousedown nổi lên để form phía dưới không tự đóng.
    document.addEventListener('mousedown', close, true)
    return () => document.removeEventListener('mousedown', close, true)
  }, [open])
  const summary = props.value.length === 0 || props.value.length === props.options.length
    ? props.allLabel
    : props.options.filter(option => props.value.includes(option.value)).map(option => option.label).join(', ')
  return (
    <div className="chd-field chd-multi" ref={box} data-testid={props.testId}>
      <span className="chd-label">{props.label}</span>
      <button type="button" className="chd-select" disabled={props.locked} onClick={() => setOpen(current => !current)} title={summary}>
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
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [summary, setSummary] = useState<CampaignHistorySummary | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [rows, setRows] = useState<CampaignHistoryRow[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [pageLoading, setPageLoading] = useState(false)
  const [selectAllLoading, setSelectAllLoading] = useState(false)
  const [exportLoading, setExportLoading] = useState(false)
  const [exportTruncated, setExportTruncated] = useState(false)
  // Theo khách: DB trả tổng số khách khớp bộ lọc ngay ở trang đầu.
  const [customerTotal, setCustomerTotal] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Map<string, CampaignHistoryRow>>(() => new Map())
  const [truncated, setTruncated] = useState(false)
  const [step, setStep] = useState<'pick' | 'confirm'>('pick')
  const [dropUnknown, setDropUnknown] = useState(false)
  const seq = useRef<Record<string, number>>({})
  const disposed = useRef(false)
  useEffect(() => () => { disposed.current = true }, [])

  const byCustomer = query.groupBy === 'customer'
  const dedupePhone = config.dedupeBy === 'phone'

  // Ô đang quay của từng việc: lượt lỗi (không phải bị huỷ) thì tắt, không để quay mãi.
  const loadingSetters: Record<string, (value: boolean) => void> = { catalog: setCatalogLoading, summary: setSummaryLoading, page: setPageLoading }

  // Gửi một lượt; trả null khi lượt đã cũ (có lượt mới hơn cùng việc) hoặc bị huỷ. Báo bận thì tự thử lại (tối đa 2 lần, cách 1,5 giây).
  const send = async (mode: CampaignHistoryMode, extra: Partial<CampaignHistoryRequest> = {}, slot: string = mode): Promise<CampaignHistoryResponse | null> => {
    const id = (seq.current[slot] = (seq.current[slot] ?? 0) + 1)
    const current = () => !disposed.current && id === seq.current[slot]
    let result: CampaignHistoryIpcResult
    for (let attempt = 0; ; attempt++) {
      try {
        result = await read({ ...query, mode, ...extra })
      } catch {
        result = { ok: false, code: 'campaign_history_failed', message: t.error }
      }
      if (!current()) return null
      if (result.ok || result.code !== 'campaign_history_busy' || attempt >= CAMPAIGN_HISTORY_BUSY_RETRIES) break
      await new Promise(resolve => window.setTimeout(resolve, CAMPAIGN_HISTORY_BUSY_RETRY_MS))
      if (!current()) return null
    }
    if (!result.ok) {
      if (result.code !== CAMPAIGN_HISTORY_CANCELLED) {
        setError(result.message || t.error)
        loadingSetters[slot]?.(false)
      }
      return null
    }
    return result.data
  }

  // Danh sách chiến dịch: theo tài khoản, loại, ngày, ô tìm chiến dịch.
  const catalogKey = JSON.stringify([query.accountIds, query.kinds, query.from, query.to, catalogSearch])
  useEffect(() => {
    if (needsAccount) return
    setCatalogLoading(true)
    const timer = window.setTimeout(() => {
      void send('catalog', { catalogSearch }).then(data => {
        if (!data) return
        setCatalogLoading(false)
        if (data.mode !== 'catalog') return
        setAccounts(data.accounts)
        setCampaigns(data.campaigns)
        setCampaignTotal(data.campaignTotal)
      })
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogKey, needsAccount])

  // Số đếm: mọi bộ lọc trừ cách xem.
  const summaryKey = JSON.stringify({ ...query, groupBy: undefined })
  useEffect(() => {
    if (needsAccount) return
    setSummaryLoading(true)
    const timer = window.setTimeout(() => {
      void send('summary').then(data => {
        if (!data) return
        setSummaryLoading(false)
        if (data.mode === 'summary') setSummary(data)
      })
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summaryKey, needsAccount])

  // Bảng: mọi bộ lọc.
  const pageKey = JSON.stringify(query)
  useEffect(() => {
    if (needsAccount) return
    setPageLoading(true)
    setRows([])
    setCursor(null)
    setTruncated(false)
    setExportTruncated(false)
    setCustomerTotal(null)
    const timer = window.setTimeout(() => {
      void send('page', { limit: CAMPAIGN_HISTORY_PAGE_SIZE, cursor: null }).then(data => {
        if (!data) return
        setPageLoading(false)
        if (data.mode !== 'page') return
        setError('')
        setRows(data.rows)
        setCursor(data.cursor)
        setCustomerTotal(typeof data.total === 'number' ? data.total : null)
      })
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey, needsAccount])

  // Ô tìm kiếm: chờ ngừng gõ.
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(current => current.search === searchText.trim() ? current : { ...current, search: searchText.trim() }), DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [searchText])

  // Đổi cách xem thì bỏ chọn (khoá dòng khác nhau giữa theo data và theo khách).
  const setGroupBy = (groupBy: 'data' | 'customer') => {
    if (groupBy === query.groupBy) return
    setSelected(new Map())
    setQuery(current => ({ ...current, groupBy, minDaysSinceLast: null, maxSends: null, friend: null }))
  }

  const loadMore = async () => {
    if (!cursor || pageLoading) return
    setPageLoading(true)
    const data = await send('page', { limit: CAMPAIGN_HISTORY_PAGE_SIZE, cursor })
    if (!data) return
    setPageLoading(false)
    if (data.mode !== 'page') return
    setRows(current => {
      const seen = new Set(current.map(row => row.key))
      return [...current, ...data.rows.filter(row => !seen.has(row.key))]
    })
    setCursor(data.cursor)
  }

  const selectable = (row: CampaignHistoryRow) => !config.disabledResults.includes(row.result) &&
    (dedupePhone ? !!normalizeCampaignHistoryPhone(row.phone) : !!campaignHistoryUidKey(row.uid))

  const selectAll = async () => {
    setSelectAllLoading(true)
    const data = await send('ids')
    setSelectAllLoading(false)
    if (!data || data.mode !== 'ids') return
    setError('')
    setSelected(new Map(data.rows.filter(selectable).map(row => [row.key, row])))
    setTruncated(data.truncated)
    if (typeof data.total === 'number') setCustomerTotal(data.total)
  }

  // Xuất Excel: mọi dòng khớp bộ lọc (chế độ ids, tối đa CAMPAIGN_HISTORY_MAX_ROWS), cột như bảng đang xem.
  const exportExcel = async () => {
    setExportLoading(true)
    const data = await send('ids', {}, 'export')
    setExportLoading(false)
    if (!data || data.mode !== 'ids') return
    setError('')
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
    setSelected(current => {
      const next = new Map(current)
      if (next.has(row.key)) next.delete(row.key)
      else next.set(row.key, row)
      return next
    })
  }
  const pageSelectable = rows.filter(selectable)
  const pageAllSelected = pageSelectable.length > 0 && pageSelectable.every(row => selected.has(row.key))
  const togglePage = () => setSelected(current => {
    const next = new Map(current)
    if (pageAllSelected) pageSelectable.forEach(row => next.delete(row.key))
    else pageSelectable.forEach(row => next.set(row.key, row))
    return next
  })

  const setDates = (from: string, to: string, changed: 'from' | 'to') => {
    if (!from || !to) return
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
    { phones: existingPhones.map(normalizeCampaignHistoryPhone).filter(Boolean), uids: existingUids.map(uid => String(uid || '').trim()).filter(Boolean) },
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
        if (phone && !sourceUid.has(phone)) sourceUid.set(phone, String(row.uid || '').trim())
      }
    }
    onConfirm(plan.rows.map(row => ({ ...row, sourceUid: dedupePhone ? sourceUid.get(row.phone) ?? '' : row.uid })))
  }

  const results = summary?.results
  const selectedCount = selected.size
  const unknownSelected = [...selected.values()].filter(row => row.result === 'unknown').length
  const kindOptions = CAMPAIGN_HISTORY_KINDS.map(kind => ({ value: kind, label: t.kindLabel[kind] }))
  const accountOptions = accounts.map(account => ({ value: account.id, label: account.deleted ? `${account.name} ${t.deletedAccount}` : account.name }))
  const selectAllLabel = byCustomer
    ? (customerTotal != null ? t.selectAllCustomers(customerTotal) : cursor ? '' : t.selectAllCustomers(rows.filter(selectable).length))
    : t.selectAll(summary?.total ?? 0)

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
                onChange={accountIds => setQuery(current => ({ ...current, accountIds, campaignIds: [] }))} />
              <MultiPick testId="chd-kinds" label={t.kinds} allLabel={query.kinds.length === 1 ? t.kindLabel[query.kinds[0]] : kindOptions.map(o => o.label).join(', ')}
                options={kindOptions} value={query.kinds} locked={config.lockKinds}
                onChange={kinds => setQuery(current => ({ ...current, kinds: kinds.length ? kinds : [...CAMPAIGN_HISTORY_KINDS], campaignIds: [] }))} />
              <label className="chd-field" title={t.dateHint}>
                <span className="chd-label">{t.from}</span>
                <input type="date" className="chd-input" value={query.from} onChange={event => setDates(event.target.value, query.to, 'from')} />
              </label>
              <label className="chd-field" title={t.dateHint}>
                <span className="chd-label">{t.to}</span>
                <input type="date" className="chd-input" value={query.to} onChange={event => setDates(query.from, event.target.value, 'to')} />
              </label>
              <label className="chd-field chd-search">
                <span className="chd-label">{t.search}</span>
                <span className="chd-input-icon"><Search size={14} />
                  <input type="search" className="chd-input" value={searchText} placeholder={t.search} onChange={event => setSearchText(event.target.value)} />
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
                  <input type="search" className="chd-input" placeholder={t.campaignSearch} value={catalogSearch} onChange={event => setCatalogSearch(event.target.value)} />
                  <label className="chd-check">
                    <input type="checkbox" checked={query.campaignIds.length === 0} onChange={() => setQuery(current => ({ ...current, campaignIds: [] }))} />
                    <span>{t.allCampaigns(campaignTotal)}</span>
                  </label>
                  <div className="chd-campaign-list">
                    {catalogLoading && campaigns.length === 0 && <div className="chd-muted">{t.loading}</div>}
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
                    const disabled = config.disabledResults.includes(result)
                    return (
                      <label key={result} className={`chd-check chd-tone-${campaignHistoryResultTone(result)}`}>
                        <input type="checkbox" disabled={disabled} checked={!disabled && query.results.includes(result)}
                          onChange={() => setQuery(current => ({ ...current, results: toggle(current.results, result) }))} />
                        <span>{t.resultLabel[result]}</span>
                        <span className="chd-count">{results ? nf(results[result] ?? 0) : summaryLoading ? '…' : ''}</span>
                        {result === 'unknown' && <span className="chd-hint" title={t.unknownWarning}><AlertTriangle size={12} /></span>}
                      </label>
                    )
                  })}
                  {summaryLoading && <div className="chd-muted">{t.partial}</div>}
                </section>
                <section data-testid="chd-codes">
                  <h4>{t.codes}</h4>
                  {(summary?.codes ?? []).map(code => (
                    <label key={code.code} className="chd-check" title={code.title}>
                      <input type="checkbox" checked={query.codes.includes(code.code)} onChange={() => setQuery(current => ({ ...current, codes: toggle(current.codes, code.code) }))} />
                      <span>{code.code} {code.title}</span>
                      <span className="chd-count">{nf(code.count)}</span>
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
                      <span className="chd-inline"><input type="number" min={0} className="chd-input chd-number" value={query.minDaysSinceLast ?? ''}
                        onChange={event => setQuery(current => ({ ...current, minDaysSinceLast: event.target.value === '' ? null : Math.max(0, Math.floor(Number(event.target.value))) }))} /> {t.days}</span>
                    </label>
                    <label className="chd-field">
                      <span className="chd-label">{t.maxSends}</span>
                      <span className="chd-inline"><input type="number" min={0} className="chd-input chd-number" value={query.maxSends ?? ''}
                        onChange={event => setQuery(current => ({ ...current, maxSends: event.target.value === '' ? null : Math.max(0, Math.floor(Number(event.target.value))) }))} /> {t.times}</span>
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
                {error && <div className="chd-error" role="alert">{error}</div>}
                <table className="chd-table" data-testid="chd-table">
                  <thead>
                    <tr>
                      <th><input type="checkbox" aria-label={t.selectAll(rows.length)} checked={pageAllSelected} disabled={!pageSelectable.length} onChange={togglePage} /></th>
                      {byCustomer ? (
                        <>
                          <th>{t.col.customer}</th><th>{t.col.phone} · {t.col.uid}</th><th>{t.col.lastSent}</th><th>{t.col.sends}</th>
                          <th>{t.col.lastResult}</th><th>{t.col.lastCampaign}</th><th>{t.col.engagement}</th>
                        </>
                      ) : (
                        <>
                          <th>{t.col.name}</th><th>{t.col.phone}</th><th>{t.col.uid}</th><th>{t.col.account}</th><th>{t.col.campaign}</th>
                          <th>{t.col.kind}</th><th>{t.col.status}</th><th>{t.col.result}</th><th>{t.col.last}</th><th>{t.col.engagement}</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(row => {
                      const can = selectable(row)
                      const result = (
                        <span className={`chd-result chd-tone-${campaignHistoryResultTone(row.result)}`} title={row.codeTitle}>
                          {t.resultLabel[row.result] ?? row.result}{row.code ? ` (${row.code})` : ''}
                        </span>
                      )
                      const engagement = row.engagement.filter(item => item !== 'none').map(item => t.engagementLabel[item as CampaignHistoryEngagement]).join(', ')
                      return (
                        <tr key={row.key} className={(selected.has(row.key) ? 'selected ' : '') + (can ? '' : 'disabled')} onClick={() => toggleRow(row)}>
                          <td><input type="checkbox" checked={selected.has(row.key)} disabled={!can} onChange={() => toggleRow(row)} onClick={event => event.stopPropagation()} /></td>
                          {byCustomer ? (
                            <>
                              <td>{row.name}{row.isFriend === true && <span className="chd-tag">{t.friendYes}</span>}</td>
                              <td>{[row.phone, row.uid].filter(Boolean).join(' · ')}</td>
                              <td>{formatDateTime(row.lastAt)}{row.lastAt && <div className="chd-muted">{t.daysAgo(daysSince(row.lastAt) ?? 0)}</div>}</td>
                              <td>{row.sends != null ? nf(row.sends) : ''}</td>
                              <td>{result}</td>
                              <td>{row.campaignName}{(row.campaignCount ?? 1) > 1 && <div className="chd-muted">{t.moreCampaigns((row.campaignCount ?? 1) - 1)}</div>}</td>
                              <td>{engagement}</td>
                            </>
                          ) : (
                            <>
                              <td>{row.name}</td><td>{row.phone}</td><td className="chd-mono">{row.uid}</td><td>{accountName(row.accountId)}</td>
                              <td>{row.campaignName}</td><td>{kindLabel(row.campaignKind)}</td><td>{row.dataStatus}</td><td>{result}</td>
                              <td>{formatDateTime(row.lastAt)}</td><td>{engagement}</td>
                            </>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {pageLoading && <div className="chd-muted chd-center">{t.loading}</div>}
                {!pageLoading && rows.length === 0 && !error && <div className="chd-muted chd-center">{t.empty}</div>}
                {!pageLoading && cursor && <div className="chd-center"><button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadMore()}>{t.loadMore}</button></div>}
              </div>
            </div>
          </div>
        )}

        <div className="modal-footer chd-footer">
          {step === 'pick' && !needsAccount && (
            <>
              <span className="chd-selected" data-testid="chd-selected">{t.selected(selectedCount)}</span>
              {unknownSelected > 0 && <span className="chd-warn-inline" title={t.unknownWarning}><AlertTriangle size={13} /> {t.resultLabel.unknown}: {nf(unknownSelected)}</span>}
              {(truncated || exportTruncated) && <span className="chd-note">{t.truncated}</span>}
              {selectedCount > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setSelected(new Map()); setTruncated(false) }}>{t.clear}</button>}
              {selectAllLabel && <button type="button" className="btn btn-secondary btn-sm" disabled={selectAllLoading || pageLoading} onClick={() => void selectAll()}>{selectAllLoading ? t.loading : selectAllLabel}</button>}
              <span className="chd-spacer" />
              <button type="button" className="btn btn-secondary btn-sm" data-testid="chd-export" disabled={exportLoading || pageLoading || rows.length === 0} onClick={() => void exportExcel()}>
                <Download size={14} /> {exportLoading ? t.loading : t.exportExcel}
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
