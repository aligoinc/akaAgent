// Cả app (App.tsx thật: màn đăng nhập, thanh bên, trang Chiến dịch, Tạo nhanh, bảng lệnh) với máy chủ giả trong trang: không mạng,
// không production. Tài khoản thử chỉ có ở đây: tên `test`, mật khẩu `123`. Data trang Chiến dịch lấy từ window.__POOL__ (đã che).
// Dựng bằng: node scripts/ui-speed-loop/run-pool-ui.cjs --seed N --pool <thư mục> --build-only <thư mục ra> --app full
import React from 'react'
import { createRoot } from 'react-dom/client'
import App from '../../src/renderer/src/App'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'
import '../../src/renderer/src/styles/global.css'
import { makePoolHandlers } from './pool-handlers'

const TEST_USERNAME = 'test'
const TEST_PASSWORD = '123'

const state: any = { creates: [], accountsOpened: [], errors: [], updates: [], deleted: [], opened: [], pages: [], browser: [], pageCalls: [], dataCalls: [], detailCalls: [],
  reportCalls: 0, commits: 0, clipboard: [], batchListeners: [], logins: [], logouts: 0, ipc: {}, created: [] }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason?.message || event.reason)))
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { state.clipboard.push(text) } } })
window.open = ((url?: string | URL) => { state.browser.push(String(url)); return null }) as typeof window.open

const { POOL, handlers } = makePoolHandlers(state)
const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()

// Hỏi đáp chiến dịch giả: một agent của nhóm Desktop, mỗi chiến dịch một hội thoại; câu hỏi được trả lời sau 8 giây như bộ trả lời thật.
state.aiCalls = []
const threads = new Map<number, { id: number; campaignId: number | null; messages: any[]; unread: boolean }>()
const campaignOf = (id: number | null) => POOL.campaigns.find((row: any) => row.id === id)
const threadView = (thread: { id: number; campaignId: number | null; messages: any[]; unread: boolean }) => {
  const last = thread.messages.at(-1)
  const campaign = campaignOf(thread.campaignId)
  return { id: thread.id, projectId: 2, projectCode: 'hoi-dap-chien-dich-desktop', projectName: 'Hỏi đáp chiến dịch', name: last?.question ?? '', firstQuestion: thread.messages[0]?.question ?? '',
    campaignId: thread.campaignId, campaignName: campaign?.name ?? null, accountId: campaign?.accountId ?? null, accountName: null, status: 'đang mở', source: 'desktop',
    revision: thread.messages.length * 2 + thread.messages.filter(item => item.status === 'hoàn thành').length, messageCount: thread.messages.length, lastMessageSeq: thread.messages.length,
    lastMessageStatus: last?.status ?? null, lastMessageAt: last?.askedAt ?? at(0), lastReadSeq: thread.unread ? thread.messages.length - 1 : thread.messages.length, unread: thread.unread, createdAt: thread.messages[0]?.askedAt ?? at(0) }
}
const ask = (thread: { id: number; campaignId: number | null; messages: any[]; unread: boolean }, payload: any) => {
  const askedAt = at(0)
  const message = { id: 700 + thread.id * 50 + thread.messages.length, threadId: thread.id, seq: thread.messages.length + 1, requestId: payload.requestId, question: payload.question, images: [], status: 'chờ câu trả lời',
    threadRev: thread.messages.length + 1, progressNote: null, answer: null, answerJson: null, askedAt, queuedAt: askedAt, startedAt: null, answeredAt: null, completedAt: null, deadlineAt: at(20),
    errorCode: null, errorMessage: null, rating: null }
  thread.messages.push(message)
  setTimeout(() => {
    const campaign = campaignOf(thread.campaignId)
    Object.assign(message, { status: 'hoàn thành', answer: `Chiến dịch "${campaign?.name ?? ''}" đang ở trạng thái ${campaign?.status ?? 'không rõ'}. Đây là câu trả lời của bản chạy thử.`, answeredAt: at(0), completedAt: at(0) })
    thread.unread = true
  }, 8000)
}
const messagesOf = (thread: any) => ({ changed: true, full: true, revision: threadView(thread).revision, thread: threadView(thread), messages: thread.messages, hasMore: false, serverTime: at(0) })
const aiChat = (action: string, payload: any): any => {
  state.aiCalls.push(action)
  const serverTime = at(0)
  if (action === 'agents') return { enabled: true, serverTime, limits: { maxQuestionLength: 4000, maxPendingPerStaff: 3, maxQuestionsPerDay: 50 }, groups: [{ id: 2, code: 'akaagent-desktop', name: 'akaAgent Desktop', description: '', projects: [{
    id: 2, code: 'hoi-dap-chien-dich-desktop', name: 'Hỏi đáp chiến dịch', description: 'Trả lời câu hỏi về một chiến dịch.', defaultQuestion: '', suggestedQuestions: ['Vì sao chiến dịch chưa chạy?', 'Khi nào gửi xong?'], intakeSchema: [],
    appliesTo: { platforms: [], actionIds: [] }, requiresCampaign: true, timeoutSeconds: 1200, version: 2 }] }] }
  if (action === 'open') {
    const thread = { id: threads.size + 1, campaignId: payload.campaignId ?? null, messages: [] as any[], unread: false }
    threads.set(thread.id, thread)
    ask(thread, payload)
    return messagesOf(thread)
  }
  const thread = threads.get(Number(payload.threadId))
  if (action === 'ask' && thread) { ask(thread, payload); return messagesOf(thread) }
  if (action === 'sync' && thread) return messagesOf(thread)
  if (action === 'messages') return { messages: [], hasMore: false, serverTime }
  if (action === 'cancel' && thread) { const item = thread.messages.find(row => row.id === payload.messageId); if (item && item.status !== 'hoàn thành') item.status = 'đã hủy'; return messagesOf(thread) }
  if ((action === 'rate' || action === 'retry') && thread) return messagesOf(thread)
  if (action === 'sync_pending' || action === 'threads') {
    const items = [...threads.values()].filter(item => !payload.campaignId || item.campaignId === payload.campaignId).map(threadView).reverse()
    return action === 'threads' ? { items, nextCursor: null, serverTime } : { items, serverTime }
  }
  if (action === 'mark_read' && thread) { thread.unread = false; return { ok: true, lastReadSeq: thread.messages.length } }
  if (action === 'mark_read') return { ok: true, lastReadSeq: 0 }
  throw new Error(`action chưa giả lập: ${action}`)
}

// Tiến trình: hai chiến dịch đang chạy có dòng mới đều đặn (như máy chạy chiến dịch gửi về), sau khi đăng nhập.
let seq = 0
const pushLogs = (rows: Array<[string, number]>) => { for (const listener of state.batchListeners) listener({ logs: rows.map(([message, campaignId]) => ({ timestamp: new Date().toISOString(),
  message: `${message}${message.endsWith('#') ? ++seq : ''}`, accountId: campaignOf(campaignId)?.accountId, campaignId, campaignName: campaignOf(campaignId)?.name })), droppedLogs: 0, logUpdatedIds: [], statusSignals: [] }) }
setInterval(() => {
  if (!signedIn) return
  const running = POOL.campaigns.filter((row: any) => row.status === 'đang chạy' && !row.isDelete)
  if (!running.length) return
  const campaign = running[seq % running.length]
  pushLogs([[seq % 5 === 4 ? '❌ Không gửi được cho khách #' : '✅ Đã gửi tin cho khách #', campaign.id]])
}, 5000)

const user = {
  staffId: 41, organizationId: 1, name: 'Người thử', username: TEST_USERNAME, organizationName: 'Tổ chức thử', isAdminAkabiz: false, isAdmin: true,
  useTestWorkflow: false, isZaloServer: false, isZaloShowWeb: false, zaloAccountCapabilities: { qr: true, web: true, server: true },
  entitlements: normalizeEntitlements({ facebookCore: true, zalo: true, sms: true, email: true } as any), accountProducts: [], isChatSync: false,
  campaignEngineV2: true, tiktokEnabled: true, webPostEnabled: true
}
const loginOptions = { rememberLogin: false, autoLogin: false, startupEnabled: false }
let signedIn = false
const local = () => ({ loginOptions, rememberedLogin: null, manualLoginRequired: false })

const auth: Record<string, (...args: any[]) => unknown> = {
  bootstrapAuth: () => ({ user: signedIn ? user : null, policyAcceptanceRequired: false, renewal: null, errorMessage: null, ...local() }),
  login: async (username: string, password: string) => {
    state.logins.push(String(username))
    await new Promise(resolve => setTimeout(resolve, 400))
    if (String(username).trim() !== TEST_USERNAME || password !== TEST_PASSWORD) throw new Error('Tên đăng nhập hoặc mật khẩu không đúng.')
    signedIn = true
    return { status: 'authenticated', user, loginState: local(), automaticLoginAllowed: false }
  },
  loginRemembered: () => { throw new Error('Chưa có mật khẩu ghi nhớ trên máy.') },
  logout: () => { signedIn = false; state.logouts++ },
  updateLoginPreferences: () => local(),
  cancelPendingLogin: () => undefined,
  startupUpdateContinue: () => undefined,
  getAppVersion: () => '12.2.0',
  checkForUpdate: () => ({ localVersion: '12.2.0', remoteVersion: '12.2.0', hasUpdate: false, promptOnStartup: false }),
  getLoginScreenContent: () => ({ notification: null, links: { website: null, userGuide: null, upgradePayment: null, contactUs: null, recoverAccount: null, trialSignup: null } }),
  getPlatform: () => 'darwin',
  getDesktopAccountSnapshot: () => ({ version: 'v1', catalog: POOL.accounts, states: POOL.accounts }),
  listAccounts: () => POOL.accounts,
  listCampaignActions: () => POOL.actions.map(([id, name, flatformType]: string[]) => ({ id, name, flatformType, isActive: true, isDelete: false })),
  aiChatCall: (action: string, payload: any) => ({ ok: true, data: aiChat(action, payload ?? {}) }),
  emailPromptCall: () => ({ ok: false, code: 'not_installed', message: '' }),
  keywordBotCall: () => ({ ok: false, code: 'not_installed', message: '' }),
  aiChatUploadImage: () => ({ ok: false, code: 'ai_chat_images_not_ready', message: '' }),
  createCampaign: (data: any) => { state.created.push(data); return { ...data, id: 990_000 + state.created.length, log: '', isDelete: false } }
}
const all: Record<string, any> = { ...handlers, ...auth }

// IPC chưa khai: trả Promise rỗng (list… trả mảng), `on…` trả hàm gỡ, nhóm lồng nhau (`webEnrichment.state`) dựng tiếp theo tên.
const stub = (path: string): any => new Proxy(function () {}, {
  get(_target, key) {
    if (typeof key !== 'string' || key === 'then' || key === 'valueOf' || key === 'toJSON') return undefined
    if (key === 'toString') return () => `[ipc ${path}]`
    if (path === '' && key === 'platform') return 'darwin'
    const next = path ? `${path}.${key}` : key
    if (path === '' && key in all) {
      const value = all[key]
      if (typeof value !== 'function') return value
      if (key.startsWith('on')) return value
      return async (...args: any[]) => { state.ipc[key] = (state.ipc[key] ?? 0) + 1; return value(...args) }
    }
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
;(window as any).smoke = { state, campaigns: POOL.campaigns, pushLogs }
createRoot(document.getElementById('root')!).render(<App />)
