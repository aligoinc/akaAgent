// "Ngày mới chạy tiếp lúc X" (anh chốt 04/12/2026): phần Lịch chạy của form Desktop thật với IPC giả lập; không kết nối production.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignFormModal from '../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import { useCampaignStore } from '../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../src/renderer/src/stores/authStore'
import { useUiStore } from '../src/renderer/src/stores/uiStore'
import { normalizeEntitlements } from '../src/renderer/src/utils/entitlements'
import { campaignEdit } from '../src/renderer/src/components/CampaignPanels/campaignEdit'
import '../src/renderer/src/styles/global.css'
import { mirrorFormIssuesAsAlerts } from './fixtures/form-issues-as-alerts'

const accounts = [11].map(id => ({ id, name: `Zalo ${id}`, flatformType: 'zalo', isActive: true, isDelete: false,
  isZaloServer: false, isZaloShowWeb: false, status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9 }))
const actions = [
  { id: 'zalo_cancel_sent_friend_request', name: 'Huỷ lời mời kết bạn', flatformType: 'zalo', isActive: true, isDelete: false }
]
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
  listCampaignInputData: () => [],
  saveCampaignDraft: (request: any) => ({ ...request, revision: 2, updatedAt: new Date().toISOString() }),
  // Luồng lưu khi sửa (#950) đọc lại cấu hình (bản D) trước khi ghép ba bản: trả đúng chiến dịch đang mở.
  getCampaignConfig: (id: number) => { const current = (window as any).nextDayStartSmoke?.current; return current && current.id === id ? { ...current } : null }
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
// Sửa chiến dịch: form hỏi lưu xong để tạm dừng hay chạy; bài kiểm luôn chọn tạm dừng.
;(campaignEdit as any).chooseSaveStatus = async () => 'tạm dừng'
// Sửa chiến dịch (#950): hộp "Lưu thay đổi" hỏi lưu xong để tạm dừng hay chạy tiếp; bài kiểm không dựng hộp này nên tự chọn tạm dừng.
campaignEdit.subscribe(() => { if (campaignEdit.getSnapshot().kind === 'save-confirm') queueMicrotask(() => campaignEdit.selectSaveStatus('tạm dừng')) })
window.addEventListener('error', event => state.errors.push(event.message))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))
useUiStore.setState({ showAlert: (message: any, type: any) => { state.alerts.push({ message, type }) }, showConfirm: (_message, confirm) => { void confirm() } })
mirrorFormIssuesAsAlerts(message => state.alerts.push({ message, type: 'error' }))
// Gán người dùng trước rồi mới gán danh sách tài khoản / loại chiến dịch: đổi người dùng làm campaignStore xoá dữ liệu cũ.
useAuthStore.setState({ user: { staffId: 7, organizationId: 9, campaignEngineV2: true,
  entitlements: normalizeEntitlements({ zalo: true }), zaloAccountCapabilities: { qr: true, web: true, server: true } } as any })
useCampaignStore.setState({ accounts: accounts as any, campaignActions: actions as any,
  campaigns: [], loadCampaigns: async () => {}, loadAccountGroups: async () => {}, loadAccounts: async () => {}, loadCampaignActions: async () => {},
  createCampaign: async (data: any) => { state.created.push(data); return { ...data, id: 900 + state.created.length, log: '', isDelete: false } },
  updateCampaign: async (id: number, data: any) => { state.updated.push({ id, data }); return { id, ...data } } } as any)

interface Selection { key: number; mode: 'new' | 'edit'; continueNextDay: boolean; extraSettings: Record<string, unknown>; dailyStopTime: string | null; schedule: string; originalSchedule: string }
function App() {
  const [selection, setSelection] = useState<Selection>({ key: 0, mode: 'new', continueNextDay: true, extraSettings: {}, dailyStopTime: null, schedule: '2035-01-01T02:00:00.000Z', originalSchedule: '2035-01-01T02:00:00.000Z' })
  ;(window as any).nextDayStartSmoke = { state, open: (mode: Selection['mode'], continueNextDay = true, extraSettings: Record<string, unknown> = {},
    dailyStopTime: string | null = null, schedule = '2035-01-01T02:00:00.000Z', originalSchedule = schedule) =>
    setSelection(old => ({ key: old.key + 1, mode, continueNextDay, extraSettings, dailyStopTime, schedule, originalSchedule })) }
  const { schedule, originalSchedule } = selection
  const base: any = { id: 7, name: 'Giờ chạy tiếp fixture', actionId: 'zalo_cancel_sent_friend_request', accountId: 11, accountName: 'Zalo 11',
    schedule, originalSchedule, content: '', status: 'tạm dừng', images: [],
    scheduleType: 'daily', scheduleWeekDays: '', scheduleDays: '', scheduleEndDate: null, dailyStopTime: selection.dailyStopTime,
    continueNextDay: selection.continueNextDay, refreshData: true, dataTargetSourceMode: 'direct', extraSettings: selection.extraSettings,
    isDelete: false, editVersion: 'v', editReady: true }
  ;(window as any).nextDayStartSmoke.current = selection.mode === 'edit' ? base : null
  return <CampaignFormModal key={selection.key} onClose={() => {}} campaign={selection.mode === 'edit' ? base : null}
    lockedActionId="zalo_cancel_sent_friend_request" initialAccountIds={[11]} />
}
createRoot(document.getElementById('root')!).render(<App />)
