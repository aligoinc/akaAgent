// Cửa sổ Desktop thử cho tính năng tìm kiếm / nick trống / nick trùng / mức ưu tiên / chọn theo khoảng STT: cả app (App.tsx thật)
// với IPC giả trong trang, không mạng, không production. Đã đăng nhập sẵn (không phải gõ mật khẩu). Data do build-desktop-app.cjs
// sinh (tên, SĐT, proxy đều là dữ liệu dựng, không phải dữ liệu khách) và đưa vào window.__POOL__.
// Mọi lời gọi IPC của tính năng được ghi vào window.smoke.state; window.smoke.probe() đọc màn hình để bản chạy Electron ghi lại.
import React from 'react'
import { createRoot } from 'react-dom/client'
import App from '../../../src/renderer/src/App'
import { normalizeEntitlements } from '../../../src/renderer/src/utils/entitlements'
import '../../../src/renderer/src/styles/global.css'
import { makePoolHandlers } from '../../ui-speed-loop/pool-handlers'

const state: any = { creates: [], errors: [], updates: [], deleted: [], pageCalls: [], dataCalls: [], detailCalls: [], reportCalls: 0, batchListeners: [],
  ipc: {}, created: [], priorityCalls: [], loadCalls: [], proxyWrites: [], bulkStatus: [], clipboard: [] }
window.addEventListener('error', event => state.errors.push(String(event.message)))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason?.message || event.reason)))

const { POOL, handlers } = makePoolHandlers(state)
const X = POOL as any
const campaigns: any[] = X.campaigns
const ACTIVE = new Set(['đang chạy', 'chờ xử lý'])

/** Số chiến dịch của mỗi nick, tính từ danh sách chiến dịch giả (cùng luật hàm DB V806: vai chính, bỏ chiến dịch đang sửa). */
const campaignLoad = (input: { accountIds: number[]; excludeCampaignId?: number | null }) => {
  const accounts = (input.accountIds || []).map(accountId => {
    const own = campaigns.filter(row => !row.isDelete && row.accountId === accountId && row.id !== input.excludeCampaignId)
    const byAction = new Map<string, { actionId: string; active: number; activeExclusive: number }>()
    for (const row of own.filter(item => ACTIVE.has(item.status))) {
      const entry = byAction.get(row.actionId) ?? { actionId: row.actionId, active: 0, activeExclusive: 0 }
      entry.active += 1
      if (!row.parallelRunEnabled) entry.activeExclusive += 1
      byAction.set(row.actionId, entry)
    }
    const rank = (status: string) => ['đang chạy', 'chờ xử lý', 'tạm dừng', 'lỗi', 'hoàn thành'].indexOf(status)
    const listed = own.filter(row => row.status !== 'hoàn thành' || ['weekly', 'monthly'].includes(row.scheduleType))
      .sort((a, b) => rank(a.status) - rank(b.status) || a.id - b.id)
    return {
      accountId,
      running: own.filter(row => row.status === 'đang chạy').length,
      waiting: own.filter(row => row.status === 'chờ xử lý').length,
      paused: own.filter(row => row.status === 'tạm dừng' || row.status === 'lỗi').length,
      betweenPeriods: own.filter(row => row.status === 'hoàn thành' && ['weekly', 'monthly'].includes(row.scheduleType)).length,
      secondary: 0,
      byAction: [...byAction.values()],
      campaigns: listed.slice(0, 5).map(row => ({ id: row.id, name: row.name, actionId: row.actionId, status: row.status, schedule: row.schedule,
        role: 'primary', parallelRun: !!row.parallelRunEnabled, runPriority: row.runPriority ?? 0 })),
      campaignsTotal: listed.length
    }
  })
  return { version: 1, generatedAt: new Date().toISOString(), runPriorityEnabled: true, accounts,
    priorityCampaigns: campaigns.filter(row => !row.isDelete && (row.runPriority ?? 0) !== 0).map(row => ({ id: row.id, runPriority: row.runPriority })) }
}

// Nhóm data có nhiều thành viên (chọn theo khoảng STT).
const group: any = X.dataGroup
const members: any[] = X.members
const memberWindow = (query: any) => members.slice(query?.offset || 0, (query?.offset || 0) + (query?.limit ?? members.length))

// Danh sách người nhận của chiến dịch (chọn theo khoảng STT ở khung chi tiết), có phân trang theo offset / limit.
const inputRowsOf = (campaignId: number) => X.inputRows[String(campaignId)] ?? []

const extra: Record<string, any> = {
  listAccountGroups: () => X.groups,
  listProxies: () => X.proxies,
  testProxy: () => ({ ok: true, testUrl: 'https://www.google.com/', latencyMs: 42 }),
  createProxy: (data: any) => { state.proxyWrites.push({ kind: 'create', data }); return { ...data, id: 9000 + state.proxyWrites.length } },
  updateProxy: (id: number, data: any) => { state.proxyWrites.push({ kind: 'update', id, data }); return { ...X.proxies.find((row: any) => row.id === id), ...data } },
  deleteProxy: (id: number) => { state.proxyWrites.push({ kind: 'delete', id }); return true },
  getAccountCampaignLoad: (input: any) => { state.loadCalls.push({ n: (input?.accountIds || []).length, exclude: input?.excludeCampaignId ?? null }); return { ok: true, data: campaignLoad(input || {}) } },
  setCampaignRunPriority: async (input: { campaignId: number; runPriority: number }) => {
    state.priorityCalls.push({ ...input, at: new Date().toISOString() })
    await new Promise(resolve => setTimeout(resolve, 200))
    const row = campaigns.find(item => item.id === input.campaignId)
    if (!row) return { ok: false, code: 'not_found', message: 'Không tìm thấy chiến dịch.' }
    row.runPriority = input.runPriority
    return { ok: true }
  },
  updateCampaign: async (id: number, updates: any) => {
    state.updates.push({ id, ...updates })
    await new Promise(resolve => setTimeout(resolve, 150))
    const row = campaigns.find(item => item.id === id)
    if (row && updates.status) { row.status = updates.status; row.note = null }
    if (row && (updates.runPriority === -1 || updates.runPriority === 0 || updates.runPriority === 1)) row.runPriority = updates.runPriority
    return { ok: true }
  },
  listCampaignInputDataPage: (query: any) => {
    state.dataCalls.push({ campaignId: query.campaignId, offset: query.offset, limit: query.limit, status: query.status ?? null, search: query.search ?? null, ids: query.inputDataIds ? query.inputDataIds.length : null })
    let rows = inputRowsOf(query.campaignId).filter((row: any) => (!query.inputDataIds || query.inputDataIds.includes(row.id))
      && (!query.status || row.status === query.status) && (!query.search || `${row.name} ${row.phone}`.toLowerCase().includes(String(query.search).toLowerCase())))
    const asc = String(query.sort || 'created_desc').endsWith('asc')
    rows = [...rows].sort((a: any, b: any) => (asc ? 1 : -1) * (Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id))
    const offset = query.offset || 0
    return { items: rows.slice(offset, offset + (query.limit || 100)), total: rows.length }
  },
  bulkUpdateCampaignInputDataStatus: (campaignId: number, ids: number[], status: string) => { state.bulkStatus.push({ campaignId, n: ids.length, status }); return { updatedCount: ids.length, skippedCount: 0 } },
  listContacts: (accountId: number, type?: string) => (type === 'group' ? X.zaloGroups : X.friends).map((row: any) => ({ ...row, accountId })),
  listDataGroups: async () => ({ groups: [group], total: 1 }),
  listDataGroupDataTypes: async () => [], getDataGroupAccountOptions: async () => [],
  listDataGroupMembers: async (query: any) => ({ members: memberWindow(query), total: members.length }),
  listDataGroupMemberIds: async () => ({ ids: members.map(row => row.id), total: members.length }),
  listDataGroupDatasets: async () => [],
  getDataGroupPanel: async () => ({
    group: { ...group, creatorName: 'Người thử', dataTypeName: 'Người dùng Zalo', datasetSyncMode: 'manual', revision: 1, note: null, createdAt: '2026-12-01T02:00:00.000Z', updatedAt: '2026-12-10T02:00:00.000Z', latestDataAddedAt: '2026-12-10T02:00:00.000Z' },
    summary: { activeMembershipCount: members.length, uniqueTargetCount: members.length, duplicateCount: 0, campaignInputCount: 0, campaignCount: 0, activeCampaignCount: 0, runCount: 0, externalSyncSourceCount: 0 },
    quality: { withLinkCount: 0, withPhoneCount: 0, withUidCount: members.length, duplicateCount: 0 },
    sourceBreakdown: [], dataTypeBreakdown: [], accountBreakdown: [], tags: [], history: [], campaigns: [] }),
  getDataGroupDynamicFilter: async () => ({ isEnabled: false, rules: [] }),
  readDataColumnFilters: async (request: any) => ({ available: true, members: memberWindow(request.query), contacts: [], ids: [], total: members.length }),
  exportDataColumnFilters: async (request: any) => ({ available: true, members: [], contacts: [], ids: memberWindow(request.query).map(row => row.id), total: members.length }),
  cancelDataColumnFilters: async () => true,
  getSystemSetting: () => null, getSystemSettingValue: () => null,
  listCampaignSummaries: () => [],
  getAllCampaignActions: () => X.actions.map(([id, name, flatformType]: string[]) => ({ id, name, flatformType, isActive: true, isDelete: false })),
  getAllAccountActions: () => [], getCampaignActionUsage: () => []
}

const user = {
  staffId: 41, organizationId: 1, name: 'Người thử', username: 'test', organizationName: 'Tổ chức thử', isAdminAkabiz: false, isAdmin: true,
  useTestWorkflow: false, isZaloServer: false, isZaloShowWeb: false, zaloAccountCapabilities: { qr: true, web: true, server: true },
  entitlements: normalizeEntitlements({ facebookCore: true, zalo: true, sms: true, email: true } as any), accountProducts: [], isChatSync: false,
  campaignEngineV2: true, tiktokEnabled: false, webPostEnabled: false
}
const loginState = { loginOptions: { rememberLogin: false, autoLogin: false, startupEnabled: false }, rememberedLogin: null, manualLoginRequired: false }
const auth: Record<string, (...args: any[]) => unknown> = {
  bootstrapAuth: () => ({ user, policyAcceptanceRequired: false, renewal: null, errorMessage: null, ...loginState }),
  login: () => ({ status: 'authenticated', user, loginState, automaticLoginAllowed: false }),
  logout: () => undefined,
  updateLoginPreferences: () => loginState,
  cancelPendingLogin: () => undefined,
  startupUpdateContinue: () => undefined,
  getAppVersion: () => '12.2.0',
  checkForUpdate: () => ({ localVersion: '12.2.0', remoteVersion: '12.2.0', hasUpdate: false, promptOnStartup: false }),
  getLoginScreenContent: () => ({ notification: null, links: {} }),
  getPlatform: () => 'darwin',
  getDesktopAccountSnapshot: () => ({ version: 'v1', catalog: X.accounts, states: X.accounts }),
  listAccounts: () => X.accounts,
  listCampaignActions: () => X.actions.map(([id, name, flatformType]: string[]) => ({ id, name, flatformType, isActive: true, isDelete: false })),
  aiChatCall: () => ({ ok: false, code: 'ai_chat_not_ready', message: '' }),
  emailPromptCall: () => ({ ok: false, code: 'not_installed', message: '' }),
  keywordBotCall: () => ({ ok: false, code: 'not_installed', message: '' }),
  createCampaign: (data: any) => { state.created.push(data); return { ...data, id: 990_000 + state.created.length, log: '', isDelete: false } }
}
const all: Record<string, any> = { ...handlers, ...extra, ...auth }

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

/** Ảnh chụp chữ trên màn hình để bản chạy Electron ghi lại (đối chiếu với báo cáo của Codex). */
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const visible = (el: Element) => { const box = (el as HTMLElement).getBoundingClientRect(); return box.width > 0 && box.height > 0 }
const probe = () => {
  const dialogs = [...document.querySelectorAll('[role=dialog]')].filter(visible).map(el => text(el.querySelector('h1,h2,h3,[class*=title]')) || text(el).slice(0, 60))
  const inputs = [...document.querySelectorAll('input')].filter(el => visible(el) && (el as HTMLInputElement).value && ['text', 'search', ''].includes((el as HTMLInputElement).type))
    .map(el => ({ label: el.getAttribute('aria-label') || el.getAttribute('placeholder') || '', value: (el as HTMLInputElement).value }))
  const selects = [...document.querySelectorAll('select')].filter(visible).map(el => ({ label: el.getAttribute('aria-label') || '', value: (el as HTMLSelectElement).value }))
  const accountCards = [...document.querySelectorAll('.account-card-name-text')].filter(visible).map(el => text(el))
  const accountTags = [...document.querySelectorAll('.account-card-info')].filter(visible).map(el => text(el).slice(0, 120))
  const proxyRows = [...document.querySelectorAll('.proxy-list .proxy-item, .proxy-list > *')].filter(visible).map(el => text(el).slice(0, 80))
  const status = [...document.querySelectorAll('[role=status], .toast, .toast-item')].filter(visible).map(el => text(el)).filter(Boolean)
  const checked = [...document.querySelectorAll('input[type=checkbox]:checked, input[type=radio]:checked')].filter(visible).length
  const overlap = [...document.querySelectorAll('*')].filter(el => el.children.length === 0 && /chiến dịch cùng loại chưa xong|nick khác\./.test(el.textContent || '') && visible(el)).map(el => text(el))
  const priorityTags = [...document.querySelectorAll('*')].filter(el => el.children.length === 0 && /^Ưu tiên (cao|thấp)$/.test((el.textContent || '').trim()) && visible(el)).length
  return { dialogs, inputs, selects, accountCards, accountTags, proxyRows, status, checked, overlap, priorityTags }
}
;(window as any).smoke = { state, probe, campaigns }
createRoot(document.getElementById('root')!).render(<App />)
