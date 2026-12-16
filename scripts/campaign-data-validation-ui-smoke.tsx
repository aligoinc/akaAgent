// Real campaign form with isolated IPC; the runner blocks every HTTP request.
import { oldPhoneCustomers } from './old-phone-customers/fixture'
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignFormModal from '../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import { useCampaignStore } from '../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../src/renderer/src/stores/authStore'
import { useUiStore } from '../src/renderer/src/stores/uiStore'
import { normalizeEntitlements } from '../src/renderer/src/utils/entitlements'
import '../src/renderer/src/styles/global.css'
import { mirrorFormIssuesAsAlerts } from './fixtures/form-issues-as-alerts'

const state: any = { calls: [], alerts: [], confirms: [], errors: [], insertedCount: null, nextId: 100, created: [] }
// "Lấy data từ chiến dịch cũ": hai data, một của tài khoản 11 (có trong chiến dịch), một của tài khoản 22 (khác).
const historyRow = (dataId: number, accountId: number) => ({ key: `d${dataId}`, dataId, campaignId: 900, campaignName: 'Chiến dịch cũ',
  campaignKind: 'zalo_message_phone', accountId, name: `Khách cũ ${dataId}`, phone: `091100000${dataId}`, uid: `U${accountId}-${dataId}`,
  dataStatus: 'hoàn thành', result: 'success', code: null, codeTitle: null, lastAt: '2026-12-10T03:00:00Z', engagement: ['none'] })
const campaignHistoryRead = (request: any) => {
  const customer = request.groupBy === 'customer'
  const rows = [historyRow(1, 11), historyRow(2, 22)].map(row => customer ? { ...row, key: row.uid, sends: 1, campaignCount: 1, isFriend: false } : row)
  if (request.mode === 'catalog') return { ok: true, data: { mode: 'catalog', accounts: [{ id: 11, name: 'Fixture 11', deleted: false }, { id: 22, name: 'Zalo khác', deleted: false }],
    campaigns: [{ id: 900, name: 'Chiến dịch cũ', accountId: 11, kind: 'zalo_message_phone', createdAt: '2026-12-01T00:00:00Z', size: 2, deleted: false }], campaignTotal: 1 } }
  if (request.mode === 'summary') return { ok: true, data: { mode: 'summary', results: { pending: 0, held: 0, success: 2, no_zalo: 0, failed: 0, unknown: 0, closed: 0 }, codes: [], total: 2, campaigns: 1 } }
  if (request.mode === 'ids') return { ok: true, data: { mode: 'ids', rows, truncated: false, ...(customer ? { total: 2 } : {}) } }
  return { ok: true, data: { mode: 'page', rows, cursor: null, ...(customer ? { total: 2 } : {}) } }
}
const accounts = [11, 12, 13, 41, 42, 43].map(id => ({ id, name: `Fixture ${id}`, flatformType: id < 40 ? 'zalo' : 'facebook', isActive: true, isDelete: false,
  isZaloServer: true, isZaloShowWeb: false, status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9 }))
const handlers: Record<string, any> = {
  oldPhoneCustomers,
  campaignHistoryRead,
  platform: 'darwin', fileExists: () => true,
  getCampaignInputDataLimit: () => state.oldPhone ? 30000 : 10000,
  getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  getSystemSetting: () => null, getSystemSettingValue: () => null,
  listDataGroups: () => ({ groups: [], total: 0 }), listAccounts: () => accounts,
  listSendExclusionGroups: () => ({ groups: [], blocklists: [] }),
  listCampaignInputData: () => [],
  createCampaign: (payload: any) => {
    const campaign = { ...payload, id: state.nextId++ }
    state.created.push({ id: campaign.id, accountId: payload.accountId })
    return campaign
  },
  createCampaignInputDataBatch: (rows: any[]) => state.insertedCount ?? rows.length,
  snapshotDataGroupToCampaign: () => ({ insertedCount: 0, alreadySeenCount: 0 }),
  saveCampaignDraft: (request: any) => ({ ...request, ...request.payload.values.formData, revision: 2, updatedAt: new Date().toISOString() }),
}
window.electronAPI = new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key.startsWith('on')) return () => () => {}
  if (key === 'fileExists') return target[key]
  return async (...args: any[]) => {
    state.calls.push({ method: key, args })
    return key in target ? target[key](...args) : key.startsWith('get') ? null : []
  }
} }) as any
window.addEventListener('error', event => state.errors.push(event.message))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))
useAuthStore.setState({ user: { staffId: 7, organizationId: 9, entitlements: normalizeEntitlements({ zalo: true, facebookCore: true }),
  zaloAccountCapabilities: { qr: true, web: true, server: true } } as any })
useCampaignStore.setState({ accounts: accounts as any,
  campaignActions: ['zalo_message_group', 'zalo_message_friend', 'zalo_message_phone', 'zalo_join_group_link', 'zalo_message_remarketing_customer',
    'facebook_message_uid', 'facebook_message_friend', 'facebook_find_data_group', 'facebook_find_data_search',
    'facebook_timeline_post', 'facebook_newsfeed_interaction'].map(id => ({ id, name: id, flatformType: id.startsWith('zalo_') ? 'zalo' : 'facebook',
    isActive: true, isDelete: false, allowMultipleAccounts: true })) as any,
  campaigns: [], loadCampaigns: async () => {}, loadAccountGroups: async () => {}, loadAccounts: async () => {}, loadCampaignActions: async () => {} })
useUiStore.setState({ showAlert: (message, type) => { state.alerts.push({ message, type }) }, showConfirm: (message, confirm, options) => {
  state.confirms.push({ message, title: options?.title })
  if (state.acceptConfirm !== false) void confirm()
} })
mirrorFormIssuesAsAlerts(message => state.alerts.push({ message, type: 'error' }))

function App() {
  const [scenario, setScenario] = useState<any>({})
  const [generation, setGeneration] = useState(0)
  const [closed, setClosed] = useState(false)
  ;(window as any).dataValidationSmoke = { state, open: (value: any) => {
    Object.assign(state, { oldPhone: value.oldPhone, calls: [], alerts: [], confirms: [], errors: [], created: [], insertedCount: value.insertedCount ?? null,
      acceptConfirm: value.acceptConfirm ?? true })
    setScenario(value); setClosed(false); setGeneration(value => value + 1)
  } }
  const formData = { name: 'Kiểm tra data rỗng', actionId: 'zalo_message_group', accountIds: [11, 12, 13],
    schedule: '2035-01-01T09:00', content: 'Nội dung cần giữ', splitDataAcrossAccounts: true,
    zaloFriendBlocklistEnabled: false, enableAkaBizTag: false, ...scenario.formData }
  // Nháp chưa từng có lựa chọn chia đều (form mới): bỏ hẳn khoá để form áp mặc định theo loại.
  if (scenario.noSplitChoice) delete (formData as any).splitDataAcrossAccounts
  const savedDraft: any = { id: '61b21e19-7ed9-419f-af2c-fc124eea4c81', revision: 1, updatedAt: '2035-01-01T09:00:00+07:00',
    ...formData, payload: { version: 1, values: { ...scenario.values, formData, details: scenario.rows ?? [{ uid: 'group-1' }, { uid: '' }, { uid: ' ' }] } } }
  return closed ? <div>Đã đóng</div> : <CampaignFormModal key={generation} campaign={null} savedDraft={savedDraft}
    onClose={() => setClosed(true)} />
}
createRoot(document.getElementById('root')!).render(<App />)
