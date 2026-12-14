// Trang Bot từ khoá thật (menu, danh sách, tạo, quy tắc, tài khoản, nhật ký) trên Chrome; `keywordBotCall` nối thẳng RPC V692 trên PostgreSQL cục bộ.
// Chạy bằng scripts/keyword-bot/run-keyword-bot-ui-smoke.cjs.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import TopBar, { type AppPage } from '../../src/renderer/src/components/TopBar/TopBar'
import AlertModal from '../../src/renderer/src/components/CampaignPanels/AlertModal'
import ConfirmModal from '../../src/renderer/src/components/CampaignPanels/ConfirmModal'
import KeywordBotPage from '../../src/renderer/src/pages/KeywordBotPage'
import { useKeywordBotStatesSubscription } from '../../src/renderer/src/components/KeywordBot/keywordBotApi'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useKeywordBotStore } from '../../src/renderer/src/stores/keywordBotStore'
import '../../src/renderer/src/styles/global.css'

const errors: string[] = []
window.addEventListener('error', event => errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => errors.push(String((event as PromiseRejectionEvent).reason)))

const stateListeners = new Set<(states: unknown) => void>()
let failNext: { action: string; result: unknown } | null = null
let delayMs = 0
const calls: string[] = []
const handlers: Record<string, any> = {
  platform: 'win32',
  keywordBotCall: async (action: string, payload: unknown) => {
    calls.push(action)
    if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs))
    if (action === 'states') return { ok: true, data: (window as any).__initialStates }
    if (failNext && failNext.action === action) {
      const { result } = failNext
      failNext = null
      if (result === 'throw') throw new Error('ipc')
      return result
    }
    return (window as any).__rpc(action, payload ?? {})
  },
  onKeywordBotStates: (cb: (states: unknown) => void) => {
    stateListeners.add(cb)
    return () => stateListeners.delete(cb)
  },
  listMediaFiles: async () => (window as any).__media(),
  listMediaGroups: async () => ({ groups: [], memberships: [] }),
  notificationCenter: {
    list: async () => ({ ok: true, data: { items: [], nextCursor: null, unreadCount: 0 } }),
    unreadCount: async () => ({ ok: true, data: { unreadCount: 0 } })
  }
}
;(window as any).electronAPI = new Proxy(handlers, {
  get(target, key: string) {
    if (key in target) return target[key]
    if (/^on[A-Z]/.test(key)) return () => () => undefined
    return async () => null
  }
})

const user = {
  staffId: 4, organizationId: 1, username: 'demo', name: 'Nguyễn Văn Demo', fullName: 'Nguyễn Văn Demo', phone: '0900000000', organizationName: 'Cửa hàng Demo',
  isAdmin: true, isAdminAkabiz: false, entitlements: { facebookCore: true, facebookFanpage: false, email: false, zalo: false, sms: false }, accountProducts: []
}
useAuthStore.setState({ user: user as any })

function App() {
  const [page, setPage] = useState<AppPage>('campaigns')
  useKeywordBotStatesSubscription('1:4')
  const enabled = useKeywordBotStore(state => state.states?.enabled === true)
  const noop = (): void => undefined
  ;(window as any).__go = setPage
  return <div className="app-shell" style={{ position: 'fixed', inset: 0, display: 'flex' }}>
    <TopBar {...({ activePage: page, onPageChange: setPage, onOpenDataScan: noop, onOpenDataGroups: noop, onOpenMediaLibrary: noop, onOpenProxyManager: noop,
      onCheckUpdate: noop, checkingUpdate: false, availableUpdate: null } as any)} />
    <div style={{ display: 'flex', flex: 1, minWidth: 0, minHeight: 0, paddingLeft: 64 }}>
      <div style={{ display: page === 'keyword-bot' ? 'flex' : 'none', flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {enabled && <KeywordBotPage isActive={page === 'keyword-bot'} />}
      </div>
    </div>
    <AlertModal /><ConfirmModal />
  </div>
}

;(window as any).kwSmoke = {
  errors: () => errors.slice(),
  calls: () => calls.splice(0),
  states: (states: unknown) => stateListeners.forEach(cb => cb(states)),
  fail: (action: string, result: unknown) => { failNext = { action, result } },
  delay: (ms: number) => { delayMs = ms },
  zalo: (on: boolean) => useAuthStore.setState({ user: { ...user, entitlements: { ...user.entitlements, zalo: on, zaloQr: on } } as any }),
  // Tổ chức bật TikTok (tiktok.campaigns, V782).
  tiktok: (on: boolean) => useAuthStore.setState({ user: { ...user, tiktokEnabled: on } as any })
}
createRoot(document.getElementById('root')!).render(<App />)
