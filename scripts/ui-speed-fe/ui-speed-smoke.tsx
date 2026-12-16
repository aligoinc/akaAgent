// Đợt 1–2 phương án tốc độ trên giao diện thật (CampaignPanel + LogPanel + CampaignTodayBar + StartupSnapshotPreview + CSS),
// IPC giả, không kết nối production. Chạy bằng scripts/ui-speed-fe/run-ui-speed-smoke.cjs.
import React, { Profiler, useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignPanel from '../../src/renderer/src/components/CampaignPanels/CampaignPanel'
import LogPanel from '../../src/renderer/src/components/CampaignPanels/LogPanel'
import AlertModal from '../../src/renderer/src/components/CampaignPanels/AlertModal'
import ConfirmModal from '../../src/renderer/src/components/CampaignPanels/ConfirmModal'
import CampaignTodayBar from '../../src/renderer/src/components/CampaignToday/CampaignTodayBar'
import ToastHost from '../../src/renderer/src/components/Toast/ToastHost'
import StartupSnapshotPreview from '../../src/renderer/src/components/StartupSnapshot/StartupSnapshotPreview'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'
import '../../src/renderer/src/styles/global.css'

const state: any = { errors: [] as string[], updates: [] as any[], failNextUpdate: false, updateDelayMs: 400,
  panelCommits: 0, opened: [] as number[], paths: [] as string[], batchListeners: [] as Array<(batch: any) => void>, aiCalls: [] as any[] }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
const base = { actionId: 'facebook_message_uid', staffId: 41, organizationId: 1, isDelete: false, relationSettings: {}, extraSettings: {},
  inputDataCompletedCount: 2, inputDataTotalCount: 10, schedule: at(-30), updatedAt: at(-5), createdAt: at(-600), note: null as string | null }
const campaigns: any[] = [
  { ...base, id: 1, name: 'Chạy bình thường', accountId: 41, status: 'đang chạy' },
  { ...base, id: 2, name: 'Bị hệ thống dừng', accountId: 41, status: 'tạm dừng', note: 'Dừng sau 4 data lỗi liên tiếp: Không tìm thấy ô đăng bài.' },
  { ...base, id: 3, name: 'Tài khoản rớt đăng nhập', accountId: 42, status: 'chờ xử lý' },
  { ...base, id: 4, name: 'Hẹn chiều', accountId: 41, status: 'chờ xử lý', schedule: at(240) },
  { ...base, id: 5, name: 'Chờ để tạm dừng', accountId: 41, status: 'chờ xử lý' }
].map(row => ({ ...row, accountName: row.accountId === 41 ? 'fb An' : 'fb Bình' }))

const proactive = { enabled: true, prefs: {}, prefCodes: [], serverTime: null, todo: [{
  signalId: 9001, code: 'A1', title: 'Chiến dịch "Bị hệ thống dừng" đã dừng', line: 'Không tìm thấy ô đăng bài.', level: 'time-sensitive',
  campaignId: 2, accountId: 41, detectedAt: at(-3), notificationId: 77, assistantItemId: null,
  actions: [{ kind: 'open_campaign', label: 'Mở chiến dịch', campaignId: 2, campaignIds: [2], accountId: null, platform: null, confirm: false, conversationId: null }]
}] }

const handlers: Record<string, any> = {
  platform: 'darwin',
  listCampaignDrafts: () => ({ items: [], total: 0 }),
  listAutomations: () => ({ items: [], total: 0, pageSize: 100 }),
  listAutomationExecutions: () => ({ items: [], total: 0, pageSize: 100 }),
  getCampaignConfig: (id: number) => campaigns.find(row => row.id === id),
  getDesktopCampaignConfig: (id: number) => campaigns.find(row => row.id === id),
  getCampaignRelationSummaries: () => [], getDesktopCampaignSources: () => [],
  getDesktopCampaignPage: (query: any) => ({
    items: campaigns.map(row => ({ ...row })), selected: null, order: campaigns.map(row => ({ kind: 'campaign', id: String(row.id) })),
    total: campaigns.length, campaignTotal: campaigns.length, page: query.page || 1, pageSize: 100, actionOptions: [],
    runningCampaigns: campaigns.filter(row => row.status === 'đang chạy').map(row => ({ id: row.id, accountId: row.accountId, name: row.name })),
    extraAccounts: []
  }),
  updateCampaign: async (id: number, updates: any) => {
    state.updates.push({ id, ...updates })
    await new Promise(resolve => setTimeout(resolve, state.updateDelayMs))
    if (state.failNextUpdate) { state.failNextUpdate = false; throw new Error('Không thể tạm dừng: máy chủ bận') }
    const row = campaigns.find(item => item.id === id)
    if (row && updates.status) { row.status = updates.status; if (updates.status === 'chờ xử lý') row.note = null }
    return { ok: true }
  },
  effectivenessReport: (request: any) => request.kind === 'overview'
    ? { ok: true, data: { totals: { success: 1234, failure: 56 }, message: { responded: 17 } } }
    : { ok: false, code: 'x', message: 'x' },
  aiAssistantCall: (request: any) => {
    state.aiCalls.push(request)
    return String(request.path).includes('proactive') ? { ok: true, data: proactive } : { ok: false, status: 404, code: 'not_found', message: '' }
  },
  onCampaignEventsBatch: (callback: (batch: any) => void) => {
    state.batchListeners.push(callback)
    return () => { state.batchListeners = state.batchListeners.filter((item: any) => item !== callback) }
  }
}
window.electronAPI = new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key in target) return target[key]
  if (key.startsWith('on')) return () => () => {}
  return async () => key.startsWith('get') ? null : []
} }) as any

const user = { staffId: 41, organizationId: 1, entitlements: normalizeEntitlements({ facebookCore: true }),
  zaloAccountCapabilities: { qr: false, web: false, server: false } } as any
useAuthStore.setState({ user })
useCampaignStore.setState({
  accounts: [
    { id: 41, name: 'fb An', flatformType: 'facebook', isActive: true, isDelete: false, staffId: 41, organizationId: 1, loginStatus: 'đã đăng nhập', status: 'đang chạy' },
    { id: 42, name: 'fb Bình', flatformType: 'facebook', isActive: true, isDelete: false, staffId: 41, organizationId: 1, loginStatus: 'chưa đăng nhập', status: 'chờ xử lý' }
  ] as any,
  campaignActions: [{ id: 'facebook_message_uid', name: 'Nhắn tin UID', flatformType: 'facebook', isActive: true, isDelete: false }] as any,
  loadAccounts: async () => {}, loadAccountGroups: async () => {}, loadCampaignActions: async () => {}
})

const snapshot = { savedAt: at(-90), organizationId: 1, staffId: 41, data: {
  campaignPage: handlers.getDesktopCampaignPage({ page: 1 }), accounts: useCampaignStore.getState().accounts } }

function App() {
  const [view, setView] = useState<'main' | 'startup'>('main')
  ;(window as any).uiSpeedSmoke.setView = setView
  if (view === 'startup') return <div style={{ height: '100vh', display: 'flex' }}><StartupSnapshotPreview snapshot={snapshot as any} statusText="Đang đăng nhập…" /></div>
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <CampaignTodayBar isActive onOpenCampaign={id => state.opened.push(id)} onOpenPath={path => state.paths.push(path)} />
      <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 6 }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <Profiler id="panel" onRender={() => { state.panelCommits++ }}><CampaignPanel isActive /></Profiler>
        </div>
        <div style={{ width: 320, display: 'flex', flexDirection: 'column' }}><LogPanel isActive /></div>
      </div>
      <AlertModal /><ConfirmModal /><ToastHost />
    </div>
  )
}
let logSeq = 0
;(window as any).uiSpeedSmoke = {
  state,
  pushLogs: (count: number) => {
    const logs = Array.from({ length: count }, () => ({ timestamp: new Date().toISOString(), message: `Dòng tiến trình ${++logSeq}`, accountId: 41, campaignId: 1 }))
    for (const listener of state.batchListeners) listener({ logs, droppedLogs: 0, logUpdatedIds: [], statusSignals: [] })
  },
  lastSeq: () => logSeq
}
createRoot(document.getElementById('root')!).render(<App />)
