// Form Đăng tin BĐS (V738) thật, chạy trong Chromium với IPC giả lập (listingPostCall, thư viện media); không kết nối production.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import ListingPostFormModal from '../../src/renderer/src/components/ListingPost/ListingPostFormModal'
import ListingCaptchaHost from '../../src/renderer/src/components/ListingPost/ListingCaptchaHost'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { DEFAULT_LISTING_SITE_SPECS, LISTING_POST_DEFAULT_LIMITS } from '../../src/shared/listingPost'
import '../../src/renderer/src/styles/global.css'

const accounts = [
  { id: 21, name: 'BDS Lan', flatformType: 'web', webSite: 'batdongsan' },
  { id: 22, name: 'Nhà Tốt Lan', flatformType: 'web', webSite: 'nhatot' },
  { id: 24, name: 'Mua Bán Lan', flatformType: 'web', webSite: 'muaban' },
  { id: 23, name: 'Website quét', flatformType: 'web', webSite: null },
  { id: 11, name: 'Zalo 11', flatformType: 'zalo', webSite: null }
].map(account => ({ ...account, isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false, status: 'chờ xử lý',
  loginStatus: 'chưa đăng nhập', staffId: 7, organizationId: 9 }))

const state: any = {
  calls: [], errors: [], alerts: [], confirms: [], closed: 0, saved: 0,
  latestDraft: null as any, stored: null as any, aiQueue: [] as any[], linkQueue: [] as any[], saveFailures: 0, uploads: [] as any[],
  group: null as any, updateResult: null as any,
  // Kiểm trên trang lúc soạn tin: lấy lần lượt từ hàng đợi, hết thì trả "đã kiểm".
  precheckQueue: [] as any[],
  history: [] as any[],
  captchaListener: null as any, captchaCloseListener: null as any, captchaAnswers: [] as any[]
}
const ok = (data: any) => ({ ok: true, data })
const fail = (code: string, message: string) => ({ ok: false, code, message })

;(window as any).electronAPI = new Proxy({}, { get(_target, key: string) {
  if (key === 'platform') return 'darwin'
  if (key === 'onListingCaptcha') return (cb: any) => { state.captchaListener = cb; return () => { state.captchaListener = null } }
  if (key === 'onListingCaptchaClose') return (cb: any) => { state.captchaCloseListener = cb; return () => { state.captchaCloseListener = null } }
  if (key === 'answerListingCaptcha') return async (requestId: string, code: string | null) => { state.captchaAnswers.push({ requestId, code }); return true }
  if (key.startsWith('on')) return () => () => {}
  return async (...args: any[]) => {
    state.calls.push({ method: key, args: JSON.parse(JSON.stringify(args)) })
    if (key === 'uploadMediaClipboardImages') {
      const images = args[0] as any[]
      state.uploads.push(images.map(image => image.name))
      return { files: images.map((image, index) => ({ id: 500 + index, originalName: image.name, cloudUrl: image.dataUrl, provider: 'r2', isDelete: false })), failures: [] }
    }
    if (key !== 'listingPostCall') return key.startsWith('get') ? null : []
    const [action, payload] = args
    if (action === 'access') return ok({ enabled: true, limits: LISTING_POST_DEFAULT_LIMITS, specs: DEFAULT_LISTING_SITE_SPECS })
    if (action === 'draft_latest') return ok(state.latestDraft)
    if (action === 'draft_save') return ok({ id: payload.id || 'draft-1', updatedAt: '2026-12-08T03:00:00.000Z' })
    if (action === 'draft_delete') return ok(null)
    if (action === 'get') return ok(state.stored)
    if (action === 'read_link') {
      const next = state.linkQueue.shift()
      if (!next) return fail('link_unreadable', 'Không đọc được nội dung link trong 45 giây.')
      if (next.fail) return fail('link_unreadable', next.fail)
      return ok({ url: payload.url, ...next })
    }
    if (action === 'ai_turn') {
      const next = state.aiQueue.shift()
      if (!next) return ok({ read: null, coordinator: { updates: [], title: '', description: '', items: [], status: 'ready' } })
      if (next.fail) return fail('ai_unavailable', 'aka chưa kiểm được lần này. Bạn vẫn có thể tự điền và lưu khi đủ thông tin.')
      return ok(next)
    }
    if (action === 'save') {
      if (state.saveFailures > 0) { state.saveFailures--; return fail('invalid', 'Lưu chưa xong. Vui lòng bấm Lưu lại.') }
      return ok({ listingPostId: 5, groupId: payload.groupId, campaigns: payload.targets.map((target: any, index: number) => ({ campaignId: 900 + index, ...target, created: true })) })
    }
    if (action === 'precheck') return ok(state.precheckQueue.shift() || { status: 'ok', checked: ['address'] })
    if (action === 'history') return ok(state.history)
    if (action === 'group') return state.group ? ok(state.group) : fail('invalid', 'Chiến dịch này không có tin đăng.')
    if (action === 'update') return ok(state.updateResult)
    return fail('invalid', 'Lệnh không hợp lệ.')
  }
} })
window.addEventListener('error', event => state.errors.push(event.message))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))
useUiStore.setState({
  showAlert: (message: any, type: any) => { state.alerts.push({ message, type }) },
  showConfirm: (message: any, onConfirm: any, options: any) => { state.confirms.push({ message, onConfirm, options }) }
} as any)
useAuthStore.setState({ user: { staffId: 7, organizationId: 9, webPostEnabled: true, webPostLimits: LISTING_POST_DEFAULT_LIMITS } as any })
useCampaignStore.setState({ accounts: accounts as any, loadAccounts: async () => {} } as any)

interface Selection { key: number; campaign: any; clone: boolean; edit: boolean; open: boolean }
let selectionKey = 0
function App() {
  const [selection, setSelection] = useState<Selection>({ key: 0, campaign: null, clone: false, edit: false, open: false })
  ;(window as any).listingSmoke = {
    state,
    open: (campaign: any = null, clone = false, edit = false) => {
      const key = selectionKey + 1
      selectionKey = key
      setSelection({ key, campaign, clone, edit, open: true })
      return key
    }
  }
  // Ghi mã lần mở lên khung form để bài kiểm chờ đúng form mới.
  React.useEffect(() => { document.querySelector('.listing-post-modal')?.setAttribute('data-smoke-key', String(selection.key)) })
  if (!selection.open) return <ListingCaptchaHost />
  return <><ListingCaptchaHost /><ListingPostFormModal key={selection.key} campaign={selection.campaign} startAsClone={selection.clone} startEdit={selection.edit}
    onSaved={() => { state.saved++ }} onClose={() => { state.closed++; setSelection(old => ({ ...old, open: false })) }} /></>
}
createRoot(document.getElementById('root')!).render(<App />)
