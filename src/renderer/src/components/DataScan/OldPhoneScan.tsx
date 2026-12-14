import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Download, RefreshCw, Search, Square, X } from 'lucide-react'
import { utils, writeFile } from 'xlsx'
import {
  OldPhonePicker,
  OLD_PHONE_LIMIT,
  oldPhoneText as t,
  oldPhoneCount as n,
  oldPhoneDays,
  oldPhoneDisplay,
  oldPhoneStamp,
  oldAccountName,
  oldPhonePreview,
  type OldPhoneRecipient,
  type OldPhonePort,
} from '../../../../shared/oldPhoneCustomers'
import { useAuthStore } from '../../stores/authStore'
import ZaloPhoneCheckModal from './ZaloPhoneCheckModal'
import './OldPhoneScan.css'

const request: OldPhonePort = (body) => window.electronAPI.oldPhoneCustomers(body)
const ACTION_LABEL = 'Zalo - Load khách hàng cũ từng gửi tin'

export type OldPhoneScanProps = {
  existing: readonly { phone?: unknown }[]
  cooldown?: number
  senders?: string[]
  split?: boolean
  onAdd(rows: OldPhoneRecipient[]): void
}

// The "Quét data" form for old customers of a phone campaign: same layout, fields and table classes.
export default function OldPhoneScan({
  existing,
  cooldown,
  senders = [],
  split = false,
  onAdd,
  onClose,
}: OldPhoneScanProps & { onClose(): void }) {
  const [p] = useState(() => new OldPhonePicker(request, cooldown))
  useSyncExternalStore(p.subscribe, p.snapshot)
  const zalo = useAuthStore((state) => state.user?.entitlements?.zalo)
  const [ids, setIds] = useState<number[]>([])
  const [from, setFrom] = useState(p.scope.from)
  const [to, setTo] = useState(p.scope.to)
  const [menu, setMenu] = useState<'accounts' | 'campaigns' | null>(null)
  const [term, setTerm] = useState('')
  const [kind, setKind] = useState('all')
  const [range, setRange] = useState({ start: 1, end: 100 })
  const [confirm, setConfirm] = useState(false)
  const [phoneCheck, setPhoneCheck] = useState(false)
  const [notice, setNotice] = useState('')
  const submitted = useRef(false)

  useEffect(() => {
    void p.start()
    return () => p.dispose()
  }, [p])
  // Accounts arrive with the first batch. All are chosen until the user narrows them.
  useEffect(() => {
    if (!ids.length && p.accounts.length) setIds(p.accounts.map((a) => a.id))
  }, [ids.length, p.accounts])
  useEffect(() => {
    if (menu !== 'campaigns') return
    const id = setTimeout(() => void p.find(term, kind, false, draftScope()), term === p.term ? 0 : 300)
    return () => clearTimeout(id)
  }, [p, menu, term, kind])
  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent) => {
      if (!(e.target as Element).closest?.('.old-phone-scan-menu')) setMenu(null)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [menu])

  const draftScope = () => ({
    from,
    to,
    accountIds: ids.length && ids.length < p.accounts.length ? ids : undefined,
    campaignIds: [],
  })
  const g = p.progress
  const total = p.page.total
  const rows = p.page.rows
  const first = p.index * 100
  const allAccounts = !p.accounts.length || ids.length === p.accounts.length
  const accountLabel = allAccounts
    ? `${t.allAccounts} (${n(p.accounts.length)})`
    : ids.map((id) => oldAccountName(p.accounts, id)).join(', ')
  const campaignLabel = p.draft.length ? t.chosenCampaigns(p.draft.length) : t.allCampaigns
  const draft = new Set(p.draft.map((c) => c.id))
  const datesValid = Boolean(oldPhoneDays({ from, to }))
  const alert = p.error || notice || (datesValid ? '' : t.invalidDates)
  const preview = confirm ? oldPhonePreview([...p.selected.values()], existing, senders, split) : null

  const load = () => {
    if (!datesValid) return
    setNotice('')
    setMenu(null)
    p.load(ids, from, to)
  }
  const setDate = (key: 'from' | 'to', value: string) => {
    if (key === 'from') setFrom(value)
    else setTo(value)
    // Campaigns are listed by date, so a new range starts with none chosen.
    if (p.draft.length) p.clearDraft()
  }
  const toggleAccount = (id: number) => {
    const next = ids.includes(id) ? ids.filter((a) => a !== id) : [...ids, id]
    if (next.length) setIds(next)
  }
  const selectRange = () => {
    const start = Math.max(1, Math.min(range.start, range.end))
    const end = Math.min(Math.max(range.start, range.end), total)
    if (!total || start > total) return
    if (start > OLD_PHONE_LIMIT) {
      setNotice(t.limit)
      return
    }
    setNotice('')
    setRange({ start, end })
    void p.select({ start, end })
  }
  const exportExcel = () => {
    const picked = [...p.selected.values()]
    if (!picked.length) {
      setNotice('Vui lòng tích chọn data trước khi xuất Excel.')
      return
    }
    setNotice('')
    const sheet = utils.aoa_to_sheet([['Tên', 'Số điện thoại'], ...picked.map((r) => [r.name, r.phone])])
    const book = utils.book_new()
    utils.book_append_sheet(book, sheet, 'Data')
    writeFile(book, `khach-hang-cu-${new Date().toISOString().slice(0, 10)}.xlsx`)
  }
  const choose = () => {
    if (!p.selected.size) {
      setNotice('Vui lòng tích chọn data trước khi chọn.')
      return
    }
    setNotice('')
    setConfirm(true)
  }

  const status: ReactNode = p.reading ? (
    <>
      <RefreshCw size={13} className="spin" />
      <span>{p.waiting ? t.waiting : t.reading(g?.total ?? 0)}</span>
      {!p.waiting && g && <span>· {t.progress(g.done, g.total, g.messages, total)}</span>}
      {!p.waiting && p.etaMinutes > 0 && <span>· {t.eta(p.etaMinutes)}</span>}
    </>
  ) : p.retryAfterWait ? (
    <>
      <span>{t.waiting}</span>
      <button className="btn btn-secondary btn-sm" onClick={() => void p.start()}>
        {t.retry}
      </button>
    </>
  ) : p.stopped && g ? (
    <>
      <span>
        {t.stopped} {t.progress(g.done, g.total, g.messages, total)}.{' '}
        {g.capped ? t.capacityReached : t.remaining(g.total - g.done)}
      </span>
      {!g.capped && (
        <button className="btn btn-secondary btn-sm" onClick={() => p.resume()}>
          {t.resume}
        </button>
      )}
      {total > 0 && (
        <button className="btn btn-primary btn-sm" onClick={() => p.usePartial()}>
          {t.use(total)}
        </button>
      )}
    </>
  ) : g ? (
    <span>{t.summary(total, g.messages, g.total, p.ids.length, g.missing, p.page.recent, p.filter.days)}</span>
  ) : null

  return (
    <div className="modal-overlay data-scan-overlay">
      <div className="campaign-full-modal data-scan-modal old-phone-scan" role="dialog" aria-label={t.title}>
        <div className="modal-header data-scan-header">
          <div>
            <div className="modal-title">Quét data</div>
            <div className="data-scan-subtitle">
              <span>Tổng {n(total)} data</span>
            </div>
          </div>
          <div className="data-scan-header-actions">
            {zalo && (
              <button className="btn btn-secondary btn-sm" onClick={() => setPhoneCheck(true)}>
                Kiểm tra SĐT có Zalo
              </button>
            )}
            <button className="btn-icon" onClick={onClose} title={t.close}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="data-scan-body" inert={confirm}>
          <div className="data-scan-load-section">
            <div className="data-scan-load-fields">
              <div className="data-scan-controls">
                <div className="stepper-form-group">
                  <label>Hành động</label>
                  <select className="stepper-input" value="old" disabled>
                    <option value="old">{ACTION_LABEL}</option>
                  </select>
                </div>
                <div className="stepper-form-group">
                  <label>Tài khoản</label>
                  <div className="data-scan-tag-filter-dropdown old-phone-scan-menu">
                    <button
                      type="button"
                      className={`data-scan-tag-filter-trigger${menu === 'accounts' ? ' is-open' : ''}`}
                      onClick={() => setMenu(menu === 'accounts' ? null : 'accounts')}
                      disabled={p.reading || !p.accounts.length}
                      aria-expanded={menu === 'accounts'}
                      title={accountLabel}
                    >
                      <span>{p.accounts.length ? accountLabel : t.accountLoading}</span>
                      <ChevronDown size={15} />
                    </button>
                    {menu === 'accounts' && (
                      <div className="data-scan-tag-filter-menu">
                        <Option checked={allAccounts} all onClick={() => setIds(p.accounts.map((a) => a.id))}>
                          {t.allAccounts} ({n(p.accounts.length)})
                        </Option>
                        <div className="data-scan-tag-filter-divider" />
                        {p.accounts.map((a) => (
                          <Option key={a.id} checked={ids.includes(a.id)} onClick={() => toggleAccount(a.id)}>
                            {a.name}
                          </Option>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="stepper-form-group">
                  <label>Loại tài khoản</label>
                  <input className="stepper-input" value="Zalo" disabled />
                </div>
              </div>
            </div>
            <div className="data-scan-load-actions">
              {p.reading ? (
                <button className="btn btn-danger data-scan-load-button" onClick={() => p.stop()} disabled={p.stopping}>
                  <Square size={14} />
                  {p.stopping ? 'Đang dừng...' : 'Dừng'}
                </button>
              ) : (
                <button
                  className="btn btn-primary data-scan-load-button"
                  onClick={load}
                  disabled={!ids.length || !datesValid}
                >
                  <RefreshCw size={14} />
                  Tải data
                </button>
              )}
            </div>
          </div>

          <div className="data-scan-filter-section">
            <div className={`data-scan-filter-header${p.page.tags.length ? ' has-zalo-tags' : ''}`}>
              <div className="stepper-form-group data-scan-search-group">
                <label aria-hidden="true">&nbsp;</label>
                <label className="data-scan-search">
                  <Search size={14} />
                  <input
                    value={p.filter.search}
                    onChange={(e) => p.type(e.target.value)}
                    placeholder={t.mobileSearch}
                    disabled={p.reading}
                  />
                </label>
              </div>
              {p.page.tags.length > 0 && (
                <div className="stepper-form-group">
                  <label>Tag Zalo</label>
                  <select
                    className="stepper-input"
                    value={p.filter.tag}
                    onChange={(e) => void p.show(0, { tag: e.target.value })}
                    disabled={p.reading}
                  >
                    <option value="">Tất cả</option>
                    {p.page.tags.map((tag) => (
                      <option key={tag}>{tag}</option>
                    ))}
                  </select>
                </div>
              )}
              {p.ids.length > 1 && (
                <div className="stepper-form-group">
                  <label>{t.by}</label>
                  <select
                    className="stepper-input"
                    value={p.filter.sender}
                    onChange={(e) => void p.show(0, { sender: Number(e.target.value) })}
                    disabled={p.reading}
                  >
                    <option value="0">Tất cả</option>
                    {p.ids.map((id) => (
                      <option key={id} value={id}>
                        {oldAccountName(p.accounts, id)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="data-scan-zalo-remarketing-controls">
              <div className="stepper-form-group">
                <label>{t.campaigns}</label>
                <div className="data-scan-zalo-remarketing-action-dropdown old-phone-scan-menu">
                  <button
                    type="button"
                    className={`data-scan-zalo-remarketing-action-trigger${menu === 'campaigns' ? ' is-open' : ''}`}
                    onClick={() => setMenu(menu === 'campaigns' ? null : 'campaigns')}
                    disabled={p.reading}
                    aria-expanded={menu === 'campaigns'}
                    title={campaignLabel}
                  >
                    <span>{campaignLabel}</span>
                    <ChevronDown size={15} />
                  </button>
                  {menu === 'campaigns' && (
                    <div
                      className="data-scan-zalo-remarketing-action-menu old-phone-scan-campaigns"
                      onScroll={(e) => {
                        const el = e.currentTarget
                        if (el.scrollTop + el.clientHeight > el.scrollHeight - 40) void p.find(term, kind, true)
                      }}
                    >
                      <div className="old-phone-scan-campaign-search">
                        <input
                          className="stepper-input"
                          placeholder={t.campaignSearch}
                          value={term}
                          onChange={(e) => setTerm(e.target.value)}
                          autoFocus
                        />
                        <select className="stepper-input" value={kind} onChange={(e) => setKind(e.target.value)}>
                          {Object.entries(t.kinds).map(([key, label]) => (
                            <option key={key} value={key}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Option
                        checked={!p.draft.length}
                        all
                        onClick={() => p.clearDraft()}
                        className="data-scan-zalo-remarketing-action-option"
                      >
                        {t.allCampaigns}
                      </Option>
                      <div className="data-scan-zalo-remarketing-action-divider" />
                      {p.catalog.rows.map((c) => (
                        <Option
                          key={c.id}
                          checked={draft.has(c.id)}
                          onClick={() => p.toggleCampaign(c)}
                          className="data-scan-zalo-remarketing-action-option"
                          meta={`${n(c.size)} ${t.data}`}
                        >
                          {c.name || '#' + c.id}
                        </Option>
                      ))}
                      <div className="old-phone-scan-campaign-note">
                        {p.loadingCatalog
                          ? t.reading(0)
                          : p.catalogError || t.showing(p.catalog.rows.length, p.catalog.total)}
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="stepper-form-group">
                <label>{t.from}</label>
                <input
                  type="date"
                  className="stepper-input"
                  value={from}
                  max={to}
                  onChange={(e) => setDate('from', e.target.value)}
                  disabled={p.reading}
                />
              </div>
              <div className="stepper-form-group">
                <label>{t.to}</label>
                <input
                  type="date"
                  className="stepper-input"
                  value={to}
                  min={from}
                  onChange={(e) => setDate('to', e.target.value)}
                  disabled={p.reading}
                />
              </div>
            </div>

            <div className="data-scan-options">
              <div className="data-scan-checkbox-options">
                {p.cooldown > 0 && (
                  <label className="schedule-checkbox-label">
                    <input
                      type="checkbox"
                      checked={p.filter.days > 0}
                      onChange={(e) => void p.show(0, { days: e.target.checked ? p.cooldown : 0 })}
                      disabled={p.reading || !g}
                    />
                    <span>{t.cooldown(p.cooldown)}</span>
                  </label>
                )}
              </div>
              <span>{`${n(p.selected.size)} đã tích chọn`}</span>
            </div>
          </div>

          <div className="data-scan-pagination">
            <span className="data-scan-pagination-summary">
              {rows.length
                ? `Hiển thị ${n(first + 1)}-${n(first + rows.length)}/${n(total)} data`
                : `Hiển thị 0/${n(total)} data`}
            </span>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => void p.show(p.index - 1)}
              disabled={p.index === 0 || p.busy}
              title={t.previous}
            >
              <ChevronLeft size={14} />
            </button>
            <span>
              Trang {n(p.index + 1)}/{n(p.pages)}
            </span>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => void p.show(p.index + 1)}
              disabled={p.index + 1 >= p.pages || p.busy}
              title={t.next}
            >
              <ChevronRight size={14} />
            </button>
          </div>

          {(status || alert) && (
            <div className="data-scan-progress is-collapsed old-phone-scan-status" aria-live="polite">
              {status}
              {alert && (
                <span className="old-phone-scan-error" role="alert">
                  {alert}
                </span>
              )}
            </div>
          )}

          <div className="stepper-grid-container data-scan-table-wrap">
            <table className="campaign-grid data-scan-table">
              <thead>
                <tr>
                  <th style={{ width: 44 }}>
                    <input
                      type="checkbox"
                      checked={p.all}
                      onChange={() => void p.select()}
                      disabled={p.busy || !total}
                      title={total > OLD_PHONE_LIMIT ? t.first : t.all}
                      aria-label={total > OLD_PHONE_LIMIT ? t.first : t.all}
                    />
                  </th>
                  <th style={{ width: 64 }}>STT</th>
                  <th>{t.name}</th>
                  <th>Số điện thoại</th>
                  <th>{t.by}</th>
                  <th>{t.times}</th>
                  <th>{t.latest}</th>
                  <th>{t.last}</th>
                </tr>
              </thead>
              <tbody>
                {!rows.length ? (
                  <tr>
                    <td colSpan={8} className="text-center text-muted">
                      {p.busy ? (
                        <span className="data-scan-loading-cell">
                          <RefreshCw size={14} className="spin" />
                          {p.waiting ? t.waiting : t.reading(g?.total ?? 0)}
                        </span>
                      ) : g ? (
                        t.empty
                      ) : (
                        ''
                      )}
                    </td>
                  </tr>
                ) : (
                  rows.map((r, i) => {
                    const selected = p.selected.has(r.phone)
                    return (
                      <tr
                        key={r.phone}
                        className={selected ? 'data-scan-selected-row' : undefined}
                        onClick={() => p.choose(r)}
                      >
                        <td>
                          <input
                            type="checkbox"
                            checked={selected}
                            disabled={p.busy}
                            onChange={() => p.choose(r)}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={r.name || r.phone}
                          />
                        </td>
                        <td>{n(first + i + 1)}</td>
                        <td className="data-scan-text-cell data-scan-name-cell" title={r.name || undefined}>
                          {r.name || '-'}
                        </td>
                        <td className="data-scan-text-cell data-scan-phone-cell">{oldPhoneDisplay(r.phone)}</td>
                        <td className="data-scan-text-cell">
                          {r.senderIds.map((id) => oldAccountName(p.accounts, id)).join(', ')}
                        </td>
                        <td className="data-scan-text-cell data-scan-number-cell">{n(r.count)}</td>
                        <td className="data-scan-text-cell" title={r.campaign || undefined}>
                          {r.campaign || '-'}
                        </td>
                        <td className="data-scan-text-cell">{oldPhoneStamp(r.lastAt)}</td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="data-scan-below-actions">
            <div className="data-scan-range">
              <span>Chọn từ STT</span>
              <input
                type="number"
                min={1}
                value={range.start}
                onChange={(e) => setRange({ ...range, start: Number(e.target.value) || 1 })}
                className="stepper-input"
              />
              <span>đến</span>
              <input
                type="number"
                min={1}
                value={range.end}
                onChange={(e) => setRange({ ...range, end: Number(e.target.value) || 1 })}
                className="stepper-input"
              />
              <button className="btn btn-secondary" onClick={selectRange} disabled={!total || p.busy}>
                Tích chọn
              </button>
            </div>
          </div>
        </div>

        <div className="modal-footer data-scan-footer" inert={confirm}>
          <button className="btn btn-secondary" onClick={exportExcel}>
            <Download size={14} />
            Xuất Excel
          </button>
          <div className="data-scan-footer-right">
            <button className="btn btn-ghost" onClick={onClose}>
              Huỷ
            </button>
            <button className="btn btn-primary" onClick={choose} disabled={p.busy}>
              <Check size={14} />
              Chọn
            </button>
          </div>
        </div>

        {preview && (
          <div className="data-scan-group-modal-backdrop" onClick={() => setConfirm(false)}>
            <div
              className="data-scan-group-modal"
              role="dialog"
              aria-label={t.add}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="data-scan-group-modal-header">
                <div>
                  <div className="data-scan-group-modal-title">{t.confirm(preview.rows.length)}</div>
                  <div className="data-scan-group-modal-subtitle">
                    {t.skip(p.selected.size, preview.skipped)} {split && senders.length > 1 && t.split(senders.length)}
                  </div>
                </div>
                <button className="btn-icon" onClick={() => setConfirm(false)} title={t.close}>
                  <X size={16} />
                </button>
              </div>
              {split && senders.length > 1 && (
                <div className="data-scan-group-modal-body">
                  <table className="campaign-grid data-scan-table old-phone-scan-senders">
                    <thead>
                      <tr>
                        <th>{t.sender}</th>
                        <th>{t.amount}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {senders.map((s, i) => (
                        <tr key={i}>
                          <td>{s}</td>
                          <td>{n(preview.counts[i])}</td>
                        </tr>
                      ))}
                      <tr>
                        <td>
                          <b>{t.sum}</b>
                        </td>
                        <td>
                          <b>{n(preview.rows.length)}</b>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
              <div className="data-scan-group-modal-footer">
                <button className="btn btn-ghost" onClick={() => setConfirm(false)}>
                  {t.back}
                </button>
                <button
                  className="btn btn-primary"
                  disabled={!preview.rows.length}
                  onClick={() => {
                    if (submitted.current) return
                    submitted.current = true
                    onAdd(preview.rows)
                    onClose()
                  }}
                >
                  {t.accept(preview.rows.length)}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      {phoneCheck && <ZaloPhoneCheckModal onClose={() => setPhoneCheck(false)} />}
    </div>
  )
}

function Option({
  checked,
  all,
  onClick,
  className = 'data-scan-tag-filter-option',
  meta,
  children,
}: {
  checked: boolean
  all?: boolean
  onClick(): void
  className?: string
  meta?: string
  children: ReactNode
}) {
  const base = className.replace(/-option$/, '')
  return (
    <button
      type="button"
      className={`${className}${all ? ' is-all' : ''}${checked ? ' selected' : ''}`}
      onClick={onClick}
      role="menuitemcheckbox"
      aria-checked={checked}
    >
      <span className={`${base}-check`}>{checked && <Check size={12} />}</span>
      <span className={`${base}-label`}>{children}</span>
      {meta && <span className="old-phone-scan-meta">{meta}</span>}
    </button>
  )
}
