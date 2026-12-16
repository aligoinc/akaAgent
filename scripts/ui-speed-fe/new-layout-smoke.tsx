// Giao diện mới (đợt 3 của docs/UI_UX_SPEED_PLAN.md): menu trái, thẻ Hôm nay, hàng tài khoản, bảng 4 cột, khung chi tiết / tiến trình.
// Component thật + IPC giả, không kết nối production. Chạy bằng scripts/ui-speed-fe/run-new-layout-smoke.cjs.
import React, { Profiler, useCallback, useState } from 'react'
import { createRoot } from 'react-dom/client'
import TopBar, { type AppPage } from '../../src/renderer/src/components/TopBar/TopBar'
import CampaignPage from '../../src/renderer/src/pages/CampaignPage'
import AlertModal from '../../src/renderer/src/components/CampaignPanels/AlertModal'
import ConfirmModal from '../../src/renderer/src/components/CampaignPanels/ConfirmModal'
import ToastHost from '../../src/renderer/src/components/Toast/ToastHost'
import CommandPalette from '../../src/renderer/src/components/CommandPalette/CommandPalette'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiLayoutStore } from '../../src/renderer/src/stores/uiLayoutStore'
import { aiChatAttention } from '../../src/renderer/src/components/AiChat/aiChatStore'
import { useThemeStore } from '../../src/renderer/src/stores/themeStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'
import '../../src/renderer/src/styles/global.css'

const state: any = { creates: [], accountsOpened: [], errors: [], updates: [], deleted: [], opened: [], pages: [], browser: [], pageCalls: [], dataCalls: [], detailCalls: [], reportCalls: 0, commits: 0, clipboard: [], batchListeners: [], aiCalls: [], aiMessages: [], aiUnread: false }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason?.message || event.reason)))
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { state.clipboard.push(text) } } })

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
const base = { actionId: 'zalo_message_phone', staffId: 41, organizationId: 1, isDelete: false, relationSettings: {}, scheduleType: 'daily',
  extraSettings: { actionLimits: { dailyLimit: 60, rateLimitCount: 30, rateLimitWindowMinutes: 65, sleepBetweenActions: 30 } }, content: 'Chào #{FULL_NAME}', images: [],
  schedule: at(-120), dailyStopTime: '20:30', updatedAt: at(-5), createdAt: at(-2400), lastRunAt: at(-1), note: null as string | null, dataTargetSourceMode: 'direct' }
const campaigns: any[] = [
  { ...base, id: 1, name: 'Nhắn khách cũ, nhánh Long Biên', accountId: 101, status: 'đang chạy', inputDataCompletedCount: 41, inputDataTotalCount: 100 },
  { ...base, id: 2, name: 'Đăng nhóm bất động sản, chiều', actionId: 'facebook_group_post', accountId: 102, status: 'chờ xử lý', schedule: at(240), inputDataCompletedCount: 5, inputDataTotalCount: 30 },
  { ...base, id: 3, name: 'Nhắn thành viên nhóm Lan', actionId: 'zalo_message_group_member', accountId: 103, status: 'chờ xử lý', inputDataCompletedCount: 8, inputDataTotalCount: 60 },
  { ...base, id: 4, name: 'Kết bạn khách mới', accountId: 101, status: 'tạm dừng', note: 'Dừng sau 4 data lỗi liên tiếp: Tài khoản Zalo đang bị giới hạn kết bạn. Đổi tài khoản khác hoặc chờ tới ngày mai rồi bấm Tiếp tục.', inputDataCompletedCount: 12, inputDataTotalCount: 80 },
  { ...base, id: 5, name: 'SMS tháng 12', actionId: 'sms_send', accountId: 104, status: 'tạm dừng', inputDataCompletedCount: 0, inputDataTotalCount: 500 },
  { ...base, id: 6, name: 'Email giới thiệu quý 4', actionId: 'email_send', accountId: 105, status: 'hoàn thành', inputDataCompletedCount: 120, inputDataTotalCount: 120 },
  { ...base, id: 7, name: 'Nhận data từ nhóm, tự chạy', accountId: 101, status: 'chờ xử lý', dataTargetSourceMode: 'data_group', dataGroupId: 77, dataGroupName: 'Khách quan tâm', dataGroupSourceStatus: 'active', inputDataCompletedCount: 20, inputDataTotalCount: 25 }
].map(row => ({ ...row, accountName: ({ 101: 'Zalo Hoa', 102: 'fb An', 103: 'Zalo Lan', 104: 'Máy SMS 1', 105: 'Hộp thư cửa hàng' } as any)[row.accountId] }))

const limit = (code: string, name: string, dayUsed: number, dayLimit: number) => ({ code, name, limited: true, dayUsed, dayLimit, windowLimit: 30, windowMinutes: 65, windowUsed: 4, windowTimes: [], windowAtLeast: false, locked: false, lockedUntil: null, lockReason: null, sharedCampaigns: 0 })
const limits: any[] = [
  { campaignId: 1, accountId: 101, resumeKnown: true, skippableCodes: [], actions: [limit('zalo_message_stranger', 'Nhắn tin người lạ', 18, 60)] },
  { campaignId: 2, accountId: 102, resumeKnown: false, skippableCodes: [], actions: [limit('fb_post_group', 'Đăng bài vào nhóm', 5, 30)] },
  { campaignId: 3, accountId: 103, resumeKnown: true, skippableCodes: [], actions: [limit('zalo_message_stranger', 'Nhắn tin người lạ', 8, 60)] },
  { campaignId: 7, accountId: 101, resumeKnown: true, skippableCodes: [], actions: [limit('zalo_message_stranger', 'Nhắn tin người lạ', 18, 60)] }
]
const runReport = { usesInputData: true, inputs: { completedOutcomes: [{ outcome: 'success', count: 36 }, { outcome: 'failure', count: 5 }] }, results: { groups: { success: 36, failure: 5 } } }

// Hỏi đáp chiến dịch: một agent, một hội thoại của chiến dịch 1 (bài kiểm khung bên phải).
const aiThread = () => {
  const last = state.aiMessages.at(-1)
  return { id: 7, projectId: 2, projectCode: 'hoi-dap-chien-dich-desktop', projectName: 'Hỏi đáp chiến dịch', name: last?.question ?? '', firstQuestion: state.aiMessages[0]?.question ?? '', campaignId: 1, campaignName: 'Nhắn khách cũ, nhánh Long Biên',
    accountId: 101, accountName: 'Zalo Hoa', status: 'đang mở', source: 'desktop', revision: state.aiMessages.length + (state.aiUnread ? 10 : 0), messageCount: state.aiMessages.length, lastMessageSeq: state.aiMessages.length, lastMessageStatus: last?.status ?? null,
    lastMessageAt: new Date().toISOString(), lastReadSeq: state.aiUnread ? 0 : state.aiMessages.length, unread: state.aiUnread, createdAt: new Date().toISOString() }
}
const aiChat = (action: string, payload: any): any => {
  state.aiCalls.push(action)
  const serverTime = new Date().toISOString()
  if (action === 'agents') return { enabled: true, serverTime, limits: { maxQuestionLength: 4000, maxPendingPerStaff: 3, maxQuestionsPerDay: 50 }, groups: [{ id: 2, code: 'akaagent-desktop', name: 'akaAgent Desktop', description: '', projects: [{
    id: 2, code: 'hoi-dap-chien-dich-desktop', name: 'Hỏi đáp chiến dịch', description: 'Trả lời câu hỏi về một chiến dịch.', defaultQuestion: '', suggestedQuestions: ['Vì sao chiến dịch chưa chạy?'], intakeSchema: [],
    appliesTo: { platforms: [], actionIds: [] }, requiresCampaign: true, timeoutSeconds: 1200, version: 2 }] }] }
  if (action === 'open' || action === 'ask') {
    state.aiMessages.push({ id: 70 + state.aiMessages.length, threadId: 7, seq: state.aiMessages.length + 1, requestId: payload.requestId, question: payload.question, images: [], status: 'chờ câu trả lời', threadRev: state.aiMessages.length + 1,
      progressNote: null, answer: null, answerJson: null, askedAt: serverTime, queuedAt: serverTime, startedAt: null, answeredAt: null, completedAt: null, deadlineAt: at(20), errorCode: null, errorMessage: null, rating: null })
    return { changed: true, full: true, revision: state.aiMessages.length, thread: aiThread(), messages: state.aiMessages, hasMore: false, serverTime }
  }
  // Hội thoại đổi (có câu trả lời, đánh dấu đã đọc) thì trả cả hội thoại, như máy chủ thật.
  if (action === 'sync') return payload.afterRevision === aiThread().revision ? { changed: false, revision: aiThread().revision, lastReadSeq: aiThread().lastReadSeq, serverTime }
    : { changed: true, full: true, revision: aiThread().revision, thread: aiThread(), messages: state.aiMessages, hasMore: false, serverTime }
  if (action === 'sync_pending') return { items: state.aiMessages.length ? [aiThread()] : [], serverTime }
  if (action === 'threads') return { items: state.aiMessages.length ? [aiThread()] : [], nextCursor: null, serverTime }
  if (action === 'mark_read') { state.aiUnread = false; return { ok: true, lastReadSeq: state.aiMessages.length } }
  throw new Error(`action chưa giả lập: ${action}`)
}

const handlers: Record<string, any> = {
  // state.aiPendingDelay: lượt đọc chấm báo (sync_pending) trả lời chậm, để dựng lại lúc khách đánh dấu đã đọc trong khi lượt đọc trước còn dở.
  aiChatCall: (action: string, payload: any) => action === 'sync_pending' && state.aiPendingDelay
    ? new Promise(resolve => { const data = aiChat(action, payload); setTimeout(() => resolve({ ok: true, data }), state.aiPendingDelay) })
    : ({ ok: true, data: aiChat(action, payload) }),
  platform: 'darwin',
  listCampaignDrafts: () => ({ items: [], total: 0 }), listAutomations: () => ({ items: [], total: 0, pageSize: 100 }), listAutomationExecutions: () => ({ items: [], total: 0, overallTotal: 0, pageSize: 100 }),
  listCampaignAutomationDetails: () => ({ items: [], total: 0, overallTotal: 0, pageSize: 100 }),
  getCampaignConfig: (id: number) => campaigns.find(row => row.id === id), getDesktopCampaignConfig: (id: number) => campaigns.find(row => row.id === id),
  getCampaignRelationSummaries: () => [],
  getDesktopCampaignSources: () => [],
  getDesktopCampaignPage: (query: any) => {
    const filters = query.filters || {}
    state.pageCalls.push(structuredClone(query))
    const rows = campaigns.filter(row => !row.isDelete && (!filters.statuses?.length || filters.statuses.includes(row.status)) && (!filters.filterAccountId || row.accountId === filters.filterAccountId)
      && (!filters.search || row.name.toLowerCase().includes(String(filters.search).toLowerCase())))
    return { items: rows.map(row => ({ ...row })), selected: campaigns.find(row => row.id === query.selectedId) || null, order: rows.map(row => ({ kind: 'campaign', id: String(row.id) })),
      total: rows.length, campaignTotal: rows.length, page: query.page || 1, pageSize: 100, actionOptions: [], sort: filters.sort || { by: 'default', direction: 'desc' },
      runningCampaigns: campaigns.filter(row => row.status === 'đang chạy').map(row => ({ id: row.id, accountId: row.accountId, name: row.name })), extraAccounts: [] }
  },
  getCampaignLimitProgress: () => ({ ready: true, checkedAt: new Date().toISOString(), nextDayStartsAt: at(600), items: limits }),
  campaignRunReport: () => { state.reportCalls++; return { ok: true, data: runReport } },
  updateCampaign: async (id: number, updates: any) => { state.updates.push({ id, ...updates }); await new Promise(resolve => setTimeout(resolve, 150)); const row = campaigns.find(item => item.id === id); if (row && updates.status) { row.status = updates.status; row.note = null } return { ok: true } },
  deleteCampaign: async (id: number) => { state.deleted.push(id); const row = campaigns.find(item => item.id === id); if (row) row.isDelete = true; return true },
  effectivenessReport: (request: any) => request.kind === 'overview' ? { ok: true, data: { totals: { success: 64, failure: 5 }, message: { responded: 14 } } } : { ok: false, code: 'x', message: 'x' },
  aiAssistantCall: () => ({ ok: false, status: 404, code: 'not_found', message: '' }),
  getCampaignLog: () => '',
  getAccountActionOverview: () => [],
  listCampaignInputDataPage: (query: any) => {
    state.dataCalls.push(structuredClone(query))
    const rows = Array.from({ length: 12 }, (_item, index) => ({ id: index + 1, campaignId: query.campaignId, name: `Khách ${index + 1}`, phone: `09000000${String(index).padStart(2, '0')}`, uid: '', email: '', note: index === 3 ? 'Số không có Zalo' : null,
      status: index < 5 ? 'hoàn thành' : 'chờ xử lý', createdAt: at(-600), dateAction: index < 5 ? at(-10 - index) : null, extraData: {}, isDelete: false }))
    return { items: rows, total: rows.length }
  },
  listCampaignDetailsPage: (query: any) => {
    state.detailCalls.push(structuredClone(query))
    const rows = Array.from({ length: 5 }, (_item, index) => ({ id: index + 1, campaignId: query.campaignId, accountId: 101, inputDataId: index + 1, actionName: 'Nhắn tin', actionCode: 'zalo_message_stranger', status: index === 3 ? 'thất bại' : 'thành công',
      log: index === 3 ? 'Người nhận chặn tin nhắn từ người lạ (Z122)' : `Đã gửi tin cho Khách ${index + 1}`, data: {}, createdAt: at(-10 - index) }))
    return { items: rows, total: rows.length }
  },
  listCampaignDetailsByCampaign: () => [], listCampaignInputs: () => [],
  webEnrichment: new Proxy({}, { get: (_target, key: string) => key.startsWith('on') ? () => () => {} : async () => key === 'state' ? [] : null }),
  onCampaignEventsBatch: (callback: any) => { state.batchListeners.push(callback); return () => { state.batchListeners = state.batchListeners.filter((item: any) => item !== callback) } }
}
window.electronAPI = new Proxy(handlers, { get(target, key: string) {
  // Như IPC thật: mọi lời gọi (trừ phần nghe sự kiện) đều trả Promise.
  if (key in target) return typeof target[key] === 'function' && !key.startsWith('on') ? async (...args: any[]) => target[key](...args) : target[key]
  if (key.startsWith('on')) return () => () => {}
  return async () => key.startsWith('get') ? null : []
} }) as any

useThemeStore.setState({ theme: 'light' } as any)
document.body.classList.add('theme-light')
useAuthStore.setState({ user: { staffId: 41, organizationId: 1, name: 'Dung Đỗ', organizationName: 'akaBiz', chatWebEnabledAtLogin: true, entitlements: normalizeEntitlements({ facebookCore: true, zalo: true } as any),
  zaloAccountCapabilities: { qr: true, web: true, server: true } } as any })
const account = (id: number, name: string, flatformType: string, loginStatus: string, extra = {}) => ({ id, name, flatformType, loginStatus, status: 'chờ xử lý', isActive: true, isDelete: false, staffId: 41, organizationId: 1, ...extra })
useCampaignStore.setState({
  accounts: [account(101, 'Zalo Hoa', 'zalo', 'đã đăng nhập'), account(102, 'fb An', 'facebook', 'đã đăng nhập'), account(103, 'Zalo Lan', 'zalo', 'chưa đăng nhập'), account(104, 'Máy SMS 1', 'sms', 'chưa đăng nhập'),
    account(105, 'Hộp thư cửa hàng', 'email', 'đã đăng nhập'), account(106, 'fb Bình', 'facebook', 'checkpoint'), account(107, 'Zalo Minh', 'zalo', 'đã đăng nhập')] as any,
  campaignActions: [['zalo_message_phone', 'Nhắn tin theo SĐT', 'zalo'], ['facebook_group_post', 'Đăng bài vào nhóm', 'facebook'], ['zalo_message_group_member', 'Nhắn tin thành viên nhóm', 'zalo'], ['sms_send', 'Gửi SMS', 'sms'], ['email_send', 'Gửi Email', 'email']]
    .map(([id, name, flatformType]) => ({ id, name, flatformType, isActive: true, isDelete: false })) as any,
  loadAccounts: async () => {}, loadAccountGroups: async () => {}, loadCampaignActions: async () => {}
})

function App() {
  const [page, setPage] = useState<AppPage>('campaigns')
  const [request, setRequest] = useState<any>(null)
  const noop = () => {}
  const openCampaign = useCallback((campaignId: number) => { state.opened.push(campaignId); setRequest({ requestId: Date.now(), mode: 'open', campaignId }) }, [])
  return (
    <div style={{ height: '100vh', display: 'flex' }}>
      <TopBar activePage={page} onPageChange={next => { state.pages.push(next); setPage(next) }} onOpenDataScan={noop} onOpenMediaLibrary={noop} onOpenProxyManager={noop} onOpenDataGroups={noop}
        onOpenAccounts={() => { setPage('campaigns'); useUiLayoutStore.getState().showAccounts() }} onOpenAccountInfo={noop} onOpenGeneralSettings={noop} onOpenChangePassword={noop} onOpenAffPartner={noop}
        onOpenEngineErrorReview={noop} onOpenNotifications={noop} currentVersion="12.2.0" checkingUpdate={false} onCheckUpdate={noop} />
      <div className="app-main">
        <div style={{ display: page === 'campaigns' ? 'flex' : 'none', flex: 1, minWidth: 0 }}>
          <Profiler id="page" onRender={() => { state.commits++ }}>
            <CampaignPage isActive={page === 'campaigns'} onNavigateToBrowser={item => state.browser.push(item)} onOpenCampaign={openCampaign} onOpenAssistantPath={noop}
              dataGroupCampaignRequest={request} onDataGroupCampaignRequestHandled={() => setRequest(null)} />
          </Profiler>
        </div>
      </div>
      <AlertModal /><ConfirmModal /><ToastHost />
      <CommandPalette screens={[{ key: 'reports', label: 'Báo cáo', keywords: 'bao cao hieu qua', run: () => { state.pages.push('reports') } }]}
        onCreate={view => { state.creates.push(view) }} onOpenAccount={id => { state.accountsOpened.push(id) }} onShowCampaigns={() => setPage('campaigns')} />
    </div>
  )
}
let seq = 0
;(window as any).smoke = { state, campaigns, ui: useUiStore,
  // Trợ lý đã trả lời câu cuối, khách chưa xem (như lượt đọc định kỳ 15 giây thấy câu trả lời).
  aiAnswered: () => { const last = state.aiMessages.at(-1); Object.assign(last, { status: 'hoàn thành', answer: 'Chiến dịch đang chạy bình thường.', answeredAt: at(0), completedAt: at(0) }); state.aiUnread = true; return aiChatAttention.refresh() },
  pushLogs: (rows: Array<[string, number]>) => { for (const listener of state.batchListeners) listener({ logs: rows.map(([message, campaignId]) => ({ timestamp: new Date().toISOString(), message: `${message}${message.endsWith('#') ? ++seq : ''}`,
    accountId: campaigns.find(row => row.id === campaignId)?.accountId, campaignId, campaignName: campaigns.find(row => row.id === campaignId)?.name })), droppedLogs: 0, logUpdatedIds: [], statusSignals: [] }) } }
createRoot(document.getElementById('root')!).render(<App />)
