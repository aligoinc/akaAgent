/**
 * Form Đăng tin BĐS (V738, đợt 1): cột trái là cài đặt + tin gốc (ô nhập thật, aka điền được, khách gõ đè được) + thẻ theo từng trang;
 * cột phải là aka nhập liệu. Lưu = một tin gốc + mỗi tài khoản một chiến dịch web_post_<trang> (main: listingPostService). DB chưa có bộ chạy
 * đăng tin (access.autoPost = false) thì chiến dịch lưu ở trạng thái tạm dừng.
 * Phương án docs/BDS_LISTING_POST_PLAN.md mục 3.4–3.7.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CircleAlert, Copy, Edit3, ExternalLink, Eye, Loader2, Save, Sparkles, X } from 'lucide-react'
import {
  LISTING_FIELDS, LISTING_SITE_HOME_URLS, LISTING_SITE_LABELS, LISTING_SITES_READY, activeSiteFields, defaultListingSiteSettings,
  getListingSiteByActionId, listingSaveBlockers, setListingFieldByUser, validateListingForSite,
  type ListingEditScope, type ListingFieldKey, type ListingGroupInfo, type ListingIssue, type ListingPostAccess, type ListingSaveRequest,
  type ListingSaveResult, type ListingSite, type ListingSiteSettings, type ListingSiteSpec, type ListingUpdateRequest, type ListingUpdateResult
} from '../../../../shared/listingPost'
import type { Campaign } from '../../../../shared/types'
import { useCampaignStore } from '../../stores/campaignStore'
import { useUiStore } from '../../stores/uiStore'
import { useBrowserOpenStore } from '../../stores/browserOpenStore'
import { callListingPost, ListingPostCallError } from './listingPostApi'
import {
  listingEditFormState, listingEditSkipped, listingFormFingerprint, listingFormHasContent, listingTargets, listingUpdateMessage,
  newListingFormState, newListingId, parseListingFormDraft, serializeListingForm, type ListingFormState
} from './listingFormModel'
import { ListingFieldInput } from './ListingFieldInput'
import { ListingSiteCard } from './ListingSiteCard'
import { ListingPhotos } from './ListingPhotos'
import { ListingPreviewModal, type ListingPreviewSite } from './ListingPreviewModal'
import { ListingAiPanel } from './ListingAiPanel'
import { useListingAi, type ListingAiAttachment } from './useListingAi'
import { listingHistoryNote } from '../../../../shared/listingPost'
import { useListingHistory } from './useListingHistory'
import { ListingEditScopeModal } from './ListingEditScopeModal'
import { ListingStep, ListingStepper, ListingModeSwitch, listingLoginText, type ListingStepperItem } from './ListingStep'
import '../../styles/listingPost.css'

/** Ô tin gốc theo thứ tự hiện trên form (một lưới, theo bản thiết kế KhGgd5QFKRNuL7Lrf7HHWP). */
const FIELD_ORDER: ListingFieldKey[] = [
  'deal', 'propertyType', 'project', 'province',
  'district', 'oldWard', 'ward', 'street', 'houseNumber',
  'area', 'width', 'length', 'frontage', 'roadWidth', 'price', 'priceUnit',
  'legal', 'bedrooms', 'bathrooms', 'floors', 'direction', 'furniture'
]

/** Câu dưới tiêu đề form và các thẻ (chờ anh duyệt). */
export const LISTING_FORM_TEXT = {
  subtitle: 'Gửi chữ, ảnh hoặc tệp để aka điền, hoặc tự gõ vào các ô. Hai cách dùng song song được. Mỗi tài khoản một chiến dịch, cùng một nhóm.',
  accountHint: 'Mỗi trang chọn một tài khoản.',
  scheduleNote: 'Tin đăng một lần, đăng xong thì chiến dịch hoàn thành. App Desktop phải đang mở.',
  fieldsHint: 'Ô nào cũng gõ được. Ô bạn tự nhập, aka không ghi đè.'
} as const

// Câu anh duyệt 09/12/2026 (chỉ hiện khi hệ thống chưa bật tự đăng tin: web_post.campaigns.autoPost).
export const LISTING_SAVE_SUCCESS_NOTE = 'Tin đã lưu, sẽ được đăng khi hệ thống bật tự đăng tin.'
export const LISTING_AUTO_POST_OFF_NOTE = 'Hệ thống chưa bật tự đăng tin. Tin đã lưu sẽ được đăng khi bật.'
/** Câu sau khi lưu khi đã có tự đăng (bản nháp, chờ anh duyệt). */
export const LISTING_SAVE_AUTO_NOTE = 'Tin sẽ được đăng lên trang theo lịch đã chọn khi app đang mở.'

interface Props {
  /** Mở chiến dịch đăng tin đã lưu (xem; có Sửa tin, Nhân bản tin). */
  campaign?: Pick<Campaign, 'id' | 'actionId' | 'accountId' | 'extraSettings'> | null
  /** Mở luôn ở chế độ thêm mới với nội dung của chiến dịch (menu Nhân bản). */
  startAsClone?: boolean
  /** Mở từ nút Sửa: đọc xong tin thì vào luôn bước sửa (hỏi một chiến dịch / cả nhóm). */
  startEdit?: boolean
  onClose: () => void
  onSaved?: () => void
  /** Chuyển sang Copy từ nguồn (chỉ khi thêm mới). */
  onSwitchToSource?: () => void
}

function formatTime(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
}

export default function ListingPostFormModal({ campaign, startAsClone, startEdit, onClose, onSaved, onSwitchToSource }: Props) {
  const showAlert = useUiStore(s => s.showAlert)
  const showConfirm = useUiStore(s => s.showConfirm)
  const allAccounts = useCampaignStore(s => s.accounts)
  const [mode, setMode] = useState<'create' | 'view' | 'edit'>(campaign && !startAsClone ? 'view' : 'create')
  const viewOnly = mode === 'view'
  const editing = mode === 'edit'
  // Sửa tin đã lưu: nhóm chiến dịch tạo cùng lúc + phạm vi sửa (một chiến dịch / cả nhóm).
  const [edit, setEdit] = useState<{ scope: ListingEditScope; group: ListingGroupInfo } | null>(null)
  const [loadingEdit, setLoadingEdit] = useState(false)
  // Nhóm có nhiều chiến dịch: hỏi sửa một chiến dịch hay cả nhóm bằng hộp chọn có bảng chiến dịch.
  const [scopeAsk, setScopeAsk] = useState<ListingGroupInfo | null>(null)
  // Thẻ "Thông tin riêng theo trang": trang đang mở.
  const [activeSite, setActiveSite] = useState<ListingSite | null>(null)
  const [loaded, setLoaded] = useState(false)
  const autoEditRef = useRef(false)
  const [access, setAccess] = useState<ListingPostAccess | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [form, setForm] = useState<ListingFormState>(newListingFormState)
  const formRef = useRef(form)
  formRef.current = form
  const [draftRecord, setDraftRecord] = useState<{ id: string; updatedAt: string } | null>(null)
  const [pendingDraft, setPendingDraft] = useState<{ id: string; updatedAt: string; state: ListingFormState } | null>(null)
  const [savedFingerprint, setSavedFingerprint] = useState(() => listingFormFingerprint(newListingFormState()))
  const [saving, setSaving] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  // Mã của lần lưu: bấm Lưu lại khi tin chưa đổi thì dùng lại để không tạo trùng; tin đổi thì mã mới.
  const attemptRef = useRef<{ requestId: string; groupId: string; fingerprint: string } | null>(null)
  const mainRef = useRef<HTMLDivElement | null>(null)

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

  const targets = useMemo(() => listingTargets(form), [form])
  const settingsOf = useCallback((site: ListingSite): ListingSiteSettings => form.settings[site] ?? defaultListingSiteSettings(specs[site]!), [form.settings, specs])
  const issuesBySite = useMemo(() => {
    const out: Partial<Record<ListingSite, ListingIssue[]>> = {}
    for (const target of targets) {
      const spec = specs[target.site]
      if (spec) out[target.site] = validateListingForSite(form.draft, spec, form.overrides[target.site], settingsOf(target.site))
    }
    return out
  }, [form.draft, form.overrides, settingsOf, specs, targets])
  // Tin cùng tiêu đề tài khoản đã đăng / đang chờ đăng lên trang: chỉ báo ở phần của trang.
  const history = useListingHistory({ enabled: !viewOnly && access?.enabled === true, draft: form.draft, targets, excludeGroupId: edit?.group.groupId ?? null })
  const blockers = useMemo(() => listingSaveBlockers({
    draft: form.draft, targets, specs, overrides: form.overrides, settings: form.settings, openItems: form.items
  }), [form.draft, form.items, form.overrides, form.settings, specs, targets])

  // Ô tin gốc trang đã chọn bắt buộc (kèm trang cần ô đó), lỗi bộ kiểm theo ô, ô có mục aka cần xem.
  const requiredBy = useMemo(() => {
    const out = new Map<ListingFieldKey, ListingSite[]>()
    const add = (key: ListingFieldKey, site: ListingSite) => {
      const sites = out.get(key) ?? []
      if (!sites.includes(site)) sites.push(site)
      out.set(key, sites)
    }
    for (const target of targets) {
      const spec = specs[target.site]
      if (!spec) continue
      for (const field of activeSiteFields(form.draft, spec)) if (field.required && field.from) add(field.from, target.site)
      for (const rule of spec.requireOneOf || []) {
        const sets = rule.groups.map(group => group.map(key => spec.fields.find(field => field.key === key)?.from).filter(Boolean))
        for (const key of sets[0] || []) if (sets.every(set => set.includes(key))) add(key as ListingFieldKey, target.site)
      }
    }
    return out
  }, [form.draft, specs, targets])
  const issueByField = useMemo(() => {
    const out = new Map<ListingFieldKey, string>()
    for (const issues of Object.values(issuesBySite)) for (const issue of issues || []) {
      if (issue.listingField && !out.has(issue.listingField) && issue.code !== 'missing') out.set(issue.listingField, issue.message)
    }
    return out
  }, [issuesBySite])
  const reviewByField = useMemo(() => {
    const out = new Map<ListingFieldKey, string>()
    for (const item of form.items) if (item.field && !out.has(item.field)) out.set(item.field, item.question)
    return out
  }, [form.items])
  const missingSitesText = (key: ListingFieldKey) => (requiredBy.get(key) || []).map(site => LISTING_SITE_LABELS[site]).join(', ')

  const getSites = useCallback((): ListingSite[] => {
    const chosen = listingTargets(formRef.current).map(target => target.site)
    if (chosen.length) return chosen
    const owned = readySites.filter(site => accountsBySite[site]?.length)
    return owned.length ? owned : [...readySites]
  }, [accountsBySite, readySites])
  const getIssues = useCallback(() => Object.values(issuesBySite).flatMap(list => (list || []).map(issue => ({ site: issue.site, field: issue.field, message: issue.message }))), [issuesBySite])
  const getAccounts = useCallback(() => Object.fromEntries(listingTargets(formRef.current).map(target => [target.site, target.accountId])) as Partial<Record<ListingSite, number>>, [])
  const ai = useListingAi({ formRef, setForm, getSites, getIssues, getAccounts })

  // Mở form: đọc quyền + bộ trường; xem chiến dịch thì đọc tin gốc; thêm mới thì xem có nháp không.
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const data = await callListingPost<ListingPostAccess>('access')
        if (!alive) return
        setAccess(data)
        if (!data.enabled && !campaign) return
        if (campaign) {
          const settings = campaign.extraSettings?.listingPost
          const site = getListingSiteByActionId(campaign.actionId)
          if (!settings || !site) throw new ListingPostCallError('invalid', 'Chiến dịch này không có tin đăng.')
          const stored = await callListingPost<{ draft: ListingFormState['draft'] } | null>('get', { id: settings.listingPostId })
          if (!alive) return
          if (!stored?.draft) throw new ListingPostCallError('invalid', 'Không đọc được tin đăng của chiến dịch này.')
          const next: ListingFormState = {
            ...newListingFormState(),
            draft: { version: 1, fields: stored.draft.fields || {}, photos: stored.draft.photos || [] },
            accounts: { [site]: campaign.accountId },
            overrides: { [site]: settings.overrides || {} },
            settings: { [site]: settings.settings }
          }
          setForm(next)
          // Nhân bản: tin mới chưa lưu (đóng form thì hỏi lưu nháp).
          setSavedFingerprint(startAsClone ? '' : listingFormFingerprint(next))
          setLoaded(true)
          return
        }
        const latest = await callListingPost<{ id: string; data: Record<string, unknown>; updatedAt: string } | null>('draft_latest')
        if (!alive || !latest) return
        const state = parseListingFormDraft(latest.data)
        if (state && listingFormHasContent(state)) setPendingDraft({ id: latest.id, updatedAt: latest.updatedAt, state })
      } catch (error) {
        if (alive) setLoadError(error instanceof Error ? error.message : 'Không mở được form đăng tin.')
      }
    })()
    return () => { alive = false }
  }, [campaign, startAsClone])

  const dirty = !viewOnly && listingFormHasContent(form) && listingFormFingerprint(form) !== savedFingerprint

  const enterEdit = useCallback((scope: ListingEditScope, group: ListingGroupInfo) => {
    const next = listingEditFormState(formRef.current, group, scope)
    setForm(next)
    setEdit({ scope, group })
    setMode('edit')
    setSavedFingerprint(listingFormFingerprint(next))
    attemptRef.current = null
  }, [])

  // Bấm Sửa tin: đọc nhóm (chiến dịch tạo cùng lúc, chiến dịch nào đã chạy tin), hỏi sửa một chiến dịch hay cả nhóm.
  const startEditing = useCallback(async () => {
    if (!campaign?.id || loadingEdit) return
    setLoadingEdit(true)
    try {
      const group = await callListingPost<ListingGroupInfo>('group', { campaignId: campaign.id })
      const opened = group.members.find(member => member.campaignId === group.campaignId)
      const others = group.members.filter(member => member.campaignId !== group.campaignId)
      const othersEditable = others.filter(member => member.state === 'editable').length
      if (!opened) throw new ListingPostCallError('invalid', 'Không tìm thấy chiến dịch đăng tin này.')
      if (opened.state !== 'editable') {
        if (!othersEditable) { showAlert(opened.reason || 'Chiến dịch này không sửa được.', 'info'); return }
        showConfirm(`${opened.reason || 'Chiến dịch này không sửa được.'} Sửa ${othersEditable} chiến dịch còn lại trong nhóm?`, () => enterEdit('group', group), {
          title: 'Sửa tin đăng', confirmText: 'Sửa các chiến dịch còn lại', cancelText: 'Không sửa', variant: 'primary'
        })
        return
      }
      if (!others.length) { enterEdit('one', group); return }
      setScopeAsk(group)
    } catch (error) {
      showAlert(error instanceof Error ? error.message : 'Chưa mở được form sửa. Vui lòng thử lại.', 'error')
    } finally {
      setLoadingEdit(false)
    }
  }, [campaign?.id, enterEdit, loadingEdit, showAlert, showConfirm])

  useEffect(() => {
    if (!startEdit || !loaded || autoEditRef.current || mode !== 'view') return
    autoEditRef.current = true
    void startEditing()
  }, [loaded, mode, startEdit, startEditing])

  const commitField = useCallback((key: ListingFieldKey, raw: string) => {
    const { result } = setListingFieldByUser(formRef.current.draft, key, raw)
    if (result.ok || result.reason === 'empty') {
      setForm(prev => {
        const next = setListingFieldByUser(prev.draft, key, raw).draft
        // Khách điền thẳng vào ô thì mục aka hỏi về ô đó tự đóng.
        const closed = prev.items.filter(item => item.field === key).map(item => item.id)
        return {
          ...prev,
          draft: next,
          items: prev.items.filter(item => item.field !== key),
          dismissed: closed.length ? Array.from(new Set([...prev.dismissed, ...closed])).slice(-200) : prev.dismissed,
          reviewPending: true
        }
      })
    }
    return result
  }, [])

  const setAccount = (site: ListingSite, accountId: number) => {
    if (accountId > 0 && !formRef.current.accounts[site]) setActiveSite(site)
    setForm(prev => {
      const accounts = { ...prev.accounts }
      if (accountId > 0) accounts[site] = accountId
      else delete accounts[site]
      const settings = { ...prev.settings }
      if (accountId > 0 && !settings[site] && specs[site]) settings[site] = defaultListingSiteSettings(specs[site]!)
      return { ...prev, accounts, settings }
    })
  }
  const setOverride = (site: ListingSite, key: string, value: string | number | null) => {
    setForm(prev => {
      const current = { ...(prev.overrides[site] || {}) }
      if (value === null || String(value).trim() === '') delete current[key]
      else current[key] = value
      return { ...prev, overrides: { ...prev.overrides, [site]: current } }
    })
  }
  const setSettings = (site: ListingSite, patch: Partial<ListingSiteSettings>) => {
    setForm(prev => ({ ...prev, settings: { ...prev.settings, [site]: { ...(prev.settings[site] ?? defaultListingSiteSettings(specs[site]!)), ...patch } } }))
  }
  const openBrowser = (site: ListingSite, accountId: number) => {
    if (!useBrowserOpenStore.getState().open({ accountId, openUrl: LISTING_SITE_HOME_URLS[site] })) {
      showAlert('Chưa mở được trình duyệt của tài khoản. Vui lòng mở trang Trình duyệt.', 'error')
    }
  }

  const saveDraft = async (): Promise<boolean> => {
    setSavingDraft(true)
    try {
      const saved = await callListingPost<{ id: string; updatedAt: string }>('draft_save', { id: draftRecord?.id ?? null, data: serializeListingForm(formRef.current) })
      setDraftRecord(saved)
      setSavedFingerprint(listingFormFingerprint(formRef.current))
      return true
    } catch (error) {
      showAlert(error instanceof Error ? error.message : 'Chưa lưu được nháp.', 'error')
      return false
    } finally {
      setSavingDraft(false)
    }
  }

  // Đóng form (hoặc chuyển sang Copy từ nguồn): tin chưa lưu thì hỏi như cũ.
  const requestClose = (leave: () => void = onClose) => {
    if (saving) return
    if (!dirty) { leave(); return }
    if (editing) {
      showConfirm('Các thay đổi chưa lưu sẽ mất. Đóng form?', leave, { title: 'Đóng form sửa tin', confirmText: 'Bỏ thay đổi', cancelText: 'Tiếp tục sửa' })
      return
    }
    showConfirm('Tin chưa lưu. Lưu nháp trước khi đóng?', async () => { if (await saveDraft()) leave() }, {
      title: 'Đóng form đăng tin', confirmText: 'Lưu nháp', cancelText: 'Bỏ thay đổi', variant: 'primary', onCancel: leave
    })
  }

  const save = async () => {
    if (saving || blockers.reasons.length) return
    setSaving(true)
    try {
      // Ô khách tự nhập chưa được aka xem: aka kiểm một lượt (chỉ đọc chữ) trước khi lưu. aka lỗi thì vẫn lưu khi bộ kiểm của code đạt.
      if (formRef.current.reviewPending) {
        const review = await ai.runTurn({ text: '', attachments: [], showUser: false })
        if (review.status === 'cancelled') return
        if (review.status === 'ok' && review.blocking > 0) {
          showAlert(`aka cần bạn xác nhận ${review.blocking} mục trước khi lưu (xem cột bên phải).`, 'info')
          return
        }
        await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))
      }
      const current = formRef.current
      const check = listingSaveBlockers({ draft: current.draft, targets: listingTargets(current), specs, overrides: current.overrides, settings: current.settings, openItems: current.items })
      if (check.reasons.length) {
        showAlert(check.reasons[0], 'error')
        return
      }
      const fingerprint = listingFormFingerprint(current)
      if (!attemptRef.current || attemptRef.current.fingerprint !== fingerprint) {
        attemptRef.current = { requestId: newListingId(), groupId: newListingId(), fingerprint }
      }
      let scheduleAt: string | null = null
      if (current.schedule.mode === 'at') {
        const at = new Date(current.schedule.at)
        if (Number.isNaN(at.getTime())) { showAlert('Giờ hẹn đăng tin không hợp lệ.', 'error'); return }
        scheduleAt = at.toISOString()
      }
      if (editing && edit && campaign?.id) {
        const update: ListingUpdateRequest = {
          campaignId: campaign.id,
          scope: edit.scope,
          requestId: attemptRef.current.requestId,
          draft: current.draft,
          targets: listingTargets(current),
          overrides: current.overrides,
          settings: Object.fromEntries(listingTargets(current).map(target => [target.site, current.settings[target.site] ?? defaultListingSiteSettings(specs[target.site]!)])),
          schedule: { mode: current.schedule.mode, at: scheduleAt }
        }
        const result = await callListingPost<ListingUpdateResult>('update', update as unknown as Record<string, unknown>)
        const message = listingUpdateMessage(result)
        showAlert(message.text, message.ok ? 'success' : 'info')
        onSaved?.()
        if (message.ok) onClose()
        return
      }
      const request: ListingSaveRequest = {
        requestId: attemptRef.current.requestId,
        groupId: attemptRef.current.groupId,
        draft: current.draft,
        targets: listingTargets(current),
        overrides: current.overrides,
        settings: Object.fromEntries(listingTargets(current).map(target => [target.site, current.settings[target.site] ?? defaultListingSiteSettings(specs[target.site]!)])),
        schedule: { mode: current.schedule.mode, at: scheduleAt }
      }
      const result = await callListingPost<ListingSaveResult>('save', request as unknown as Record<string, unknown>)
      if (draftRecord) void callListingPost('draft_delete', { id: draftRecord.id }).catch(() => undefined)
      showAlert(`Đã lưu ${result.campaigns.length} chiến dịch đăng tin. ${access?.autoPost ? LISTING_SAVE_AUTO_NOTE : LISTING_SAVE_SUCCESS_NOTE}`, 'success')
      onSaved?.()
      onClose()
    } catch (error) {
      showAlert(error instanceof Error ? error.message : 'Lưu chưa xong. Vui lòng bấm Lưu lại.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const sendToAi = (text: string, attachments: ListingAiAttachment[]) => {
    void ai.runTurn({ text, attachments, showUser: true })
  }
  const rewriteText = (key: 'title' | 'description') => {
    void ai.runTurn({ text: key === 'title' ? 'Viết lại tiêu đề.' : 'Viết lại mô tả.', attachments: [], showUser: true, unlock: [key] })
  }

  const photoRequirement = targets.map(target => {
    const spec = specs[target.site]
    if (!spec) return ''
    const name = LISTING_SITE_LABELS[target.site]
    return spec.photos.max ? `${name} ${spec.photos.min}–${spec.photos.max} ảnh` : `${name} ít nhất ${spec.photos.min} ảnh`
  }).filter(Boolean).join(' · ')
  const photoIssue = Object.values(issuesBySite).flatMap(list => list || []).find(issue => issue.field === 'photos')?.message ?? null
  const textLimits = (key: 'title' | 'description') => targets.map(target => {
    const field = specs[target.site]?.fields.find(item => item.from === key)
    if (!field) return ''
    const range = field.min && field.max ? `${field.min}–${field.max}` : field.max ? `tối đa ${field.max}` : field.min ? `ít nhất ${field.min}` : ''
    return range ? `${LISTING_SITE_LABELS[target.site]} ${range}` : ''
  }).filter(Boolean).join(' · ')

  const previewSites: ListingPreviewSite[] = targets.flatMap(target => specs[target.site] ? [{
    site: target.site, spec: specs[target.site]!, accountName: accountName(target.accountId),
    overrides: form.overrides[target.site] || {}, settings: settingsOf(target.site), issues: issuesBySite[target.site] || []
  }] : [])

  const header = viewOnly ? 'Tin đăng BĐS' : editing ? 'Sửa tin đăng BĐS' : 'Đăng tin BĐS'
  // Sửa: chiến dịch đã có trong nhóm giữ tài khoản; đã chạy tin thì không đổi; sửa một chiến dịch chỉ hiện trang của nó.
  const memberOf = (site: ListingSite) => editing && edit ? edit.group.members.find(item => item.site === site) : undefined
  const siteVisible = (site: ListingSite) => {
    if (!(editing && edit?.scope === 'one')) return true
    const member = memberOf(site)
    return !!member && member.campaignId === edit.group.campaignId
  }
  const visibleSites = readySites.filter(siteVisible)
  const siteOn = (site: ListingSite) => !!form.accounts[site] || !!memberOf(site)
  const pickedSites = visibleSites.filter(site => siteOn(site) && (!viewOnly || !!form.accounts[site]))
  const toggleSite = (site: ListingSite) => {
    if (form.accounts[site]) { setAccount(site, 0); return }
    const accounts = accountsBySite[site] || []
    const pick = accounts.find(account => account.loginStatus === 'đã đăng nhập') ?? accounts[0]
    if (pick) setAccount(site, pick.id)
  }

  const akaFilled = Object.values(form.draft.fields).filter(state => state && state.source.kind !== 'user').length
  const missingCount = Array.from(requiredBy.keys()).filter(key => !form.draft.fields[key]).length
  const shownSite = targets.find(target => target.site === activeSite)?.site ?? targets[0]?.site ?? null
  const shownTarget = targets.find(target => target.site === shownSite) ?? null
  const doneSites = !viewOnly && form.chat.length > 0 && targets.length > 0 && !form.items.length && !blockers.reasons.length
    ? targets.map(target => LISTING_SITE_LABELS[target.site]) : null

  const fieldInput = (key: ListingFieldKey, extra: Partial<Parameters<typeof ListingFieldInput>[0]> = {}) => (
    <ListingFieldInput key={key} fieldKey={key} state={form.draft.fields[key]} required={requiredBy.has(key)} missingSites={missingSitesText(key)}
      needsReview={reviewByField.has(key)} reviewNote={reviewByField.get(key)} issue={issueByField.get(key)} disabled={viewOnly}
      onCommit={raw => commitField(key, raw)} {...extra} />
  )

  // Panel trái như form thêm chiến dịch: mỗi mục một dòng, chấm xanh khi ô đó xong.
  const filled = (key: ListingFieldKey) => !!form.draft.fields[key] && !issueByField.has(key)
  const requiredKeys = [...FIELD_ORDER, 'title' as const, 'description' as const].filter(key => requiredBy.has(key))
  const infoKeys: ListingFieldKey[] = requiredKeys.length ? requiredKeys : ['title', 'description', 'price', 'area', 'province']
  const stepperItems: ListingStepperItem[] = [
    { key: '1', n: 1, title: 'Loại tài khoản', fields: pickedSites.map(site => ({ label: LISTING_SITE_LABELS[site], done: true })) },
    { key: '2', n: 2, title: 'Chọn tài khoản', fields: pickedSites.map(site => ({ label: LISTING_SITE_LABELS[site], done: !!form.accounts[site] || !!memberOf(site) })) },
    { key: '3', n: 3, title: 'Lịch chạy', fields: [form.schedule.mode === 'at'
      ? { label: 'Hẹn giờ', done: !!form.schedule.at }
      : { label: 'Đăng ngay khi lưu', done: true }] },
    { key: '4', n: 4, title: 'Thông tin tin đăng', fields: [
      ...infoKeys.map(key => ({ label: LISTING_FIELDS[key].label, done: filled(key) })),
      { label: 'Ảnh', done: form.draft.photos.length > 0 && !photoIssue },
      ...(form.items.length && !viewOnly ? [{ label: `${form.items.length} mục cần xác nhận`, done: false }] : [])
    ] },
    ...(targets.length ? [{ key: '5', n: 5, title: 'Thông tin riêng theo trang',
      fields: targets.map(target => ({ label: LISTING_SITE_LABELS[target.site], done: !(issuesBySite[target.site] || []).length })) }] : [])
  ]

  const body = loadError ? (
    <div className="listing-post-message">{loadError}</div>
  ) : !access ? (
    <div className="listing-post-message"><Loader2 size={16} className="spin" /> Đang mở…</div>
  ) : !access.enabled && !viewOnly ? (
    <div className="listing-post-message">Tính năng này chưa được kích hoạt hoặc đã hết hạn.</div>
  ) : (
    <div className="listing-post-body has-stepper">
      <ListingStepper items={stepperItems} scrollRef={mainRef} />
      <div className="listing-post-main" ref={mainRef} inert={saving || undefined}>
        {pendingDraft && !viewOnly ? (
          <div className="listing-banner">
            <span>Bạn có nháp tin đăng lưu lúc {formatTime(pendingDraft.updatedAt)}.</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
              setForm(pendingDraft.state)
              setDraftRecord({ id: pendingDraft.id, updatedAt: pendingDraft.updatedAt })
              setSavedFingerprint(listingFormFingerprint(pendingDraft.state))
              setPendingDraft(null)
            }}>Mở nháp</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
              void callListingPost('draft_delete', { id: pendingDraft.id }).catch(() => undefined)
              setPendingDraft(null)
            }}>Bỏ nháp</button>
          </div>
        ) : null}
        {viewOnly ? (
          <div className="listing-banner">
            <span>Tin đã lưu.</span>
            {campaign?.id ? (
              <button type="button" className="btn btn-secondary btn-sm" disabled={loadingEdit} onClick={() => void startEditing()}>
                {loadingEdit ? <Loader2 size={14} className="spin" /> : <Edit3 size={14} />} Sửa tin
              </button>
            ) : null}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
              setMode('create')
              setSavedFingerprint('')
              attemptRef.current = null
            }}><Copy size={14} /> Nhân bản tin</button>
          </div>
        ) : null}
        {editing && edit ? (
          <div className="listing-banner listing-banner-edit">
            <span>{edit.scope === 'one'
              ? 'Đang sửa riêng chiến dịch này. Các chiến dịch khác trong nhóm không đổi.'
              : `Đang sửa cả nhóm: ${edit.group.members.filter(member => member.state === 'editable').length} chiến dịch đổi theo`
                + (listingEditSkipped(edit.group, edit.scope).length ? `, ${listingEditSkipped(edit.group, edit.scope).length} chiến dịch không đổi (xem phần Chọn tài khoản).` : '.')}</span>
          </div>
        ) : null}

        <ListingStep n={1} title="Loại tài khoản">
          <div className="listing-site-chips">
            {visibleSites.map(site => {
              const accounts = accountsBySite[site] || []
              const member = memberOf(site)
              const on = siteOn(site)
              const locked = viewOnly || !!member || !accounts.length
              return (
                <button key={site} type="button" className={`listing-site-chip${on ? ' is-on' : ''}`} data-site={site} aria-pressed={on}
                  disabled={locked} onClick={() => toggleSite(site)}
                  title={!accounts.length ? `Chưa có tài khoản ${LISTING_SITE_LABELS[site]}. Thêm ở Tài khoản, chọn loại ${LISTING_SITE_LABELS[site]}.` : undefined}>
                  <span className="listing-site-chip-box" aria-hidden="true" />
                  {LISTING_SITE_LABELS[site]}
                  {!accounts.length && !member ? <span className="listing-site-chip-note">Chưa có tài khoản</span> : null}
                </button>
              )
            })}
          </div>
        </ListingStep>

        <ListingStep n={2} title="Chọn tài khoản" aside={!viewOnly ? LISTING_FORM_TEXT.accountHint : undefined}>
          {pickedSites.length ? pickedSites.map(site => {
            const member = memberOf(site)
            if (member && member.state !== 'editable') {
              return (
                <div key={site} className="listing-site-pick" data-site={site}>
                  <div className="listing-account-row is-locked">
                    <span className="listing-account-site">{LISTING_SITE_LABELS[site]}</span>
                    <span className="listing-muted">{accountName(member.accountId)}: không đổi. {member.reason}</span>
                    {member.review ? (
                      <span className="listing-review" data-status={member.review.status}>
                        Trên {LISTING_SITE_LABELS[site]}: {member.review.label}
                        {member.review.reason ? ` (${member.review.reason})` : ''}
                        {member.review.link ? (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.open(member.review!.link!, '_blank', 'noopener')}>
                            <ExternalLink size={14} /> Xem tin
                          </button>
                        ) : null}
                      </span>
                    ) : null}
                  </div>
                </div>
              )
            }
            const selected = form.accounts[site] ?? 0
            const accountLocked = viewOnly || !!member
            const accounts = accountsBySite[site] || []
            const rows = accountLocked ? accounts.filter(account => account.id === selected) : accounts
            const rowList = rows.length || !selected ? rows.map(account => ({ id: account.id, name: account.name, loginStatus: account.loginStatus }))
              : [{ id: selected, name: accountName(selected), loginStatus: '' }]
            return (
              <div key={site} className="listing-site-pick" data-site={site} role="radiogroup" aria-label={`Tài khoản ${LISTING_SITE_LABELS[site]}`}>
                {rowList.map(account => {
                  const checked = account.id === selected
                  const login = listingLoginText(account.loginStatus)
                  return (
                    <div key={account.id} className={`listing-account-row${checked ? ' is-selected' : ''}${accountLocked ? ' is-locked' : ''}`}
                      onClick={() => { if (!accountLocked && !checked) setAccount(site, account.id) }}>
                      <input type="radio" name={`listing-account-${site}`} value={account.id} checked={checked} disabled={accountLocked}
                        aria-label={`${LISTING_SITE_LABELS[site]}: ${account.name}`} onChange={() => setAccount(site, account.id)} />
                      <span className="listing-account-site">{LISTING_SITE_LABELS[site]}</span>
                      <span className="listing-account-name">{account.name}</span>
                      {login ? <span className="listing-account-login" data-ok={login.ok}>{login.text}</span> : <span />}
                      {checked ? (
                        <button type="button" className="btn btn-ghost btn-sm" title="Mở trình duyệt của tài khoản để đăng nhập trang"
                          onClick={event => { event.stopPropagation(); openBrowser(site, account.id) }}>
                          <ExternalLink size={14} /> Mở trình duyệt
                        </button>
                      ) : <span />}
                    </div>
                  )
                })}
              </div>
            )
          }) : <span className="listing-muted">{viewOnly ? 'Chưa chọn tài khoản.' : 'Chọn trang ở mục 1 để chọn tài khoản đăng.'}</span>}
        </ListingStep>

        <ListingStep n={3} title="Lịch chạy">
          <div className="listing-options">
            <label className={`listing-option${form.schedule.mode === 'now' ? ' is-selected' : ''}`}>
              <input type="radio" checked={form.schedule.mode === 'now'} disabled={viewOnly}
                onChange={() => setForm(prev => ({ ...prev, schedule: { ...prev.schedule, mode: 'now' } }))} />
              <span>Đăng ngay khi lưu</span>
            </label>
            <label className={`listing-option${form.schedule.mode === 'at' ? ' is-selected' : ''}`}>
              <input type="radio" checked={form.schedule.mode === 'at'} disabled={viewOnly}
                onChange={() => setForm(prev => ({ ...prev, schedule: { ...prev.schedule, mode: 'at' } }))} />
              <span>Hẹn giờ</span>
              {form.schedule.mode === 'at' ? (
                <input type="datetime-local" className="listing-input listing-input-time" value={form.schedule.at} disabled={viewOnly}
                  onChange={event => setForm(prev => ({ ...prev, schedule: { ...prev.schedule, at: event.target.value } }))} />
              ) : null}
            </label>
          </div>
          <span className="listing-muted">{LISTING_FORM_TEXT.scheduleNote}</span>
        </ListingStep>

        <ListingStep n={4} title="Thông tin tin đăng" badge={viewOnly ? undefined : 'aka điền, bạn sửa hoặc tự nhập được'}>
          {!viewOnly ? (
            <div className="listing-fill-summary">
              <span><Sparkles size={13} /> aka điền <strong>{akaFilled}</strong> ô · <strong>{form.items.length}</strong> mục cần xác nhận · <strong>{missingCount}</strong> ô còn thiếu</span>
              <span className="listing-muted">{LISTING_FORM_TEXT.fieldsHint}</span>
            </div>
          ) : null}
          <div className="listing-field-grid">
            {FIELD_ORDER.map(key => fieldInput(key))}
          </div>
          {(['title', 'description'] as const).map(key => {
            const value = form.draft.fields[key]
            const length = value ? String(value.value).length : 0
            const limits = textLimits(key)
            return fieldInput(key, {
              wide: true,
              counter: <span className="listing-muted">{length} ký tự{limits ? ` · ${limits}` : ''}</span>,
              actions: !viewOnly ? (
                <button type="button" className="listing-link" disabled={ai.busy} onClick={() => rewriteText(key)}>
                  <Sparkles size={12} /> Nhờ aka viết lại
                </button>
              ) : null
            })
          })}
          <ListingPhotos photos={form.draft.photos} requirement={photoRequirement} issue={photoIssue} disabled={viewOnly}
            onChange={photos => setForm(prev => ({ ...prev, draft: { ...prev.draft, photos } }))} />
        </ListingStep>

        {targets.length ? (
          <ListingStep n={5} title="Thông tin riêng theo trang" badge={viewOnly ? undefined : 'aka đổi từ mục 4, bạn sửa riêng từng trang được'}>
            <div className="listing-site-tabs" role="tablist">
              {targets.map(target => {
                const count = (issuesBySite[target.site] || []).length
                return (
                  <button key={target.site} type="button" role="tab" aria-selected={target.site === shownSite}
                    className={`listing-site-tab${target.site === shownSite ? ' is-active' : ''}`} onClick={() => setActiveSite(target.site)}>
                    {LISTING_SITE_LABELS[target.site]}
                    <span className={`listing-chip ${count ? 'is-warning' : 'is-success'}`}>{count ? `Còn ${count} mục` : 'Đủ'}</span>
                  </button>
                )
              })}
            </div>
            {shownTarget && specs[shownTarget.site] ? (
              <ListingSiteCard key={shownTarget.site} site={shownTarget.site} spec={specs[shownTarget.site]!} draft={form.draft}
                accountName={accountName(shownTarget.accountId)} overrides={form.overrides[shownTarget.site] || {}} settings={settingsOf(shownTarget.site)}
                issues={issuesBySite[shownTarget.site] || []} disabled={viewOnly}
                historyNote={viewOnly ? null : listingHistoryNote(shownTarget.site, history.filter(item => item.accountId === shownTarget.accountId))}
                onOverride={(key, value) => setOverride(shownTarget.site, key, value)} onSettings={patch => setSettings(shownTarget.site, patch)} />
            ) : null}
          </ListingStep>
        ) : null}
      </div>

      <ListingAiPanel chat={form.chat} items={form.items} busy={ai.busy} stage={ai.stage} disabled={viewOnly} keepLabel={ai.keepLabel}
        doneSites={doneSites}
        onSend={sendToAi} onAnswer={ai.answerItem} onKeep={ai.keepItem} onDismiss={ai.dismissItem} onUndo={ai.undoTurn} />
    </div>
  )

  const showFooter = !!access && !loadError && (access.enabled || viewOnly)
  return createPortal(
    <div className="modal-overlay campaign-form-modal-overlay">
      <div className="campaign-full-modal listing-post-modal" role="dialog" aria-label={header}>
        <div className="modal-header listing-post-head">
          <div className="listing-post-head-text">
            <span className="modal-title">{header}</span>
            {mode === 'create' ? <span className="listing-muted">{LISTING_FORM_TEXT.subtitle}</span> : null}
          </div>
          {draftRecord && !viewOnly ? <span className="listing-muted listing-post-draft-note">Nháp lưu lúc {formatTime(draftRecord.updatedAt)}</span> : null}
          {mode === 'create' && onSwitchToSource ? (
            <ListingModeSwitch active="manual" disabled={saving} onManual={() => undefined} onSource={() => requestClose(onSwitchToSource)} />
          ) : null}
          <button type="button" className="btn-icon" onClick={() => requestClose()} disabled={saving} aria-label="Đóng"><X size={18} /></button>
        </div>
        {body}
        {showFooter ? (
          <div className="listing-post-footer">
            <div className="listing-post-blockers">
              {viewOnly ? null : blockers.reasons.length ? (
                <span className="listing-field-error">
                  <CircleAlert size={13} /> Chưa lưu được: {blockers.reasons[0]}{blockers.reasons.length > 1 ? ` (và ${blockers.reasons.length - 1} lý do khác)` : ''}
                </span>
              ) : form.reviewPending ? (
                <span className="listing-muted">Bấm Lưu: aka kiểm các ô bạn vừa nhập trước khi lưu.</span>
              ) : (
                <span className="listing-muted">{access?.autoPost ? LISTING_SAVE_AUTO_NOTE : LISTING_AUTO_POST_OFF_NOTE}</span>
              )}
            </div>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!targets.length} onClick={() => setPreviewOpen(true)}><Eye size={14} /> Xem trước tin đăng</button>
            {!viewOnly ? (
              <>
                {!editing ? (
                  <button type="button" className="btn btn-secondary btn-sm" disabled={savingDraft || saving || !listingFormHasContent(form)} onClick={() => void saveDraft()}>
                    {savingDraft ? <Loader2 size={14} className="spin" /> : <Save size={14} />} Lưu nháp
                  </button>
                ) : null}
                <button type="button" className="btn btn-primary btn-sm" disabled={saving || ai.busy || blockers.reasons.length > 0 || (editing && !dirty)} onClick={() => void save()}>
                  {saving ? <Loader2 size={14} className="spin" /> : null} {editing ? `Lưu thay đổi (${targets.length} chiến dịch)` : `Lưu ${targets.length} chiến dịch`}
                </button>
              </>
            ) : null}
          </div>
        ) : null}
        {previewOpen ? (
          <ListingPreviewModal draft={form.draft} sites={previewSites} schedule={form.schedule} onClose={() => setPreviewOpen(false)} />
        ) : null}
        {scopeAsk ? (
          <ListingEditScopeModal group={scopeAsk} accountName={accountName}
            onPick={scope => { const group = scopeAsk; setScopeAsk(null); enterEdit(scope, group) }}
            onClose={() => setScopeAsk(null)} />
        ) : null}
      </div>
    </div>,
    document.body
  )
}
