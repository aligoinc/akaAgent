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
import { makePoolHandlers } from './pool-handlers'

const state: any = { creates: [], accountsOpened: [], errors: [], updates: [], deleted: [], opened: [], pages: [], browser: [], pageCalls: [], dataCalls: [], detailCalls: [], reportCalls: 0, commits: 0, clipboard: [], batchListeners: [] }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason?.message || event.reason)))
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { state.clipboard.push(text) } } })

const { POOL, campaigns, handlers } = makePoolHandlers(state)
window.electronAPI = new Proxy(handlers, { get(target, key: string) {
  // Như IPC thật: mọi lời gọi (trừ phần nghe sự kiện) đều trả Promise.
  if (key in target) return typeof target[key] === 'function' && !key.startsWith('on') ? async (...args: any[]) => target[key](...args) : target[key]
  if (key.startsWith('on')) return () => () => {}
  return async () => key.startsWith('get') ? null : []
} }) as any

useThemeStore.setState({ theme: 'light' } as any)
document.body.classList.add('theme-light')
useAuthStore.setState({ user: { staffId: 41, organizationId: 1, name: 'Người thử', organizationName: 'Tổ chức thử', chatWebEnabledAtLogin: true, entitlements: normalizeEntitlements({ facebookCore: true, zalo: true, sms: true, email: true } as any), tiktokEnabled: true, webPostEnabled: true,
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
