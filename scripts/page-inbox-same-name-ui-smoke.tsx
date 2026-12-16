// Ô "Vẫn gửi khi Page có nhiều người trùng tên với khách" (anh chốt 15/12/2026) trên form Desktop thật (form thường và form Agent) với IPC giả
// lập; không kết nối production.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignFormModal from '../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import CampaignAgentFormModal from '../src/renderer/src/components/CampaignPanels/CampaignAgentFormModal'
import { useCampaignStore } from '../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../src/renderer/src/stores/authStore'
import { useUiStore } from '../src/renderer/src/stores/uiStore'
import { normalizeEntitlements } from '../src/renderer/src/utils/entitlements'
import { campaignEdit } from '../src/renderer/src/components/CampaignPanels/campaignEdit'
import '../src/renderer/src/styles/global.css'
import { mirrorFormIssuesAsAlerts } from './fixtures/form-issues-as-alerts'

const ACTION_ID = 'facebook_page_to_message'
const accounts = [21].map(id => ({ id, name: `Facebook ${id}`, flatformType: 'facebook', isActive: true, isDelete: false,
  isZaloServer: false, isZaloShowWeb: false, status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9 }))
const actions = [{ id: ACTION_ID, name: 'Nhắn tin khách inbox page', flatformType: 'facebook', isActive: true, isDelete: false }]
const rows = [1, 2, 3].map(i => ({ id: 500 + i, campaignId: 7, name: `Khách ${i}`, uid: `90000000000000${i}`, status: 'chờ xử lý', isDelete: false }))
const state: any = { calls: [], errors: [], created: [], updated: [], alerts: [] }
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
  listCampaignInputData: () => rows,
  saveCampaignDraft: (request: any) => ({ ...request, revision: 2, updatedAt: new Date().toISOString() }),
  // Luồng lưu khi sửa (#950) đọc lại cấu hình trước khi ghép ba bản: trả đúng chiến dịch đang mở.
  getCampaignConfig: (id: number) => { const current = (window as any).pageInboxSameNameSmoke?.current; return current && current.id === id ? { ...current } : null }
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
campaignEdit.subscribe(() => { if (campaignEdit.getSnapshot().kind === 'save-confirm') queueMicrotask(() => campaignEdit.selectSaveStatus('tạm dừng')) })
window.addEventListener('error', event => state.errors.push(event.message))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))
useUiStore.setState({ showAlert: (message: any, type: any) => { state.alerts.push({ message, type }) }, showConfirm: (_message, confirm) => { void confirm() } })
mirrorFormIssuesAsAlerts(message => state.alerts.push({ message, type: 'error' }))
// Gán người dùng trước rồi mới gán danh sách tài khoản / loại chiến dịch: đổi người dùng làm campaignStore xoá dữ liệu cũ.
useAuthStore.setState({ user: { staffId: 7, organizationId: 9, campaignEngineV2: true,
  entitlements: normalizeEntitlements({ facebook: true, facebookFanpage: true }) } as any })
useCampaignStore.setState({ accounts: accounts as any, campaignActions: actions as any,
  campaigns: [], loadCampaigns: async () => {}, loadAccountGroups: async () => {}, loadAccounts: async () => {}, loadCampaignActions: async () => {},
  createCampaign: async (data: any) => { state.created.push(data); return { ...data, id: 900 + state.created.length, log: '', isDelete: false } },
  updateCampaign: async (id: number, data: any) => { state.updated.push({ id, data }); return { id, ...data } } } as any)

interface Selection { key: number; form: 'normal' | 'agent'; mode: 'new' | 'edit'; extraSettings: Record<string, unknown> }
function App() {
  const [selection, setSelection] = useState<Selection | null>(null)
  ;(window as any).pageInboxSameNameSmoke = { state, open: (form: Selection['form'], mode: Selection['mode'], extraSettings: Record<string, unknown> = {}) =>
    setSelection(old => ({ key: (old?.key ?? 0) + 1, form, mode, extraSettings })) }
  if (!selection) return null
  const base: any = { id: 7, name: 'Hộp thư Page fixture', actionId: ACTION_ID, accountId: 21, accountName: 'Facebook 21',
    schedule: '2035-01-01T02:00:00.000Z', originalSchedule: '2035-01-01T02:00:00.000Z', content: 'Xin chào', status: 'tạm dừng', images: [],
    scheduleType: 'daily', scheduleWeekDays: '', scheduleDays: '', scheduleEndDate: null, dailyStopTime: null,
    continueNextDay: true, refreshData: false, dataTargetSourceMode: 'direct',
    extraSettings: { pageInboxPageUid: '900', pageInboxPageName: 'Page thử', ...selection.extraSettings },
    isDelete: false, editVersion: 'v', editReady: true }
  ;(window as any).pageInboxSameNameSmoke.current = selection.mode === 'edit' ? base : null
  const Form: any = selection.form === 'agent' ? CampaignAgentFormModal : CampaignFormModal
  return <Form key={selection.key} onClose={() => {}} campaign={selection.mode === 'edit' ? base : null} lockedActionId={ACTION_ID} initialAccountIds={[21]} />
}
createRoot(document.getElementById('root')!).render(<App />)
