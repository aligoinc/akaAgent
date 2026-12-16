// Cột tài khoản thật (AccountPanel + store + CSS) với IPC giả: ô tìm, nút "Lọc", ô "Sắp xếp", dòng mốc thời gian, lưu lựa chọn,
// DB cũ chưa trả accountActivity (docs/ACCOUNT_CAMPAIGN_LIST_SORT_PLAN.md mục 2). Không kết nối production.
// Chạy bằng scripts/run-account-list-view-ui-smoke.cjs.
import React, { useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import AccountPanel from '../src/renderer/src/components/CampaignPanels/AccountPanel'
import { useCampaignStore } from '../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../src/renderer/src/stores/authStore'
import '../src/renderer/src/styles/global.css'

const state: any = { errors: [] as string[] }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))

const fnProxy: any = new Proxy(function () {}, {
  get: (_target, key) => key === 'then' ? undefined : fnProxy,
  apply: (_target, _this, args) => args.some((arg: any) => typeof arg === 'function') ? () => {} : Promise.resolve(undefined)
})
;(window as any).electronAPI = new Proxy({}, { get: (_target, key) =>
  key === 'listProxies' || key === 'listAccountGroups' || key === 'listAccounts' || key === 'listCampaignSummaries' ? async () => [] : fnProxy })

const now = Date.now()
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
const DAY = 24 * 60
const base = { isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false, status: 'chờ xử lý', staffId: 7, organizationId: 9,
  accountGroupId: null, proxyId: null, webSite: null, loginStatus: 'đã đăng nhập', hasDisabledActions: false, mobileDeviceId: null }
const accounts = [
  { id: 11, name: 'Zalo Lan', flatformType: 'zalo', status: 'đang chạy', createdAt: ago(10 * DAY), zaloPhone: '0909123456' },
  { id: 12, name: 'Zalo Bình', flatformType: 'zalo', loginStatus: 'chưa đăng nhập', createdAt: ago(5 * DAY) },
  { id: 13, name: 'FB An', flatformType: 'facebook', createdAt: ago(20 * DAY), accountGroupId: 1 },
  { id: 14, name: 'FB Chi', flatformType: 'facebook', createdAt: ago(2 * DAY) },
  { id: 15, name: 'FB Dũng', flatformType: 'facebook', loginStatus: 'checkpoint', createdAt: ago(1 * DAY) },
  { id: 18, name: 'FB Én', flatformType: 'facebook', status: 'tạm dừng', hasDisabledActions: true, createdAt: ago(3 * DAY) },
  { id: 16, name: 'SMS Hà', flatformType: 'sms', loginStatus: 'chưa đăng nhập', createdAt: ago(7 * DAY) },
  { id: 17, name: 'Mail Khoa', flatformType: 'email', isActive: false, createdAt: ago(9 * DAY) }
].map(account => ({ ...base, ...account }))

const pageWith = (activity: boolean) => ({
  items: [], selected: null, order: [], total: 0, campaignTotal: 0, page: 1, pageSize: 100, actionOptions: [],
  runningCampaigns: [], extraAccounts: [],
  ...(activity ? { sort: { by: 'default', dir: 'desc' },
    accountActivity: [{ accountId: 13, lastRunAt: ago(30) }, { accountId: 14, lastRunAt: ago(3 * DAY) }] } : {})
})

const user = { id: 7, organizationId: 9, staffId: 7, webScanEnabled: false, webPostEnabled: false,
  entitlements: { facebookCore: true, facebookFanpage: true, email: true, zalo: true, sms: true, dailySendLimits: {}, accountLimits: {} },
  zaloAccountCapabilities: { qr: true, web: true, server: true } }
function load(activity: boolean | null) {
  useAuthStore.setState({ user } as any)
  const noop = async () => {}
  useCampaignStore.setState({ accounts, accountGroups: [{ id: 1, name: 'Nhóm A' }], proxies: [],
    campaignPage: activity === null ? null : pageWith(activity),
    loadAccounts: noop, loadAccountGroups: noop, loadProxies: noop } as any)
}
load(true)

let remount: () => void = () => {}
function App() {
  const [generation, setGeneration] = useState(0)
  // Dựng lại ngay trong lời gọi: bài kiểm đọc trang liền sau đó, không được thấy bản cũ.
  remount = () => flushSync(() => setGeneration(value => value + 1))
  return (
    <div style={{ width: 420, height: 980, display: 'flex' }}>
      <AccountPanel key={generation} onOpenRandomPlan={() => {}} onOpenAccountInfo={() => {}} />
    </div>
  )
}
;(window as any).accountListSmoke = {
  state,
  // activity: true = DB có V785 (trả accountActivity), false = DB cũ, null = trang chiến dịch chưa tải.
  reload: (activity: boolean | null) => { load(activity); remount() },
  remount: () => remount()
}
createRoot(document.getElementById('root')!).render(<App />)
