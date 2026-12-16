// Tạo nhanh (docs/UI_UX_SPEED_PLAN.md mục D): form chiến dịch thật mở ở màn Tạo nhanh, IPC giả lập, không kết nối production.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignFormModal from '../../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'
import '../../src/renderer/src/styles/global.css'

const zalo = (id: number, name: string, loginStatus = 'đã đăng nhập') => ({ id, name, flatformType: 'zalo', isActive: true, isDelete: false,
  isZaloServer: false, isZaloShowWeb: false, status: 'chờ xử lý', loginStatus, staffId: 7, organizationId: 9 })
const facebook = (id: number, name: string) => ({ id, name, flatformType: 'facebook', isActive: true, isDelete: false,
  status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9, facebookUid: String(100000 + id) })
const accounts = [zalo(11, 'Zalo Lan'), zalo(12, 'Zalo Hà', 'chưa đăng nhập'), facebook(21, 'FB Minh')]
const LIMIT_CODES: Record<string, string[]> = {
  zalo_message_phone: ['zalo_find_phone_user', 'zalo_message_stranger', 'zalo_add_friend'],
  zalo_message_group_member: ['zalo_message_stranger', 'zalo_add_friend'],
  zalo_message_friend: ['zalo_message_friend'],
  facebook_group_post: ['fb_post_group', 'fb_comment'],
  facebook_comment_seeding: ['fb_comment']
}
const action = (id: string, name: string, flatformType: string) => ({ id, name, flatformType, isActive: true, isDelete: false,
  limitCheckActionCodes: LIMIT_CODES[id] || [] })
const actions = [
  action('zalo_message_phone', 'Nhắn tin theo SĐT', 'zalo'),
  action('zalo_message_group_member', 'Nhắn tin thành viên nhóm', 'zalo'),
  action('zalo_message_friend', 'Nhắn tin bạn bè', 'zalo'),
  action('facebook_group_post', 'Đăng bài vào group', 'facebook'),
  action('facebook_comment_seeding', 'Comment seeding', 'facebook'),
  action('zalo_join_group_link', 'Tham gia nhóm bằng link', 'zalo')
]
const previous: any = {
  id: 501, name: 'Chào khách cũ 12/12', actionId: 'zalo_message_phone', accountId: 11, content: 'Chào #{FULL_NAME}|Em chào #{FULL_NAME}',
  images: [], status: 'hoàn thành', scheduleType: 'daily', dataTargetSourceMode: 'direct', createdAt: '2026-12-12T03:00:00.000Z',
  extraSettings: { enableZaloAlias: true, recentDeliveryCooldownEnabled: true, recentDeliveryCooldownDays: 5,
    actionLimits: { sleepBetweenActions: 45, dailyLimit: 40, rateLimitCount: 12, rateLimitMinutes: 65 } }
}
const state: any = { calls: [], errors: [], created: [], rows: [], alerts: [], confirms: [], closed: 0 }
const handlers: Record<string, any> = {
  platform: 'darwin', fileExists: () => true,
  getCampaignInputDataLimit: () => 10000,
  getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  getEmailNotificationSettings: () => ({ recipientEmails: [], dailyReportTime: '18:00' }),
  getSystemSetting: () => null, getSystemSettingValue: () => null,
  listDataGroups: () => ({ groups: [], total: 0 }),
  listAccounts: () => accounts,
  listZaloFriendBlocklists: () => [],
  listZaloFriendBlocklistPage: () => ({ contacts: [], total: 0 }),
  listAkaBizContactTags: () => [],
  listSendExclusionGroups: () => ({ groups: [], blocklists: [], revision: 1 }),
  listCampaignInputData: () => [],
  getDesktopCampaignPage: (query: any) => ({
    items: query?.filters?.actionIds?.[0] === 'zalo_message_phone'
      ? [{ id: previous.id, name: previous.name, actionId: previous.actionId, createdAt: previous.createdAt }] : [],
    total: 0, page: 1
  }),
  getCampaignConfig: (id: number) => id === previous.id ? previous : null,
  createCampaignInputDataBatch: (request: any) => { const rows = request?.rows || request?.items || request; state.rows.push(rows); return Array.isArray(rows) ? rows.length : 0 },
  addCampaignInputDataRows: (request: any) => { state.rows.push(request?.rows || []); return { inserted: (request?.rows || []).length } },
  saveCampaignDraft: (request: any) => ({ ...request, revision: 2, updatedAt: new Date().toISOString() })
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
useUiStore.setState({
  showAlert: (message: any, type: any) => { state.alerts.push({ message, type }) },
  showConfirm: (message: any, confirm: any, options: any) => { state.confirms.push({ message, confirm, options }) }
} as any)
useAuthStore.setState({ user: { staffId: 7, organizationId: 9, campaignEngineV2: true,
  entitlements: normalizeEntitlements({ zalo: true, facebookCore: true } as any), zaloAccountCapabilities: { qr: true, web: true, server: true } } as any })
useCampaignStore.setState({ accounts: accounts as any, campaignActions: actions as any,
  campaigns: [], loadCampaigns: async () => {}, loadAccountGroups: async () => {}, loadAccounts: async () => {}, loadCampaignActions: async () => {},
  createCampaign: async (data: any) => { state.created.push(data); return { ...data, id: 900 + state.created.length, log: '', isDelete: false } },
  updateCampaign: async (id: number, data: any) => ({ id, ...data }) } as any)

function App() {
  const [selection, setSelection] = useState({ key: 0, view: 'quick' as 'quick' | 'full', open: true })
  ;(window as any).smoke = {
    state,
    open: (view: 'quick' | 'full' = 'quick') => setSelection(old => ({ key: old.key + 1, view, open: true })),
    answer: (index: number, choice: 'confirm' | 'cancel') => {
      const item = state.confirms[index]
      if (choice === 'confirm') void item.confirm()
      else item.options?.onCancel?.()
    }
  }
  if (!selection.open) return null
  return <CampaignFormModal key={selection.key} initialView={selection.view}
    onClose={() => { state.closed++; setSelection(old => ({ ...old, open: false })) }} />
}
createRoot(document.getElementById('root')!).render(<App />)
