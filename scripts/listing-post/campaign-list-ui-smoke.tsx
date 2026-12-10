// Danh sách chiến dịch thật (CampaignPanel) gom chiến dịch đăng tin theo nhóm tin, IPC giả lập, không kết nối production.
import React from 'react'
import { createRoot } from 'react-dom/client'
import CampaignPanel from '../../src/renderer/src/components/CampaignPanels/CampaignPanel'
import { useCampaignStore } from '../../src/renderer/src/stores/campaignStore'
import { useAuthStore } from '../../src/renderer/src/stores/authStore'
import { useUiStore } from '../../src/renderer/src/stores/uiStore'
import { useBrowserOpenStore } from '../../src/renderer/src/stores/browserOpenStore'
import { normalizeEntitlements } from '../../src/renderer/src/utils/entitlements'
import { DEFAULT_LISTING_SITE_SPECS, LISTING_POST_DEFAULT_LIMITS, emptyListingDraft, setListingFieldByUser } from '../../src/shared/listingPost'
import '../../src/renderer/src/styles/global.css'

const G1 = '11111111-1111-4111-8111-111111111111'
const G2 = '22222222-2222-4222-8222-222222222222'
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 9, 1, minutes)).toISOString()
const campaign = (id: number, name: string, actionId: string, accountId: number, status: string, note: string | null, createdAt: string) => ({
  id, name, actionId, accountId, status, note, staffId: 7, organizationId: 9, schedule: createdAt, createdAt, updatedAt: createdAt,
  isDelete: false, relationSettings: {}, inputDataCompletedCount: status === 'hoàn thành' ? 1 : 0, inputDataTotalCount: 1
})
const campaigns = [
  campaign(301, 'Bán nhà Q7 hẻm xe hơi · Batdongsan · BDS Lan', 'web_post_batdongsan', 21, 'hoàn thành', null, at(12)),
  campaign(400, 'Nhắn tin khách cũ', 'facebook_message_uid', 41, 'chờ xử lý', null, at(20)),
  campaign(302, 'Bán nhà Q7 hẻm xe hơi · Nhà Tốt · Nhà Tốt Lan', 'web_post_nhatot', 22, 'chờ xử lý',
    'Chưa đăng nhập trang đăng tin (WP01): Nhà Tốt chưa đăng nhập. Tin chờ, app thử lại sau 30 phút.', at(12)),
  campaign(303, 'Bán đất Long An · Alonhadat · Alonhadat Lan', 'web_post_alonhadat', 26, 'tạm dừng',
    'Phí đăng tin cao hơn mức tối đa đã đặt (WP03): Alonhadat báo phí 66.000 đ, mức tối đa đã đặt 50.000 đ. Sửa phí tối đa của chiến dịch rồi bấm Tiếp tục', at(30))
]
const index: Record<number, any> = {
  301: { campaignId: 301, groupId: G1, source: false, createdAt: at(12), review: { status: 'pending', label: 'Chờ duyệt', link: 'https://batdongsan.com.vn/ban-nha-pr1', reason: null } },
  302: { campaignId: 302, groupId: G1, source: false, createdAt: at(12), review: null },
  303: { campaignId: 303, groupId: G2, source: false, createdAt: at(30), review: null }
}
const state: any = { calls: [], errors: [], alerts: [], opens: [] }
const config = (id: number) => {
  const row = campaigns.find(item => item.id === id)
  if (!row) return null
  const site = row.actionId.startsWith('web_post_') ? row.actionId.slice('web_post_'.length) : null
  return { ...row, content: '', extraSettings: site ? { listingPost: { site, groupId: index[id]?.groupId, listingPostId: 1000 + id } } : {} }
}
const handlers: Record<string, any> = {
  platform: 'darwin', listCampaignDrafts: () => ({ items: [], total: 0 }),
  listAutomations: () => ({ items: [], total: 0, pageSize: 100 }),
  listAutomationExecutions: () => ({ items: [], total: 0, pageSize: 100 }),
  getCampaignConfig: (id: number) => config(id),
  getDesktopCampaignConfig: (id: number) => config(id),
  getCampaignRelationSummaries: () => [],
  getDesktopCampaignSources: () => [],
  getDesktopCampaignPage: () => ({ items: campaigns, selected: null, order: campaigns.map(row => ({ kind: 'campaign', id: String(row.id) })),
    total: campaigns.length, campaignTotal: campaigns.length, page: 1, pageSize: 100, actionOptions: [] }),
  listingPostCall: (action: string, payload: any) => {
    if (action === 'campaign_index') return { ok: true, data: (payload.campaignIds as number[]).flatMap(id => index[id] ? [index[id]] : []) }
    if (action === 'get') {
      let draft: any = emptyListingDraft()
      for (const [key, value] of Object.entries({ price: '8,5 tỷ', area: '62', title: 'Bán nhà Q7 hẻm xe hơi' })) draft = setListingFieldByUser(draft, key as any, value).draft
      return { ok: true, data: { id: payload.id, groupId: G1, draft, media: [], title: 'Bán nhà Q7 hẻm xe hơi', createdAt: at(12) } }
    }
    if (action === 'access') return { ok: true, data: { enabled: true, autoPost: false, limits: LISTING_POST_DEFAULT_LIMITS, specs: DEFAULT_LISTING_SITE_SPECS } }
    return { ok: false, code: 'invalid', message: 'Smoke: không giả lập lệnh này.' }
  }
}
window.electronAPI = new Proxy(handlers, { get(target, key: string) {
  if (key in target && typeof target[key] !== 'function') return target[key]
  if (key.startsWith('on')) return () => () => {}
  return async (...args: any[]) => {
    state.calls.push({ method: key, args: JSON.parse(JSON.stringify(args)) })
    return key in target ? target[key](...args) : key.startsWith('get') ? null : []
  }
} }) as any
window.addEventListener('error', event => state.errors.push(event.message))
window.addEventListener('unhandledrejection', event => state.errors.push(String(event.reason)))
useAuthStore.setState({ user: { staffId: 7, organizationId: 9, webPostEnabled: true, webPostLimits: LISTING_POST_DEFAULT_LIMITS,
  entitlements: normalizeEntitlements({ facebookCore: true }), zaloAccountCapabilities: { qr: false, web: false, server: false } } as any })
useCampaignStore.setState({ campaigns: campaigns as any,
  accounts: [
    { id: 21, name: 'BDS Lan', flatformType: 'web', webSite: 'batdongsan', loginStatus: 'đã đăng nhập' },
    { id: 22, name: 'Nhà Tốt Lan', flatformType: 'web', webSite: 'nhatot', loginStatus: 'chưa đăng nhập' },
    { id: 26, name: 'Alonhadat Lan', flatformType: 'web', webSite: 'alonhadat', loginStatus: 'đã đăng nhập' },
    { id: 41, name: 'Facebook Lan', flatformType: 'facebook', webSite: null, loginStatus: 'đã đăng nhập' }
  ].map(account => ({ ...account, isActive: true, isDelete: false, staffId: 7, organizationId: 9, status: 'chờ xử lý' })) as any,
  campaignActions: [
    { id: 'web_post_batdongsan', name: 'Đăng tin Batdongsan', flatformType: 'web', isActive: true, isDelete: false },
    { id: 'web_post_nhatot', name: 'Đăng tin Nhà Tốt', flatformType: 'web', isActive: true, isDelete: false },
    { id: 'web_post_alonhadat', name: 'Đăng tin Alonhadat', flatformType: 'web', isActive: true, isDelete: false },
    { id: 'facebook_message_uid', name: 'Nhắn tin UID', flatformType: 'facebook', isActive: true, isDelete: false }
  ] as any,
  loadAccounts: async () => {}, loadAccountGroups: async () => {}, loadCampaignActions: async () => {}
})
useUiStore.setState({ showAlert: (message: any, type: any) => { state.alerts.push({ message, type }) } } as any)
useBrowserOpenStore.getState().setHandler({ open: request => { state.opens.push(request) }, showPage: () => {} })
;(window as any).listSmoke = { state }
createRoot(document.getElementById('root')!).render(<div style={{ height: '100vh' }}><CampaignPanel isActive /></div>)
