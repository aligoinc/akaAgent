// Tab "Data tìm được" của "TikTok - Tìm kiếm & tương tác": CampaignPanel + store thật (fixture của campaign-data-sort-ui-smoke), IPC giả.
// Chạy bằng scripts/tiktok-search/run-found-tab-ui-smoke.cjs.
import '../campaign-data-sort-ui-smoke'

const fixture = (window as any).sortSmoke
const original = window.electronAPI
const campaigns = fixture.store.getState().campaigns.map((campaign: any) => ({
  ...campaign,
  actionId: campaign.id === 91 ? 'tiktok_search' : 'tiktok_comment_seeding',
  extraSettings: campaign.id === 91 ? { tiktokSearch: { version: 1, source: 'keywords', findAccounts: true, findVideos: true, suggestCount: 2,
    accountsPerKeyword: 12, minFollowers: 1000, videosPerKeyword: 8, minViews: 500, maxVideoAgeDays: 7, description: 'quán cà phê ở Đà Lạt',
    aiFilter: true, captionKeywords: 'cafe, cà phê', comment: true, message: false, collect: { enabled: false, groups: {} } },
    commentContent: 'Quán đẹp quá', enablePostLike: true, rewriteContentEachRun: true } : campaign.extraSettings
}))
const video = (id: string, user: string, keyword: string, extra: Record<string, unknown> = {}) => ({ kind: 'video', username: user, nickname: `Chủ ${user}`,
  bio: 'Liên hệ 0901234567, shop@example.com', followers: 3200, videoUrl: `https://www.tiktok.com/@${user}/video/${id}`, caption: `cà phê ${user}`, keyword, ...extra })
const details = [
  { id: 1, campaignId: 91, accountId: 41, createdAt: '2026-12-17T02:00:00.000Z', actionName: 'Tìm kiếm TikTok', status: 'thành công', data: { tiktok: {
    accounts: 1, videos: 2, found: [
      { kind: 'account', username: 'cafe.dalat', nickname: 'Cafe Đà Lạt', bio: 'Đặt bàn 0912000111', bioLink: 'https://cafe.example.com', followers: 15000, videoCount: 80, keyword: 'cafe đà lạt' },
      video('7350192837465012345', 'owner.one', 'cafe đà lạt'),
      video('7350192837465012346', 'owner.two', 'cafe view đẹp')
    ] } } },
  // Lượt sau tìm lại đúng video và tài khoản cũ: bỏ trùng.
  { id: 2, campaignId: 91, accountId: 41, createdAt: '2026-12-17T03:00:00.000Z', actionName: 'Tìm kiếm TikTok', status: 'thành công', data: { tiktok: {
    accounts: 1, videos: 1, found: [
      { kind: 'account', username: 'cafe.dalat', nickname: 'Cafe Đà Lạt', keyword: 'quán cà phê' },
      video('7350192837465012345', 'owner.one', 'quán cà phê'),
      { kind: 'bad', username: 'x' }
    ] } } },
  // Dòng comment / nhắn tin không có found: không thêm gì.
  { id: 3, campaignId: 91, accountId: 41, createdAt: '2026-12-17T02:30:00.000Z', actionName: 'Comment TikTok', status: 'thành công', data: { tiktok: { videoId: '1' } } }
]
// Log tìm kiếm: ghi theo logTiktokSearch (eventType extract_post_data + dòng tổng kết).
const runEvents = [
  { id: 11, campaignId: 91, eventType: 'extract_post_data', eventName: 'Tài khoản phù hợp', status: 'success', itemIndex: 1,
    targetUrl: 'https://www.tiktok.com/@cafe.dalat', createdAt: '2026-12-17T02:00:00.000Z', isUserVisible: true,
    extractedData: { entity: { type: 'account', url: 'https://www.tiktok.com/@cafe.dalat', name: '@cafe.dalat', uid: '', contentText: 'Đặt bàn 0912000111' },
      filters: { keywordEnabled: false, aiEnabled: false } } },
  { id: 12, campaignId: 91, eventType: 'extract_post_data', eventName: 'Không đúng mô tả (AI)', status: 'skipped', itemIndex: 2,
    targetUrl: 'https://www.tiktok.com/@owner.two/video/7350192837465012346', createdAt: '2026-12-17T02:00:05.000Z', isUserVisible: true,
    extractedData: { entity: { type: 'video', url: 'https://www.tiktok.com/@owner.two/video/7350192837465012346', name: '@owner.two', uid: '7350192837465012346',
      contentText: 'cà phê owner.two' }, filters: { keywordEnabled: false, aiEnabled: true, aiCheckResult: 'not_matched', aiRawResult: 'không',
      aiFinalPrompt: 'quán cà phê ở Đà Lạt', aiReason: 'quán ở Hà Nội' } } },
  { id: 13, campaignId: 91, eventType: 'comment_seeding_post_search_summary', eventName: 'Tổng kết', status: 'success', createdAt: '2026-12-17T02:00:09.000Z',
    isUserVisible: true, message: 'cafe đà lạt: tìm được 1 tài khoản, 2 video', extractedData: { entity: { type: 'summary', contentText: 'cafe đà lạt: tìm được 1 tài khoản, 2 video' } } }
]
const handlers: Record<string, any> = {
  listCampaignRunEventsByCampaign: (id: number) => id === 91 ? runEvents : [],
  getDesktopCampaignPage: (query: any) => ({ items: campaigns,
    selected: campaigns.find((row: any) => row.id === query.selectedId) || null,
    order: campaigns.map((row: any) => ({ kind: 'campaign', id: String(row.id) })),
    total: 2, campaignTotal: 2, page: 1, pageSize: 100, actionOptions: [] }),
  getCampaignConfig: (id: number) => campaigns.find((row: any) => row.id === id),
  getDesktopCampaignConfig: (id: number) => campaigns.find((row: any) => row.id === id),
  listCampaignDetailsByCampaign: (id: number) => id === 91 ? (fixture.state.emptyFound ? [] : details) : []
}
window.electronAPI = new Proxy(original, { get(target, key: string) {
  return key in handlers ? async (...args: any[]) => handlers[key](...args) : Reflect.get(target, key)
} })
fixture.store.setState({ campaigns, campaignConfigs: Object.fromEntries(campaigns.map((row: any) => [row.id, row])),
  campaignActions: [
    { id: 'tiktok_search', name: 'TikTok - Tìm kiếm & tương tác', flatformType: 'tiktok', isActive: true, isDelete: false },
    { id: 'tiktok_comment_seeding', name: 'TikTok - Comment seeding', flatformType: 'tiktok', isActive: true, isDelete: false }
  ]
})
