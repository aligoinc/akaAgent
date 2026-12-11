// Trang Tài khoản (AccountPanel) thật: tài khoản Website xếp theo trang, nút "Mở trình duyệt", form thêm tài khoản chọn trang bằng
// lưới nút (bản thiết kế "Tài khoản theo trang", 10/12/2026). Chạy trong Chromium với store / IPC giả lập; không kết nối production.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import AccountPanel from '../../src/renderer/src/components/CampaignPanels/AccountPanel'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import '../../src/renderer/src/styles/global.css'

const state: any = { creates: [] as any[], updates: [] as any[], navs: [] as any[], errors: [] as string[] }
window.addEventListener('error', event => state.errors.push(String(event.message)))

// IPC giả: hàm đăng ký sự kiện trả hàm huỷ, lời gọi khác trả undefined.
const fnProxy: any = new Proxy(function () {}, {
  get: (_target, key) => key === 'then' ? undefined : fnProxy,
  apply: (_target, _this, args) => args.some((arg: any) => typeof arg === 'function') ? () => {} : Promise.resolve(undefined)
})
;(window as any).electronAPI = new Proxy({}, { get: (_target, key) =>
  key === 'listProxies' || key === 'listAccountGroups' || key === 'listAccounts' || key === 'listCampaignSummaries' ? async () => [] : fnProxy })

const base = { isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false, status: 'chờ xử lý', staffId: 7, organizationId: 9,
  accountGroupId: null, proxyId: null }
const accounts = [
  { id: 11, name: 'Zalo Lan', flatformType: 'zalo', webSite: null, loginStatus: 'đã đăng nhập' },
  { id: 12, name: 'Facebook Lan', flatformType: 'facebook', webSite: null, loginStatus: 'đã đăng nhập' },
  { id: 13, name: 'Email Lan', flatformType: 'email', webSite: null, loginStatus: 'đã đăng nhập' },
  { id: 14, name: 'Zalo Server Lan', flatformType: 'zalo', isZaloServer: true, webSite: null, loginStatus: 'đã đăng nhập' },
  { id: 15, name: 'Facebook Hùng', flatformType: 'facebook', webSite: null, loginStatus: 'chưa đăng nhập' },
  { id: 23, name: 'Website quét', flatformType: 'web', webSite: null, loginStatus: 'đã đăng nhập' },
  { id: 22, name: 'Nhà Tốt Lan', flatformType: 'web', webSite: 'nhatot', loginStatus: 'đã đăng nhập' },
  { id: 21, name: 'BDS Lan', flatformType: 'web', webSite: 'batdongsan', loginStatus: 'đã đăng nhập' },
  { id: 25, name: 'BDS Hùng', flatformType: 'web', webSite: 'batdongsan', loginStatus: 'chưa đăng nhập' }
].map(account => ({ ...base, ...account }))

let nextId = 100
function setUser(webScanEnabled: boolean, webPostEnabled: boolean) {
  useAuthStore.setState({ user: { id: 7, organizationId: 9, staffId: 7, webScanEnabled, webPostEnabled,
    entitlements: { facebookCore: true, facebookFanpage: true, email: true, zalo: true, sms: true, dailySendLimits: {}, accountLimits: {} },
    zaloAccountCapabilities: { qr: true, web: true, server: true } } } as any)
  // Đổi người dùng thì campaignStore tự xoá dữ liệu: nạp lại sau đó.
  const noop = async () => {}
  useCampaignStore.setState({ accounts, accountGroups: [], proxies: [], loadAccounts: noop, loadAccountGroups: noop, loadProxies: noop,
    createAccount: async (payload: any) => { state.creates.push(payload); return { ...base, loginStatus: 'chưa đăng nhập', webSite: null, ...payload, id: nextId++ } },
    updateAccount: async (id: number, payload: any) => { state.updates.push({ id, payload }) }
  } as any)
}
setUser(true, true)

let requestEdit: (accountId: number) => void = () => {}
function App() {
  const [editRequest, setEditRequest] = useState<{ accountId: number; requestId: number } | null>(null)
  requestEdit = accountId => setEditRequest(previous => ({ accountId, requestId: (previous?.requestId ?? 0) + 1 }))
  return (
    <div style={{ width: 420, height: 940, display: 'flex' }}>
      <AccountPanel editAccountRequest={editRequest} onOpenRandomPlan={() => {}} onOpenAccountInfo={() => {}}
        onNavigateToBrowser={request => state.navs.push(request)} />
    </div>
  )
}

;(window as any).accountSites = {
  state,
  setUser,
  edit: (accountId: number) => requestEdit(accountId),
  alert: () => { const alert = useUiStore.getState().alert; return { isOpen: alert.isOpen, message: alert.message, action: alert.action?.label ?? null } },
  runAlertAction: () => useUiStore.getState().alert.action?.onClick?.(),
  closeAlert: () => useUiStore.getState().closeAlert(),
  reset: () => { state.creates.length = 0; state.updates.length = 0; state.navs.length = 0 }
}
createRoot(document.getElementById('root')!).render(<App />)
