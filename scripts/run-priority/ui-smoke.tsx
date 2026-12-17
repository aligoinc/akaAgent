// "Mức ưu tiên" (V807) trên Desktop: ô ở phần Lịch chạy của form chiến dịch thường và form Agent thật, nhãn trên dòng chiến dịch
// kiểu mới, hộp "Đặt mức ưu tiên", và bản giữ mức đọc kèm lượt tình trạng nick. IPC và store là dữ liệu giả, không kết nối
// production. Chạy bằng run-ui-jsdom-smoke.cjs.
import React, { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import CampaignFormModal from '../../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import CampaignAgentFormModal from '../../src/renderer/src/components/CampaignPanels/CampaignAgentFormModal'
import CampaignListRow from '../../src/renderer/src/components/CampaignPanels/CampaignListRow'
import AccountPanel from '../../src/renderer/src/components/CampaignPanels/AccountPanel'
import { RunPriorityDialog } from '../../src/renderer/src/components/RunPriority/RunPriority'
import { setStoredRunPriority, useRunPriorityMeta } from '../../src/renderer/src/hooks/useAccountCampaignLoad'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'

const ACTION = 'zalo_cancel_sent_friend_request'
const SCOPE = '9:7'
const state: any = { calls: [], errors: [], priorityEnabled: true, saves: [] as number[], saveFails: false }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String((event as PromiseRejectionEvent).reason)))

const accounts = ['Hoa Đào', 'Lan Anh'].map((name, index) => ({
  id: 101 + index, name, flatformType: 'zalo', isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false,
  status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9, accountGroupId: null, proxyId: null
}))
const actions = [
  { id: ACTION, name: 'Huỷ lời mời kết bạn', flatformType: 'zalo', isActive: true, isDelete: false },
  { id: 'sms_send', name: 'Gửi SMS', flatformType: 'sms', isActive: true, isDelete: false }
]
const empty = (accountId: number) => ({ accountId, running: 0, waiting: 0, paused: 0, betweenPeriods: 0, secondary: 0,
  byAction: [] as any[], campaigns: [] as any[], campaignsTotal: 0 })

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
  getAccountCampaignLoad: (input: { accountIds: number[] }) => ({ ok: true, data: {
    version: 1, generatedAt: new Date().toISOString(), runPriorityEnabled: state.priorityEnabled,
    priorityCampaigns: [{ id: 901, runPriority: 1 }, { id: 902, runPriority: -1 }],
    accounts: input.accountIds.map(empty)
  } }),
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
  entitlements: normalizeEntitlements({ facebookCore: true, zalo: true, sms: true }), zaloAccountCapabilities: { qr: true, web: true, server: true } } as any })
const noop = async () => {}
useCampaignStore.setState({ accounts: accounts as any, accountGroups: [], proxies: [], campaignActions: actions as any, campaigns: [],
  campaignPage: null, loadCampaigns: noop, loadAccountGroups: noop, loadAccounts: noop, loadCampaignActions: noop, loadProxies: noop } as any)

/** Hiện bản giữ mức ưu tiên ra DOM để bộ chạy đọc. */
function MetaProbe() {
  const meta = useRunPriorityMeta(SCOPE)
  return <output id="meta">{meta ? `${meta.enabled ? 'on' : 'off'}|${[...meta.priorities].map(([id, value]) => `${id}:${value}`).sort().join(',')}` : 'none'}</output>
}

const savedCampaign = (runPriority: -1 | 0 | 1) => ({
  id: 77, name: 'Huỷ lời mời cũ', actionId: ACTION, accountId: 101, accountIds: [101], status: 'tạm dừng', staffId: 7, organizationId: 9,
  schedule: '2026-12-18T01:00:00.000Z', scheduleType: 'daily', runPriority, extraSettings: {}, content: '', images: [],
  createdAt: '2026-12-01T01:00:00.000Z', updatedAt: '2026-12-01T01:00:00.000Z'
})

type Kind = 'none' | 'form' | 'agent' | 'formEdit' | 'formSms' | 'row' | 'dialog'
let setView: (view: { key: number; kind: Kind; priority?: -1 | 0 | 1 }) => void = () => {}
function Row({ priority }: { priority: -1 | 0 | 1 }) {
  const handlers: any = new Proxy({}, { get: () => () => {} })
  return <CampaignListRow {...({
    campaign: { id: 901, name: 'Chào khách mới', actionId: ACTION, status: 'chờ xử lý', accountId: 101 },
    platformKey: 'zalo', platformLabel: 'Zalo', actionLabel: 'Huỷ lời mời kết bạn', onServer: false, selected: false, checked: false,
    selectDisabled: false, statusWord: 'Chờ chạy', statusTone: 'wait', statusIcon: 'clock', toggle: 'pause', done: 0, total: 10, percent: 0,
    updatedLabel: '', hint: '', hintTone: 'muted', hintTitle: '', limitItem: null, limitNow: 0, limitNextDay: 0, limitStale: false,
    accountName: 'Hoa Đào', secondaryAccountName: '', loginStatus: '', loginTone: 'ok', loginLabel: '', dateLabel: '', dateEmpty: true,
    dateTitle: '', scheduleTypeLabel: '', busy: false, menuOpen: false, aiProjects: [], chatDot: null, sheetSync: null, sheetSyncHours: 0,
    runPriority: priority, handlers
  } as any)} />
}
function App() {
  const [view, set] = useState<{ key: number; kind: Kind; priority?: -1 | 0 | 1 }>({ key: 0, kind: 'none' })
  setView = next => flushSync(() => set(next))
  useEffect(() => { (window as any).prioritySmoke = api }, [])
  return <>
    <MetaProbe />
    {/* Khung tài khoản luôn dựng như CampaignPage: lượt đọc tình trạng nick mang theo mức ưu tiên. */}
    <div style={{ width: 420, height: 600, display: 'flex' }}><AccountPanel key={view.key} onOpenRandomPlan={() => {}} onOpenAccountInfo={() => {}} /></div>
    {view.kind === 'form' && <CampaignFormModal key={view.key} onClose={() => {}} campaign={null} lockedActionId={ACTION} initialAccountIds={[101]} />}
    {view.kind === 'formSms' && <CampaignFormModal key={view.key} onClose={() => {}} campaign={null} lockedActionId="sms_send" initialAccountIds={[]} />}
    {view.kind === 'formEdit' && <CampaignFormModal key={view.key} onClose={() => {}} campaign={savedCampaign(view.priority ?? 0) as any} initialAccountIds={[101]} />}
    {view.kind === 'agent' && <CampaignAgentFormModal key={view.key} initialSection="general" campaign={null} lockedActionId={ACTION} initialAccountIds={[101]} onClose={() => {}} />}
    {view.kind === 'row' && <Row priority={view.priority ?? 0} />}
    {view.kind === 'dialog' && <RunPriorityDialog campaignName="Chào khách mới" value={view.priority ?? 0}
      onClose={() => { state.closed = (state.closed ?? 0) + 1 }}
      onSave={async value => { state.saves.push(value); if (state.saveFails) throw new Error('lỗi') }} />}
  </>
}
let generation = 0
const api = {
  state,
  setStored: (id: number, value: -1 | 0 | 1) => setStoredRunPriority(SCOPE, id, value),
  open: (kind: Kind, priority: -1 | 0 | 1 = 0) => {
    state.calls.length = 0
    generation += 1
    setView({ key: generation, kind: 'none' })
    generation += 1
    setView({ key: generation, kind, priority })
  }
}
createRoot(document.getElementById('root')!).render(<App />)
