// IPC giả của trang Chiến dịch với data lấy mẫu (window.__POOL__), dùng chung cho pool-ui.tsx (vòng kiểm thử) và full-app.tsx (cả app).
export const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()

export function makePoolHandlers(state: any) {
  // Data do run-pool-ui.cjs đưa vào (chiến dịch thật đã đọc từ DB + ca sai cố ý), không có gì viết sẵn trong tệp này.
  const POOL = (window as any).__POOL__ as { campaigns: any[]; accounts: any[]; limits: any[]; actions: string[][] }
  const campaigns: any[] = POOL.campaigns
  const limits: any[] = POOL.limits
  const runReport = { usesInputData: true, inputs: { completedOutcomes: [{ outcome: 'success', count: 36 }, { outcome: 'failure', count: 5 }] }, results: { groups: { success: 36, failure: 5 } } }

  const handlers: Record<string, any> = {
    platform: 'darwin',
    listCampaignDrafts: () => ({ items: [], total: 0 }), listAutomations: () => ({ items: [], total: 0, pageSize: 100 }), listAutomationExecutions: () => ({ items: [], total: 0, overallTotal: 0, pageSize: 100 }),
    listCampaignAutomationDetails: () => ({ items: [], total: 0, overallTotal: 0, pageSize: 100 }),
    getCampaignConfig: (id: number) => campaigns.find(row => row.id === id), getDesktopCampaignConfig: (id: number) => campaigns.find(row => row.id === id),
    getCampaignRelationSummaries: () => [],
    getDesktopCampaignSources: () => [],
    getDesktopCampaignPage: (query: any) => {
      const filters = query.filters || {}
      state.pageCalls.push(structuredClone(query))
      const rows = campaigns.filter(row => !row.isDelete && (!filters.statuses?.length || filters.statuses.includes(row.status)) && (!filters.filterAccountId || row.accountId === filters.filterAccountId)
        && (!filters.search || row.name.toLowerCase().includes(String(filters.search).toLowerCase())))
      return { items: rows.map(row => ({ ...row })), selected: campaigns.find(row => row.id === query.selectedId) || null, order: rows.map(row => ({ kind: 'campaign', id: String(row.id) })),
        total: rows.length, campaignTotal: rows.length, page: query.page || 1, pageSize: 100, actionOptions: [], sort: filters.sort || { by: 'default', direction: 'desc' },
        runningCampaigns: campaigns.filter(row => row.status === 'đang chạy').map(row => ({ id: row.id, accountId: row.accountId, name: row.name })), extraAccounts: [] }
    },
    getCampaignLimitProgress: () => ({ ready: true, checkedAt: new Date().toISOString(), nextDayStartsAt: at(600), items: limits }),
    campaignRunReport: () => { state.reportCalls++; return { ok: true, data: runReport } },
    updateCampaign: async (id: number, updates: any) => { state.updates.push({ id, ...updates }); await new Promise(resolve => setTimeout(resolve, 150)); const row = campaigns.find(item => item.id === id); if (row && updates.status) { row.status = updates.status; row.note = null } return { ok: true } },
    // Form đầy đủ lọc loại chiến dịch theo cấu hình hiển thị của tổ chức: không ẩn loại nào.
    getCampaignTypeVisibility: async () => ({ organizationId: 1, revision: 1, hiddenActionIds: [], updatedAt: at(-60), canEdit: false }),
    deleteCampaign: async (id: number) => { state.deleted.push(id); const row = campaigns.find(item => item.id === id); if (row) row.isDelete = true; return true },
    effectivenessReport: (request: any) => request.kind === 'overview' ? { ok: true, data: { totals: { success: 64, failure: 5 }, message: { responded: 14 } } } : { ok: false, code: 'x', message: 'x' },
    aiAssistantCall: () => ({ ok: false, status: 404, code: 'not_found', message: '' }),
    // Thông tin tài khoản (bấm đúp tài khoản ở khung trái): bảng thao tác của tài khoản.
    getAccountActionOverview: () => [],
    getCampaignLog: () => '',
    listCampaignInputDataPage: (query: any) => {
      state.dataCalls.push(structuredClone(query))
      const rows = Array.from({ length: 12 }, (_item, index) => ({ id: index + 1, campaignId: query.campaignId, name: `Khách ${index + 1}`, phone: `09000000${String(index).padStart(2, '0')}`, uid: '', email: '', note: index === 3 ? 'Số không có Zalo' : null,
        status: index < 5 ? 'hoàn thành' : 'chờ xử lý', createdAt: at(-600), dateAction: index < 5 ? at(-10 - index) : null, extraData: {}, isDelete: false }))
      return { items: rows, total: rows.length }
    },
    listCampaignDetailsPage: (query: any) => {
      state.detailCalls.push(structuredClone(query))
      const rows = Array.from({ length: 5 }, (_item, index) => ({ id: index + 1, campaignId: query.campaignId, accountId: 101, inputDataId: index + 1, actionName: 'Nhắn tin', actionCode: 'zalo_message_stranger', status: index === 3 ? 'thất bại' : 'thành công',
        log: index === 3 ? 'Người nhận chặn tin nhắn từ người lạ (Z122)' : `Đã gửi tin cho Khách ${index + 1}`, data: {}, createdAt: at(-10 - index) }))
      return { items: rows, total: rows.length }
    },
    listCampaignDetailsByCampaign: () => [], listCampaignInputs: () => [],
    // Form Tạo nhanh / form đầy đủ (cửa sổ thử, __DESK__): như scripts/ui-speed-fe/quick-create-smoke.tsx.
    fileExists: () => true, getCampaignInputDataLimit: () => 10000, getAkaBizIntegrations: () => ({}), getStaffIntegrations: () => ({}),
    getEmailNotificationSettings: () => ({ recipientEmails: [], dailyReportTime: '18:00' }), listDataGroups: () => ({ groups: [], total: 0 }),
    listAccounts: () => POOL.accounts, listZaloFriendBlocklists: () => [], listZaloFriendBlocklistPage: () => ({ contacts: [], total: 0 }), listAkaBizContactTags: () => [],
    listSendExclusionGroups: () => ({ groups: [], blocklists: [], revision: 1 }), listCampaignInputData: () => [],
    // Trả đủ số dòng như máy chủ thật, để lưu chiến dịch trong cửa sổ thử đi trọn tới lúc xong (trước trả 0: báo "Không lưu đủ data").
    createCampaignInputDataBatch: (rows: any) => { state.creates.push({ rows }); return Array.isArray(rows) ? rows.length : 0 },
    // Đăng tin BĐS: chỉ mục nhóm tin rỗng (bản thử không có chiến dịch đăng tin).
    listingPostCall: () => ({ ok: true, data: [] }),
    saveCampaignDraft: (request: any) => ({ ...request, revision: 2, updatedAt: new Date().toISOString() }),
    webEnrichment: new Proxy({}, { get: (_target, key: string) => key.startsWith('on') ? () => () => {} : async () => key === 'state' ? [] : null }),
    onCampaignEventsBatch: (callback: any) => { state.batchListeners.push(callback); return () => { state.batchListeners = state.batchListeners.filter((item: any) => item !== callback) } }
  }
  return { POOL, campaigns, limits, handlers }
}
