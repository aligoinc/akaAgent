import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, ChevronLeft, ChevronRight, History, Lock, X } from 'lucide-react'
import {
  OldPhonePicker,
  OLD_PHONE_LIMIT,
  oldPhoneText as t,
  oldPhoneCount as n,
  oldPhoneDate,
  oldPhoneDateRange,
  oldPhoneDays,
  oldPhoneDisplay,
  oldPhoneStamp,
  oldCampaignKind,
  oldAccountName,
  oldPhonePreview,
  type OldPhoneRecipient,
  type OldPhonePort,
} from '../../../../shared/oldPhoneCustomers'
import './OldPhoneButton.css'

const request: OldPhonePort = (body) => window.electronAPI.oldPhoneCustomers(body)
const drawer = false
type Props = {
  savedId?: number
  existing: readonly { phone?: unknown }[]
  cooldown?: number
  senders?: string[]
  split?: boolean
  disabled?: boolean
  onAdd(rows: OldPhoneRecipient[]): void
}
export function OldPhoneButton(props: Props) {
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<{ phones: { phone?: unknown }[]; days: number }>()
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      pending.current?.abort()
      pending.current = null
    },
    [props.savedId]
  )
  const launch = async () => {
    if (pending.current) return
    if (!props.savedId) {
      setOpen(true)
      return
    }
    const read = (pending.current = new AbortController())
    setLoading(true)
    setFailed(false)
    try {
      const days = props.cooldown ?? 0
      const phones = await window.electronAPI.listCampaignInputData(props.savedId)
      if (!read.signal.aborted) {
        setSaved({ phones, days })
        setOpen(true)
      }
    } catch {
      if (!read.signal.aborted) setFailed(true)
    } finally {
      if (pending.current === read) {
        pending.current = null
        setLoading(false)
      }
    }
  }
  return (
    <>
      <button
        type="button"
        className="btn btn-secondary old-phone-launch"
        disabled={loading || props.disabled}
        onClick={() => void launch()}
      >
        <History size={15} />
        {t.title}
      </button>
      {failed && <small role="alert">{t.failed}</small>}
      {open &&
        createPortal(
          <Picker
            {...props}
            existing={saved ? [...props.existing, ...saved.phones] : props.existing}
            cooldown={saved?.days ?? props.cooldown}
            close={() => {
              setOpen(false)
              setSaved(undefined)
            }}
          />,
          document.body
        )}
    </>
  )
}

type Pop = 'accounts' | 'dates' | 'campaigns' | null

function Picker({ existing, cooldown, senders = [], split = false, onAdd, close }: Props & { close(): void }) {
  const [p] = useState(() => new OldPhonePicker(request, cooldown))
  useSyncExternalStore(p.subscribe, p.snapshot)
  const dialog = useRef<HTMLDialogElement>(null)
  const [pop, setPop] = useState<Pop>(null)
  const [confirm, setConfirm] = useState(false)
  const [dates, setDates] = useState(p.scope)
  const [ids, setIds] = useState<number[]>([])
  const [term, setTerm] = useState('')
  const submitted = useRef(false)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    void p.start()
    return () => {
      p.dispose()
      element.close()
    }
  }, [p])
  useEffect(() => {
    if (pop !== 'campaigns' || term === p.term) return
    const id = setTimeout(() => void p.find(term, p.kind), 300)
    return () => clearTimeout(id)
  }, [p, pop, term])
  const account = (id: number) => oldAccountName(p.accounts, id)
  const g = p.progress
  const total = p.page.total
  const allChosen = !p.accounts.length || p.ids.length === p.accounts.length
  const openAccounts = () => {
    setIds(p.ids)
    setPop('accounts')
  }
  const openDates = () => {
    setDates(p.scope)
    setPop('dates')
  }
  const openCampaigns = () => {
    setTerm('')
    setPop('campaigns')
    p.openCatalog()
  }
  const toggleAccount = (id: number) =>
    p.setScope(p.ids.includes(id) ? p.ids.filter((i) => i !== id) : [...p.ids, id], p.scope.from, p.scope.to)
  const preview = confirm ? oldPhonePreview([...p.selected.values()], existing, senders, split) : null
  const draft = new Set(p.draft.map((c) => c.id))
  const days = oldPhoneDays(p.scope)
  const dateLabel = p.scope.to === oldPhoneDate() ? days + ' ' + t.dateRange : oldPhoneDateRange(p.scope)
  const accountLabel =
    p.reading && !p.accounts.length
      ? p.scope.accountIds
        ? t.accountLoading
        : t.allAccounts
      : (allChosen ? t.allAccounts : p.ids.map(account).join(', ')) + ' (' + p.ids.length + ')'
  const cancel = () => (confirm ? setConfirm(false) : pop ? setPop(null) : close())
  const percent = g?.total ? Math.min(100, Math.round((100 * g.done) / g.total)) : 0
  const rows = p.page.rows
  const showEmpty = !p.busy && !p.retryAfterWait && !total && !p.error && !(p.stopped && g?.capped)

  const datePopover = pop === 'dates' && (
    <div className="op-pop op-pop-dates" role="dialog" aria-label={t.dates}>
      <div className="op-dates">
        {(['from', 'to'] as const).map((k) => (
          <label key={k}>
            <span>{t[k]}</span>
            <input
              type="date"
              value={dates[k]}
              max={oldPhoneDate()}
              onChange={(e) => setDates({ ...dates, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {!oldPhoneDays(dates) && <small role="alert">{t.invalidDates}</small>}
      <div className="op-pop-foot">
        <button
          className="op-primary"
          disabled={!oldPhoneDays(dates)}
          onClick={() => {
            p.setScope(p.ids, dates.from, dates.to)
            setPop(null)
          }}
        >
          {t.apply}
        </button>
      </div>
    </div>
  )

  const accountPopover = pop === 'accounts' && (
    <div className="op-pop op-pop-accounts" role="dialog" aria-label={t.accounts}>
      <label className="op-check">
        <input
          type="checkbox"
          checked={ids.length === p.accounts.length || !p.accounts.length}
          onChange={(e) => setIds(e.target.checked ? p.accounts.map((a) => a.id) : [])}
        />
        {t.allAccounts}
      </label>
      <div className="op-wrap">
        {p.accounts.map((a) => (
          <button
            key={a.id}
            className="op-chip"
            aria-pressed={ids.includes(a.id)}
            onClick={() => setIds(ids.includes(a.id) ? ids.filter((i) => i !== a.id) : [...ids, a.id])}
          >
            {a.name}
          </button>
        ))}
      </div>
      <div className="op-pop-foot">
        <button
          className="op-primary"
          disabled={!ids.length && !!p.accounts.length}
          onClick={() => {
            p.setScope(ids, p.scope.from, p.scope.to)
            setPop(null)
          }}
        >
          {t.apply}
        </button>
      </div>
    </div>
  )

  const campaignPopover = pop === 'campaigns' && (
    <div className="op-pop op-pop-campaigns" role="dialog" aria-label={t.campaigns}>
      <div className="op-pop-head">
        <label className="op-field-label">
          <span>{t.campaignSearch}</span>
          <input
            autoFocus
            type="search"
            placeholder={t.campaignName}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </label>
        <div className="op-wrap">
          {Object.entries(t.kinds).map(([k, label]) => (
            <button className="op-chip" key={k} aria-pressed={p.kind === k} onClick={() => void p.find(term, k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <label className="op-check op-shown">
        <input
          type="checkbox"
          checked={!!p.catalog.rows.length && p.catalog.rows.every((c) => draft.has(c.id))}
          onChange={(e) => p.toggleShown(e.target.checked)}
        />
        <b>{t.shown}</b>
      </label>
      <div
        className="op-list"
        onScroll={(e) => {
          const el = e.currentTarget
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) void p.find(term, p.kind, true)
        }}
      >
        {p.catalog.rows.map((c) => (
          <label key={c.id} className="op-option">
            <input type="checkbox" checked={draft.has(c.id)} onChange={() => p.toggleCampaign(c)} />
            <span className="op-option-text">
              <b>{c.name}</b>
              <small>
                {oldCampaignKind(c.kind)} · {account(c.accountId)} · {c.status}
              </small>
            </span>
            <span className="op-option-size">
              {n(c.size)} {t.data}
            </span>
          </label>
        ))}
        {p.loadingCatalog && <div className="op-note">{t.reading(0)}</div>}
        {p.catalogError && (
          <div role="alert" className="op-note">
            {p.catalogError} <button onClick={() => void p.find(term, p.kind)}>{t.retry}</button>
          </div>
        )}
      </div>
      <div className="op-pop-foot">
        <small>
          {t.showing(p.catalog.rows.length, p.catalog.total)}
          {p.catalog.rows.length < p.catalog.total ? ' · ' + t.more : ''}
        </small>
        <button
          className="op-primary"
          disabled={term !== p.term || p.loadingCatalog}
          onClick={() => {
            p.apply()
            setPop(null)
          }}
        >
          {t.apply}
        </button>
      </div>
    </div>
  )

  const campaignButton = (
    <div className="op-anchor">
      <button className="op-select" aria-expanded={pop === 'campaigns'} onClick={openCampaigns}>
        <span>{p.campaigns.length ? t.chosenCampaigns(p.campaigns.length) : t.allCampaigns}</span>
        <ChevronDown size={15} />
      </button>
      {campaignPopover}
    </div>
  )

  const filters = drawer ? (
    <section className="op-filters op-grid">
      <div className="op-field">
        <span className="op-field-label">{t.accounts}</span>
        <div className="op-anchor">
          <button className="op-select" aria-expanded={pop === 'accounts'} onClick={openAccounts}>
            <span>{accountLabel}</span>
            <ChevronDown size={15} />
          </button>
          {accountPopover}
        </div>
      </div>
      <div className="op-field">
        <span className="op-field-label">{t.campaigns}</span>
        {campaignButton}
      </div>
      <div className="op-field">
        <span className="op-field-label">{t.dates}</span>
        <div className="op-anchor">
          <button className="op-select" aria-expanded={pop === 'dates'} onClick={openDates}>
            <span>{dateLabel}</span>
            <ChevronDown size={15} />
          </button>
          {datePopover}
        </div>
      </div>
      <div className="op-field">
        <span className="op-field-label">{t.conditions}</span>
        <div className="op-wrap">
          <button className="op-chip op-locked" disabled>
            <Lock size={13} />
            {t.phoneOnly}
          </button>
          {p.cooldown > 0 && (
            <button
              className="op-chip"
              disabled={p.reading}
              aria-pressed={!!p.filter.days}
              onClick={() => void p.show(0, { days: p.filter.days ? 0 : p.cooldown })}
            >
              {t.cooldown(p.cooldown)}
            </button>
          )}
        </div>
      </div>
      <div className="op-tools">
        <input
          type="search"
          placeholder={t.search}
          disabled={p.reading}
          value={p.filter.search}
          onChange={(e) => void p.show(0, { search: e.target.value })}
        />
        {tagSelect()}
        {senderSelect()}
      </div>
    </section>
  ) : (
    <section className="op-filters op-rows">
      <span className="op-row-label">{t.accounts}</span>
      <div className="op-wrap">
        {p.accounts.map((a) => (
          <button
            key={a.id}
            className="op-chip"
            aria-pressed={p.ids.includes(a.id)}
            disabled={p.ids.length === 1 && p.ids.includes(a.id)}
            onClick={() => toggleAccount(a.id)}
          >
            {p.ids.includes(a.id) && <Check size={13} />}
            {a.name}
          </button>
        ))}
        {p.accounts.length > 0 ? (
          <button
            className="op-link"
            disabled={allChosen}
            onClick={() =>
              p.setScope(
                p.accounts.map((a) => a.id),
                p.scope.from,
                p.scope.to
              )
            }
          >
            {t.allAccounts} ({p.accounts.length})
          </button>
        ) : (
          <span className="op-muted">{p.reading ? accountLabel : t.noAccounts}</span>
        )}
      </div>
      <span className="op-row-label">{t.campaigns}</span>
      <div className="op-wrap">
        {campaignButton}
        {p.campaigns.map((c) => (
          <span className="op-pill" key={c.id}>
            {c.name} · {account(c.accountId)}
          </span>
        ))}
      </div>
      <span className="op-row-label">{t.conditions}</span>
      <div className="op-wrap">
        <span className="op-chip op-static">{t.success}</span>
        <div className="op-anchor">
          <button className="op-chip" aria-expanded={pop === 'dates'} onClick={openDates}>
            {dateLabel}
          </button>
          {datePopover}
        </div>
        {p.cooldown > 0 && (
          <button
            className="op-chip"
            disabled={p.reading}
            aria-pressed={!!p.filter.days}
            onClick={() => void p.show(0, { days: p.filter.days ? 0 : p.cooldown })}
          >
            {t.cooldown(p.cooldown)}
          </button>
        )}
        <button className="op-chip op-locked" disabled>
          <Lock size={13} />
          {t.phoneOnly}
        </button>
        {tagSelect()}
        {senderSelect()}
        <input
          className="op-search"
          type="search"
          placeholder={t.search}
          disabled={p.reading}
          value={p.filter.search}
          onChange={(e) => void p.show(0, { search: e.target.value })}
        />
      </div>
    </section>
  )

  function tagSelect() {
    if (!p.page.tags.length && !p.filter.tag) return null
    return (
      <select
        className="op-chip-select"
        aria-label={t.tag}
        disabled={p.reading}
        value={p.filter.tag}
        onChange={(e) => void p.show(0, { tag: e.target.value })}
      >
        <option value="">{t.tag}</option>
        {p.page.tags.map((tag) => (
          <option key={tag}>{tag}</option>
        ))}
      </select>
    )
  }
  function senderSelect() {
    if (p.ids.length < 2) return null
    return (
      <select
        className="op-chip-select"
        aria-label={t.by}
        disabled={p.reading}
        value={p.filter.sender}
        onChange={(e) => void p.show(0, { sender: Number(e.target.value) })}
      >
        <option value="0">{t.by}</option>
        {p.ids.map((i) => (
          <option key={i} value={i}>
            {account(i)}
          </option>
        ))}
      </select>
    )
  }

  return (
    <dialog
      ref={dialog}
      className={'old-phone ' + (drawer ? 'op-drawer' : 'op-desktop')}
      aria-label={t.title}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="op-frame" inert={confirm}>
        <header>
          <div>
            <h2>{t.title}</h2>
            <small>
              {drawer ? t.subtitle : t.dest + (senders.length ? ' · ' + t.sendBy + ' ' + senders.join(', ') : '')}
            </small>
          </div>
          <button className="op-icon" aria-label={t.close} onClick={close}>
            <X size={16} />
          </button>
        </header>
        {pop && <div className="op-dismiss" onClick={() => setPop(null)} />}
        {filters}
        <main>
          {p.retryAfterWait && (
            <div className="op-card op-card-row">
              <button onClick={() => void p.start()}>{t.retry}</button>
            </div>
          )}
          {p.reading && (
            <div className={p.waiting ? 'op-card op-card-row' : 'op-card'} role="status">
              <b className="op-card-title">{p.waiting ? t.waiting : t.reading(g?.total || 0)}</b>
              {!p.waiting && (
                <>
                  <div className="op-bar">
                    <span style={{ width: percent + '%' }} />
                  </div>
                  <div className="op-card-meta">
                    <span>{g ? t.progress(g.done, g.total, g.messages, g.size) : ''}</span>
                    {p.etaMinutes > 0 && <span>{t.eta(p.etaMinutes)}</span>}
                  </div>
                  <small>{t.info}</small>
                </>
              )}
              <div className="op-card-actions">
                <button disabled={p.stopping} onClick={() => p.stop()}>
                  {p.stopping ? t.stopping : t.stop}
                </button>
              </div>
            </div>
          )}
          {p.stopped && g && (
            <div className="op-card" role="status">
              <b className="op-card-title">
                {t.stopped} {t.progress(g.done, g.total, g.messages, g.size)}
              </b>
              <small>{g.capped ? t.capacityReached : t.remaining(g.total - g.done)}</small>
              <div className="op-card-actions">
                {!g.capped && <button onClick={() => p.resume()}>{t.resume}</button>}
                {!!total && (
                  <button className="op-primary" onClick={() => p.usePartial()}>
                    {t.use(total)}
                  </button>
                )}
              </div>
            </div>
          )}
          {p.error && (
            <div className="op-card op-card-row op-error" role="alert">
              <span>{p.error}</span>
              <button onClick={() => void p.start()}>{t.retry}</button>
            </div>
          )}
          {drawer && g && !p.reading && !p.stopped && (
            <div className="op-bar op-bar-done">
              <span style={{ width: '100%' }} />
            </div>
          )}
          {g && (
            <div className="op-summary">
              <span>
                {drawer && !g.more && !g.capped
                  ? t.webSummary(g.customerCampaigns, total, g.messages, g.missing, p.page.recent, p.filter.days)
                  : t.summary(
                      total,
                      g.messages,
                      g.customerCampaigns,
                      p.ids.length,
                      g.missing,
                      p.page.recent,
                      p.filter.days
                    )}
              </span>
              <label>
                <input type="checkbox" disabled={p.busy || !total} checked={p.all} onChange={() => void p.select()} />
                {total > OLD_PHONE_LIMIT ? t.first : t.all + ' ' + n(total) + ' ' + t.phone}
              </label>
            </div>
          )}
          {rows.length > 0 && (
            <div className="op-table">
              <table>
                <thead>
                  <tr>
                    <th className="op-col-check" />
                    <th>{t.name}</th>
                    <th>{t.phone}</th>
                    <th>{t.by}</th>
                    <th>{t.times}</th>
                    {!drawer && <th>{t.latest}</th>}
                    <th>{t.last}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.phone}
                      aria-selected={p.selected.has(row.phone)}
                      onClick={() => !p.busy && p.choose(row)}
                    >
                      <td className="op-col-check">
                        <input
                          type="checkbox"
                          aria-label={row.phone}
                          checked={p.selected.has(row.phone)}
                          disabled={p.busy}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => p.choose(row)}
                        />
                      </td>
                      <td>{row.name}</td>
                      <td className="op-nowrap">{oldPhoneDisplay(row.phone)}</td>
                      <td>{row.senderIds.map(account).join(', ')}</td>
                      <td>{row.count}</td>
                      {!drawer && <td>{row.campaign}</td>}
                      <td className="op-nowrap">{oldPhoneStamp(row.lastAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {showEmpty && <p className="op-empty">{p.accounts.length ? t.empty : t.noAccounts}</p>}
          {rows.length > 0 && (drawer || p.pages > 1) && (
            <div className="op-pager">
              <span>{t.page(p.index + 1, p.pages)}</span>
              {p.pages > 1 && (
                <div className="op-wrap">
                  <button
                    className="op-icon"
                    aria-label={t.previous}
                    disabled={p.busy || !p.index}
                    onClick={() => void p.show(p.index - 1)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    className="op-icon"
                    aria-label={t.next}
                    disabled={p.busy || p.index + 1 === p.pages}
                    onClick={() => void p.show(p.index + 1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}
            </div>
          )}
        </main>
        <footer>
          <b className="op-count">{t.selected(p.selected.size)}</b>
          <button onClick={close}>{t.cancel}</button>
          <button className="op-primary" disabled={!p.selected.size || p.busy} onClick={() => setConfirm(true)}>
            {drawer ? t.addWeb : t.add}
          </button>
        </footer>
      </div>
      {preview && (
        <div className="op-overlay">
          <section className="op-box op-confirm" role="dialog" aria-label={t.add}>
            <h2>{t.confirm(preview.rows.length)}</h2>
            <div>
              {t.skip(p.selected.size, preview.skipped)} {split && senders.length > 1 && t.split(senders.length)}
            </div>
            {split && senders.length > 1 && (
              <table>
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
            )}
            <footer>
              <button onClick={() => setConfirm(false)}>{t.back}</button>
              <button
                className="op-primary"
                disabled={!preview.rows.length}
                onClick={() => {
                  if (submitted.current) return
                  submitted.current = true
                  onAdd(preview.rows)
                  close()
                }}
              >
                {t.accept(preview.rows.length)}
              </button>
            </footer>
          </section>
        </div>
      )}
    </dialog>
  )
}
