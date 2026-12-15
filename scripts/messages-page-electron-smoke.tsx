// Trang "Tin nhắn" (FacebookMessagesPage) có cả tài khoản Facebook và TikTok, chạy trong Electron thật với trang giả.
// Chạy bằng scripts/run-messages-page-electron-smoke.cjs.
import React from 'react'
import { createRoot } from 'react-dom/client'
import FacebookMessagesPage from '../src/renderer/src/pages/FacebookMessagesPage'
import { useAuthStore } from '../src/renderer/src/stores/authStore'
import { useCampaignStore } from '../src/renderer/src/stores/campaignStore'
import { useFacebookMessagesUnreadStore } from '../src/renderer/src/stores/facebookMessagesUnreadStore'
import { facebookMessagesSelectionKey } from '../src/shared/facebookMessages'
import '../src/renderer/src/styles/global.css'

const params = new URLSearchParams(window.location.search)
const scope = { facebook: params.get('facebook') !== '0', tiktok: params.get('tiktok') === '1' }
const errors: string[] = []
window.addEventListener('error', event => errors.push(String(event.message)))
const reported: unknown[] = []
;(window as any).electronAPI = {
  isAccountBrowserSessionReady: async () => true,
  reportFacebookUnread: (rows: unknown) => { reported.push(rows) }
}
const account = (id: number, name: string, flatformType: string, loginStatus = 'đã đăng nhập') =>
  ({ id, name, flatformType, loginStatus, isActive: true, proxyId: null } as any)
useAuthStore.setState({ user: { staffId: 4, organizationId: 1, name: 'Demo', entitlements: {}, tiktokEnabled: scope.tiktok } as any })
useCampaignStore.setState({ accounts: [
  account(101, 'fb LD', 'facebook'),
  account(102, 'tt kjuenn', 'tiktok'),
  account(103, 'tt chưa đăng nhập', 'tiktok', 'chưa đăng nhập'),
  account(104, 'zl QN', 'zalo')
] } as any)
window.localStorage.setItem(facebookMessagesSelectionKey(1, 4), JSON.stringify([101, 102, 103, 104]))
;(window as any).pageSmoke = {
  errors,
  reported,
  summary: () => useFacebookMessagesUnreadStore.getState().summary
}
createRoot(document.getElementById('root')!).render(
  <div className="app-layout theme-light" style={{ display: 'flex', height: '100vh' }}>
    <FacebookMessagesPage isActive scope={scope} onOpenInBrowser={() => undefined} />
  </div>
)
