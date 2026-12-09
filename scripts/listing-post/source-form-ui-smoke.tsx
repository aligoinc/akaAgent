// Form "Copy từ nguồn" thật (ListingSourceFormModal) trong Chromium với IPC giả lập; không kết nối production.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import ListingSourceFormModal from '../../src/renderer/src/components/ListingPost/ListingSourceFormModal'
import { ListingEntryMenu } from '../../src/renderer/src/components/ListingPost/ListingEntryMenu'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { DEFAULT_LISTING_SITE_SPECS, LISTING_POST_DEFAULT_LIMITS, emptyListingDraft, setListingFieldByUser } from '../../src/shared/listingPost'
import '../../src/renderer/src/styles/global.css'

const accounts = [
  { id: 21, name: 'BDS Lan', flatformType: 'web', webSite: 'batdongsan' },
  { id: 25, name: 'BDS Hùng', flatformType: 'web', webSite: 'batdongsan' },
  { id: 26, name: 'Alonhadat Lan', flatformType: 'web', webSite: 'alonhadat' },
  { id: 11, name: 'Zalo 11', flatformType: 'zalo', webSite: null }
].map(account => ({ ...account, isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false, status: 'chờ xử lý',
  loginStatus: 'chưa đăng nhập', staffId: 7, organizationId: 9 }))

const state: any = { calls: [], errors: [], alerts: [], closed: 0, saved: 0, checkQueue: [] as any[], saveFailures: 0, view: null as any, stored: null as any, menu: [] as string[] }
// Tin gốc lấy từ nguồn (để "Xem").
state.makeStored = (title: string, cut: string) => {
  let draft: any = emptyListingDraft()
  for (const [key, value] of Object.entries({ deal: 'Bán', propertyType: 'Nhà riêng', province: 'Hồ Chí Minh', district: 'Quận 7', area: '62', price: '8,5 tỷ', title,
    description: 'Nhà hẻm xe hơi rộng 6 m, kết cấu 1 trệt 2 lầu, 4 phòng ngủ, gần chợ và trường học, sổ hồng riêng chính chủ.' })) draft = setListingFieldByUser(draft, key as any, value).draft
  state.stored = { id: 1001, groupId: 'g', draft: { ...draft, siteOverrides: { batdongsan: { title: cut } } }, media: [] }
}
const ok = (data: any) => ({ ok: true, data })
const fail = (code: string, message: string) => ({ ok: false, code, message })

;(window as any).electronAPI = new Proxy({}, { get(_target, key: string) {
  if (key === 'platform') return 'darwin'
  if (key.startsWith('on')) return () => () => {}
  return async (...args: any[]) => {
    state.calls.push({ method: key, args: JSON.parse(JSON.stringify(args)) })
    if (key !== 'listingPostCall') return key.startsWith('get') ? null : []
    const [action, payload] = args
    if (action === 'access') return ok({ enabled: true, autoPost: false, limits: LISTING_POST_DEFAULT_LIMITS, specs: DEFAULT_LISTING_SITE_SPECS })
    if (action === 'source_check') {
      const next = state.checkQueue.shift()
      if (!next) return fail('link_unreadable', 'Không đọc được trang nguồn trong 45 giây.')
      return ok(next)
    }
    if (action === 'source_save') {
      if (state.saveFailures > 0) { state.saveFailures--; return fail('invalid', 'Lưu chưa xong. Vui lòng bấm Lưu lại.') }
      return ok({ sourceId: 7, groupId: payload.groupId, campaigns: payload.settings.targets.map((t: any, i: number) => ({ campaignId: 900 + i, ...t, created: true })) })
    }
    if (action === 'source_view') return state.view ? ok(state.view) : fail('invalid', 'Không tìm thấy nguồn của chiến dịch này.')
    if (action === 'source_update') {
      if (payload.settings) state.view.source.settings = { ...payload.settings, site: state.view.source.settings.site, committed: true }
      if (typeof payload.active === 'boolean') state.view.source.active = payload.active
      return ok(state.view)
    }
    if (action === 'source_decide') {
      for (const id of payload.itemIds) {
        const item = state.view.review.find((x: any) => x.id === id)
        if (!item) continue
        state.view.review = state.view.review.filter((x: any) => x.id !== id)
        state.view.recent.unshift({ ...item, status: payload.decision === 'approve' ? 'approved' : 'rejected' })
      }
      return ok({ done: payload.itemIds.length, failed: 0 })
    }
    if (action === 'source_run_now') return ok(null)
    if (action === 'get') return ok(state.stored)
    return fail('invalid', 'Lệnh không hợp lệ.')
  }
} })
window.addEventListener('error', event => state.errors.push(event.message))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))
useUiStore.setState({ showAlert: (message: any, type: any) => { state.alerts.push({ message, type }) } } as any)
useAuthStore.setState({ user: { staffId: 7, organizationId: 9, webPostEnabled: true, webPostLimits: LISTING_POST_DEFAULT_LIMITS } as any })
useCampaignStore.setState({ accounts: accounts as any, loadAccounts: async () => {} } as any)

interface Selection { key: number; campaignId: number | null; cloneFrom: number | null; open: boolean }
let selectionKey = 0
function App() {
  const [selection, setSelection] = useState<Selection>({ key: 0, campaignId: null, cloneFrom: null, open: false })
  ;(window as any).sourceSmoke = {
    state,
    open: (campaignId: number | null = null, cloneFrom: number | null = null) => {
      const key = selectionKey + 1
      selectionKey = key
      setSelection({ key, campaignId, cloneFrom, open: true })
      return key
    }
  }
  React.useEffect(() => { document.querySelector('.listing-source-modal')?.setAttribute('data-smoke-key', String(selection.key)) })
  return <>
    <div style={{ padding: 20, display: 'flex', justifyContent: 'flex-end' }}>
      <ListingEntryMenu onManual={() => state.menu.push('manual')} onSource={() => state.menu.push('source')} />
    </div>
    {selection.open ? <ListingSourceFormModal key={selection.key} campaignId={selection.campaignId} cloneFromCampaignId={selection.cloneFrom}
      onSaved={() => { state.saved++ }} onClose={() => { state.closed++; setSelection(old => ({ ...old, open: false })) }} /> : null}
  </>
}
createRoot(document.getElementById('root')!).render(<App />)
