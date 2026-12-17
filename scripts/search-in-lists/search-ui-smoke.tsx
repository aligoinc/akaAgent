// Ô tìm trong danh sách tài khoản và proxy (docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md của akaAgentWebApp, mục 1):
// form chiến dịch thường và form Agent thật (bộ chọn tài khoản + nút "Chọn tất cả"), "Quản lý proxy" thật, form sửa tài khoản thật
// (ô chọn proxy). IPC và store là dữ liệu giả; không kết nối production. Chạy bằng scripts/search-in-lists/run-search-ui-smoke.cjs.
import React, { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import CampaignFormModal from '../../src/renderer/src/components/CampaignPanels/CampaignFormModal'
import CampaignAgentFormModal from '../../src/renderer/src/components/CampaignPanels/CampaignAgentFormModal'
import ProxyManagerModal from '../../src/renderer/src/components/CampaignPanels/ProxyManagerModal'
import AccountPanel from '../../src/renderer/src/components/CampaignPanels/AccountPanel'
import { campaignEdit } from '../../src/renderer/src/components/CampaignPanels/campaignEdit'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'
import '../../src/renderer/src/styles/global.css'
import { mirrorFormIssuesAsAlerts } from '../fixtures/form-issues-as-alerts'

const state: any = { calls: [], errors: [], created: [], updatedAccounts: [], updatedProxies: [], alerts: [] }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String((event as PromiseRejectionEvent).reason)))

// 12 nick Zalo: tên có dấu, SĐT / email đăng nhập, nhóm tài khoản, proxy đang gắn. Mật khẩu chỉ để kiểm không bị tìm thấy.
const GROUPS = [
  { id: 1, name: 'Nhóm Sài Gòn', flatformType: 'zalo', isActive: true, isDelete: false },
  { id: 2, name: 'Nhóm Hà Nội', flatformType: 'zalo', isActive: true, isDelete: false }
]
const ACCOUNT_SPECS: Array<[string, string | null, number | null, string | null]> = [
  ['Hoa Đào', '0909111222', 1, 'Proxy Việt Nam 1'],
  ['Lan Anh', 'lan.anh@gmail.com', 1, null],
  ['Minh Tuấn', '0912000333', 2, 'Proxy Singapore'],
  ['Quốc Bảo', null, 2, null],
  ['Thu Trang', '0977555444', null, null],
  ['Đức Huy', '0988777666', 2, null],
  ['Ngọc Ánh', null, null, null],
  ['Văn Long', 'vanlong@akabiz.vn', 1, null],
  ['Phương Thảo', null, null, 'Proxy Việt Nam 2'],
  ['Hải Yến', null, null, null],
  ['Bích Ngọc', null, 1, null],
  ['Tiến Đạt', null, null, null]
]
const makeAccounts = (count: number) => ACCOUNT_SPECS.slice(0, count).map(([name, username, groupId, proxyName], index) => ({
  id: 101 + index, name, flatformType: 'zalo', isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false,
  status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9, username, password: 'matkhau-bimat',
  accountGroupId: groupId, accountGroupName: groupId ? GROUPS.find(group => group.id === groupId)!.name : null,
  proxyId: proxyName ? 500 + index : null, proxyName
}))
const actions = [{ id: 'zalo_cancel_sent_friend_request', name: 'Huỷ lời mời kết bạn', flatformType: 'zalo', isActive: true, isDelete: false }]

// 12 proxy đang bật (2 proxy do đồng nghiệp thêm), 1 proxy đang tắt (đang gắn cho tài khoản FB 21).
const makeProxies = (count: number) => [
  ...Array.from({ length: count }, (_, index) => ({
    id: index + 1, staffId: index === 3 || index === 7 ? 99 : 7, organizationId: 9,
    name: index === 0 ? 'Proxy Hà Nội Viettel' : index === 1 ? 'Proxy Đà Nẵng' : `Proxy số ${index + 1}`,
    protocol: index === 2 ? 'socks5' : 'http', host: `10.0.${index}.${index + 10}`, port: 8000 + index,
    username: index === 5 ? 'khachhang-dangnhap' : `user${index}`, password: 'matkhau-proxy-bimat',
    note: index === 4 ? 'thuê tháng 12' : null,
    isActive: true, isDelete: false
  })),
  { id: 99, staffId: 7, organizationId: 9, name: 'Proxy cũ đã tắt', protocol: 'http', host: '172.16.0.9', port: 3128,
    username: 'u99', password: 'p99', isActive: false, isDelete: false }
]

const handlers: Record<string, any> = {
  platform: 'darwin', fileExists: () => true,
  getCampaignInputDataLimit: () => 10000,
  getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
  getEmailNotificationSettings: () => ({ recipientEmails: [], dailyReportTime: '18:00' }),
  getSystemSetting: () => null, getSystemSettingValue: () => null,
  listDataGroups: () => ({ groups: [], total: 0 }),
  listAccounts: () => useCampaignStore.getState().accounts,
  listZaloFriendBlocklists: () => [],
  listZaloFriendBlocklistPage: () => ({ contacts: [], total: 0 }),
  listAkaBizContactTags: () => [],
  listSendExclusionGroups: () => ({ groups: [], blocklists: [], revision: 1 }),
  listCampaignInputData: () => [],
  listProxies: () => useCampaignStore.getState().proxies,
  listAccountGroups: () => GROUPS,
  listCampaignSummaries: () => [],
  getAllCampaignActions: () => actions,
  getAllAccountActions: () => [],
  getCampaignActionUsage: () => [],
  getCampaignTypeVisibility: () => ({ organizationId: 9, revision: 0, hiddenActionIds: [], updatedAt: null, canEdit: false }),
  saveCampaignDraft: (request: any) => ({ ...request, revision: 2, updatedAt: new Date().toISOString() }),
  testProxy: () => ({ ok: true, testUrl: 'https://www.facebook.com/', latencyMs: 10 })
}
// IPC lồng nhau (electronAPI.webEnrichment.onState …): gọi được ở mọi tầng; nhận hàm gọi lại thì trả hàm huỷ đăng ký.
const deepIpc = (path: string): any => new Proxy(function () {}, {
  get: (_target, key) => key === 'then' ? undefined : deepIpc(`${path}.${String(key)}`),
  apply: (_target, _this, args: any[]) => {
    state.calls.push({ method: path, args })
    if (args.some(arg => typeof arg === 'function')) return () => {}
    return Promise.resolve(String(path.split('.').pop()).startsWith('get') ? null : [])
  }
})
;(window as any).electronAPI = new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key.startsWith('on')) return () => () => {}
  if (key === 'fileExists') return target[key]
  if (!(key in target)) return deepIpc(key)
  return async (...args: any[]) => {
    state.calls.push({ method: key, args })
    return target[key](...args)
  }
} })
;(campaignEdit as any).chooseSaveStatus = async () => 'tạm dừng'
useUiStore.setState({ showAlert: (message: any, type: any) => { state.alerts.push({ message, type }) },
  showConfirm: (_message: any, confirm: any) => { void confirm() } } as any)
mirrorFormIssuesAsAlerts(message => state.alerts.push({ message, type: 'error' }))
// Gán người dùng trước rồi mới gán danh sách tài khoản: đổi người dùng làm campaignStore xoá dữ liệu cũ.
useAuthStore.setState({ user: { id: 7, staffId: 7, organizationId: 9, campaignEngineV2: true,
  entitlements: normalizeEntitlements({ facebookCore: true, zalo: true }), zaloAccountCapabilities: { qr: true, web: true, server: true } } as any })

const noop = async () => {}
const fbAccounts = [
  { id: 21, name: 'FB proxy tắt', flatformType: 'facebook', isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false,
    status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9, accountGroupId: null,
    proxyId: 99, proxyName: 'Proxy cũ đã tắt', proxyProtocol: 'http', proxyHost: '172.16.0.9', proxyPort: 3128 },
  { id: 22, name: 'FB proxy đã xoá', flatformType: 'facebook', isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false,
    status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9, accountGroupId: null,
    proxyId: 777, proxyName: 'Proxy không còn', proxyProtocol: 'socks5', proxyHost: '192.168.7.7', proxyPort: 1080 },
  { id: 23, name: 'FB không proxy', flatformType: 'facebook', isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false,
    status: 'chờ xử lý', loginStatus: 'đã đăng nhập', staffId: 7, organizationId: 9, accountGroupId: null, proxyId: null }
]
const loadStore = (accountCount: number, proxyCount: number) => useCampaignStore.setState({
  accounts: [...makeAccounts(accountCount), ...fbAccounts] as any, accountGroups: GROUPS as any, proxies: makeProxies(proxyCount) as any,
  campaignActions: actions as any, campaigns: [], campaignPage: null,
  loadCampaigns: noop, loadAccountGroups: noop, loadAccounts: noop, loadCampaignActions: noop, loadProxies: noop,
  createCampaign: async (data: any) => { state.created.push(data); return { ...data, id: 900 + state.created.length, log: '', isDelete: false } },
  updateCampaign: async (id: number, data: any) => ({ id, ...data }),
  updateAccount: async (id: number, data: any) => {
    state.updatedAccounts.push({ id, data })
    const account = useCampaignStore.getState().accounts.find(item => item.id === id)
    return { ...account, ...data }
  },
  createProxy: async (data: any) => ({ ...data, id: 1000 }),
  updateProxy: async (id: number, data: any) => { state.updatedProxies.push({ id, data }) },
  deleteProxy: noop
} as any)
loadStore(12, 12)

type Kind = 'none' | 'form' | 'agent' | 'proxyManager' | 'accountPanel'
interface View { key: number; kind: Kind; editAccountId?: number }
let setView: (view: View) => void = () => {}
function App() {
  const [view, set] = useState<View>({ key: 0, kind: 'none' })
  setView = next => flushSync(() => set(next))
  // Chỉ báo sẵn sàng sau khi App đã dựng (setView đã trỏ tới state thật).
  useEffect(() => { (window as any).searchSmoke = api }, [])
  if (view.kind === 'form') {
    return <CampaignFormModal key={view.key} onClose={() => {}} campaign={null}
      lockedActionId="zalo_cancel_sent_friend_request" initialAccountIds={[]} />
  }
  if (view.kind === 'agent') {
    return <CampaignAgentFormModal key={view.key} initialSection="general" campaign={null}
      lockedActionId="zalo_cancel_sent_friend_request" initialAccountIds={[]} onClose={() => {}} />
  }
  if (view.kind === 'proxyManager') {
    const { proxies, accounts, createProxy, updateProxy, deleteProxy } = useCampaignStore.getState()
    return <ProxyManagerModal key={view.key} proxies={proxies} accounts={accounts} onClose={() => {}}
      onCreateProxy={createProxy} onUpdateProxy={updateProxy} onDeleteProxy={deleteProxy} />
  }
  if (view.kind === 'accountPanel') {
    return <div style={{ width: 420, height: 900, display: 'flex' }}>
      <AccountPanel key={view.key} onOpenRandomPlan={() => {}} onOpenAccountInfo={() => {}}
        editAccountRequest={view.editAccountId ? { accountId: view.editAccountId, requestId: view.key } : null} />
    </div>
  }
  return <div>Chưa mở</div>
}

let generation = 0
const api = {
  state,
  open: (kind: Kind, options: { accounts?: number; proxies?: number; editAccountId?: number } = {}) => {
    loadStore(options.accounts ?? 12, options.proxies ?? 12)
    generation += 1
    setView({ key: generation, kind: 'none' })
    generation += 1
    setView({ key: generation, kind, editAccountId: options.editAccountId })
  }
}
createRoot(document.getElementById('root')!).render(<App />)
