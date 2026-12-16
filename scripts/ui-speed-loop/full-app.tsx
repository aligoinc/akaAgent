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
  aiChatCall: () => ({ ok: false, code: 'ai_chat_not_ready', message: '' }),
  emailPromptCall: () => ({ ok: false, code: 'not_installed', message: '' }),
  keywordBotCall: () => ({ ok: false, code: 'not_installed', message: '' }),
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
;(window as any).smoke = { state, campaigns: POOL.campaigns }
createRoot(document.getElementById('root')!).render(<App />)
