// Form "TikTok - Tìm kiếm & tương tác": component thật của Desktop với IPC giả lập, không kết nối production. Chạy bằng
// scripts/tiktok-search/run-form-ui-smoke.cjs.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { mirrorFormIssuesAsAlerts } from '../fixtures/form-issues-as-alerts'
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
// V800 p3: "TikTok - Nhắn tin" nhận Nhóm data tài khoản (101) và link video (102); `setMapped(false)` là DB chưa khai báo.
const MESSAGE_DATA_TYPES = [
  { dataTypeCategoryItemId: 101, dataTypeCode: 'tiktok_person', dataTypeName: 'TikTok · Tài khoản', automationDataType: 'facebook_uid', targetContactType: 'person', canSource: false, canTarget: true },
  { dataTypeCategoryItemId: 102, dataTypeCode: 'tiktok_video_url', dataTypeName: 'TikTok · Link video', automationDataType: 'facebook_uid', targetContactType: 'campaign_input', canSource: false, canTarget: true }
]
const SEEDING_ACTION = { id: 'tiktok_comment_seeding', name: 'TikTok - Comment seeding', flatformType: 'tiktok', isActive: false, isDelete: false,
  limitCheckActionCodes: ['tiktok_comment'], allowMultipleAccounts: true, dataTypes: [] }
const MESSAGE_ACTION = { id: 'tiktok_message', name: 'TikTok - Gửi tin nhắn đến tài khoản', flatformType: 'tiktok', isActive: false, isDelete: false,
  limitCheckActionCodes: ['tiktok_message'], allowMultipleAccounts: true, dataTypes: MESSAGE_DATA_TYPES }
// V805 p2: "TikTok - Tìm kiếm & tương tác" nhận Nhóm data tài khoản / link video (nguồn link) và từ khoá (nguồn từ khoá).
const SEARCH_DATA_TYPES = [...MESSAGE_DATA_TYPES,
  { dataTypeCategoryItemId: 103, dataTypeCode: 'tiktok_search_keyword', dataTypeName: 'TikTok · Từ khoá', automationDataType: 'facebook_uid', targetContactType: 'campaign_input', canSource: false, canTarget: true }]
const tiktokAction = (mapped: boolean) => ({ id: 'tiktok_search', name: 'TikTok - Tìm kiếm & tương tác', flatformType: 'tiktok', isActive: false, isDelete: false,
  limitCheckActionCodes: ['tiktok_comment', 'tiktok_like', 'tiktok_message'], allowMultipleAccounts: true, dataTypes: mapped ? SEARCH_DATA_TYPES : [] })
const FACEBOOK_ACTION = { id: 'facebook_comment_seeding', name: 'Comment seeding', flatformType: 'facebook', isActive: true, isDelete: false }
const dataGroup = (id: number, name: string, typeId: number | null, code: string | null, typeName: string | null) => ({ id, name, color: '#6366f1', sortOrder: id, revision: 1,
  dataTypeCategoryItemId: typeId, dataTypeCode: code, dataTypeName: typeName, activeMembershipCount: 3, isDelete: false, staffId: 7, organizationId: 1,
  accessRole: 'owner', createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z' })
const dataGroups = [
  dataGroup(201, 'Khách TikTok', 101, 'tiktok_person', 'TikTok · Tài khoản'),
  dataGroup(202, 'Từ khoá quán ăn', 103, 'tiktok_search_keyword', 'TikTok · Từ khoá'),
  dataGroup(203, 'Gom chung', null, null, null),
  dataGroup(204, 'SĐT khách', 34, 'phone', 'Số điện thoại'),
  dataGroup(205, 'Video hay', 102, 'tiktok_video_url', 'TikTok · Link video')
]
/** Lọc như aka_agent_list_data_groups: nhóm "mọi loại" luôn hiện; loại khác phải khớp loại data và bảng khai báo của loại chiến dịch. */
const listGroups = (query: any = {}) => {
  const action: any = useCampaignStore.getState().campaignActions.find(item => item.id === query.compatibleActionId)
  const groups = dataGroups.filter(group => group.dataTypeCategoryItemId === null || (
    (query.compatibleDataTypeCategoryItemId == null || group.dataTypeCategoryItemId === query.compatibleDataTypeCategoryItemId)
    && (!query.compatibleActionId || (action?.dataTypes || []).some((item: any) => item.dataTypeCategoryItemId === group.dataTypeCategoryItemId))))
  return { groups, total: groups.length }
}
const template = (id: number, name: string, channels: any) => ({ id, name, groupId: null, groupName: null, staffId: 7, organizationId: 1,
  isDelete: false, createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z', channels })
const channel = (texts: string[]) => ({ enabled: true, variants: texts.map(text => ({ text })), imageUrls: [] })
const templates = [
  template(1, 'Mẫu tin nhắn TikTok', { tiktok_message: channel(['Chào bạn, shop gửi ưu đãi', 'Chào bạn, mời ghé shop']) }),
  template(2, 'Mẫu comment TikTok', { tiktok_comment: channel(['Nhìn ngon quá']) })
]
const DEFAULT_AI = () => ({ ok: true, patch: { kind: 'groups', groups: { close: ['quán cà phê đà lạt', 'cafe đà lạt'], broad: ['cafe view đẹp'], unaccented: ['quan ca phe da lat'] } } })
const state: any = { calls: [], errors: [], alerts: [], confirms: [], details: [], nextId: 700, aiRequests: [],
  aiReply: () => ({ ok: true, patch: { kind: 'groups', groups: { close: ['quán cà phê đà lạt', 'cafe đà lạt'], broad: ['cafe view đẹp'], unaccented: ['quan ca phe da lat'] } } }) }
const handlers: Record<string, any> = {
  platform: 'darwin', fileExists: () => true,
  getCampaignInputDataLimit: () => 10000,
  getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  getEmailNotificationSettings: () => ({ recipientEmails: [], dailyReportTime: '18:00' }),
  getSystemSetting: () => null, getSystemSettingValue: () => null,
  listDataGroups: (query: any) => listGroups(query),
  previewDataGroupCampaignTargets: ({ accountIds }: any) => accountIds.map((accountId: number) => ({ accountId, validTargetCount: 3, totalMembershipCount: 3 })),
  snapshotDataGroupToCampaign: (request: any) => ({ batchId: 1, campaignId: request.campaignId, groupId: request.groupId, insertedCount: 3, alreadySeenCount: 0, incompatibleCount: 0, invalidCount: 0 }),
  addCampaignInputDataRows: ({ rows }: any) => ({ insertedCount: rows.length, skippedCount: 0, rows: [] }),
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
    { id: 12, name: 'tiktok_comment', label: 'TikTok Comment', order: 7, isActive: true },
    { id: 13, name: 'tiktok_message', label: 'Tin nhắn TikTok', order: 8, isActive: true }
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
    { id: 102, code: 'tiktok_video_url', name: 'TikTok · Link video', sortOrder: 120, isActive: true },
    { id: 103, code: 'tiktok_search_keyword', name: 'TikTok · Từ khoá', sortOrder: 115, isActive: true }
  ],
  createDataGroup: (input: any) => ({ id: 88, name: input.name, dataTypeCategoryItemId: input.dataTypeCategoryItemId, color: input.color,
    memberCount: 0, isDelete: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }),
  listCampaignFormAi: () => state.aiOff ? [] : [{ sectionId: 'campaign.tiktok.search_keywords', campaignScope: 'selected', campaignActionIds: ['tiktok_search'] }],
  generateTiktokSearchKeywordsAi: (request: any) => { state.aiRequests.push(request); return state.aiReply(request) },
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
  tiktokLimits: { maxComments: 20, commentMaxChars: 150, messageMaxChars: 100 } } as any })
useCampaignStore.setState({ accounts: accounts as any,
  campaignActions: [SEEDING_ACTION, MESSAGE_ACTION, tiktokAction(true), FACEBOOK_ACTION] as any,
  campaigns: [], campaignCatalog: [] as any, loadCampaigns: async () => {}, loadAccountGroups: async () => {}, loadAccounts: async () => {}, loadCampaignActions: async () => {} })
useContentTemplateStore.setState({ templates: templates as any, groups: [], contentTypes: [], templatesLoaded: true, groupsLoaded: true, loading: false } as any)
useUiStore.setState({ showAlert: (message, type) => { state.alerts.push({ message, type }) }, showConfirm: (message, confirm) => { state.confirms.push(message); void confirm() } })
// Form báo lỗi lưu bằng thanh "Còn N chỗ cần sửa" (đợt 4, docs/UI_UX_SPEED_PLAN.md): chép các câu đó vào danh sách báo.
mirrorFormIssuesAsAlerts(message => state.alerts.push({ message, type: 'error' }))
useDesktopPollingStore.setState({ settings: { campaigns: 30, accounts: 30 } } as any)

function App() {
  const [selection, setSelection] = useState({ actionId: null as string | null, mode: 'new', key: 0, extra: {} as Record<string, unknown>, accountIds: [31], groupId: 0 })
  const [closed, setClosed] = useState(false)
  ;(window as any).tiktokSmoke = { state, setAiReply: (fn: string) => { state.aiReply = new Function('request', fn) }, selectSaveStatus: (status: any) => campaignEdit.selectSaveStatus(status),
    setMapped: (mapped: boolean) => useCampaignStore.setState({ campaignActions: [SEEDING_ACTION, MESSAGE_ACTION, tiktokAction(mapped), FACEBOOK_ACTION] as any }),
    open: (actionId: string | null, mode = 'new', extra: Record<string, unknown> = {}, details: any[] = [], accountIds: number[] = [31], groupId = 0) => {
      Object.assign(state, { calls: [], alerts: [], confirms: [], details, aiRequests: [], aiReply: DEFAULT_AI })
      setClosed(false); setSelection(old => ({ actionId, mode, key: old.key + 1, extra, accountIds, groupId }))
    } }
  const base: any = { id: 9, name: 'Tìm quán cà phê', actionId: selection.actionId, accountId: 31, accountName: 'TikTok 1',
    schedule: '2035-01-01T02:00:00.000Z', originalSchedule: '2035-01-01T02:00:00.000Z', content: '', status: 'tạm dừng', images: [],
    scheduleType: 'daily', continueNextDay: true, dataTargetSourceMode: selection.mode === 'edit' && selection.groupId ? 'data_group' : 'direct',
    dataGroupId: selection.mode === 'edit' && selection.groupId ? selection.groupId : null, extraSettings: { ...selection.extra, __campaign: undefined },
    ...((selection.extra as any).__campaign || {}) }
  const config: any = { ...base, updatedAt: '2026-12-11T00:00:00.000Z', editVersion: 1 }
  ;(window as any).tiktokSmoke.current = selection.mode === 'edit' ? config : null
  return closed ? <p>Đã đóng</p>
    : <CampaignFormModal key={selection.key} onClose={() => setClosed(true)} campaign={selection.mode === 'edit' ? base : null}
      {...(selection.actionId ? { lockedActionId: selection.actionId } : {})} initialAccountIds={selection.accountIds}
      {...(selection.mode === 'new' && selection.groupId ? { initialDataGroup: dataGroups.find(group => group.id === selection.groupId) as any } : {})} />
}
createRoot(document.getElementById('root')!).render(<App />)
