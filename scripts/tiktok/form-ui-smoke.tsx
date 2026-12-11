// Form "TikTok - Comment seeding": component thật của Desktop với IPC giả lập, không kết nối production. Chạy bằng
// scripts/tiktok/run-form-ui-smoke.cjs.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignFormModal from '../../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import { campaignEdit } from '../../src/renderer/src/components/CampaignPanels/campaignEdit'
import { useDesktopPollingStore } from '../../src/renderer/src/stores/desktopPollingStore'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { useContentTemplateStore } from '../../src/renderer/src/stores/contentTemplateStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'
import '../../src/renderer/src/styles/global.css'

const accounts = [
  { id: 31, name: 'TikTok 1', flatformType: 'tiktok', isActive: true, isDelete: false, status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 1 },
  { id: 32, name: 'TikTok 2', flatformType: 'tiktok', isActive: true, isDelete: false, status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 1 },
  { id: 41, name: 'Facebook 1', flatformType: 'facebook', isActive: true, isDelete: false, status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 1 }
]
const TIKTOK_ACTION = { id: 'tiktok_comment_seeding', name: 'TikTok - Comment seeding', flatformType: 'tiktok', isActive: false, isDelete: false,
  limitCheckActionCodes: ['tiktok_comment'], allowMultipleAccounts: true }
const template = (id: number, name: string, channels: any) => ({ id, name, groupId: null, groupName: null, staffId: 7, organizationId: 1,
  isDelete: false, createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z', channels })
const channel = (texts: string[]) => ({ enabled: true, variants: texts.map(text => ({ text })), imageUrls: [] })
const templates = [
  template(1, 'Mẫu comment TikTok', { tiktok_comment: channel(['Nhìn ngon quá', 'Quán xinh ghê']) }),
  template(2, 'Mẫu comment Facebook', { facebook_comment: channel(['Comment Facebook']) })
]
const state: any = { calls: [], errors: [], alerts: [], confirms: [], details: [], nextId: 700 }
const handlers: Record<string, any> = {
  platform: 'darwin', fileExists: () => true,
  getCampaignInputDataLimit: () => 10000,
  getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  getEmailNotificationSettings: () => ({ recipientEmails: [], dailyReportTime: '18:00' }),
  getSystemSetting: () => null, getSystemSettingValue: () => null,
  listDataGroups: () => ({ groups: [], total: 0 }),
  listAccounts: () => accounts,
  listDesktopCampaignCatalog: () => [],
  listDataGroupMembers: () => ({ members: [], total: 0, nextCursor: null, hasMore: false }),
  listSendExclusionGroups: () => ({ groups: [], blocklists: [], revision: 1 }),
  listCampaignInputData: () => structuredClone(state.details),
  listCampaignInputDataPage: () => ({ rows: structuredClone(state.details), total: state.details.length }),
  listContentTemplates: () => structuredClone(templates),
  listContentTemplateGroups: () => [],
  listContentTemplateContentTypes: () => [
    { id: 11, name: 'facebook_comment', label: 'Comment Facebook', order: 5, isActive: true },
    { id: 12, name: 'tiktok_comment', label: 'TikTok Comment', order: 7, isActive: true }
  ],
  saveCampaignDraft: (request: any) => ({ ...request, revision: 2, updatedAt: new Date().toISOString() }),
  createCampaign: (data: any) => ({ ...data, id: ++state.nextId, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }),
  updateCampaign: (id: number, updates: any) => ({ id, ...updates, updatedAt: new Date().toISOString() }),
  createCampaignInputDataBatch: (rows: any[]) => rows.length,
  getCampaignTypeVisibility: () => ({ organizationId: 1, revision: 1, hiddenActionIds: [], updatedAt: null, canEdit: false }),
  getCampaign: (id: number) => ({ id, status: 'chờ xử lý', updatedAt: new Date().toISOString() }),
  listDataTypeCategoryItems: () => [
    { id: 34, code: 'phone', name: 'Số điện thoại', sortOrder: 10, isActive: true },
    { id: 36, code: 'email', name: 'Email', sortOrder: 30, isActive: true },
    { id: 101, code: 'tiktok_person', name: 'TikTok · Tài khoản', sortOrder: 110, isActive: true },
    { id: 102, code: 'tiktok_video_url', name: 'TikTok · Link video', sortOrder: 120, isActive: true }
  ],
  createDataGroup: (input: any) => ({ id: 88, name: input.name, dataTypeCategoryItemId: input.dataTypeCategoryItemId, color: input.color,
    memberCount: 0, isDelete: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }),
  getCampaignConfig: (id: number) => { const current = (window as any).tiktokSmoke?.current; return current && current.id === id ? structuredClone(current) : null }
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
useAuthStore.setState({ user: { staffId: 7, organizationId: 1, entitlements: normalizeEntitlements({ facebook: true }), tiktokEnabled: true,
  tiktokLimits: { maxComments: 20, commentMaxChars: 150 } } as any })
useCampaignStore.setState({ accounts: accounts as any,
  campaignActions: [TIKTOK_ACTION, { id: 'facebook_comment_seeding', name: 'Comment seeding', flatformType: 'facebook', isActive: true, isDelete: false }] as any,
  campaigns: [], campaignCatalog: [] as any, loadCampaigns: async () => {}, loadAccountGroups: async () => {}, loadAccounts: async () => {}, loadCampaignActions: async () => {} })
useContentTemplateStore.setState({ templates: templates as any, groups: [], contentTypes: [], templatesLoaded: true, groupsLoaded: true, loading: false } as any)
useUiStore.setState({ showAlert: (message, type) => { state.alerts.push({ message, type }) }, showConfirm: (message, confirm) => { state.confirms.push(message); void confirm() } })
useDesktopPollingStore.setState({ settings: { campaigns: 30, accounts: 30 } } as any)

function App() {
  const [selection, setSelection] = useState({ actionId: null as string | null, mode: 'new', key: 0, extra: {} as Record<string, unknown>, accountIds: [31] })
  const [closed, setClosed] = useState(false)
  ;(window as any).tiktokSmoke = { state, selectSaveStatus: (status: any) => campaignEdit.selectSaveStatus(status),
    open: (actionId: string | null, mode = 'new', extra: Record<string, unknown> = {}, details: any[] = [], accountIds: number[] = [31]) => {
      Object.assign(state, { calls: [], alerts: [], confirms: [], details })
      setClosed(false); setSelection(old => ({ actionId, mode, key: old.key + 1, extra, accountIds }))
    } }
  const base: any = { id: 9, name: 'Seeding quán cà phê', actionId: selection.actionId, accountId: 31, accountName: 'TikTok 1',
    schedule: '2035-01-01T02:00:00.000Z', originalSchedule: '2035-01-01T02:00:00.000Z', content: '', status: 'tạm dừng', images: [],
    scheduleType: 'daily', continueNextDay: true, dataTargetSourceMode: 'direct', extraSettings: { ...selection.extra } }
  const config: any = { ...base, updatedAt: '2026-12-11T00:00:00.000Z', editVersion: 1 }
  ;(window as any).tiktokSmoke.current = selection.mode === 'edit' ? config : null
  return closed ? <p>Đã đóng</p>
    : <CampaignFormModal key={selection.key} onClose={() => setClosed(true)} campaign={selection.mode === 'edit' ? base : null}
      {...(selection.actionId ? { lockedActionId: selection.actionId } : {})} initialAccountIds={selection.accountIds} />
}
createRoot(document.getElementById('root')!).render(<App />)
