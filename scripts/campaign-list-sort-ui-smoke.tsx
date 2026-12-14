// Danh sách chiến dịch thật (CampaignPanel + store + CSS) với IPC giả: ô Sắp xếp, nút đổi chiều, ô Thời gian lọc theo cột đang sắp,
// cột ngày cuối bảng, lưu cách sắp theo tổ chức + nhân viên, DB cũ (chưa có V785). Không kết nối production, không chạy chiến dịch.
// Chạy bằng scripts/run-campaign-list-sort-ui-smoke.cjs.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import CampaignPanel from '../src/renderer/src/components/CampaignPanels/CampaignPanel'
import { useCampaignStore } from '../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../src/renderer/src/stores/authStore'
import { normalizeEntitlements } from '../src/renderer/src/utils/entitlements'
import '../src/renderer/src/styles/global.css'

const state: any = { queries: [] as any[], errors: [] as string[], serverSort: true, total: 250 }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))

const day = (offset: number, hour = 9) => {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  date.setHours(hour, 0, 0, 0)
  return date.toISOString()
}
// Thứ tự mặc định của DB (bậc trạng thái, lịch gửi) không trùng thứ tự theo cột nào, để mỗi cách sắp thấy khác nhau.
const campaigns = [
  { id: 93, name: 'Cá kho', createdAt: day(-24), lastRunAt: day(0, 7), updatedAt: day(-3), schedule: day(4) },
  { id: 91, name: 'Bánh mì', createdAt: day(-13), lastRunAt: day(-1, 10), updatedAt: day(-2), schedule: day(6) },
  { id: 94, name: 'Đậu hũ', createdAt: day(-9), lastRunAt: day(-4), updatedAt: day(-1), schedule: day(2) },
  { id: 92, name: 'An khang', createdAt: day(-4), lastRunAt: null, updatedAt: day(0, 8), schedule: day(1, 8) }
].map(row => ({ ...row, actionId: 'facebook_message_uid', accountId: 41, accountName: 'Tài khoản kiểm thử', staffId: 41,
  organizationId: 1, status: 'chờ xử lý', isDelete: false, note: null, relationSettings: {}, extraSettings: {} }))
const draft = { id: 'd6e1a4c2-1b2c-4d5e-8f90-123456789abc', revision: 1, name: 'Nháp Bún chả', actionId: 'facebook_message_uid',
  accountIds: [41], schedule: day(3), updatedAt: day(-1, 15), isDelete: false, campaignIds: [], deletionReason: null }

const field: Record<string, string> = { created: 'createdAt', last_run: 'lastRunAt', updated: 'updatedAt', schedule: 'schedule' }
const unaccent = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
// Bản JS đúng luật V785: ngày rỗng đứng cuối ở cả hai chiều, nháp lấy ngày theo cách sắp, rồi id giảm dần.
function orderRows(sort: { by: string; dir: string }, drafts: any[]) {
  const rows = [
    ...campaigns.map(row => ({ kind: 'campaign', id: String(row.id), num: row.id, time: field[sort.by] ? (row as any)[field[sort.by]] : null, name: row.name })),
    ...drafts.map(item => ({ kind: 'draft', id: item.id, num: 0,
      time: sort.by === 'last_run' ? null : sort.by === 'created' || sort.by === 'updated' ? item.updatedAt ?? null : item.schedule ?? null,
      name: item.name ?? null }))
  ]
  if (sort.by === 'default') return [...rows.filter(row => row.kind === 'campaign'), ...rows.filter(row => row.kind === 'draft')]
  const sign = sort.dir === 'asc' ? 1 : -1
  return rows.sort((a, b) => {
    const left = sort.by === 'name' ? (a.name ? unaccent(a.name) : null) : a.time
    const right = sort.by === 'name' ? (b.name ? unaccent(b.name) : null) : b.time
    if (left !== right) {
      if (left === null) return 1
      if (right === null) return -1
      return (left < right ? -1 : 1) * sign
    }
    return b.num - a.num
  })
}

const handlers: Record<string, any> = {
  platform: 'darwin',
  listCampaignDrafts: () => ({ items: [draft], total: 1 }),
  listAutomations: () => ({ items: [], total: 0, pageSize: 100 }),
  listAutomationExecutions: () => ({ items: [], total: 0, pageSize: 100 }),
  getCampaignConfig: (id: number) => campaigns.find(row => row.id === id),
  getDesktopCampaignConfig: (id: number) => campaigns.find(row => row.id === id),
  getCampaignRelationSummaries: () => [], getDesktopCampaignSources: () => [],
  getDesktopCampaignPage: (query: any) => {
    state.queries.push(JSON.parse(JSON.stringify(query)))
    const sort = state.serverSort && query.filters?.sort ? query.filters.sort : { by: 'default', dir: 'desc' }
    const order = orderRows(sort, query.drafts || []).map(row => ({ kind: row.kind, id: row.id }))
    return {
      items: campaigns, selected: campaigns.find(row => row.id === query.selectedId) || null, order,
      total: state.total, campaignTotal: state.total, page: query.page || 1, pageSize: 100, actionOptions: [],
      runningCampaigns: [], extraAccounts: [],
      ...(state.serverSort ? { sort: { by: sort.by, dir: sort.by === 'default' ? 'desc' : sort.dir },
        accountActivity: [{ accountId: 41, lastRunAt: day(0, 7) }] } : {})
    }
  }
}
window.electronAPI = new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key.startsWith('on')) return () => () => {}
  return async (...args: any[]) => key in target ? target[key](...args) : key.startsWith('get') ? null : []
} }) as any

const user = { staffId: 41, organizationId: 1, entitlements: normalizeEntitlements({ facebookCore: true }),
  zaloAccountCapabilities: { qr: false, web: false, server: false } } as any
useAuthStore.setState({ user })
useCampaignStore.setState({
  accounts: [{ id: 41, name: 'Tài khoản kiểm thử', flatformType: 'facebook', isActive: true, isDelete: false,
    staffId: 41, organizationId: 1, loginStatus: 'đã đăng nhập', status: 'chờ xử lý' }] as any,
  campaignActions: [{ id: 'facebook_message_uid', name: 'Nhắn tin UID', flatformType: 'facebook', isActive: true, isDelete: false }] as any,
  loadAccounts: async () => {}, loadAccountGroups: async () => {}, loadCampaignActions: async () => {}
})

let remount: () => void = () => {}
function App() {
  const [generation, setGeneration] = useState(0)
  remount = () => setGeneration(value => value + 1)
  return <div style={{ height: '100vh' }}><CampaignPanel key={generation} isActive /></div>
}
;(window as any).sortSmoke = {
  state, campaigns, draft,
  expected: (by: string, dir: string, withDraft: boolean) => orderRows({ by, dir }, withDraft ? [draft] : [])
    .map(row => row.kind === 'draft' ? `draft:${row.id}` : `campaign:${row.id}`),
  lastQuery: () => state.queries[state.queries.length - 1],
  remount: () => remount(),
  // Đổi nhân viên đăng nhập (campaignStore tự xoá dữ liệu khi đổi người dùng: nạp lại đúng như trước).
  switchStaff: (staffId: number) => {
    const previous = useCampaignStore.getState()
    useAuthStore.setState({ user: { ...user, staffId } })
    useCampaignStore.setState(previous)
  }
}
createRoot(document.getElementById('root')!).render(<App />)
