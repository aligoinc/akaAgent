// Trợ lý aka trên Desktop, kiểm trên TOÀN BỘ giao diện app (App.tsx thật: thanh bên, trang Chiến dịch, chuông, thông báo nổi)
// với IPC giả lập; không kết nối production. Chạy bằng scripts/run-aka-assistant-desktop-app-ui-smoke.cjs.
import React from 'react'
import { createRoot } from 'react-dom/client'
import App from '../src/renderer/src/App'
import '../src/renderer/src/styles/global.css'

const state: any = { calls: [], ipc: {}, errors: [], opened: [], external: [], nextId: 40, campaignForms: 0,
  // Máy iPhone nhận thông báo: mặc định đã có app (thẻ "akaBiz đã có trên iPhone" không hiện); ca cuối tải lại trang với `smoke.noIphone`.
  devices: localStorage.getItem('smoke.noIphone') ? [] : [{ id: 1, enabled: true, hasToken: true }] }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String((event as PromiseRejectionEvent).reason)))
window.open = ((url?: string | URL) => { state.external.push(String(url)); return null }) as typeof window.open

const iso = (offset = 0) => new Date(Date.now() + offset).toISOString()
const limits = { turnsToday: 3, maxTurns: 300, questionsToday: 1, maxQuestions: 30, pendingWorks: 0, maxPending: 2, activeSchedules: 1, maxSchedules: 3,
  minIntervalMinutes: 60, scheduleEnabled: true, imageEnabled: true, imagesToday: 0, maxImages: 10, maxImagesPerWork: 1,
  attachmentsEnabled: true, maxAttachmentsPerMessage: 5, attachmentsToday: 0, maxAttachmentsPerDay: 100 }
const base = (id: number) => ({ id, requestId: `r-${id}`, progressNote: null, askedAt: iso(-3_600_000 + id * 1000), completedAt: iso(-3_500_000 + id * 1000),
  deadlineAt: iso(900_000), errorMessage: null, rating: null, action: null, options: [], result: null, sourceMessageId: null, scheduleId: null,
  brief: null, review: null, images: [], attachments: [], actions: [] })
const turn = (id: number, question: string, answer: string, extra: any = {}) => ({ ...base(id), kind: 'turn', question, answer, status: 'hoàn thành',
  action: 'reply', result: { workMessageId: null, schedules: [], blocked: null, effect: null }, ...extra })
const work = (id: number, question: string, answer: string, actions: any[] = []) => ({ ...base(id), kind: 'work', question, answer, status: 'hoàn thành',
  sourceMessageId: id - 1, actions,
  brief: { kind: 'question', title: question, doneWhen: [], assumptions: [], relatedMessageIds: [], runLabel: null, manual: false, image: null, attachments: [] } })
const notice = (id: number, notificationId: number) => ({ ...base(id), kind: 'notice', question: '', answer: null, status: 'hoàn thành',
  notice: { notificationId, eventType: 'campaign.status_changed', severity: 'warning', entityKey: `campaign:301`, campaignId: 301, accountId: null,
    dataGroupId: null, occurredAt: iso(-600_000), title: 'Chiến dịch "Mời khách cũ tháng 12" đã tạm dừng',
    body: 'Tài khoản Zalo "Shop Hoa 1" chưa đăng nhập nên chiến dịch tạm dừng.', content: null } })

const items = [
  notice(30, 9001),
  turn(31, 'Vì sao chiến dịch Mời khách cũ tháng 12 dừng?', 'Tài khoản Zalo "Shop Hoa 1" đã đăng xuất lúc 9:12 nên chiến dịch tạm dừng. Bạn đăng nhập lại tài khoản rồi bấm Tiếp tục là chạy lại.'),
  turn(32, 'Gợi ý giúp tôi việc bán hàng hôm nay', 'Tôi đang xem lại kết quả gửi tin của bạn, xong sẽ báo ngay.', { action: 'work' }),
  work(33, 'Việc bán hàng hôm nay', '1. 12 khách đã xem tin hôm qua nhưng chưa trả lời: nên nhắn lại.\n2. Nhóm data "Hội chợ Đà Nẵng" còn 386 số chưa gửi.\n3. Chiến dịch Zalo kết bạn đang chạy tốt, 41/50 lượt.', [
    { kind: 'open_campaign', label: 'Mở chiến dịch kết bạn', campaignId: 302 },
    { kind: 'open_data_group', label: 'Mở Hội chợ Đà Nẵng', dataGroupId: 77 },
    { kind: 'create_campaign', label: 'Tạo chiến dịch nhắn lại', campaignType: 'zalo_message_phone', prompt: 'Nhắn lại 12 khách đã xem tin hôm qua' }
  ])
]

const respond = (data: unknown) => Promise.resolve({ ok: true, data })
const fail = (code: string, status = 404) => Promise.resolve({ ok: false, code, status, message: 'Không có trong bài kiểm.' })

const aiAssistantCall = (request: { method: string; path: string; body?: any }) => {
  const path = request.path.split('?')[0]
  state.calls.push(`${request.method} ${path}`)
  if (path === '/ai-assistant/stream') return respond({ items, hasMore: false, lastReadMessageId: 29, limits, serverTime: iso() })
  if (path === '/ai-assistant/sync') return respond({ items: [], watched: [], serverTime: iso() })
  if (path === '/ai-assistant/turn') {
    const id = state.nextId++
    const next = turn(id, request.body?.text ?? '', 'Đã nhận. Chiến dịch "Mời khách cũ tháng 12" gửi được 128/300 tin, 9 khách trả lời.')
    items.push(next)
    return respond({ items: [next], schedules: [], blocked: null, limits })
  }
  if (path === '/ai-assistant/read') return respond({ lastReadMessageId: request.body?.uptoId ?? 0, notificationUnreadCount: 0 })
  if (path === '/ai-assistant/commands') return respond({ enabled: true, agents: [{ code: 'tao-chien-dich-zalo_message_phone', label: 'Tạo chiến dịch', description: '' }] })
  if (path === '/ai-schedules') return respond({ items: [{ id: 5, name: 'Báo cáo kết quả gửi tin mỗi sáng', prompt: 'Tóm tắt kết quả gửi tin hôm qua',
    kind: 'daily', time: '08:00', weekdays: [], monthDay: null, everyMinutes: null, onceAt: null, endAt: null, maxRuns: null, accountId: null,
    accountName: null, campaignId: null, campaignName: null, notify: { bell: true, push: true, email: false }, isPaused: false, pauseReason: null,
    nextRunAt: iso(3_600_000 * 14), lastRunAt: iso(-3_600_000 * 10), lastMessageId: null, lastStatus: 'hoàn thành',
    lastSummary: 'Hôm qua gửi 214 tin, 18 khách trả lời.', hasNewResult: false, runCount: 3, createdBy: 'user', revision: 1, isDeleted: false,
    createdAt: iso(-86_400_000 * 3), updatedAt: iso(-86_400_000) }],
    activeCount: 1, limits: { maxActive: 3, minIntervalMinutes: 60, maxRunsPerDay: 6 }, enabled: true, serverTime: iso() })
  if (path === '/ai-assistant/business-profile') return respond({ enabled: false })
  if (path.startsWith('/ai-assistant/proactive')) return respond({ enabled: false, prefs: [] })
  return fail('not_found')
}

const user = {
  staffId: 7, organizationId: 9, name: 'Nguyễn Tiến', username: '9.0901234567', organizationName: 'Shop Hoa Tươi', isAdminAkabiz: false, isAdmin: true,
  useTestWorkflow: false, isZaloServer: false, isZaloShowWeb: false, zaloAccountCapabilities: { qr: true, web: false, server: false },
  entitlements: { facebookCore: true, facebookFanpage: false, email: true, zalo: true, sms: false,
    dailySendLimits: {}, accountLimits: {} },
  accountProducts: [], isChatSync: false
}

const campaign = (id: number, name: string, status: string, done: number, total: number) => ({ id, name, status, actionId: 'zalo_message_phone',
  accountId: 1, isDelete: false, schedule: iso(-86_400_000), scheduleType: 'daily', createdAt: iso(-86_400_000 * 2), updatedAt: iso(-60_000),
  lastRunAt: iso(-60_000), note: status === 'tạm dừng' ? 'Tài khoản chưa đăng nhập' : null, inputDataCompletedCount: done, inputDataTotalCount: total,
  relationSettings: {}, actionName: 'Nhắn tin theo SĐT', accountName: 'Shop Hoa 1' })
const campaigns = [campaign(301, 'Mời khách cũ tháng 12', 'tạm dừng', 128, 300), campaign(302, 'Kết bạn khách hội chợ', 'đang chạy', 41, 50),
  campaign(303, 'Chúc mừng Giáng sinh', 'chờ xử lý', 0, 1240), campaign(304, 'Giới thiệu bảng giá tháng 12', 'hoàn thành', 386, 386)]
const account = { id: 1, name: 'Shop Hoa 1', flatformType: 'zalo', loginStatus: 'đã đăng nhập', status: 'chờ xử lý', staffId: 7, organizationId: 9,
  isZaloServer: false, isZaloShowWeb: false, isDelete: false, hasDisabledActions: false, updatedAt: iso(-60_000), createdAt: iso(-86_400_000 * 30) }

const overrides: Record<string, (...args: any[]) => unknown> = {
  bootstrapAuth: () => Promise.resolve({ user, policyAcceptanceRequired: false, renewal: null, errorMessage: null, rememberedLogin: null,
    loginOptions: { rememberLogin: true, autoLogin: true, startupEnabled: false }, manualLoginRequired: false }),
  aiAssistantCall,
  aiAssistantUpload: () => Promise.resolve({ ok: false, code: 'not_supported', status: 0, message: 'Không hỗ trợ trong bài kiểm' }),
  getDesktopCampaignPage: () => Promise.resolve({ items: campaigns, selected: null, order: campaigns.map(c => ({ kind: 'campaign', id: String(c.id) })),
    total: campaigns.length, runningCampaigns: [{ id: 302, accountId: 1, name: 'Kết bạn khách hội chợ' }], extraAccounts: [], actionOptions: [],
    campaignTotal: campaigns.length, page: 1, pageSize: 50 }),
  getDesktopAccountSnapshot: () => Promise.resolve({ version: 'v1', catalog: [account], states: [account] }),
  listCampaignDrafts: () => Promise.resolve([]),
  listCampaignActions: () => Promise.resolve([{ id: 'zalo_message_phone', name: 'Nhắn tin theo SĐT', flatformType: 'zalo', isActive: true }]),
  emailPromptCall: () => fail('not_installed'),
  keywordBotCall: () => fail('not_installed'),
  aiChatCall: (action: string) => action === 'agents'
    ? respond({ enabled: true, serverTime: iso(), limits: { maxQuestionLength: 2000 }, groups: [{ id: 2, code: 'akaagent-desktop', name: 'Desktop', description: '',
      projects: [{ id: 2, code: 'hoi-dap-chien-dich-desktop', name: 'Hỏi đáp chiến dịch', description: 'Hỏi về chiến dịch này', appliesTo: { platforms: [], actionIds: [] } }] }] })
    : fail('ai_chat_not_ready'),
  'notificationCenter.unreadCount': () => respond(2),
  'notificationCenter.getSettings': () => respond({ channels: { push: { devices: state.devices } } }),
  listDataGroups: () => Promise.resolve({ total: 1, groups: [{ id: 77, name: 'Hội chợ Đà Nẵng', color: '#6366f1', sortOrder: 1, revision: 1,
    dataTypeCategoryItemId: 1, dataTypeCode: 'phone', dataTypeName: 'Số điện thoại', activeMembershipCount: 386, isDelete: false, staffId: 7,
    organizationId: 9, createdAt: iso(-86_400_000 * 5), updatedAt: iso(-3_600_000), access: { canManage: true, isOwner: true } }] }),
  getDataGroupPanel: () => Promise.resolve({
    group: { id: 77, name: 'Hội chợ Đà Nẵng', color: '#6366f1', note: null, creatorName: 'Nguyễn Tiến', dataTypeCategoryItemId: 1, dataTypeCode: 'phone',
      dataTypeName: 'Số điện thoại', datasetSyncMode: 'manual', revision: 1, createdAt: iso(-86_400_000 * 5), updatedAt: iso(-3_600_000), latestDataAddedAt: iso(-3_600_000) },
    summary: { activeMembershipCount: 386, uniqueTargetCount: 386, duplicateCount: 0, campaignInputCount: 0, campaignCount: 0, activeCampaignCount: 0, runCount: 0 },
    quality: { withLinkCount: 0, withPhoneCount: 386, withUidCount: 0, duplicateCount: 0 },
    sourceBreakdown: [], dataTypeBreakdown: [], accountBreakdown: [], tags: [], history: [], campaigns: [] }),
  readDataColumnFilters: () => Promise.resolve({ available: false, contacts: [], members: [], items: [], ids: [], total: 0 }),
  listAutomations: () => Promise.resolve({ items: [], total: 0, page: 1, pageSize: 50 }),
  listCampaignInputDataPage: () => Promise.resolve({ items: [], total: 0 }),
  listDataGroupMembers: () => Promise.resolve({ members: [], total: 0 }),
  getPlatform: () => Promise.resolve('linux'),
  getAppVersion: () => Promise.resolve('11.8.0')
}

// IPC chưa khai ở trên: hàm trả Promise rỗng; `on…` trả hàm gỡ; nhóm lồng nhau (`webEnrichment.onState`) dựng tiếp theo tên.
const stub = (path: string): any => new Proxy(function () {}, {
  get(_target, key) {
    if (typeof key !== 'string' || key === 'then' || key === 'valueOf' || key === 'toJSON') return undefined
    if (key === 'toString') return () => `[ipc ${path}]`
    if (path === '' && key === 'platform') return 'linux'
    const next = path ? `${path}.${key}` : key
    if (next in overrides) return (...args: any[]) => { state.ipc[next] = (state.ipc[next] ?? 0) + 1; return overrides[next](...args) }
    return stub(next)
  },
  apply() {
    state.ipc[path] = (state.ipc[path] ?? 0) + 1
    const name = path.split('.').pop() ?? ''
    if (/^on[A-Z]/.test(name)) return () => {}
    return Promise.resolve(/^list[A-Z]/.test(name) ? [] : undefined)
  }
})
;(window as any).electronAPI = stub('')

;(window as any).akaSmoke = { state }
createRoot(document.getElementById('root')!).render(<App />)
