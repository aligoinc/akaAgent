/**
 * Form "Copy từ nguồn" (Đăng tin BĐS đợt 4, docs/BDS_LISTING_POST_DOT4.md): khách dán link trang cá nhân / danh sách tin của mình, chọn tài khoản
 * đăng, cách lấy, giới hạn và giờ lấy tin. Lưu = một nguồn + mỗi tài khoản một chiến dịch web_post_<trang>; bộ hẹn giờ trong main lấy các tin
 * chưa lấy, mới nhất trước (listingSourceService). Mở chiến dịch đã lưu: xem nguồn, đổi giới hạn / giờ / cách lấy, tạm dừng, lấy tin ngay, duyệt tin.
 * Form chỉ chặn luật biết sẵn (link, số, giờ, cài đặt đăng); "Kiểm nguồn" chỉ báo kết quả, không chặn lưu.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, CheckCircle2, CircleAlert, ExternalLink, Eye, Image as ImageIcon, Loader2, Pause, Play, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { ListingModeSwitch, ListingStep, ListingStepper, listingLoginText, type ListingStepperItem } from './ListingStep'
import { useListingItemSummaries } from './listingItemSummary'
import {
  LISTING_SITE_LABELS, LISTING_SITES_READY, defaultListingSiteSettings, validateListingForSite, emptyListingDraft,
  type ListingDraft, type ListingPostAccess, type ListingSite, type ListingSiteSettings, type ListingSiteSpec
} from '../../../../shared/listingPost'
import {
  LISTING_SOURCE_DEFAULTS, LISTING_SOURCE_LIMITS, LISTING_SOURCE_STATUS_LABELS, listingSourceTargetSites, listingSourceUrlProblem,
  normalizeListingSourceSettings, type ListingSourceCheckResult, type ListingSourceDraft, type ListingSourceItemRow, type ListingSourceMode,
  type ListingSourceRunResult, type ListingSourceSaveResult, type ListingSourceSettings, type ListingSourceTarget, type ListingSourceView
} from '../../../../shared/listingSource'
import { useCampaignStore } from '../../stores/campaignStore'
import { useUiStore } from '../../stores/uiStore'
import { callListingPost } from './listingPostApi'
import { newListingId } from './listingFormModel'
import { ListingSiteSettingsFields } from './ListingSiteCard'
import { ListingPreviewModal, type ListingPreviewSite } from './ListingPreviewModal'
import '../../styles/listingPost.css'

/** Câu cho khách của form (bản nháp, chờ anh duyệt: docs/BDS_LISTING_POST_DOT4.md mục 5). */
export const LISTING_SOURCE_FORM_TEXT = {
  title: 'Copy tin từ nguồn',
  intro: 'Dán link trang cá nhân hoặc trang danh sách tin của bạn. Mỗi ngày aka lấy các tin mới của trang, không lấy lại tin đã lấy.',
  modeReview: 'Chờ tôi duyệt rồi mới đăng',
  modeAuto: 'Tự đăng, không cần duyệt',
  checkHint: 'Bấm "Kiểm nguồn" để xem aka đọc được gì từ link này.',
  saved: 'Đã lưu. aka sẽ lấy tin theo giờ đã chọn khi app đang mở.',
  noReview: 'Chưa có tin chờ duyệt.',
  approveAll: (count: number) => `Duyệt và đăng ${count} tin đủ thông tin`,
  reviewNote: 'Duyệt thì tin vào hàng đăng của đúng tài khoản đã giao, theo hạn mức mỗi ngày của tài khoản. Chọn "Tự đăng, không cần duyệt" ở mục Cách lấy và đăng thì tin lấy về đăng luôn.',
  noSkipped: 'Chưa có tin nào bị bỏ qua.',
  noPosted: 'Chưa có tin nào được duyệt đăng.',
  noRejected: 'Chưa bỏ tin nào.'
} as const

/** Tab của phần Tin lấy về (bản thiết kế "Tin lấy về chờ duyệt"). */
type ItemTab = 'review' | 'skipped' | 'posted' | 'rejected'
const ITEM_TABS: ReadonlyArray<{ key: ItemTab; label: string }> = [
  { key: 'review', label: 'Chờ duyệt' },
  { key: 'skipped', label: 'Bỏ qua vì thiếu thông tin' },
  { key: 'posted', label: 'Đã đăng' },
  { key: 'rejected', label: 'Đã bỏ' }
]

interface FormState {
  url: string
  targets: ListingSourceTarget[]
  mode: ListingSourceMode
  perRun: string
  perDay: string
  times: string[]
  siteSettings: Partial<Record<ListingSite, ListingSiteSettings>>
}

function newFormState(): FormState {
  return {
    url: '', targets: [], mode: 'review', perRun: String(LISTING_SOURCE_DEFAULTS.perRun), perDay: String(LISTING_SOURCE_DEFAULTS.perDay),
    times: [...LISTING_SOURCE_DEFAULTS.times], siteSettings: {}
  }
}

function formFromSettings(settings: ListingSourceSettings): FormState {
  return {
    url: settings.url, targets: settings.targets.map(target => ({ ...target })), mode: settings.mode, perRun: String(settings.perRun),
    perDay: String(settings.perDay), times: [...settings.times], siteSettings: { ...settings.siteSettings }
  }
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
}

/** Một dòng về lượt lấy tin gần nhất (bản nháp, chờ anh duyệt). */
export function listingSourceRunSummary(result: ListingSourceRunResult | null): string {
  if (!result) return 'Chưa lấy tin lần nào.'
  const at = formatTime(result.at)
  if (result.error) return `Lượt ${at}: ${result.error}`
  if (!result.taken && !result.skipped) return `Lượt ${at}: không có tin mới.`
  const parts: string[] = []
  if (result.review) parts.push(`${result.review} tin chờ duyệt`)
  if (result.queued) parts.push(`${result.queued} tin đưa vào hàng đăng`)
  if (result.skipped) parts.push(`bỏ qua ${result.skipped} tin`)
  return `Lượt ${at}: lấy ${result.taken} tin${parts.length ? ` (${parts.join(', ')})` : ''}.`
}

interface Props {
  /** Mở chiến dịch đã lưu của nguồn (xem / đổi cài đặt / duyệt tin). Không có: thêm nguồn mới. */
  campaignId?: number | null
  /** Thêm nguồn mới với cài đặt chép từ nguồn có sẵn (Nhân bản). */
  cloneFromCampaignId?: number | null
  onClose: () => void
  onSaved?: () => void
  /** Chuyển sang Nhập tin (chỉ khi thêm nguồn mới). */
  onSwitchToManual?: () => void
}

export default function ListingSourceFormModal({ campaignId, cloneFromCampaignId, onClose, onSaved, onSwitchToManual }: Props) {
  const showAlert = useUiStore(s => s.showAlert)
  const allAccounts = useCampaignStore(s => s.accounts)
  const viewing = !!campaignId
  const [access, setAccess] = useState<ListingPostAccess | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [view, setView] = useState<ListingSourceView | null>(null)
  const [form, setForm] = useState<FormState>(newFormState)
  const [savedForm, setSavedForm] = useState<string>('')
  const [check, setCheck] = useState<ListingSourceCheckResult | null>(null)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ draft: ListingDraft; sites: ListingPreviewSite[] } | null>(null)
  const [itemTab, setItemTab] = useState<ItemTab>('review')
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const attemptRef = useRef<{ requestId: string; groupId: string; fingerprint: string } | null>(null)

  const specs = useMemo<Partial<Record<ListingSite, ListingSiteSpec>>>(() => access?.specs ?? {}, [access])
  const readySites = useMemo(() => LISTING_SITES_READY.filter(site => !!specs[site]), [specs])
  const accountsBySite = useMemo(() => {
    const out: Partial<Record<ListingSite, typeof allAccounts>> = {}
    for (const account of allAccounts) {
      if (account.flatformType !== 'web' || !account.webSite || account.isDelete || !readySites.includes(account.webSite)) continue
      ;(out[account.webSite] ??= []).push(account)
    }
    return out
  }, [allAccounts, readySites])
  const accountName = useCallback((id: number) => allAccounts.find(account => account.id === id)?.name ?? `Tài khoản ${id}`, [allAccounts])

  const loadView = useCallback(async (id: number) => {
    const data = await callListingPost<ListingSourceView>('source_view', { campaignId: id })
    setView(data)
    const next = formFromSettings(data.source.settings)
    setForm(next)
    setSavedForm(JSON.stringify(next))
    return data
  }, [])

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const data = await callListingPost<ListingPostAccess>('access')
        if (!alive) return
        setAccess(data)
        if (campaignId) await loadView(campaignId)
        else if (cloneFromCampaignId) {
          const source = await callListingPost<ListingSourceView>('source_view', { campaignId: cloneFromCampaignId })
          if (alive) setForm(formFromSettings(source.source.settings))
        }
      } catch (error) {
        if (alive) setLoadError(error instanceof Error ? error.message : 'Không mở được. Vui lòng thử lại.')
      }
    })()
    return () => { alive = false }
  }, [campaignId, cloneFromCampaignId, loadView])

  const sites = useMemo(() => listingSourceTargetSites(form.targets), [form.targets])
  const settingsOf = useCallback((site: ListingSite): ListingSiteSettings => form.siteSettings[site] ?? defaultListingSiteSettings(specs[site]!),
    [form.siteSettings, specs])
  const settingsFor = useCallback((value: FormState): Partial<ListingSourceSettings> => ({
    url: value.url, targets: value.targets, mode: value.mode, perRun: Number(value.perRun), perDay: Number(value.perDay), times: value.times,
    siteSettings: Object.fromEntries(listingSourceTargetSites(value.targets).filter(site => specs[site]).map(site => [site, value.siteSettings[site] ?? defaultListingSiteSettings(specs[site]!)])),
  }), [specs])

  // Lỗi chặn lưu: luật biết sẵn (link, tài khoản, số, giờ, cài đặt đăng bắt buộc của trang đích).
  const blockers = useMemo(() => {
    const normalized = normalizeListingSourceSettings(settingsFor(form))
    const reasons = normalized.ok ? [] : [...normalized.reasons]
    for (const site of sites) {
      const spec = specs[site]
      if (!spec) continue
      for (const issue of validateListingForSite(emptyListingDraft(), spec, {}, settingsOf(site))) {
        if (issue.field.startsWith('settings.')) reasons.push(`${LISTING_SITE_LABELS[site]}: ${issue.message}`)
      }
    }
    return Array.from(new Set(reasons))
  }, [form, sites, specs, settingsFor, settingsOf])
  const urlProblem = form.url.trim() ? listingSourceUrlProblem(form.url) : null
  const dirty = viewing && JSON.stringify(form) !== savedForm

  const toggleAccount = (site: ListingSite, accountId: number, on: boolean) => {
    setForm(prev => ({
      ...prev,
      targets: on ? [...prev.targets.filter(target => target.accountId !== accountId), { site, accountId }] : prev.targets.filter(target => target.accountId !== accountId)
    }))
  }

  const runCheck = async () => {
    setChecking(true)
    setCheck(null)
    setCheckError(null)
    try {
      const value = settingsFor(form)
      setCheck(await callListingPost<ListingSourceCheckResult>('source_check', { url: value.url, targets: value.targets, siteSettings: value.siteSettings }))
    } catch (error) {
      setCheckError(error instanceof Error ? error.message : 'Không kiểm được nguồn. Vui lòng thử lại.')
    } finally {
      setChecking(false)
    }
  }

  const save = async () => {
    if (blockers.length) return
    setBusy('save')
    try {
      const settings = settingsFor(form)
      const fingerprint = JSON.stringify(settings)
      if (!attemptRef.current || attemptRef.current.fingerprint !== fingerprint) attemptRef.current = { requestId: newListingId(), groupId: newListingId(), fingerprint }
      await callListingPost<ListingSourceSaveResult>('source_save', { requestId: attemptRef.current.requestId, groupId: attemptRef.current.groupId, settings })
      onSaved?.()
      showAlert(LISTING_SOURCE_FORM_TEXT.saved, 'success')
      onClose()
    } catch (error) {
      showAlert(error instanceof Error ? error.message : 'Lưu chưa xong. Vui lòng bấm Lưu lại.', 'error')
    } finally {
      setBusy(null)
    }
  }

  const saveChanges = async () => {
    if (!view || blockers.length) return
    setBusy('update')
    try {
      const data = await callListingPost<ListingSourceView>('source_update', { id: view.source.id, settings: settingsFor(form) })
      setView(data)
      const next = formFromSettings(data.source.settings)
      setForm(next)
      setSavedForm(JSON.stringify(next))
      onSaved?.()
    } catch (error) {
      showAlert(error instanceof Error ? error.message : 'Không lưu được. Vui lòng thử lại.', 'error')
    } finally {
      setBusy(null)
    }
  }

  const setActive = async (active: boolean) => {
    if (!view) return
    setBusy('active')
    try {
      setView(await callListingPost<ListingSourceView>('source_update', { id: view.source.id, active }))
      onSaved?.()
    } catch (error) {
      showAlert(error instanceof Error ? error.message : 'Không thực hiện được. Vui lòng thử lại.', 'error')
    } finally {
      setBusy(null)
    }
  }

  const runNow = async () => {
    if (!view) return
    setBusy('run')
    try {
      await callListingPost('source_run_now', { id: view.source.id })
      showAlert('aka sẽ lấy tin trong ít phút. Mở lại cửa sổ này để xem tin lấy về.', 'info')
    } catch (error) {
      showAlert(error instanceof Error ? error.message : 'Không thực hiện được. Vui lòng thử lại.', 'error')
    } finally {
      setBusy(null)
    }
  }

  const decide = async (items: ListingSourceItemRow[], decision: 'approve' | 'reject') => {
    if (!view || !items.length) return
    setBusy(decision)
    try {
      const result = await callListingPost<{ done: number; failed: number }>('source_decide', { sourceId: view.source.id, itemIds: items.map(item => item.id), decision })
      if (result.failed) showAlert(`${result.failed} tin chưa ${decision === 'approve' ? 'duyệt' : 'bỏ'} được. Vui lòng thử lại.`, 'error')
      await loadView(campaignId!)
      onSaved?.()
    } catch (error) {
      showAlert(error instanceof Error ? error.message : 'Không thực hiện được. Vui lòng thử lại.', 'error')
    } finally {
      setBusy(null)
    }
  }

  const openPreview = async (item: ListingSourceItemRow) => {
    if (!item.listingPostId) return
    try {
      const stored = await callListingPost<{ draft: ListingSourceDraft } | null>('get', { id: item.listingPostId })
      if (!stored) { showAlert('Không còn tin này.', 'error'); return }
      const draft = stored.draft
      setPreview({
        draft,
        sites: item.targets.flatMap(target => {
          const spec = specs[target.site]
          if (!spec) return []
          const overrides = draft.siteOverrides?.[target.site] ?? {}
          const settings = form.siteSettings[target.site] ?? defaultListingSiteSettings(spec)
          return [{ site: target.site, spec, accountName: accountName(target.accountId), overrides, settings, issues: validateListingForSite(draft, spec, overrides, settings) }]
        })
      })
    } catch (error) {
      showAlert(error instanceof Error ? error.message : 'Không mở được tin. Vui lòng thử lại.', 'error')
    }
  }

  const disabled = busy !== null
  const header = viewing ? 'Copy tin từ nguồn' : LISTING_SOURCE_FORM_TEXT.title

  // 1. Trang đích và tài khoản: mỗi tài khoản một dòng (chọn được nhiều tài khoản, kể cả cùng một trang).
  const accountSection = (
    <ListingStep n={1} title="Trang đích và tài khoản">
      {readySites.map(site => {
        const accounts = accountsBySite[site] || []
        const chosen = form.targets.filter(target => target.site === site)
        if (viewing) {
          if (!chosen.length) return null
          return (
            <div key={site} className="listing-site-pick" data-site={site}>
              {chosen.map(target => {
                const account = accounts.find(item => item.id === target.accountId)
                const login = listingLoginText(account?.loginStatus)
                return (
                  <div key={target.accountId} className="listing-account-row is-locked is-selected listing-account-row-plain">
                    <span className="listing-account-site">{LISTING_SITE_LABELS[site]}</span>
                    <span className="listing-account-name">{accountName(target.accountId)}</span>
                    {login ? <span className="listing-account-login" data-ok={login.ok}>{login.text}</span> : <span />}
                  </div>
                )
              })}
            </div>
          )
        }
        return (
          <div key={site} className="listing-site-pick" data-site={site}>
            {accounts.length ? accounts.map(account => {
              const checked = chosen.some(target => target.accountId === account.id)
              const login = listingLoginText(account.loginStatus)
              return (
                <label key={account.id} className={`listing-account-row${checked ? ' is-selected' : ''}`}>
                  <input type="checkbox" checked={checked} disabled={disabled}
                    onChange={event => toggleAccount(site, account.id, event.target.checked)} />
                  <span className="listing-account-site">{LISTING_SITE_LABELS[site]}</span>
                  <span className="listing-account-name">{account.name}</span>
                  {login ? <span className="listing-account-login" data-ok={login.ok}>{login.text}</span> : <span />}
                </label>
              )
            }) : (
              <div className="listing-account-row is-locked listing-account-row-plain">
                <span className="listing-account-site">{LISTING_SITE_LABELS[site]}</span>
                <span className="listing-muted">Chưa có tài khoản {LISTING_SITE_LABELS[site]}.</span>
                <span />
              </div>
            )}
          </div>
        )
      })}
      {!viewing && form.targets.length > 1 && sites.length < form.targets.length ? (
        <span className="listing-muted">Nhiều tài khoản cùng một trang: mỗi tin giao lần lượt cho một tài khoản.</span>
      ) : null}
    </ListingStep>
  )

  // 2. Nguồn tin: link + Kiểm nguồn (chỉ báo, không chặn lưu).
  const sourceSection = (
    <ListingStep n={2} title="Nguồn tin">
      <span className="listing-field-label">Link trang danh sách tin của bạn</span>
      <div className="listing-source-url">
        <input className="listing-input" value={form.url} disabled={viewing || disabled} placeholder="https://…"
          aria-label="Link nguồn" onChange={event => { setForm(prev => ({ ...prev, url: event.target.value })); setCheck(null); setCheckError(null) }} />
        {viewing ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.open(form.url, '_blank', 'noopener')}><ExternalLink size={14} /> Mở</button>
        ) : (
          <button type="button" className="btn btn-primary btn-sm" disabled={checking || !!urlProblem || !form.url.trim() || !form.targets.length} onClick={() => void runCheck()}>
            {checking ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Kiểm nguồn
          </button>
        )}
      </div>
      {urlProblem ? <span className="listing-field-error">{urlProblem}</span> : null}
      {!viewing && !check && !checkError && !checking && form.url.trim() && !urlProblem ? (
        <span className="listing-muted">{form.targets.length ? LISTING_SOURCE_FORM_TEXT.checkHint : 'Chọn tài khoản đăng để kiểm nguồn.'}</span>
      ) : null}
      {checking ? <span className="listing-muted">Đang đọc trang nguồn và tin mới nhất (có thể mất một phút)…</span> : null}
      {checkError ? <span className="listing-field-error">{checkError}</span> : null}
      {check ? (
        <div className="listing-source-check" data-testid="source-check" data-ok={!!check.sample && check.sample.sites.every(item => item.ok)}>
          <div className="listing-source-check-head">
            <strong>{LISTING_SITE_LABELS[check.site]}</strong>
            <span>Đọc được {check.listed} tin trên trang.</span>
          </div>
          {check.sample ? (
            <div className="listing-source-sample">
              <div className="listing-source-sample-title">
                Tin đọc thử: <button type="button" className="listing-link" onClick={() => window.open(check.sample!.url, '_blank', 'noopener')}>{check.sample.title || check.sample.url}</button>
                <span className="listing-muted"> · {check.sample.photos} ảnh</span>
              </div>
              {check.sample.sites.map(item => (
                <div key={item.site} className="listing-source-sample-site" data-ok={item.ok}>
                  {item.ok ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
                  <span>{LISTING_SITE_LABELS[item.site]}: {item.ok ? 'đủ thông tin để đăng' : item.issues.slice(0, 3).join('; ')}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="listing-muted">Trang chưa có tin nào để đọc thử.</div>
          )}
        </div>
      ) : null}
    </ListingStep>
  )

  // 3. Cách lấy và đăng: số tin, chờ duyệt / tự đăng.
  const howSection = (
    <ListingStep n={3} title="Cách lấy và đăng">
      <div className="listing-source-limits">
        <label className="listing-field">
          <span className="listing-field-label">Số tin mỗi lượt</span>
          <input className="listing-input" type="number" min={1} max={LISTING_SOURCE_LIMITS.perRunMax} value={form.perRun} disabled={disabled}
            aria-label="Số tin mỗi lượt" onChange={event => setForm(prev => ({ ...prev, perRun: event.target.value }))} />
        </label>
        <label className="listing-field">
          <span className="listing-field-label">Số tin mỗi ngày</span>
          <input className="listing-input" type="number" min={1} max={LISTING_SOURCE_LIMITS.perDayMax} value={form.perDay} disabled={disabled}
            aria-label="Số tin mỗi ngày" onChange={event => setForm(prev => ({ ...prev, perDay: event.target.value }))} />
        </label>
      </div>
      <span className="listing-muted">Lấy tin mới nhất trước, không lấy lại tin đã lấy. Tin thiếu thông tin cho trang nào thì không đăng lên trang đó.</span>
      <span className="listing-field-label">Trước khi đăng</span>
      <div className="listing-options listing-options-stack">
        <label className={`listing-option${form.mode === 'review' ? ' is-selected' : ''}`}>
          <input type="radio" checked={form.mode === 'review'} disabled={disabled} onChange={() => setForm(prev => ({ ...prev, mode: 'review' }))} />
          <span>{LISTING_SOURCE_FORM_TEXT.modeReview}</span>
          <span className="listing-option-tag">Mặc định</span>
        </label>
        <label className={`listing-option${form.mode === 'auto' ? ' is-selected' : ''}`}>
          <input type="radio" checked={form.mode === 'auto'} disabled={disabled} onChange={() => setForm(prev => ({ ...prev, mode: 'auto' }))} />
          <span>{LISTING_SOURCE_FORM_TEXT.modeAuto}</span>
        </label>
      </div>
    </ListingStep>
  )

  // 4. Lịch chạy: giờ lấy tin + cài đặt đăng của từng trang đích.
  const scheduleSection = (
    <ListingStep n={4} title="Lịch chạy">
      <span className="listing-field-label">Giờ lấy tin mỗi ngày</span>
      <div className="listing-source-times">
        {form.times.map((time, index) => (
          <span key={index} className="listing-source-time">
            <input type="time" className="listing-input listing-input-time" value={time} disabled={disabled} aria-label={`Giờ lấy tin ${index + 1}`}
              onChange={event => setForm(prev => ({ ...prev, times: prev.times.map((item, i) => i === index ? event.target.value : item) }))} />
            {form.times.length > 1 ? (
              <button type="button" className="btn-icon" title="Bỏ giờ này" disabled={disabled}
                onClick={() => setForm(prev => ({ ...prev, times: prev.times.filter((_item, i) => i !== index) }))}><Trash2 size={14} /></button>
            ) : null}
          </span>
        ))}
        {form.times.length < LISTING_SOURCE_LIMITS.timesMax ? (
          <button type="button" className="btn btn-ghost btn-sm" disabled={disabled} onClick={() => setForm(prev => ({ ...prev, times: [...prev.times, '14:00'] }))}>
            <Plus size={14} /> Thêm giờ
          </button>
        ) : null}
      </div>
      {sites.map(site => specs[site] ? (
        <div key={site} className="listing-source-site-settings">
          <div className="listing-site-pick-name">{LISTING_SITE_LABELS[site]}</div>
          <ListingSiteSettingsFields spec={specs[site]!} settings={settingsOf(site)} disabled={disabled}
            onSettings={patch => setForm(prev => ({ ...prev, siteSettings: { ...prev.siteSettings, [site]: { ...(prev.siteSettings[site] ?? defaultListingSiteSettings(specs[site]!)), ...patch } } }))} />
        </div>
      ) : null)}
    </ListingStep>
  )

  const itemTargets = (item: ListingSourceItemRow) => item.targets.map(target => `${LISTING_SITE_LABELS[target.site]} (${accountName(target.accountId)})`).join(', ')
  // Lý do không đăng lên từng trang (tin bị bỏ: mọi trang; tin đã lấy: các trang tin thiếu thông tin).
  const itemSiteIssues = (item: ListingSourceItemRow) => Object.entries(item.siteIssues).map(([site, issue]) => (
    <span key={site} className="listing-chip is-warning listing-chip-wrap" data-testid="source-item-site-issue">Không đăng lên {LISTING_SITE_LABELS[site as ListingSite]}: {issue}</span>
  ))
  const itemTargetChips = (item: ListingSourceItemRow) => item.targets.map(target => (
    <span key={`${target.site}-${target.accountId}`} className="listing-chip is-success">{LISTING_SITE_LABELS[target.site]} · {accountName(target.accountId)}</span>
  ))

  // Tin lấy về: 4 tab Chờ duyệt / Bỏ qua vì thiếu thông tin / Đã đăng / Đã bỏ (bản thiết kế "Tin lấy về chờ duyệt").
  const itemsByTab: Record<ItemTab, ListingSourceItemRow[]> = {
    review: view?.review ?? [],
    skipped: (view?.recent ?? []).filter(item => item.status === 'skipped'),
    posted: (view?.recent ?? []).filter(item => item.status === 'queued' || item.status === 'approved'),
    rejected: (view?.recent ?? []).filter(item => item.status === 'rejected')
  }
  const shownItems = itemsByTab[itemTab]
  const summaries = useListingItemSummaries(shownItems.map(item => item.listingPostId ?? 0).filter(id => id > 0))
  const emptyText: Record<ItemTab, string> = {
    review: LISTING_SOURCE_FORM_TEXT.noReview, skipped: LISTING_SOURCE_FORM_TEXT.noSkipped,
    posted: LISTING_SOURCE_FORM_TEXT.noPosted, rejected: LISTING_SOURCE_FORM_TEXT.noRejected
  }
  const itemRow = (item: ListingSourceItemRow) => {
    const summary = item.listingPostId ? summaries.get(item.listingPostId) : undefined
    const showReason = item.status === 'skipped' || item.status === 'rejected'
    return (
      <div key={item.id} className="listing-source-item" data-status={item.status} data-testid={item.status === 'review' ? 'source-review-item' : 'source-item'}>
        <div className="listing-source-thumb" aria-hidden="true">
          {summary?.cover ? <img src={summary.cover} alt="" loading="lazy" /> : <ImageIcon size={18} />}
        </div>
        <div className="listing-source-item-main">
          <button type="button" className="listing-link listing-source-item-title" onClick={() => window.open(item.url, '_blank', 'noopener')}>{item.title || item.url}</button>
          {summary?.facts ? <span className="listing-source-item-facts">{summary.facts}</span> : null}
          <span className="listing-muted">
            Lấy về {formatTime(item.createdAt)}
            {item.status === 'queued' || item.status === 'approved' ? ` · ${LISTING_SOURCE_STATUS_LABELS[item.status]}` : ''}
            {showReason && item.reason ? ` · ${item.reason}` : ''}
          </span>
          <div className="listing-source-item-chips">
            {item.status === 'review' || item.status === 'queued' || item.status === 'approved' ? itemTargetChips(item) : null}
            {item.status === 'rejected' ? null : itemSiteIssues(item)}
          </div>
        </div>
        <div className="listing-source-item-actions">
          <button type="button" className="btn btn-secondary btn-sm" disabled={!item.listingPostId} onClick={() => void openPreview(item)}><Eye size={14} /> Xem trước</button>
          {item.status === 'review' ? (
            <>
              <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => void decide([item], 'reject')}>Bỏ</button>
              <button type="button" className="btn btn-primary btn-sm" disabled={disabled} onClick={() => void decide([item], 'approve')}>Duyệt</button>
            </>
          ) : null}
        </div>
      </div>
    )
  }
  const reviewSection = view ? (
    <section className="listing-section listing-source-items" data-step="items">
      <div className="listing-source-head">
        <h3 className="listing-section-title">Tin lấy về</h3>
        {view.review.length ? (
          <button type="button" className="btn btn-primary btn-sm" disabled={disabled} onClick={() => void decide(view.review, 'approve')}>
            {busy === 'approve' ? <Loader2 size={14} className="spin" /> : <Check size={14} />} {LISTING_SOURCE_FORM_TEXT.approveAll(view.review.length)}
          </button>
        ) : null}
      </div>
      <div className="listing-site-tabs" role="tablist">
        {ITEM_TABS.map(tab => (
          <button key={tab.key} type="button" role="tab" aria-selected={itemTab === tab.key}
            className={`listing-site-tab${itemTab === tab.key ? ' is-active' : ''}`} onClick={() => setItemTab(tab.key)}>
            {tab.label} · {itemsByTab[tab.key].length}
          </button>
        ))}
      </div>
      {shownItems.length ? shownItems.map(itemRow) : <span className="listing-muted">{emptyText[itemTab]}</span>}
      {itemTab === 'review' && view.review.length ? <span className="listing-muted">{LISTING_SOURCE_FORM_TEXT.reviewNote}</span> : null}
    </section>
  ) : null

  const statusBanner = view ? (
    <div className="listing-banner">
      <span>
        {view.source.active ? 'Đang lấy tin' : 'Đã tạm dừng'} · {listingSourceRunSummary(view.source.lastResult)}
        {view.source.active && view.source.nextRunAt ? ` Lượt kế: ${formatTime(view.source.nextRunAt)}.` : ''}
        {` Hôm nay đã lấy ${view.source.todayTaken}/${view.source.settings.perDay} tin.`}
      </span>
      <button type="button" className="btn btn-secondary btn-sm" disabled={disabled || !view.source.active} onClick={() => void runNow()}>
        {busy === 'run' ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Lấy tin ngay
      </button>
      <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => void setActive(!view.source.active)}>
        {view.source.active ? <><Pause size={14} /> Tạm dừng</> : <><Play size={14} /> Chạy tiếp</>}
      </button>
    </div>
  ) : null

  // Panel trái như form thêm chiến dịch.
  const perRunOk = Number.isInteger(Number(form.perRun)) && Number(form.perRun) >= 1 && Number(form.perRun) <= LISTING_SOURCE_LIMITS.perRunMax
  const perDayOk = Number.isInteger(Number(form.perDay)) && Number(form.perDay) >= 1 && Number(form.perDay) <= LISTING_SOURCE_LIMITS.perDayMax
  const siteSettingsOk = (site: ListingSite) => !specs[site] || !validateListingForSite(emptyListingDraft(), specs[site]!, {}, settingsOf(site))
    .some(issue => issue.field.startsWith('settings.'))
  const stepperItems: ListingStepperItem[] = [
    ...(view ? [{ key: 'items', title: 'Tin lấy về', info: true, fields: ITEM_TABS.filter(tab => tab.key === 'review' || itemsByTab[tab.key].length)
      .map(tab => ({ label: `${tab.label} · ${itemsByTab[tab.key].length}`, done: tab.key !== 'review' || !view.review.length })) }] : []),
    { key: '1', n: 1, title: 'Trang đích và tài khoản', fields: form.targets.map(target => ({
      label: `${LISTING_SITE_LABELS[target.site]} · ${accountName(target.accountId)}`, done: true })) },
    { key: '2', n: 2, title: 'Nguồn tin', fields: [{ label: 'Link nguồn', done: !!form.url.trim() && !urlProblem }] },
    { key: '3', n: 3, title: 'Cách lấy và đăng', fields: [
      { label: 'Số tin mỗi lượt', done: perRunOk },
      { label: 'Số tin mỗi ngày', done: perDayOk && (!perRunOk || Number(form.perRun) <= Number(form.perDay)) },
      { label: form.mode === 'auto' ? LISTING_SOURCE_FORM_TEXT.modeAuto : LISTING_SOURCE_FORM_TEXT.modeReview, done: true }
    ] },
    { key: '4', n: 4, title: 'Lịch chạy', fields: [
      { label: 'Giờ lấy tin mỗi ngày', done: form.times.length > 0 && form.times.every(time => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) },
      ...sites.map(site => ({ label: LISTING_SITE_LABELS[site], done: siteSettingsOk(site) }))
    ] }
  ]

  const body = loadError ? (
    <div className="listing-post-message">{loadError}</div>
  ) : !access || (viewing && !view) ? (
    <div className="listing-post-message"><Loader2 size={16} className="spin" /> Đang mở…</div>
  ) : !access.enabled ? (
    <div className="listing-post-message">Tính năng này chưa được kích hoạt hoặc đã hết hạn.</div>
  ) : (
    <div className="listing-source-layout">
      <ListingStepper items={stepperItems} scrollRef={bodyRef} />
      <div className="listing-source-body" ref={bodyRef}>
      {statusBanner}
      {reviewSection}
      {accountSection}
      {sourceSection}
      {howSection}
      {scheduleSection}
      </div>
    </div>
  )

  const showFooter = !!access && access.enabled && !loadError && (!viewing || !!view)
  return createPortal(
    <div className="modal-overlay campaign-form-modal-overlay">
      <div className="campaign-full-modal listing-post-modal listing-source-modal" role="dialog" aria-label={header}>
        <div className="modal-header listing-post-head">
          <div className="listing-post-head-text">
            <span className="modal-title">{header}</span>
            {!viewing ? <span className="listing-muted">{LISTING_SOURCE_FORM_TEXT.intro}</span> : null}
          </div>
          {!viewing && onSwitchToManual ? (
            <ListingModeSwitch active="source" disabled={busy === 'save'} onManual={onSwitchToManual} onSource={() => undefined} />
          ) : null}
          <button type="button" className="btn-icon" onClick={onClose} disabled={busy === 'save'} aria-label="Đóng"><X size={18} /></button>
        </div>
        {body}
        {showFooter ? (
          <div className="listing-post-footer">
            <div className="listing-post-blockers">
              {blockers.length && (!viewing || dirty) ? (
                <span className="listing-field-error">{blockers[0]}{blockers.length > 1 ? ` (và ${blockers.length - 1} lý do khác)` : ''}</span>
              ) : !viewing ? (
                <span className="listing-muted">{form.mode === 'auto' ? 'Tin lấy về được đăng ngay, không chờ duyệt.' : 'Tin lấy về chờ bạn duyệt ở chiến dịch này.'}</span>
              ) : null}
            </div>
            {viewing ? (
              <button type="button" className="btn btn-primary btn-sm" disabled={disabled || !dirty || blockers.length > 0} onClick={() => void saveChanges()}>
                {busy === 'update' ? <Loader2 size={14} className="spin" /> : null} Lưu thay đổi
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" disabled={disabled || blockers.length > 0} onClick={() => void save()}>
                {busy === 'save' ? <Loader2 size={14} className="spin" /> : null} Lưu {form.targets.length} chiến dịch
              </button>
            )}
          </div>
        ) : null}
        {preview ? <ListingPreviewModal draft={preview.draft} sites={preview.sites} onClose={() => setPreview(null)} /> : null}
      </div>
    </div>,
    document.body
  )
}
