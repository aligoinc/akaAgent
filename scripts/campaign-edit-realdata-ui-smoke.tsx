// Real CampaignPanel + CampaignFormModal + CSS with isolated IPC; campaigns come from a sample file outside the repo
// (window.realEdit.load). No backend, no campaign execution.
import React from 'react'
import { createRoot } from 'react-dom/client'
import CampaignPanel from '../src/renderer/src/components/CampaignPanels/CampaignPanel'
import CampaignEditDialogs from '../src/renderer/src/components/CampaignPanels/CampaignEditDialogs'
import AlertModal from '../src/renderer/src/components/CampaignPanels/AlertModal'
import ConfirmModal from '../src/renderer/src/components/CampaignPanels/ConfirmModal'
import { useCampaignStore } from '../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../src/renderer/src/stores/authStore'
import { normalizeEntitlements } from '../src/renderer/src/utils/entitlements'
import '../src/renderer/src/styles/global.css'

const state: any = { errors: [], writes: [], pauses: 0, resumes: 0, autoPause: true, editVersion: 'v1' }
let campaigns: any[] = []
const now = new Date().toISOString()
let zaloAccountId = 41
const accountFor = (actionId: string) => actionId === 'sms_send' ? 43 : zaloAccountId
const realAccountId = (extra: any): number | null => {
  for (const key of ['zaloTagSettingsByAccountId', 'zaloSendExclusionsByAccountId']) {
    const id = Number(Object.keys(extra?.[key] || {})[0])
    if (Number.isSafeInteger(id) && id > 0) return id
  }
  return null
}
const config = (id: number) => {
  const row = campaigns.find(item => item.id === id)
  return row && { ...row, editVersion: state.editVersion, editReady: row.status === 'tạm dừng' }
}
const handlers: Record<string, any> = {
  platform: 'darwin', fileExists: () => true,
  webEnrichment: { state: async () => [], onState: () => () => {} },
  listCampaignDrafts: () => ({ items: [], total: 0 }),
  listAutomations: () => ({ items: [], total: 0, pageSize: 100 }),
  listAutomationExecutions: () => ({ items: [], total: 0, pageSize: 100 }),
  getCampaignConfig: (id: number) => config(id), getDesktopCampaignConfig: (id: number) => config(id),
  getCampaignRelationSummaries: () => [], getDesktopCampaignSources: () => [],
  getDesktopCampaignPage: (query: any) => ({ items: campaigns,
    selected: campaigns.find(row => row.id === query.selectedId) || null,
    order: campaigns.map(row => ({ kind: 'campaign', id: String(row.id) })),
    total: campaigns.length, campaignTotal: campaigns.length, page: 1, pageSize: 100, actionOptions: [] }),
  listCampaignInputData: () => [{ id: 1, uid: '0912345678', phone: '0912345678', name: 'Khách thử', status: 'chờ xử lý' }],
  getCampaignInputDataLimit: () => 10000,
  getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  getSystemSetting: () => null, getSystemSettingValue: () => null,
  listDataGroups: () => ({ groups: [{ id: 900, name: 'Nhóm data thử', color: '#6366f1', sortOrder: 1, revision: 1, dataTypeCode: 'phone', dataTypeName: 'Số điện thoại', activeMembershipCount: 5, isDelete: false, staffId: 41, organizationId: 1 }], total: 1 }),
  listSendExclusionGroups: () => ({ catalog: { fields: [], operators: [], mappings: [] }, groups: [], options: [], blocklists: [] }),
  updateCampaign: (id: number, patch: any, strict: boolean, _updatedAt?: string, _retry?: boolean, expectedEditVersion?: string) => {
    const row = campaigns.find(item => item.id === id)
    if (patch.status === 'tạm dừng' && Object.keys(patch).length === 1) {
      state.pauses++
      if (state.autoPause) row.status = 'tạm dừng'
    } else if (patch.status === 'chờ xử lý' && Object.keys(patch).length === 1) {
      state.resumes++; row.status = 'chờ xử lý'
    } else {
      if (!strict || row.status !== 'tạm dừng') throw Error('Missing paused status guard')
      if (expectedEditVersion !== state.editVersion) throw Error('Missing or conflicting configuration version')
      state.writes.push({ id, keys: Object.keys(patch).sort(), patch })
      Object.assign(row, patch, { updatedAt: new Date().toISOString() })
    }
    useCampaignStore.setState({ campaigns: [...campaigns] })
    return config(id)
  }
}
window.electronAPI = new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key.startsWith('on')) return () => () => {}
  return async (...args: any[]) => key in target ? target[key](...args) : key.startsWith('get') ? null : []
} }) as any
window.addEventListener('error', event => state.errors.push(event.error?.stack || event.message))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))
useAuthStore.setState({ user: { staffId: 41, organizationId: 1,
  entitlements: normalizeEntitlements({ zalo: true, sms: true } as any),
  zaloAccountCapabilities: { qr: true, web: true, server: true } } as any })
const actionNames: Record<string, string> = {
  zalo_message_phone: 'Zalo - Nhắn tin, kết bạn đến SĐT', zalo_message_group_member: 'Zalo - Nhắn tin thành viên nhóm',
  zalo_message_group: 'Zalo - Nhắn tin group', zalo_message_friend: 'Zalo - Nhắn tin bạn bè',
  zalo_cancel_sent_friend_request: 'Zalo - Hủy lời mời kết bạn', sms_send: 'SMS - Gửi tin nhắn' }
useCampaignStore.setState({ accountCatalogVersion: 'real-edit',
  accounts: [
    { id: 41, name: 'zl QN', flatformType: 'zalo', status: 'chờ xử lý', loginStatus: 'đã đăng nhập', isActive: true, isDelete: false, staffId: 41, organizationId: 1 },
    { id: 42, name: 'zl QN sv', flatformType: 'zalo', isZaloServer: true, status: 'chờ xử lý', loginStatus: 'đã đăng nhập', isActive: true, isDelete: false, staffId: 41, organizationId: 1 },
    { id: 43, name: 'SMS máy 1', flatformType: 'sms', status: 'chờ xử lý', loginStatus: 'đã đăng nhập', isActive: true, isDelete: false, staffId: 41, organizationId: 1 }
  ] as any,
  campaignActions: Object.entries(actionNames).map(([id, name]) => ({ id, name, flatformType: id === 'sms_send' ? 'sms' : 'zalo',
    isActive: true, isDelete: false, allowSecondaryAccount: id === 'zalo_message_phone',
    limitCheckActionCodes: id === 'zalo_message_phone' ? ['zalo_find_phone_user', 'zalo_message_stranger', 'zalo_add_friend'] : [] })) as any,
  campaigns: [], loadAccounts: async () => {}, loadAccountGroups: async () => {}, loadCampaignActions: async () => {}
})
;(window as any).realEdit = { state,
  /** Load one sample row (snake_case, as read from production) as the only campaign in the list. */
  load: (row: any, status: string) => {
    // Tag / loại trừ của chiến dịch thật gắn theo mã tài khoản thật: dùng đúng mã đó cho tài khoản Zalo giả.
    zaloAccountId = realAccountId(row.extra_settings) ?? 41
    useCampaignStore.setState({ accounts: useCampaignStore.getState().accounts.map((account: any) =>
      account.flatformType === 'zalo' && !account.isZaloServer ? { ...account, id: zaloAccountId } : account) })
    const accountId = accountFor(row.action_id)
    // Same fields mapCampaignFromDB (src/main/data/mappers.ts) reads; that module imports main-process code.
    const mapped: any = { id: row.id, name: row.name, actionId: row.action_id, accountId, secondaryAccountId: null, status,
      schedule: row.schedule, originalSchedule: row.original_schedule ?? null, scheduleType: row.schedule_type || 'daily',
      scheduleEndDate: row.schedule_end_date ?? undefined, dailyStopTime: row.daily_stop_time ?? null,
      scheduleDays: row.schedule_days, scheduleWeekDays: row.schedule_week_days, continueNextDay: row.continue_next_day ?? false,
      refreshData: row.refresh_data ?? false, parallelRunEnabled: false, content: row.content || '',
      extraSettings: row.extra_settings || {}, images: row.images || [], log: '', note: null, isDelete: false,
      staffId: 41, organizationId: 1, createdAt: now, updatedAt: row.updated_at, completedAt: null, lastRunAt: null,
      dataTargetSourceMode: row.data_target_source_mode || 'direct',
      // Mẫu không mang mã Nhóm data: chiến dịch chạy bằng Nhóm data gắn nhóm giả 900.
      dataGroupId: row.data_group_id ?? (row.data_target_source_mode === 'data_group' ? 900 : null), provisioningState: 'ready',
      creationBundleId: null, creationBundleChildIndex: null, actionName: actionNames[row.action_id],
      accountName: accountId === 43 ? 'SMS máy 1' : 'zl QN' }
    campaigns = [{ ...mapped, accountName: mapped.accountName, relationSettings: {} }]
    state.writes = []; state.pauses = 0; state.resumes = 0; state.errors = []
    useCampaignStore.setState({ campaigns, campaignConfigs: {}, campaignsReadAt: Date.now() })
    return useCampaignStore.getState().loadCampaigns()
  },
  current: () => campaigns[0],
  listReloaded: () => useCampaignStore.setState({ campaigns: [...campaigns], campaignsReadAt: Date.now() })
}
createRoot(document.getElementById('root')!).render(<>
  <div style={{ height: '100vh' }}><CampaignPanel isActive /></div><CampaignEditDialogs /><AlertModal /><ConfirmModal /></>)
