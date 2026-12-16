// Trang Chiến dịch giao diện mới với data lấy mẫu ngẫu nhiên (vòng kiểm thử của docs/UI_UX_SPEED_PLAN.md).
// Bản chép của scripts/ui-speed-fe/new-layout-smoke.tsx, data lấy từ window.__POOL__. Chạy bằng scripts/ui-speed-loop/run-pool-ui.cjs.
import React, { Profiler, useCallback, useState } from 'react'
import { createRoot } from 'react-dom/client'
import TopBar, { type AppPage } from '../../src/renderer/src/components/TopBar/TopBar'
import CampaignPage from '../../src/renderer/src/pages/CampaignPage'
import AlertModal from '../../src/renderer/src/components/CampaignPanels/AlertModal'
import ConfirmModal from '../../src/renderer/src/components/CampaignPanels/ConfirmModal'
import ToastHost from '../../src/renderer/src/components/Toast/ToastHost'
import CommandPalette from '../../src/renderer/src/components/CommandPalette/CommandPalette'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiLayoutStore } from '../../src/renderer/src/stores/uiLayoutStore'
import { useThemeStore } from '../../src/renderer/src/stores/themeStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'
import '../../src/renderer/src/styles/global.css'

const state: any = { creates: [], accountsOpened: [], errors: [], updates: [], deleted: [], opened: [], pages: [], browser: [], pageCalls: [], dataCalls: [], detailCalls: [], reportCalls: 0, commits: 0, clipboard: [], batchListeners: [] }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason?.message || event.reason)))
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { state.clipboard.push(text) } } })

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
// Data do run-pool-ui.cjs đưa vào (chiến dịch thật đã đọc từ DB + ca sai cố ý), không có gì viết sẵn trong tệp này.
const POOL = (window as any).__POOL__ as { campaigns: any[]; accounts: any[]; limits: any[]; actions: string[][] }
const campaigns: any[] = POOL.campaigns
const limits: any[] = POOL.limits
const runReport = { usesInputData: true, inputs: { completedOutcomes: [{ outcome: 'success', count: 36 }, { outcome: 'failure', count: 5 }] }, results: { groups: { success: 36, failure: 5 } } }

const handlers: Record<string, any> = {
  platform: 'darwin',
  listCampaignDrafts: () => ({ items: [], total: 0 }), listAutomations: () => ({ items: [], total: 0, pageSize: 100 }), listAutomationExecutions: () => ({ items: [], total: 0, overallTotal: 0, pageSize: 100 }),
  listCampaignAutomationDetails: () => ({ items: [], total: 0, overallTotal: 0, pageSize: 100 }),
  getCampaignConfig: (id: number) => campaigns.find(row => row.id === id), getDesktopCampaignConfig: (id: number) => campaigns.find(row => row.id === id),
  getCampaignRelationSummaries: () => [],
  getDesktopCampaignSources: () => [],
  getDesktopCampaignPage: (query: any) => {
    const filters = query.filters || {}
    state.pageCalls.push(structuredClone(query))
    const rows = campaigns.filter(row => !row.isDelete && (!filters.statuses?.length || filters.statuses.includes(row.status)) && (!filters.filterAccountId || row.accountId === filters.filterAccountId)
      && (!filters.search || row.name.toLowerCase().includes(String(filters.search).toLowerCase())))
    return { items: rows.map(row => ({ ...row })), selected: campaigns.find(row => row.id === query.selectedId) || null, order: rows.map(row => ({ kind: 'campaign', id: String(row.id) })),
      total: rows.length, campaignTotal: rows.length, page: query.page || 1, pageSize: 100, actionOptions: [], sort: filters.sort || { by: 'default', direction: 'desc' },
      runningCampaigns: campaigns.filter(row => row.status === 'đang chạy').map(row => ({ id: row.id, accountId: row.accountId, name: row.name })), extraAccounts: [] }
  },
  getCampaignLimitProgress: () => ({ ready: true, checkedAt: new Date().toISOString(), nextDayStartsAt: at(600), items: limits }),
  campaignRunReport: () => { state.reportCalls++; return { ok: true, data: runReport } },
  updateCampaign: async (id: number, updates: any) => { state.updates.push({ id, ...updates }); await new Promise(resolve => setTimeout(resolve, 150)); const row = campaigns.find(item => item.id === id); if (row && updates.status) { row.status = updates.status; row.note = null } return { ok: true } },
  deleteCampaign: async (id: number) => { state.deleted.push(id); const row = campaigns.find(item => item.id === id); if (row) row.isDelete = true; return true },
  effectivenessReport: (request: any) => request.kind === 'overview' ? { ok: true, data: { totals: { success: 64, failure: 5 }, message: { responded: 14 } } } : { ok: false, code: 'x', message: 'x' },
  aiAssistantCall: () => ({ ok: false, status: 404, code: 'not_found', message: '' }),
  getCampaignLog: () => '',
  listCampaignInputDataPage: (query: any) => {
    state.dataCalls.push(structuredClone(query))
    const rows = Array.from({ length: 12 }, (_item, index) => ({ id: index + 1, campaignId: query.campaignId, name: `Khách ${index + 1}`, phone: `09000000${String(index).padStart(2, '0')}`, uid: '', email: '', note: index === 3 ? 'Số không có Zalo' : null,
      status: index < 5 ? 'hoàn thành' : 'chờ xử lý', createdAt: at(-600), dateAction: index < 5 ? at(-10 - index) : null, extraData: {}, isDelete: false }))
    return { items: rows, total: rows.length }
  },
  listCampaignDetailsPage: (query: any) => {
    state.detailCalls.push(structuredClone(query))
    const rows = Array.from({ length: 5 }, (_item, index) => ({ id: index + 1, campaignId: query.campaignId, accountId: 101, inputDataId: index + 1, actionName: 'Nhắn tin', actionCode: 'zalo_message_stranger', status: index === 3 ? 'thất bại' : 'thành công',
      log: index === 3 ? 'Người nhận chặn tin nhắn từ người lạ (Z122)' : `Đã gửi tin cho Khách ${index + 1}`, data: {}, createdAt: at(-10 - index) }))
    return { items: rows, total: rows.length }
  },
  listCampaignDetailsByCampaign: () => [], listCampaignInputs: () => [],
  // Form Tạo nhanh / form đầy đủ (cửa sổ thử, __DESK__): như scripts/ui-speed-fe/quick-create-smoke.tsx.
  fileExists: () => true, getCampaignInputDataLimit: () => 10000, getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  getEmailNotificationSettings: () => ({ recipientEmails: [], dailyReportTime: '18:00' }), listDataGroups: () => ({ groups: [], total: 0 }),
  listAccounts: () => POOL.accounts, listZaloFriendBlocklists: () => [], listZaloFriendBlocklistPage: () => ({ contacts: [], total: 0 }), listAkaBizContactTags: () => [],
  listSendExclusionGroups: () => ({ groups: [], blocklists: [], revision: 1 }), listCampaignInputData: () => [],
  createCampaignInputDataBatch: (request: any) => { state.creates.push({ rows: request }); return 0 },
  saveCampaignDraft: (request: any) => ({ ...request, revision: 2, updatedAt: new Date().toISOString() }),
  webEnrichment: new Proxy({}, { get: (_target, key: string) => key.startsWith('on') ? () => () => {} : async () => key === 'state' ? [] : null }),
  onCampaignEventsBatch: (callback: any) => { state.batchListeners.push(callback); return () => { state.batchListeners = state.batchListeners.filter((item: any) => item !== callback) } }
}
window.electronAPI = new Proxy(handlers, { get(target, key: string) {
  // Như IPC thật: mọi lời gọi (trừ phần nghe sự kiện) đều trả Promise.
  if (key in target) return typeof target[key] === 'function' && !key.startsWith('on') ? async (...args: any[]) => target[key](...args) : target[key]
  if (key.startsWith('on')) return () => () => {}
  return async () => key.startsWith('get') ? null : []
} }) as any

useThemeStore.setState({ theme: 'light' } as any)
document.body.classList.add('theme-light')
useAuthStore.setState({ user: { staffId: 41, organizationId: 1, name: 'Dung Đỗ', organizationName: 'akaBiz', chatWebEnabledAtLogin: true, entitlements: normalizeEntitlements({ facebookCore: true, zalo: true, sms: true, email: true } as any), tiktokEnabled: true,
  zaloAccountCapabilities: { qr: true, web: true, server: true } } as any })
useCampaignStore.setState({
  accounts: POOL.accounts as any,
  campaignActions: POOL.actions.map(([id, name, flatformType]: string[]) => ({ id, name, flatformType, isActive: true, isDelete: false })) as any,
  loadAccounts: async () => {}, loadAccountGroups: async () => {}, loadCampaignActions: async () => {},
  // Không ghi gì: chỉ ghi lại chiến dịch form định tạo (cửa sổ thử).
  createCampaign: async (data: any) => { (state.created ||= []).push(data); return { ...data, id: 990_000 + state.created.length, log: '', isDelete: false } }
} as any)

function App() {
  const [page, setPage] = useState<AppPage>('campaigns')
  const [request, setRequest] = useState<any>(null)
  const noop = () => {}
  const openCampaign = useCallback((campaignId: number) => { state.opened.push(campaignId); setRequest({ requestId: Date.now(), mode: 'open', campaignId }) }, [])
  return (
    <div style={{ height: '100vh', display: 'flex' }}>
      <TopBar activePage={page} onPageChange={next => { state.pages.push(next); setPage(next) }} onOpenDataScan={noop} onOpenMediaLibrary={noop} onOpenProxyManager={noop} onOpenDataGroups={noop}
        onOpenAccounts={() => { setPage('campaigns'); useUiLayoutStore.getState().setAccountsOpen(true) }} onOpenAccountInfo={noop} onOpenGeneralSettings={noop} onOpenChangePassword={noop} onOpenAffPartner={noop}
        onOpenEngineErrorReview={noop} onOpenNotifications={noop} currentVersion="12.2.0" checkingUpdate={false} onCheckUpdate={noop} />
      <div className="app-main">
        <div style={{ display: page === 'campaigns' ? 'flex' : 'none', flex: 1, minWidth: 0 }}>
          <Profiler id="page" onRender={() => { state.commits++ }}>
            <CampaignPage isActive={page === 'campaigns'} onNavigateToBrowser={item => state.browser.push(item)} onOpenCampaign={openCampaign} onOpenAssistantPath={noop}
              dataGroupCampaignRequest={request} onDataGroupCampaignRequestHandled={() => setRequest(null)} />
          </Profiler>
        </div>
      </div>
      <AlertModal /><ConfirmModal /><ToastHost />
      <CommandPalette screens={[{ key: 'reports', label: 'Báo cáo', keywords: 'bao cao hieu qua', run: () => { state.pages.push('reports') } }]}
        onCreate={view => { state.creates.push(view); if ((window as any).__DESK__) setRequest({ requestId: Date.now(), mode: 'create', view }) }} onOpenAccount={id => { state.accountsOpened.push(id) }} onShowCampaigns={() => setPage('campaigns')} />
    </div>
  )
}
let seq = 0
;(window as any).smoke = { state, campaigns, ui: useUiStore,
  pushLogs: (rows: Array<[string, number]>) => { for (const listener of state.batchListeners) listener({ logs: rows.map(([message, campaignId]) => ({ timestamp: new Date().toISOString(), message: `${message}${message.endsWith('#') ? ++seq : ''}`,
    accountId: campaigns.find(row => row.id === campaignId)?.accountId, campaignId, campaignName: campaigns.find(row => row.id === campaignId)?.name })), droppedLogs: 0, logUpdatedIds: [], statusSignals: [] }) } }
createRoot(document.getElementById('root')!).render(<App />)
