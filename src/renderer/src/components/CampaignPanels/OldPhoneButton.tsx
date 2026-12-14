import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { History, Lock, X } from 'lucide-react'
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

function Picker({ existing, cooldown, senders = [], split = false, onAdd, close }: Props & { close(): void }) {
  const [p] = useState(() => new OldPhonePicker(request, cooldown))
  useSyncExternalStore(p.subscribe, p.snapshot)
  const dialog = useRef<HTMLDialogElement>(null)
  const [panel, setPanel] = useState<'scope' | 'campaigns' | 'confirm' | null>(null)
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
    if (panel !== 'campaigns' || term === p.term) return
    const id = setTimeout(() => void p.find(term, p.kind), 300)
    return () => clearTimeout(id)
  }, [p, panel, term])
  const account = (id: number) => oldAccountName(p.accounts, id)
  const g = p.progress,
    total = p.page.total
  const openScope = () => {
    setDates(p.scope)
    setIds(p.ids)
    setPanel('scope')
  }
  const preview = panel === 'confirm' ? oldPhonePreview([...p.selected.values()], existing, senders, split) : null
  const draft = new Set(p.draft.map((c) => c.id))
  const days = oldPhoneDays(p.scope)
  const dateLabel = p.scope.to === oldPhoneDate() ? days + ' ' + t.dateRange : oldPhoneDateRange(p.scope)
  const cancel = () => (panel ? setPanel(null) : close())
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
      <div className="op-frame" inert={panel !== null}>
        <header>
          <div>
            <h2>{t.title}</h2>
            <small>
              {drawer ? t.subtitle : t.dest + (senders.length ? ' · ' + t.sendBy + ' ' + senders.join(', ') : '')}
            </small>
          </div>
          <button aria-label={t.close} onClick={close}>
            <X size={16} />
          </button>
        </header>
        <section className="op-filters">
          <div>
            <strong>{t.accounts}</strong>
            <div className="op-line">
              {!drawer &&
                p.accounts.map((a) => (
                  <button
                    key={a.id}
                    className="op-chip"
                    aria-pressed={p.ids.includes(a.id)}
                    disabled={p.ids.length === 1 && p.ids.includes(a.id)}
                    onClick={() =>
                      p.setScope(
                        p.ids.includes(a.id) ? p.ids.filter((i) => i !== a.id) : [...p.ids, a.id],
                        p.scope.from,
                        p.scope.to
                      )
                    }
                  >
                    {p.ids.includes(a.id) ? '✓ ' : ''}
                    {a.name}
                  </button>
                ))}
              <button onClick={openScope}>
                {p.reading && !p.accounts.length
                  ? p.scope.accountIds
                    ? t.accountLoading
                    : t.allAccounts
                  : (p.ids.length === p.accounts.length ? t.allAccounts : p.ids.map(account).join(', ')) +
                    ' (' +
                    p.ids.length +
                    ')'}
              </button>
            </div>
          </div>
          <div>
            <strong>{t.campaigns}</strong>
            <div className="op-line">
              <button
                className="op-outline"
                onClick={() => {
                  setTerm('')
                  setPanel('campaigns')
                  p.openCatalog()
                }}
              >
                {p.campaigns.length ? t.chosenCampaigns(p.campaigns.length) : t.allCampaigns} ▾
              </button>
              {!drawer &&
                p.campaigns.map((c) => (
                  <span className="op-pill" key={c.id}>
                    {c.name} · {account(c.accountId)}
                  </span>
                ))}
            </div>
          </div>
          <div>
            <strong>{t.dates}</strong>
            <button onClick={openScope}>{dateLabel}</button>
          </div>
          <div>
            <strong>{t.conditions}</strong>
            <div className="op-line">
              {!drawer && <span>{t.success}</span>}
              <button className="op-locked" disabled>
                <Lock size={13} />
                {t.phoneOnly}
              </button>
              {p.cooldown > 0 && (
                <button
                  disabled={p.reading}
                  aria-pressed={!!p.filter.days}
                  onClick={() => void p.show(0, { days: p.filter.days ? 0 : p.cooldown })}
                >
                  {t.cooldown(p.cooldown)}
                </button>
              )}
            </div>
          </div>
          <div className="op-search">
            <select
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
            <select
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
            <input
              type="search"
              placeholder={t.search}
              disabled={p.reading}
              value={p.filter.search}
              onChange={(e) => void p.show(0, { search: e.target.value })}
            />
          </div>
        </section>
        <main>
          {!p.retryAfterWait && !p.waiting && (
            <progress max={g?.total || 1} value={g ? (g.more || g.capped ? g.done : g.total || 1) : undefined} />
          )}
          {p.retryAfterWait && (
            <div className="op-progress">
              <button onClick={() => void p.start()}>{t.retry}</button>
            </div>
          )}
          {(p.reading || p.stopped) && (
            <div className="op-progress" role="status">
              <div>
                <b>{p.waiting ? t.waiting : p.reading ? t.reading(g?.total || 0) : t.stopped}</b>{' '}
                {g && t.progress(g.done, g.total, g.messages, g.size)}{' '}
                {p.reading && p.etaMinutes > 0 && ' · ' + t.eta(p.etaMinutes)}
                {!p.waiting && (
                  <small>
                    {p.reading ? t.info : g?.capped ? t.capacityReached : g && t.remaining(g.total - g.done)}
                  </small>
                )}
              </div>
              {p.reading ? (
                <button disabled={p.stopping} onClick={() => p.stop()}>
                  {p.stopping ? t.stopping : t.stop}
                </button>
              ) : (
                <>
                  {!g?.capped && <button onClick={() => p.resume()}>{t.resume}</button>}
                  {!!total && (
                    <button className="op-primary" onClick={() => p.usePartial()}>
                      {t.use(total)}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {p.error && (
            <div role="alert">
              {p.error} <button onClick={() => void p.start()}>{t.retry}</button>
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
          {(g || !p.reading) && (
            <div className="op-scroll">
              <table>
                <thead>
                  <tr>
                    <th />
                    <th>{t.name}</th>
                    <th>{t.phone}</th>
                    <th>{t.by}</th>
                    <th>{t.times}</th>
                    <th>{t.latest}</th>
                    <th>{t.last}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.page.rows.map((row) => (
                    <tr key={row.phone} onClick={() => p.choose(row)}>
                      <td>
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
                      <td>{oldPhoneDisplay(row.phone)}</td>
                      <td>{row.senderIds.map(account).join(', ')}</td>
                      <td>{row.count}</td>
                      <td>{row.campaign}</td>
                      <td>{oldPhoneStamp(row.lastAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!p.busy && !p.retryAfterWait && !total && !p.error && !(p.stopped && g?.capped) && (
                <p>{p.accounts.length ? t.empty : t.noAccounts}</p>
              )}
            </div>
          )}
          {((drawer && (g || !p.reading)) || p.pages > 1) && (
            <div className="op-summary">
              {drawer && <span>{t.page(p.index + 1, p.pages)}</span>}
              {p.pages > 1 && (
                <div className="op-line">
                  <button
                    aria-label={t.previous}
                    disabled={p.busy || !p.index}
                    onClick={() => void p.show(p.index - 1)}
                  >
                    ‹
                  </button>
                  {p.index + 1} / {p.pages}
                  <button
                    aria-label={t.next}
                    disabled={p.busy || p.index + 1 === p.pages}
                    onClick={() => void p.show(p.index + 1)}
                  >
                    ›
                  </button>
                </div>
              )}
            </div>
          )}
        </main>
        <footer>
          <b>{t.selected(p.selected.size)}</b>
          <button onClick={close}>{t.cancel}</button>
          <button className="op-primary" disabled={!p.selected.size || p.busy} onClick={() => setPanel('confirm')}>
            {drawer ? t.addWeb : t.add}
          </button>
        </footer>
      </div>
      {panel && (
        <div className="op-overlay">
          <section
            className={panel === 'confirm' ? 'op-box op-confirm' : 'op-box'}
            role="dialog"
            aria-label={panel === 'scope' ? t.accounts : panel === 'campaigns' ? t.campaigns : t.add}
          >
            {panel === 'scope' && (
              <>
                <h2>{t.accounts}</h2>
                <div className="op-line">
                  <label>
                    <input
                      type="checkbox"
                      checked={ids.length === p.accounts.length || !p.accounts.length}
                      onChange={(e) => setIds(e.target.checked ? p.accounts.map((a) => a.id) : [])}
                    />
                    {t.allAccounts}
                  </label>
                  {p.accounts.map((a) => (
                    <button
                      key={a.id}
                      aria-pressed={ids.includes(a.id)}
                      onClick={() => setIds(ids.includes(a.id) ? ids.filter((i) => i !== a.id) : [...ids, a.id])}
                    >
                      {a.name}
                    </button>
                  ))}
                </div>
                <div className="op-line">
                  {(['from', 'to'] as const).map((k) => (
                    <label key={k}>
                      {t[k]}{' '}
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
                <footer>
                  <button onClick={cancel}>{t.cancel}</button>
                  <button
                    className="op-primary"
                    disabled={!oldPhoneDays(dates) || (!ids.length && !!p.accounts.length)}
                    onClick={() => {
                      p.setScope(ids, dates.from, dates.to)
                      cancel()
                    }}
                  >
                    {t.apply}
                  </button>
                </footer>
              </>
            )}
            {panel === 'campaigns' && (
              <>
                <label>
                  {t.campaignSearch}
                  <input
                    autoFocus
                    type="search"
                    placeholder={t.campaignName}
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                  />
                </label>
                <div className="op-line">
                  {Object.entries(t.kinds).map(([k, label]) => (
                    <button
                      className="op-chip"
                      key={k}
                      aria-pressed={p.kind === k}
                      onClick={() => void p.find(term, k)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={!!p.catalog.rows.length && p.catalog.rows.every((c) => draft.has(c.id))}
                    onChange={(e) => p.toggleShown(e.target.checked)}
                  />
                  {t.shown}
                </label>
                <div
                  className="op-scroll"
                  onScroll={(e) => {
                    const el = e.currentTarget
                    if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) void p.find(term, p.kind, true)
                  }}
                >
                  {p.catalog.rows.map((c) => (
                    <label key={c.id} className="op-option">
                      <input type="checkbox" checked={draft.has(c.id)} onChange={() => p.toggleCampaign(c)} />
                      <span>
                        <b>{c.name}</b>
                        <small>
                          {oldCampaignKind(c.kind)} · {account(c.accountId)} · {c.status}
                        </small>
                      </span>
                      <span>
                        {n(c.size)} {t.data}
                      </span>
                    </label>
                  ))}
                  {p.loadingCatalog && t.reading(0)}
                  {p.catalogError && (
                    <div role="alert">
                      {p.catalogError} <button onClick={() => void p.find(term, p.kind)}>{t.retry}</button>
                    </div>
                  )}
                </div>
                <footer>
                  <small>
                    {t.showing(p.catalog.rows.length, p.catalog.total)}
                    {p.catalog.rows.length < p.catalog.total ? ' · ' + t.more : ''}
                  </small>
                  <button onClick={cancel}>{t.cancel}</button>
                  <button
                    className="op-primary"
                    disabled={term !== p.term || p.loadingCatalog}
                    onClick={() => {
                      p.apply()
                      cancel()
                    }}
                  >
                    {t.apply}
                  </button>
                </footer>
              </>
            )}
            {preview && (
              <>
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
                  <button onClick={cancel}>{t.back}</button>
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
              </>
            )}
          </section>
        </div>
      )}
    </dialog>
  )
}
