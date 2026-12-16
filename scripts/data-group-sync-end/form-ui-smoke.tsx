// Ô đồng bộ Nhóm data (V723) trên form Desktop thật (thường + Agent), IPC giả lập; không kết nối production.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignFormModal from '../../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import CampaignAgentFormModal from '../../src/renderer/src/components/CampaignPanels/CampaignAgentFormModal'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'
import { campaignEdit } from '../../src/renderer/src/components/CampaignPanels/campaignEdit'
import '../../src/renderer/src/styles/global.css'
import { mirrorFormIssuesAsAlerts } from '../fixtures/form-issues-as-alerts'

const ACTION = 'zalo_join_group_link'
const accounts = [11].map(id => ({ id, name: `Zalo ${id}`, flatformType: 'zalo', isActive: true, isDelete: false,
  isZaloServer: false, isZaloShowWeb: false, status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9 }))
const actions = [{ id: ACTION, name: 'Tham gia group bằng link', flatformType: 'zalo', isActive: true, isDelete: false }]
const group = { id: 55, name: 'Nhóm thử', color: '#2563eb', sortOrder: 0, revision: 1, dataTypeCategoryItemId: null,
  activeMembershipCount: 3, isDelete: false, staffId: 7, organizationId: 9 }
const state: any = { calls: [], errors: [], created: [], updated: [], alerts: [], source: null }
let nextBundle = 300
const handlers: Record<string, any> = {
  platform: 'darwin', fileExists: () => true,
  getCampaignInputDataLimit: () => 10000,
  getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  getEmailNotificationSettings: () => ({ recipientEmails: [], dailyReportTime: '18:00' }),
  getSystemSetting: () => null, getSystemSettingValue: () => null,
  listDataGroups: () => ({ groups: [group], total: 1 }),
  previewDataGroupCampaignTargets: (request: any) => (request?.accountIds || [11]).map((accountId: number) => ({ accountId, validTargetCount: 3, totalCount: 3 })),
  listAccounts: () => accounts,
  listZaloFriendBlocklists: () => [],
  listZaloFriendBlocklistPage: () => ({ contacts: [], total: 0 }),
  listAkaBizContactTags: () => [],
  listSendExclusionGroups: () => ({ groups: [], blocklists: [], revision: 1 }),
  listCampaignInputData: () => [],
  saveCampaignDraft: (request: any) => ({ ...request, revision: 2, updatedAt: new Date().toISOString() }),
  createCampaignCreationBundle: (request: any) => ({ id: nextBundle++, requestId: request.requestId, status: 'staged', expectedCampaignCount: request.expectedCampaignCount }),
  bindCampaignDataGroupSource: (request: any) => ({ id: 1, campaignId: request.campaignId, groupId: request.groupId, baselineRevision: 1, status: 'active' }),
  getCampaignDataGroupSource: () => state.source,
  setCampaignDataGroupSync: (request: any) => ({ id: 1, campaignId: request.campaignId, groupId: 55, baselineRevision: 1,
    status: request.enabled ? 'active' : 'stopped', syncEndDate: request.endDate, syncOnce: !request.enabled })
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
;(campaignEdit as any).chooseSaveStatus = async () => 'tạm dừng'
window.addEventListener('error', event => state.errors.push(event.message))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))
useUiStore.setState({ showAlert: (message: any, type: any) => { state.alerts.push({ message, type }) }, showConfirm: (_message, confirm) => { void confirm() } })
mirrorFormIssuesAsAlerts(message => state.alerts.push({ message, type: 'error' }))
useAuthStore.setState({ user: { staffId: 7, organizationId: 9, campaignEngineV2: true,
  entitlements: normalizeEntitlements({ zalo: true }), zaloAccountCapabilities: { qr: true, web: true, server: true } } as any })
useCampaignStore.setState({ accounts: accounts as any, campaignActions: actions as any,
  campaigns: [], loadCampaigns: async () => {}, loadAccountGroups: async () => {}, loadAccounts: async () => {}, loadCampaignActions: async () => {},
  createCampaign: async (data: any) => { state.created.push(data); return { ...data, id: 900 + state.created.length, log: '', isDelete: false } },
  updateCampaign: async (id: number, data: any) => { state.updated.push({ id, data }); return { id, ...data } } } as any)

interface Selection { key: number; mode: 'new' | 'edit'; form: 'normal' | 'agent' }
function App() {
  const [selection, setSelection] = useState<Selection>({ key: 0, mode: 'new', form: 'normal' })
  ;(window as any).dgSyncSmoke = { state, open: (mode: Selection['mode'], form: Selection['form'] = 'normal', source: any = null) => {
    state.source = source
    setSelection(old => ({ key: old.key + 1, mode, form }))
  } }
  const base: any = { id: 7, name: 'Đồng bộ fixture', actionId: ACTION, accountId: 11, accountName: 'Zalo 11',
    schedule: '2035-01-01T02:00:00.000Z', originalSchedule: '2035-01-01T02:00:00.000Z', content: '', status: 'tạm dừng', images: [],
    scheduleType: 'daily', scheduleWeekDays: '', scheduleDays: '', scheduleEndDate: null,
    continueNextDay: true, refreshData: true, dataTargetSourceMode: 'data_group', dataGroupId: 55, dataGroupName: 'Nhóm thử',
    extraSettings: {}, isDelete: false, editVersion: 'v', editReady: true }
  const Form: any = selection.form === 'agent' ? CampaignAgentFormModal : CampaignFormModal
  return <Form key={selection.key} onClose={() => {}} campaign={selection.mode === 'edit' ? base : null}
    lockedActionId={ACTION} initialAccountIds={[11]} initialDataGroup={selection.mode === 'new' ? group : undefined} />
}
createRoot(document.getElementById('root')!).render(<App />)
