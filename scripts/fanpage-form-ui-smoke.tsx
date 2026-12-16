// Đăng fanpage (docs/FANPAGE_PLAN.md bản 3, anh chốt 04/12/2026): form Desktop thật với IPC giả lập, hai nick Facebook quản lý các Page khác nhau
// (một Page cả hai nick cùng quản lý). Không kết nối production. Chạy bằng scripts/run-fanpage-form-ui-smoke.cjs.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignFormModal from '../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import { useCampaignStore } from '../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../src/renderer/src/stores/authStore'
import { useUiStore } from '../src/renderer/src/stores/uiStore'
import { normalizeEntitlements } from '../src/renderer/src/utils/entitlements'
import '../src/renderer/src/styles/global.css'
import { mirrorFormIssuesAsAlerts } from './fixtures/form-issues-as-alerts'

// Bộ kiểm ngẫu nhiên (scripts/fanpage-fuzz/ui-fuzz.cjs) đặt window.__FANPAGE_FIXTURE__ = { accounts, pages } trước khi trang chạy;
// pages[id] = 'error' thì đọc danh sách Page của nick đó báo lỗi.
const fixture: any = (window as any).__FANPAGE_FIXTURE__ || null
const accounts = (fixture?.accounts || [{ id: 21, name: 'Ngọc Anh' }, { id: 22, name: 'Minh Hà' }]).map((a: any) => ({ ...a, flatformType: 'facebook', isActive: true,
  isDelete: false, status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9, facebookUid: `1000${a.id}` }))
const actions = [{ id: 'facebook_page_post', name: 'Đăng bài fanpage', flatformType: 'facebook', isActive: true, isDelete: false, allowMultipleAccounts: true }]
const page = (accountId: number, uid: string, name: string) => ({ id: Number(uid.replace(/\D/g, '')) * 100 + accountId, accountId, contactType: 'page', uid,
  name, url: `https://www.facebook.com/${uid}`, isDelete: false })
const pages: Record<number, any> = fixture?.pages || {
  21: [page(21, 'p101', 'Shop Hoa Mai'), page(21, 'p103', 'Tiệm Bánh Chung')],
  22: [page(22, 'p102', 'Quán Cà Phê Gió'), page(22, 'p103', 'Tiệm Bánh Chung')]
}
const state: any = { calls: [], errors: [], created: [], inserted: [], alerts: [], confirms: [] }
const handlers: Record<string, any> = {
  platform: 'linux', fileExists: () => true, getPathForFile: (file: File) => `/tmp/fanpage-smoke/${file.name}`,
  getCampaignInputDataLimit: () => 10000,
  getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  getEmailNotificationSettings: () => ({ recipientEmails: [], dailyReportTime: '18:00' }),
  getSystemSetting: () => null, getSystemSettingValue: () => null,
  listDataGroups: () => ({ groups: [], total: 0 }),
  getCampaignTypeVisibility: () => ({ organizationId: 9, revision: 1, hiddenActionIds: [], updatedAt: null, canEdit: false }),
  listAkaBizContactTags: () => [],
  listAccounts: () => accounts,
  listContacts: (accountId: number, type: string) => {
    if (type !== 'page') return []
    if (pages[accountId] === 'error') throw new Error('Không đọc được danh sách Page')
    return pages[accountId] || []
  },
  listSendExclusionGroups: () => ({ groups: [], blocklists: [], revision: 1 }),
  listCampaignInputData: () => [],
  createCampaignInputDataBatch: (rows: any[]) => { state.inserted.push(...rows); return rows.length },
  saveCampaignDraft: (request: any) => ({ ...request, revision: 2, updatedAt: new Date().toISOString() })
}
const SYNC = new Set(['fileExists', 'getPathForFile'])
window.electronAPI = new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key.startsWith('on')) return () => () => {}
  if (SYNC.has(key)) return target[key]
  return async (...args: any[]) => {
    state.calls.push({ method: key, args })
    return key in target ? target[key](...args) : key.startsWith('get') ? null : []
  }
} }) as any
window.addEventListener('error', event => state.errors.push(event.message))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))
// Hộp hỏi: ghi lại; bài kiểm chọn nút bằng fanpageSmoke.answer('confirm' | 'cancel').
useUiStore.setState({
  showAlert: (message: any, type: any) => { state.alerts.push({ message, type }) },
  showConfirm: (message: any, onConfirm: any, options: any) => { state.confirms.push({ message, options, onConfirm, onCancel: options?.onCancel }) }
})
mirrorFormIssuesAsAlerts(message => state.alerts.push({ message, type: 'error' }))
useAuthStore.setState({ user: { staffId: 7, organizationId: 9, campaignEngineV2: true,
  entitlements: normalizeEntitlements({ facebookCore: true, facebookFanpage: true } as any) } as any })
useCampaignStore.setState({ accounts: accounts as any, campaignActions: actions as any,
  campaigns: [], loadCampaigns: async () => {}, loadAccountGroups: async () => {}, loadAccounts: async () => {}, loadCampaignActions: async () => {},
  createCampaign: async (data: any) => { const id = 900 + state.created.length + 1; state.created.push({ ...data, id }); return { ...data, id, log: '', isDelete: false } },
  updateCampaign: async (id: number, data: any) => ({ id, ...data }) } as any)

function App() {
  const [key, setKey] = useState(0)
  const [accountIds, setAccountIds] = useState<number[]>(fixture?.accountIds || [21, 22])
  ;(window as any).fanpageSmoke = {
    state,
    open: (ids: number[] = [21, 22]) => { setAccountIds(ids); setKey(k => k + 1) },
    answer: async (choice: 'confirm' | 'cancel') => {
      const last = state.confirms.pop()
      if (!last) throw new Error('Không có hộp hỏi')
      if (choice === 'confirm') await last.onConfirm()
      else last.onCancel?.()
    }
  }
  return <CampaignFormModal key={key} onClose={() => {}} campaign={null} lockedActionId="facebook_page_post" initialAccountIds={accountIds} />
}
createRoot(document.getElementById('root')!).render(<App />)
