// Chọn data theo khoảng STT (docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md mục 4): các màn Desktop thật với IPC giả lập, không kết nối mạng.
// Mỗi lần tải trang dựng một màn theo location.hash: #panel (người nhận trong chiến dịch), #group (thành viên Nhóm data),
// #pages (chọn Page nhiều nick), #friends (chọn bạn bè), #form (danh sách người nhận trong form tạo chiến dịch).
// Các ca kiểm ở range-ui-scenarios.ts; chạy bằng scripts/range-selection/run-range-ui-smoke.cjs (Chromium)
// hoặc run-range-jsdom-smoke.cjs (jsdom).
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignPanel from '../../src/renderer/src/components/CampaignPanels/CampaignPanel'
import DataGroupManagerModal from '../../src/renderer/src/components/DataScan/DataGroupManagerModal'
import PagePickerModal from '../../src/renderer/src/components/CampaignPanels/PagePickerModal'
import FriendPickerModal from '../../src/renderer/src/components/CampaignPanels/FriendPickerModal'
import CampaignFormModal from '../../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import ConfirmModal from '../../src/renderer/src/components/CampaignPanels/ConfirmModal'
import ToastHost from '../../src/renderer/src/components/Toast/ToastHost'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { useToastStore } from '../../src/renderer/src/stores/toastStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'
import '../../src/renderer/src/styles/global.css'
import { runScenario } from './range-ui-scenarios'

const view = location.hash.replace('#', '') || 'panel'
const state: any = { view, calls: [], errors: [], alerts: [], exports: [], toasts: [], hold: null, release: null, legacy: false, selected: [] }
const now = new Date().toISOString()
window.addEventListener('error', event => state.errors.push(event.message))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))

// Báo tin: ghi lại; báo thành công vẫn đi tiếp tới ToastHost (nếu có) để thấy đúng như app.
const originalShowAlert = useUiStore.getState().showAlert
useUiStore.setState({ showAlert: (message, type, options) => {
  state.alerts.push({ message, type, hasAction: !!options?.extraAction })
  if (type === 'success') originalShowAlert(message, type, options)
} })
useToastStore.subscribe(next => {
  for (const item of next.items) if (!state.toasts.some((t: any) => t.id === item.id)) state.toasts.push({ id: item.id, message: item.message, actionLabel: item.actionLabel })
})

const proxy = (handlers: Record<string, any>, sync: Set<string> = new Set()) => new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key.startsWith('on')) return () => () => {}
  if (sync.has(key)) return target[key]
  return async (...args: any[]) => {
    state.calls.push({ method: key, args })
    return key in target ? target[key](...args) : key.startsWith('get') ? null : []
  }
} }) as any

function mountPanel() {
  const campaigns = [91, 92].map(id => ({ id, name: `Range campaign ${id}`, actionId: 'facebook_message_uid',
    accountId: 41, accountName: 'Range account', staffId: 41, organizationId: 1,
    schedule: now, createdAt: now, updatedAt: now, status: 'tạm dừng', isDelete: false, relationSettings: {}, extraSettings: {} }))
  const build = (campaignId: number, count: number, base: number) => Array.from({ length: count }, (_, i) => ({
    id: base + i + 1, campaignId, name: `Data ${i + 1}`, uid: `uid-${campaignId}-${i + 1}`,
    status: i % 2 ? 'tạm dừng' : 'hoàn thành', isDelete: false,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()
  }))
  const inputsByCampaign: Record<number, any[]> = { 91: build(91, 1250, 0), 92: build(92, 10050, 100000) }
  const pageRows = (query: any) => {
    const rows = inputsByCampaign[query.campaignId] || []
    const sort = query.sort || 'created_desc'
    let filtered = rows.filter(row => (!query.inputDataIds || query.inputDataIds.includes(row.id))
      && (!query.search || `${row.name} ${row.uid}`.includes(query.search))
      && (!query.status || row.status === query.status))
    filtered = filtered.sort((a, b) => (sort.endsWith('asc') ? 1 : -1) * (Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id))
    return { items: filtered.slice(query.offset || 0, (query.offset || 0) + (query.limit || 100)), total: filtered.length }
  }
  const handlers: Record<string, any> = {
    platform: 'darwin', listCampaignDrafts: () => ({ items: [], total: 0 }),
    listAutomations: () => ({ items: [], total: 0, pageSize: 100 }),
    listAutomationExecutions: () => ({ items: [], total: 0, pageSize: 100 }),
    getCampaignConfig: (id: number) => campaigns.find(row => row.id === id),
    getDesktopCampaignConfig: (id: number) => campaigns.find(row => row.id === id),
    getCampaignRelationSummaries: () => [],
    getDesktopCampaignSources: () => [],
    getDesktopCampaignPage: (query: any) => ({ items: campaigns, selected: campaigns.find(row => row.id === query.selectedId) || null, order: campaigns.map(row => ({ kind: 'campaign', id: String(row.id) })), total: 2, campaignTotal: 2, page: 1, pageSize: 100, actionOptions: [] }),
    listCampaignInputDataPage: async (query: any) => {
      const result = pageRows(query)
      if (state.hold !== null && !query.inputDataIds && query.offset === state.hold) {
        await new Promise(resolve => { state.release = resolve })
      }
      return result
    },
    listCampaignDetailsPage: () => ({ items: [], total: 0 }),
    bulkUpdateCampaignInputDataStatus: (_campaignId: number, ids: number[]) => ({ updatedCount: ids.length, skippedCount: 0 })
  }
  window.electronAPI = proxy(handlers)
  useAuthStore.setState({ user: { staffId: 41, organizationId: 1,
    entitlements: normalizeEntitlements({ facebookCore: true }), zaloAccountCapabilities: { qr: false, web: false, server: false } } as any })
  useCampaignStore.setState({ campaigns: campaigns as any, campaignConfigs: Object.fromEntries(campaigns.map(row => [row.id, row])) as any,
    accounts: [{ id: 41, name: 'Range account', flatformType: 'facebook', isActive: true, isDelete: false,
      staffId: 41, organizationId: 1, loginStatus: 'đã đăng nhập', status: 'chờ xử lý' }] as any,
    campaignActions: [{ id: 'facebook_message_uid', name: 'Nhắn tin UID', flatformType: 'facebook', isActive: true, isDelete: false }] as any,
    loadAccounts: async () => {}, loadAccountGroups: async () => {}, loadCampaignActions: async () => {}
  })
  ;(window as any).rangeSmoke = { state, store: useCampaignStore,
    sortedIds: (campaignId: number) => pageRows({ campaignId, offset: 0, limit: 1e9 }).items.map((row: any) => row.id) }
  return <div style={{ height: '100vh' }}><CampaignPanel isActive /></div>
}

function mountGroup() {
  const group: any = { id: 1, name: 'Nhóm STT', color: '#123456', activeMembershipCount: 180, isDelete: false, access: { role: 'owner', canManage: true, canUse: true } }
  const members: any[] = Array.from({ length: 180 }, (_, i) => ({ id: 5000 + i, groupId: 1, contactId: 9000 + i, name: `Thành viên ${i + 1}`,
    uid: `${100000 + i}`, contactType: 'person', flatformType: 'facebook', isDelete: false, changeRevision: 1, provenance: [], datasetIds: [], datasetNames: [] }))
  const window_ = (query: any) => members.slice(query.offset || 0, (query.offset || 0) + (query.limit ?? members.length))
  const handlers: any = {
    listDataGroups: async () => ({ groups: [group], total: 1 }), listDataGroupDataTypes: async () => [], getDataGroupAccountOptions: async () => [],
    listDataGroupMembers: async (q: any) => ({ members: window_(q), total: members.length }),
    listDataGroupMemberIds: async () => ({ ids: members.map(m => m.id), total: members.length }),
    listDataGroupDatasets: async () => [],
    getDataGroupPanel: async () => ({ group, summary: { activeMembershipCount: 180 }, quality: {}, sourceBreakdown: [], dataTypeBreakdown: [], accountBreakdown: [], tags: [], history: [], campaigns: [] }),
    getDataGroupDynamicFilter: async () => ({ isEnabled: false, rules: [] }),
    readDataColumnFilters: async (r: any) => state.legacy
      ? { available: false, members: [], contacts: [], ids: [], total: 0 }
      : { available: true, members: window_(r.query), contacts: [], ids: [], total: members.length },
    exportDataColumnFilters: async (r: any, idsOnly: boolean) => {
      state.calls.push({ method: 'exportDataColumnFilters', args: [r.query, idsOnly] })
      if (state.legacy) return { available: false, members: [], contacts: [], ids: [], total: 0 }
      return { available: true, members: [], contacts: [], ids: window_(r.query).map(m => m.id), total: members.length }
    },
    cancelDataColumnFilters: async () => true
  }
  window.electronAPI = new Proxy(handlers, { get(target, key: string) {
    if (key in target) return async (...args: any[]) => { if (key !== 'exportDataColumnFilters') state.calls.push({ method: key, args }); return target[key](...args) }
    if (key.startsWith('on')) return () => () => {}
    return async () => []
  } }) as any
  useAuthStore.setState({ user: { staffId: 1, organizationId: 1 } as any })
  useCampaignStore.setState({ accounts: [], loadAccounts: async () => {} })
  ;(window as any).rangeSmoke = { state }
  return <DataGroupManagerModal initialGroupId={1} onClose={() => {}} />
}

function mountPages() {
  const page = (accountId: number, uid: string, name: string) => ({ id: Number(uid), accountId, contactType: 'page', uid, name, isDelete: false })
  const pagesByAccount = new Map<number, any[]>([
    [21, ['1001', '1002', '1003', '1004', '1005'].map((uid, i) => page(21, uid, `Page A${i + 1}`))],
    [22, ['1006', '1007', '1008'].map((uid, i) => page(22, uid, `Page B${i + 1}`))]
  ])
  window.electronAPI = proxy({})
  function Host() {
    const [open, setOpen] = useState(true)
    if (!open) return <div data-closed="">Đã đóng</div>
    return <PagePickerModal accounts={[{ id: 21, name: 'Nick A' }, { id: 22, name: 'Nick B' }]} pagesByAccount={pagesByAccount as any}
      existingUids={new Set(['1002'])} onClose={() => setOpen(false)} onScan={() => {}}
      onConfirm={contacts => { state.selected = contacts.map(c => c.uid); setOpen(false) }} />
  }
  ;(window as any).rangeSmoke = { state }
  return <Host />
}

function mountFriends() {
  const friends = Array.from({ length: 30 }, (_, i) => ({ id: 700 + i, name: `Bạn ${i + 1}`, uid: `f${i + 1}`, isFriend: true }))
  window.electronAPI = proxy({ listContacts: () => friends })
  function Host() {
    const [open, setOpen] = useState(true)
    if (!open) return <div data-closed="">Đã đóng</div>
    return <FriendPickerModal accountId={1} onClose={() => setOpen(false)} onSelect={contacts => { state.selected = contacts.map(c => c.id) }} />
  }
  ;(window as any).rangeSmoke = { state }
  return <Host />
}

function mountForm() {
  const accounts = [{ id: 21, name: 'Nick Form', flatformType: 'facebook', isActive: true, isDelete: false, status: 'chờ xử lý',
    loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9, facebookUid: '100021' }]
  const actions = [{ id: 'facebook_message_uid', name: 'Nhắn tin UID', flatformType: 'facebook', isActive: true, isDelete: false }]
  const rows = Array.from({ length: 250 }, (_, i) => ({ name: `Người ${i + 1}`, uid: `u${i + 1}`, phone: '', email: '', note: '', status: 'chờ xử lý' }))
  const handlers: Record<string, any> = {
    platform: 'linux', fileExists: () => true, getPathForFile: (file: File) => `/tmp/range-smoke/${file.name}`,
    getCampaignInputDataLimit: () => 10000,
    getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
    getEmailNotificationSettings: () => ({ recipientEmails: [], dailyReportTime: '18:00' }),
    getSystemSetting: () => null, getSystemSettingValue: () => null,
    listDataGroups: () => ({ groups: [], total: 0 }),
    getCampaignTypeVisibility: () => ({ organizationId: 9, revision: 1, hiddenActionIds: [], updatedAt: null, canEdit: false }),
    listAkaBizContactTags: () => [], listAccounts: () => accounts, listContacts: () => [],
    listSendExclusionGroups: () => ({ groups: [], blocklists: [], revision: 1 }),
    listCampaignInputData: () => [],
    saveCampaignDraft: (request: any) => ({ ...request, revision: 2, updatedAt: new Date().toISOString() })
  }
  window.electronAPI = proxy(handlers, new Set(['fileExists', 'getPathForFile']))
  useAuthStore.setState({ user: { staffId: 7, organizationId: 9, campaignEngineV2: true,
    entitlements: normalizeEntitlements({ facebookCore: true } as any) } as any })
  useCampaignStore.setState({ accounts: accounts as any, campaignActions: actions as any,
    campaigns: [], loadCampaigns: async () => {}, loadAccountGroups: async () => {}, loadAccounts: async () => {}, loadCampaignActions: async () => {} } as any)
  ;(window as any).rangeSmoke = { state }
  return <CampaignFormModal onClose={() => {}} campaign={null} lockedActionId="facebook_message_uid" initialAccountIds={[21]} initialDetails={rows as any} />
}

const content = view === 'group' ? mountGroup() : view === 'pages' ? mountPages() : view === 'friends' ? mountFriends() : view === 'form' ? mountForm() : mountPanel()
createRoot(document.getElementById('root')!).render(<>{content}<ConfirmModal /><ToastHost /></>)
;(window as any).rangeSmoke.run = () => runScenario(view)
