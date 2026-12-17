// Nick trống / nick trùng trên Desktop (docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md của akaAgentWebApp, mục 5 và 2): khung tài khoản
// thật (nhãn, ô lọc "Chiến dịch"), form chiến dịch thường và form Agent thật (nhãn trong ô chọn nick, nút "Chọn nick chưa có chiến
// dịch", khung nhắc trùng). IPC và store là dữ liệu giả, không kết nối production. Chạy bằng run-ui-jsdom-smoke.cjs.
import React, { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import CampaignFormModal from '../../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import CampaignAgentFormModal from '../../src/renderer/src/components/CampaignPanels/CampaignAgentFormModal'
import AccountPanel from '../../src/renderer/src/components/CampaignPanels/AccountPanel'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'

const ACTION = 'zalo_cancel_sent_friend_request'
const state: any = { calls: [], errors: [], loadMode: 'ok' as 'ok' | 'fail' | 'not_ready' }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String((event as PromiseRejectionEvent).reason)))

const NAMES = ['Hoa Đào', 'Lan Anh', 'Minh Tuấn', 'Quốc Bảo', 'Thu Trang', 'Đức Huy']
const accounts = NAMES.map((name, index) => ({
  id: 101 + index, name, flatformType: 'zalo', isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false,
  status: 'chờ xử lý', loginStatus: index === 2 ? 'chưa đăng nhập' : 'đã đăng nhập', staffId: 7, organizationId: 9,
  accountGroupId: null, proxyId: null
}))
const actions = [{ id: ACTION, name: 'Huỷ lời mời kết bạn', flatformType: 'zalo', isActive: true, isDelete: false }]
const empty = (accountId: number) => ({ accountId, running: 0, waiting: 0, paused: 0, betweenPeriods: 0, secondary: 0,
  byAction: [] as any[], campaigns: [] as any[], campaignsTotal: 0 })
// 101 trống, 102 trùng 2 chiến dịch cùng loại, 103 trống nhưng chưa đăng nhập, 104 tạm dừng, 105 chờ kỳ sau, 106 đang chạy 1.
const LOAD = [
  empty(101),
  { ...empty(102), running: 1, waiting: 1, campaignsTotal: 2, byAction: [{ actionId: ACTION, active: 2, activeExclusive: 2 }],
    campaigns: [
      { id: 501, name: 'Huỷ lời mời tháng 12', actionId: ACTION, status: 'đang chạy', schedule: null, role: 'primary', parallelRun: false, runPriority: 0 },
      { id: 502, name: 'Huỷ lời mời cũ', actionId: ACTION, status: 'chờ xử lý', schedule: '2026-12-18T01:00:00.000Z', role: 'primary', parallelRun: false, runPriority: 0 }
    ] },
  empty(103),
  { ...empty(104), paused: 2 },
  { ...empty(105), betweenPeriods: 1 },
  { ...empty(106), running: 1, byAction: [{ actionId: 'zalo_message_phone', active: 1, activeExclusive: 1 }] }
]

const handlers: Record<string, any> = {
  platform: 'darwin', fileExists: () => true,
  getCampaignInputDataLimit: () => 10000,
  getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  getEmailNotificationSettings: () => ({ recipientEmails: [], dailyReportTime: '18:00' }),
  getSystemSetting: () => null, getSystemSettingValue: () => null,
  listDataGroups: () => ({ groups: [], total: 0 }),
  listAccounts: () => useCampaignStore.getState().accounts,
  listZaloFriendBlocklists: () => [],
  listZaloFriendBlocklistPage: () => ({ contacts: [], total: 0 }),
  listAkaBizContactTags: () => [],
  listSendExclusionGroups: () => ({ groups: [], blocklists: [], revision: 1 }),
  listCampaignInputData: () => [],
  listProxies: () => [],
  listAccountGroups: () => [],
  listCampaignSummaries: () => [],
  getAllCampaignActions: () => actions,
  getAllAccountActions: () => [],
  getCampaignActionUsage: () => [],
  getCampaignTypeVisibility: () => ({ organizationId: 9, revision: 0, hiddenActionIds: [], updatedAt: null, canEdit: false }),
  saveCampaignDraft: (request: any) => ({ ...request, revision: 2, updatedAt: new Date().toISOString() }),
  getAccountCampaignLoad: (input: { accountIds: number[]; excludeCampaignId: number | null }) => {
    if (state.loadMode === 'fail') return { ok: false, code: 'failed', message: 'Không đọc được.' }
    if (state.loadMode === 'not_ready') return { ok: false, code: 'not_ready', message: 'Chưa có.' }
    return { ok: true, data: { version: 1, generatedAt: new Date().toISOString(), runPriorityEnabled: false, priorityCampaigns: [],
      accounts: LOAD.filter(item => input.accountIds.includes(item.accountId)) } }
  }
}
const deepIpc = (path: string): any => new Proxy(function () {}, {
  get: (_target, key) => key === 'then' ? undefined : deepIpc(`${path}.${String(key)}`),
  apply: (_target, _this, args: any[]) => {
    state.calls.push({ method: path, args })
    if (args.some(arg => typeof arg === 'function')) return () => {}
    return Promise.resolve(String(path.split('.').pop()).startsWith('get') ? null : [])
  }
})
;(window as any).electronAPI = new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key.startsWith('on')) return () => () => {}
  if (key === 'fileExists') return target[key]
  if (!(key in target)) return deepIpc(key)
  return async (...args: any[]) => { state.calls.push({ method: key, args }); return target[key](...args) }
} })
useUiStore.setState({ showAlert: () => {}, showConfirm: (_message: any, confirm: any) => { void confirm() } } as any)
useAuthStore.setState({ user: { id: 7, staffId: 7, organizationId: 9, campaignEngineV2: true,
  entitlements: normalizeEntitlements({ facebookCore: true, zalo: true }), zaloAccountCapabilities: { qr: true, web: true, server: true } } as any })
const noop = async () => {}
useCampaignStore.setState({ accounts: accounts as any, accountGroups: [], proxies: [], campaignActions: actions as any, campaigns: [],
  campaignPage: null, loadCampaigns: noop, loadAccountGroups: noop, loadAccounts: noop, loadCampaignActions: noop, loadProxies: noop } as any)

type Kind = 'none' | 'form' | 'agent' | 'accountPanel'
let setView: (view: { key: number; kind: Kind }) => void = () => {}
function App() {
  const [view, set] = useState<{ key: number; kind: Kind }>({ key: 0, kind: 'none' })
  setView = next => flushSync(() => set(next))
  useEffect(() => { (window as any).loadSmoke = api }, [])
  if (view.kind === 'form') return <CampaignFormModal key={view.key} onClose={() => {}} campaign={null} lockedActionId={ACTION} initialAccountIds={[]} />
  if (view.kind === 'agent') return <CampaignAgentFormModal key={view.key} initialSection="general" campaign={null} lockedActionId={ACTION} initialAccountIds={[]} onClose={() => {}} />
  if (view.kind === 'accountPanel') return <div style={{ width: 420, height: 900, display: 'flex' }}>
    <AccountPanel key={view.key} onOpenRandomPlan={() => {}} onOpenAccountInfo={() => {}} />
  </div>
  return <div>Chưa mở</div>
}
let generation = 0
const api = {
  state,
  open: (kind: Kind, loadMode: 'ok' | 'fail' | 'not_ready' = 'ok') => {
    state.loadMode = loadMode
    state.calls.length = 0
    generation += 1
    setView({ key: generation, kind: 'none' })
    generation += 1
    setView({ key: generation, kind })
  }
}
createRoot(document.getElementById('root')!).render(<App />)
