// Real CampaignPanel/store; extend the isolated fixture without network or production data.
import './campaign-data-sort-ui-smoke'

const fixture = (window as any).sortSmoke
const original = window.electronAPI
const campaigns = fixture.store.getState().campaigns.map((campaign: any) => ({
  ...campaign,
  actionId: campaign.id === 91 ? 'facebook_find_data_search' : 'facebook_find_data_group'
}))
const groupUrl = 'https://www.facebook.com/groups/12345678901234567890/'
const firstRunAt = '2026-09-27T12:40:57.000Z'
const secondRunAt = '2026-09-27T12:52:53.000Z'
const details = [
  { id: 1, campaignId: 91, accountId: 41, createdAt: firstRunAt, data: {
    groupUrl: 'hải hậu', searchKeyword: 'hải hậu',
    phones: ['0901234567'], uids: ['12345678901234567890'],
    facebookGroups: [
      { url: groupUrl.slice(0, -1), name: '', memberCount: '651', postsPerDay: 2, privacy: 'Private', keyword: 'hải hậu' },
      { url: 'https://www.facebook.com/groups/missing', name: '=Tên nhóm', memberCount: null, postsPerDay: '', privacy: '' },
      { url: 'https://www.facebook.com/groups/zero', name: 'Số không', memberCount: 0, postsPerDay: 0, privacy: 'Private' },
      { url: 'https://www.facebook.com/groups/zero-string', name: 'Số không dạng chuỗi', postsPerDay: '0' },
      { url: 'https://www.facebook.com/groups/filled', name: 'Bổ sung số liệu', postsPerDay: 0 },
      // Block cũ, tài khoản giao diện tiếng Anh: tên dính tiền tố, số bài 0.
      { url: 'https://www.facebook.com/groups/english', name: 'Profile photo of Nhóm tiếng Anh', memberCount: 7500, postsPerDay: 0, privacy: 'Công khai', keyword: 'hải hậu' },
      // Kết quả đã lưu đủ trường thêm (block mới): giữ nguyên, không trộn thẻ log.
      { url: 'https://www.facebook.com/groups/stored', name: 'Đã lưu đủ', memberCount: 500, postsPerDay: 4, privacy: 'Công khai',
        postsText: '4', joinState: 'not_joined', friendMemberCount: 3, cardVersion: 2 }
    ]
  } },
  { id: 2, campaignId: 91, accountId: 41, createdAt: secondRunAt, data: { groupUrl: 'ninh cường', searchKeyword: 'ninh cường', facebookGroups: [
    { url: groupUrl, name: 'Hải Minh - Hải Hậu', memberCount: 300, postsPerDay: 1, privacy: 'Public' },
    { url: 'https://www.facebook.com/groups/filled/', name: '', memberCount: 1200, postsPerDay: '5', privacy: 'Public' }
  ] } }
]
// Chiến dịch bật "Lấy thông tin quản trị viên của group": kết quả chạy mang admins / adminScan (block mới), đã lưu đủ trường thẻ.
const adminDetails = [
  { id: 4, campaignId: 91, accountId: 41, createdAt: firstRunAt, data: { groupUrl: 'đà nẵng', searchKeyword: 'đà nẵng', facebookGroups: [
    { url: 'https://www.facebook.com/groups/admins-listed/', name: 'Có quản trị viên', memberCount: 137000, postsPerDay: 90, privacy: 'Công khai', postsText: '90+',
      joinState: 'not_joined', cardVersion: 2, adminScan: 'listed', admins: [
        { uid: '100072022092879', name: 'Căn hộ cho thuê', url: 'https://www.facebook.com/canhodichvu43', role: 'admin', phones: ['0903221229'], emails: ['canhodn43@gmail.com'], profileRead: true },
        { uid: '100044882776478', name: 'Trần Mỹ Trinh', url: 'https://www.facebook.com/profile.php?id=100044882776478', role: 'admin', phones: [], emails: [], profileRead: true }] },
    { url: 'https://www.facebook.com/groups/admins-hidden/', name: 'Riêng tư chưa tham gia', memberCount: 284000, postsPerDay: 90, privacy: 'Riêng tư', postsText: '90+',
      joinState: 'not_joined', cardVersion: 2, adminScan: 'not_listed', admins: [] }
  ] } }
]
// Cách xem "Danh sách quản trị viên": hai lượt; group trùng giữa hai lượt (lượt sau không đọc lại quản trị viên), người quản trị hai group,
// group chưa đọc được, group Facebook không hiện.
const multiAdminDetails = [
  { id: 6, campaignId: 91, accountId: 41, createdAt: secondRunAt, data: { groupUrl: 'hội an', searchKeyword: 'hội an', facebookGroups: [
    { url: 'https://www.facebook.com/groups/admins-listed/', name: 'Có quản trị viên', memberCount: 137000, postsPerDay: 90, privacy: 'Công khai',
      postsText: '90+', joinState: 'not_joined', cardVersion: 2 },
    { url: 'https://www.facebook.com/groups/admins-second/', name: 'Nhóm thứ hai', memberCount: 4200, postsPerDay: 3, privacy: 'Riêng tư', postsText: '3',
      joinState: 'joined', cardVersion: 2, adminScan: 'listed', admins: [
        { uid: '100044882776478', name: 'Trần Mỹ Trinh', url: 'https://www.facebook.com/profile.php?id=100044882776478', phones: ['0912000111', '0912000222'], emails: [], profileRead: true },
        { uid: '100099900000001', name: 'Người chưa đọc', url: 'https://www.facebook.com/profile.php?id=100099900000001', phones: [], emails: [], profileRead: false }] },
    { url: 'https://www.facebook.com/groups/admins-failed/', name: 'Đọc lỗi', memberCount: 900, postsPerDay: 1, privacy: 'Công khai', postsText: '1',
      joinState: 'not_joined', cardVersion: 2, adminScan: 'failed', admins: [] }
  ] } },
  ...adminDetails
]
// Nhiều quản trị viên: 350 group × 10 người = 3.500 dòng, quá giới hạn vẽ bảng (1.000).
const hugeAdminDetails = [{ id: 7, campaignId: 91, accountId: 41, createdAt: firstRunAt, data: { groupUrl: 'lớn', searchKeyword: 'lớn',
  facebookGroups: Array.from({ length: 350 }, (_, g) => ({ url: `https://www.facebook.com/groups/huge-${g}/`, name: `Nhóm ${g}`, cardVersion: 2,
    adminScan: 'listed', admins: Array.from({ length: 10 }, (_, a) => ({ uid: String(100000000000000 + g * 10 + a), name: `Người ${g}-${a}`,
      url: `https://www.facebook.com/profile.php?id=${100000000000000 + g * 10 + a}`, phones: [], emails: [], profileRead: true })) })) } }]
const cards = [
  { key: 'facebook.com/groups/english', seenAt: firstRunAt, card: { name: 'Nhóm tiếng Anh', privacy: 'Công khai', memberCount: 7500,
    postsPerDay: 90, postsText: '90+', friendMemberCount: 2, joinState: 'not_joined' } },
  { key: 'facebook.com/groups/12345678901234567890', seenAt: secondRunAt, card: { privacy: 'Riêng tư', memberCount: 651,
    unreadPosts: 3, memberSince: '02/2026', friendMemberCount: 1, joinState: 'joined' } },
  { key: 'facebook.com/groups/stored', seenAt: secondRunAt, card: { postsPerDay: 9, postsText: '9', unreadPosts: 1,
    friendMemberCount: 8, joinState: 'joined' } }
]
const state = fixture.state
state.cardCalls = []
state.cardResult = 'ok'
const handlers: Record<string, any> = {
  getDesktopCampaignPage: (query: any) => ({ items: campaigns,
    selected: campaigns.find((row: any) => row.id === query.selectedId) || null,
    order: campaigns.map((row: any) => ({ kind: 'campaign', id: String(row.id) })),
    total: 2, campaignTotal: 2, page: 1, pageSize: 100, actionOptions: [] }),
  getCampaignConfig: (id: number) => campaigns.find((row: any) => row.id === id),
  getDesktopCampaignConfig: (id: number) => campaigns.find((row: any) => row.id === id),
  listCampaignDetailsByCampaign: (id: number) => id === 91 ? (state.adminDetails === 'huge' ? hugeAdminDetails : state.adminDetails === 'multi' ? multiAdminDetails : state.adminDetails ? adminDetails : details) : [{
    id: 3, campaignId: 92, accountId: 41, data: { phones: ['0901234567'], uids: ['12345678901234567890'],
      phoneProfiles: [{ phone: '0901234567', name: 'Người đăng', uid: '100000000000001', url: 'https://www.facebook.com/profile.php?id=100000000000001', source: 'post' }],
      uidProfiles: [{ uid: '12345678901234567890', name: '', url: '', source: 'mystery_source' }],
      groupMembers: [{ uid: '100000000000009', name: 'Thành viên mới', url: 'https://www.facebook.com/100000000000009' }] }
  }],
  // Nguồn data (V755): chỉ có khi bài kiểm bật state.sources (các ca cũ chạy như DB chưa có V755).
  findDataSourcesCall: async (request: any) => {
    state.sourceCalls = [...(state.sourceCalls || []), request]
    if (!state.sources) return { ok: true, data: null }
    const source = { id: 51, campaignId: 92, campaignName: 'Sort campaign 92', kind: 'post', containerKind: 'group', containerName: 'Nhóm Hải Hậu',
      containerUrl: 'https://www.facebook.com/groups/haihau', postUrl: 'https://www.facebook.com/groups/haihau/posts/9', commentUrl: '',
      authorName: 'Người đăng', authorUrl: 'https://www.facebook.com/profile.php?id=100000000000001', postContent: 'Cần thuê phòng gần chợ, gọi 0901234567',
      commentContent: '', contentTruncated: false, searchKeyword: 'thuê phòng', keywordFilter: '', aiPrompt: 'người cần thuê phòng', aiMatched: true,
      aiReason: 'Người viết đang tìm phòng', firstFoundAt: '2026-12-10T01:00:00.000Z', foundAt: '2026-12-10T01:00:00.000Z' }
    if (request.action === 'campaign_values') {
      return { ok: true, data: { items: request.values.filter((item: any) => item.kind === 'phone' && item.value === '0901234567')
        .map((item: any) => ({ kind: item.kind, value: item.value, total: 2, latest: source })) } }
    }
    if (request.action === 'campaign_detail') return { ok: true, data: { sources: [source, { ...source, id: 52, kind: 'comment', commentContent: 'Mình cũng cần' }], restricted: false } }
    return { ok: true, data: null }
  },
  getFoundFacebookGroupCards: async (request: any) => {
    state.cardCalls.push(request)
    if (state.holdCards) await new Promise(resolve => { state.releaseCards = resolve })
    if (state.cardResult === 'fail') return { ok: false, code: 'cards_unavailable', message: 'Chưa đọc được log chạy của chiến dịch.' }
    if (state.cardResult === 'throw') throw new Error('IPC closed')
    return { ok: true, data: { cards, scannedRows: 3, truncated: false } }
  }
}
window.electronAPI = new Proxy(original, { get(target, key: string) {
  return key in handlers ? async (...args: any[]) => handlers[key](...args) : Reflect.get(target, key)
} })
fixture.store.setState({ campaigns, campaignConfigs: Object.fromEntries(campaigns.map((row: any) => [row.id, row])),
  campaignActions: [
    { id: 'facebook_find_data_search', name: 'Tìm data bằng search', flatformType: 'facebook', isActive: true, isDelete: false },
    { id: 'facebook_find_data_group', name: 'Tìm data trong group', flatformType: 'facebook', isActive: true, isDelete: false }
  ]
})
