// Trang Chiến dịch thật (CampaignPage: cột tài khoản + danh sách chiến dịch + cột nhật ký, store, CSS) nối DB cục bộ:
// getDesktopCampaignPage / getDesktopCampaignSelection đi qua Node vào mã thật của desktopUiRepository rồi hàm SQL thật
// (bản production 14/12 hoặc V785) trên PostgreSQL cục bộ. Không kết nối production. Chạy bằng scripts/run-campaign-list-sort-db-ui-smoke.cjs.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignPage from '../src/renderer/src/pages/CampaignPage'
import { useUiLayoutStore } from '../src/renderer/src/stores/uiLayoutStore'
// Bài kiểm viết cho bố cục cũ của trang Chiến dịch (giao diện mới có bài riêng ở scripts/ui-speed-fe).
useUiLayoutStore.setState({ layout: 'classic' })
import { useCampaignStore } from '../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../src/renderer/src/stores/authStore'
import { useDesktopUiPolling } from '../src/renderer/src/hooks/useDesktopUiPolling'
import { normalizeEntitlements } from '../src/renderer/src/utils/entitlements'
import '../src/renderer/src/styles/global.css'

declare global {
  interface Window {
    akaDbPage: (query: unknown, options: unknown) => Promise<unknown>
    akaDbSelection: (query: unknown) => Promise<unknown>
    akaDbFixture: () => Promise<{ accounts: any[]; drafts: any[]; actions: any[] }>
  }
}

const state: any = { errors: [] as string[], drafts: [] as any[] }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))

const handlers: Record<string, any> = {
  platform: 'win32',
  getDesktopCampaignPage: (query: unknown, options: unknown) => window.akaDbPage(query, options ?? null),
  getDesktopCampaignSelection: (query: unknown) => window.akaDbSelection(query),
  listCampaignDrafts: () => ({ items: state.drafts, total: state.drafts.length }),
  listAutomations: () => ({ items: [], total: 0, pageSize: 100 }),
  listAutomationExecutions: () => ({ items: [], total: 0, pageSize: 100 }),
  getCampaignRelationSummaries: () => [], getDesktopCampaignSources: () => [],
  listProxies: () => [], listAccountGroups: () => [], listAccounts: () => [], listCampaignSummaries: () => [],
  getCampaignTypeVisibility: () => ({ organizationId: 1, revision: 3, hiddenActionIds: ['email_send'], updatedAt: null, canEdit: false })
}
// Lệnh IPC khác (kể cả nhóm lồng nhau như webEnrichment.onState): đăng ký sự kiện trả hàm huỷ, gọi lệnh trả rỗng.
const fallback = (key: string): any => new Proxy(async () => (key.startsWith('get') ? null : []), {
  get: (_target, inner: string) => inner === 'then' ? undefined : inner.startsWith('on') ? () => () => {} : fallback(inner)
})
window.electronAPI = new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key in target) return async (...args: any[]) => target[key](...args)
  if (key.startsWith('on')) return () => () => {}
  return fallback(key)
} }) as any

let remount: () => void = () => {}
function App() {
  const [generation, setGeneration] = useState(0)
  remount = () => setGeneration(value => value + 1)
  // Lượt đọc lại trang (câu hỏi đổi, đọc định kỳ) do bộ hẹn giờ của App.tsx chạy, như app thật.
  useDesktopUiPolling('1:41', true, false)
  return <div style={{ height: '100vh', display: 'flex' }}><CampaignPage key={generation} isActive /></div>
}

async function start() {
  const fixture = await window.akaDbFixture()
  state.drafts = fixture.drafts
  const user = { id: 41, staffId: 41, organizationId: 1, webScanEnabled: false, webPostEnabled: false,
    entitlements: normalizeEntitlements({ facebookCore: true, facebookFanpage: true, zalo: true, sms: true, email: true }),
    zaloAccountCapabilities: { qr: true, web: true, server: true } } as any
  useAuthStore.setState({ user })
  const noop = async () => {}
  useCampaignStore.setState({
    accounts: fixture.accounts, accountGroups: [], proxies: [], campaignActions: fixture.actions,
    loadAccounts: noop, loadAccountGroups: noop, loadProxies: noop, loadCampaignActions: noop
  } as any)
  ;(window as any).dbUi = { state, remount: () => remount(), store: useCampaignStore }
  createRoot(document.getElementById('root')!).render(<App />)
}
void start()
