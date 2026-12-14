#!/usr/bin/env node
// Bài kiểm dịch vụ Copy từ nguồn (src/main/services/listingSourceService.ts) chạy mã thật của dịch vụ + phần chung (shared), giả: bộ đọc trang
// (listingLinkReader), AI đọc tin, thư viện media, sổ nguồn V748 (listingSourceRepository, làm theo luật của hàm DB), chiến dịch.
//   node scripts/listing-post/source-service-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { build, buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
let pass = 0
let fail = 0
async function check(name, fn) {
  try { await fn(); pass += 1 } catch (error) { fail += 1; console.log('FAIL', name); console.log(error && error.stack || error) }
}

// ---- Bản giả các module (đọc trạng thái ở globalThis.__S do bài kiểm đặt) ----
const STUBS = {
  currentUser: `exports.requireCurrentUser = () => globalThis.__S.user; exports.getCurrentUser = () => globalThis.__S.user`,
  supabaseClient: `exports.getSupabaseClient = () => ({ from(table) {
    const q = { filters: {}, select() { return q }, eq(k, v) { q.filters[k] = v; return q },
      then(resolve) { const S = globalThis.__S; const count = S.inputRows.filter(r => r.campaignId === q.filters.campaign_id && r.uid === q.filters.uid).length; return Promise.resolve({ count, error: null }).then(resolve) } }
    return q } })`,
  campaignRepository: `
    exports.createCampaign = async input => { const S = globalThis.__S; const id = ++S.seq; S.campaigns.push({ id, account_id: input.accountId, action_id: input.actionId, status: input.status, extra_settings: input.extraSettings, name: input.name, note: input.note }); return { id } }
    exports.createCampaignInputDataBatch = async rows => { globalThis.__S.inputRows.push(...rows) }
    exports.reopenCompletedCampaignAfterInputInsert = async (id) => { const S = globalThis.__S; S.reopened.push(id); const c = S.campaigns.find(x => x.id === id); if (c) c.status = 'chờ xử lý' }
    exports.getCampaign = async id => { const c = globalThis.__S.campaigns.find(x => x.id === id); return c ? { id: c.id, actionId: c.action_id, extraSettings: c.extra_settings } : null }`,
  mediaFileRepository: `exports.uploadMediaClipboardImages = async inputs => { const S = globalThis.__S; S.uploads.push(inputs.map(i => i.name)); return { files: inputs.map((i, n) => ({ originalName: i.name, cloudUrl: 'https://kho.test/' + (++S.seq) + '.jpg', localPath: null, mimeType: 'image/jpeg', sizeBytes: 1000 })), failures: [] } }`,
  listingPostRepository: `const shared = require(${JSON.stringify(path.join(os.tmpdir(), 'listing-source-shared.cjs'))})
    exports.getListingSiteSpecs = () => { const out = {}; for (const s of shared.LISTING_SITES_READY) out[s] = shared.DEFAULT_LISTING_SITE_SPECS[s]; return out }
    class ListingPostError extends Error { constructor(code, m) { super(m); this.code = code } }
    exports.ListingPostError = ListingPostError`,
  listingLinkReader: `
    class ListingLinkError extends Error {}
    exports.ListingLinkError = ListingLinkError
    exports.readListingSourceList = async (url, signal) => { const S = globalThis.__S; S.listReads++; if (S.listError) throw new ListingLinkError(S.listError); return { site: 'batdongsan', entries: S.list } }
    exports.readListingLink = async ({ url }, signal) => { const S = globalThis.__S; S.opened.push(url); const r = S.pages[url]; if (!r) throw new Error('mất mạng'); return { url, site: 'batdongsan', title: r.title, text: r.text || 'Mô tả: x', description: r.description, posted: r.posted, images: (r.images || []).map((k, i) => ({ name: 'Ảnh ' + (i + 1) + '.jpg', dataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(400), kind: k })), skippedImages: 0 } }`,
  listingPostAiService: `exports.runListingAiTurn = async (request) => { const S = globalThis.__S; S.aiCalls.push(request); const url = request.sources[0].text; const page = Object.values(S.pages).find(p => p.title && request.draft.fields.title && p.title === request.draft.fields.title.value) || {}
    return { read: { facts: [], siteFacts: page.siteFacts || [], images: (page.images || []).map((kind, i) => ({ index: i + 1, kind, note: '' })), notListing: !!page.notListing },
      coordinator: { updates: Object.entries(page.fields || {}).map(([field, value]) => ({ field, value, source: 'Link' })), title: 'AI không được đổi tiêu đề', description: 'AI không được đổi mô tả', items: [], status: 'ready' } } }`,
  listingPostService: `
    class ListingSaveError extends Error {}
    exports.ListingSaveError = ListingSaveError
    exports.loadTargetAccounts = async targets => { const m = new Map(); for (const t of targets) m.set(t.accountId, { id: t.accountId, name: 'TK ' + t.accountId }); return m }
    exports.readGroupCampaigns = async groupId => globalThis.__S.campaigns.filter(c => c.extra_settings && c.extra_settings.listingPost && c.extra_settings.listingPost.groupId === groupId)
    exports.removeCampaigns = async ids => { const S = globalThis.__S; S.campaigns = S.campaigns.filter(c => !ids.includes(c.id)) }
    exports.resumeListingCampaign = async (id) => { const S = globalThis.__S; S.resumed.push(id); const c = S.campaigns.find(x => x.id === id); if (c) c.status = 'chờ xử lý'; return true }`,
  // Sổ nguồn V748 trong bộ nhớ: theo luật của aka_agent_listing_source_v1 (khoá tin trùng trả tin cũ, giữ chỗ lượt, tin gốc cho review / queued).
  listingSourceRepository: `
    class ListingSourceLeaseLost extends Error { constructor() { super('Lượt lấy tin đã hết giữ chỗ.') } }
    exports.ListingSourceLeaseLost = ListingSourceLeaseLost
    const S = () => globalThis.__S
    exports.seenListingSourceKeys = async (sourceId, keys) => new Set(S().items.filter(i => i.sourceId === sourceId && keys.includes(i.key)).map(i => i.key))
    exports.saveListingSourceItem = async input => {
      const s = S()
      if (s.leaseLostAfter !== null && s.itemSaves >= s.leaseLostAfter) throw new ListingSourceLeaseLost()
      s.itemSaves++
      const found = s.items.find(i => i.sourceId === input.sourceId && i.key === input.key)
      if (found) return { item: found, existing: true }
      let listingPostId = null
      if (input.status === 'review' || input.status === 'queued') { listingPostId = 1000 + (++s.seq); s.listings[listingPostId] = { draft: input.listing, media: input.media } }
      const item = { id: ++s.seq, sourceId: input.sourceId, key: input.key, url: input.url, status: input.status, reason: input.reason || null, title: input.title || '',
        listingPostId, targets: input.targets || [], siteIssues: input.siteIssues || {}, createdAt: new Date().toISOString() }
      s.items.push(item)
      if (input.rotation) s.source.rotation = input.rotation
      return { item, existing: false }
    }
    exports.finishListingSourceRun = async (sourceId, runToken, result) => { S().finished.push(result); return null }
    exports.listListingSourceItems = async (sourceId, statuses, limit) => S().items.filter(i => i.sourceId === sourceId && (!statuses || statuses.includes(i.status))).slice(0, limit)
    exports.markListingSourceItem = async (itemId, status) => { const i = S().items.find(x => x.id === itemId); if (!i || i.status !== 'review') return { ok: false, reason: 'not_review', item: null }; i.status = status; return { ok: true, reason: null, item: i } }
    exports.getListingSource = async q => S().source && (q.id === S().source.id || q.groupId === S().source.groupId) ? S().source : null
    exports.saveListingSourceRow = async input => { const s = S(); s.saveRows.push(input); s.source = s.source && s.source.groupId === input.groupId ? s.source : { id: 7, groupId: input.groupId, settings: input.settings, active: true, nextRunAt: null, lastRunAt: null, lastResult: null, todayTaken: 0, rotation: {}, createdAt: '' }; return { source: s.source, existing: false } }
    exports.updateListingSource = async (id, patch) => { const s = S(); if (patch.settings) s.source.settings = patch.settings; if (typeof patch.active === 'boolean') s.source.active = patch.active; return s.source }
    exports.runListingSourceNow = async id => ({ ok: true, reason: null })
    exports.dueListingSources = async () => ({ items: [], nextAt: null })`
}

async function load() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-source-service-'))
  buildSync({ entryPoints: [path.join(ROOT, 'src/shared/listingPost.ts')], bundle: true, platform: 'node', format: 'cjs',
    outfile: path.join(os.tmpdir(), 'listing-source-shared.cjs'), logLevel: 'error' })
  const entry = path.join(dir, 'entry.ts')
  fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/main/services/listingSourceService.ts'))}
export * as shared from ${JSON.stringify(path.join(ROOT, 'src/shared/listingPost.ts'))}
export * as source from ${JSON.stringify(path.join(ROOT, 'src/shared/listingSource.ts'))}
`)
  const out = path.join(dir, 'bundle.cjs')
  const names = Object.keys(STUBS)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error', external: [path.join(os.tmpdir(), 'listing-source-shared.cjs')],
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: new RegExp(`(^|/)(${names.join('|')})$`) }, args => {
        if (!args.importer.includes('/src/main/services/listingSourceService.ts')) return undefined
        return { path: args.path.split('/').pop(), namespace: 'stub' }
      })
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ loader: 'js', contents: STUBS[args.path] }))
    } }] })
  return require(out)
}

let M
const DAY = Date.parse('2026-12-09T03:00:00Z') // 10:00 giờ Việt Nam
const GROUP = '11111111-1111-4111-8111-111111111111'

const FULL = { deal: 'Bán', propertyType: 'Nhà riêng', province: 'Hồ Chí Minh', district: 'Quận 7', oldWard: 'Phường Tân Phong', ward: 'Phường Tân Hưng',
  street: 'Nguyễn Thị Thập', houseNumber: '12/3', area: '62,5', width: '4', length: '15,5', price: '8,5 tỷ', priceUnit: 'Tổng giá', legal: 'Sổ hồng',
  bedrooms: '4', bathrooms: '3', floors: '3', direction: 'Đông Nam', furniture: 'Đầy đủ', roadWidth: '6', frontage: '4' }
const LONG_TITLE = 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng, giá tốt cho khách thiện chí'
const DESC = 'Nhà hẻm xe hơi đường Nguyễn Thị Thập, Quận 7. Diện tích 62m2, ngang 4m dài 15,5m, 1 trệt 2 lầu, 4 phòng ngủ, 3 vệ sinh. Sổ hồng riêng.'
  + ' Hẻm trước nhà rộng 6m, xe hơi vào tận cửa, gần chợ Tân Mỹ, trường học, bệnh viện. Khu dân cư an ninh, yên tĩnh, thuận tiện đi lại về trung tâm.'
const bds = n => `https://batdongsan.com.vn/ban-nha-rieng-quan-7-pr4567890${n}`
const page = (n, extra = {}) => ({ title: `${LONG_TITLE} ${n}`, description: DESC, posted: DAY - 3600_000, images: ['photo', 'unusable', 'info', 'photo'], fields: FULL, ...extra })

function settings(extra = {}) {
  return {
    url: 'https://batdongsan.com.vn/nha-moi-gioi/nguyen-van-a-pb123456', site: 'batdongsan',
    targets: [{ site: 'batdongsan', accountId: 11 }, { site: 'batdongsan', accountId: 12 }, { site: 'alonhadat', accountId: 21 }],
    mode: 'review', perRun: 3, perDay: 4, times: ['08:00'],
    siteSettings: { batdongsan: { packageCode: 'normal', days: null, maxFeeVnd: 0, posterType: null }, alonhadat: { packageCode: 'normal', days: null, maxFeeVnd: null, posterType: null } },
    ...extra
  }
}

function reset(extra = {}) {
  const st = settings(extra.settings || {})
  globalThis.__S = {
    user: { webPostEnabled: true, webPostAutoPost: !!extra.autoPost, staffId: 5 }, seq: 0, campaigns: [], inputRows: [], reopened: [], resumed: [], uploads: [],
    items: [], listings: {}, finished: [], saveRows: [], opened: [], aiCalls: [], listReads: 0, listError: null, leaseLostAfter: null, itemSaves: 0,
    list: [], pages: {},
    source: { id: 7, groupId: GROUP, settings: st, active: true, nextRunAt: null, lastRunAt: null, lastResult: null, todayTaken: 0, rotation: {}, createdAt: '' }
  }
  // Chiến dịch của nhóm (như lúc lưu nguồn).
  for (const t of st.targets) globalThis.__S.campaigns.push({ id: 500 + t.accountId, account_id: t.accountId, action_id: M.shared.listingPostActionId(t.site),
    status: 'tạm dừng', note: M.LISTING_SOURCE_CAMPAIGN_NOTE, extra_settings: { listingPost: { site: t.site, groupId: GROUP, listingPostId: 0, source: true } } })
  return globalThis.__S
}
const due = S => ({ ...S.source, runToken: 'tok' })
const run = (S, now = DAY) => M.runListingSourceOnce(due(S), new AbortController().signal, () => now)

async function main() {
  M = await load()
  await check('lượt lấy tin: mọi tin chưa lấy (kể cả tin cũ), bỏ tin đã lấy; giữ chờ duyệt; bỏ qua tin không phải tin / thiếu thông tin; dừng ở số tin mỗi lượt', async () => {
    const S = reset()
    S.items.push({ id: 99, sourceId: 7, key: 'batdongsan:45678903', status: 'approved', targets: [] })
    S.list = [
      { url: bds(1), posted: 'hôm nay' }, { url: bds(2), posted: 'hôm qua' }, { url: bds(3), posted: '2 giờ trước' }, { url: bds(4), posted: null },
      { url: bds(5), posted: '3 ngày trước' }, { url: bds(6), posted: 'hôm nay' }, { url: bds(7), posted: 'hôm nay' }, { url: 'https://batdongsan.com.vn/tin-tuc/abc', posted: 'hôm nay' }
    ]
    S.pages = {
      [bds(1)]: page(1),
      [bds(2)]: page(2, { notListing: true }),
      [bds(4)]: page(4, { fields: { deal: 'Bán', province: 'Hồ Chí Minh' } }),
      [bds(5)]: page(5, { images: ['photo', 'info'] }), // 1 ảnh: thiếu ảnh cho Batdongsan (ít nhất 3), Alonhadat vẫn đăng được
      [bds(6)]: page(6),
      [bds(7)]: page(7)
    }
    const r = await run(S)
    assert.equal(r.error, null)
    assert.equal(r.listed, 7, 'link không phải tin bị bỏ')
    assert.equal(r.fresh, 6, 'bỏ tin đã lấy')
    assert.deepEqual(S.opened, [bds(1), bds(2), bds(4), bds(5), bds(6)], 'giữ thứ tự trang (có tin không ghi ngày); dừng sau 3 tin lấy được (1, 5, 6)')
    assert.deepEqual({ taken: r.taken, review: r.review, queued: r.queued, skipped: r.skipped }, { taken: 3, review: 3, queued: 0, skipped: 2 })
    const byKey = k => S.items.find(i => i.key === `batdongsan:4567890${k}`)
    assert.equal(byKey(2).status, 'skipped'); assert.equal(byKey(2).reason, M.source.LISTING_SOURCE_TEXT.notListing); assert.equal(byKey(2).listingPostId, null)
    assert.equal(byKey(4).status, 'skipped'); assert.equal(byKey(4).reason, M.source.LISTING_SOURCE_TEXT.noSiteFits)
    assert.ok(byKey(4).siteIssues.batdongsan && byKey(4).siteIssues.alonhadat, JSON.stringify(byKey(4).siteIssues))
    for (const k of [1, 5, 6]) assert.equal(byKey(k).status, 'review')
    // Chia tài khoản Batdongsan lần lượt; tin 5 thiếu ảnh nên chỉ Alonhadat (không đòi ảnh).
    assert.deepEqual(byKey(1).targets.map(t => [t.site, t.accountId, t.campaignId]), [['batdongsan', 11, 511], ['alonhadat', 21, 521]])
    assert.deepEqual(byKey(5).targets.map(t => t.site), ['alonhadat'])
    assert.ok(byKey(5).siteIssues.batdongsan, 'lý do không đăng Batdongsan')
    assert.deepEqual(byKey(6).targets.map(t => [t.site, t.accountId]), [['batdongsan', 12], ['alonhadat', 21]])
    assert.deepEqual(S.source.rotation, { batdongsan: 2, alonhadat: 3 })
    // Tin gốc: tiêu đề / mô tả của nguồn (khách), không phải chữ AI viết; ảnh nhà + ảnh có dấu, bỏ ảnh giấy tờ.
    const listing = S.listings[byKey(1).listingPostId]
    assert.equal(listing.draft.fields.title.value, `${LONG_TITLE} 1`)
    assert.equal(listing.draft.fields.title.source.kind, 'user')
    assert.equal(listing.draft.fields.description.value, DESC)
    assert.equal(listing.draft.fields.propertyType.value, 'house', 'ô AI đọc được điền vào tin gốc')
    assert.deepEqual(S.uploads[0], ['Ảnh 1.jpg', 'Ảnh 2.jpg', 'Ảnh 4.jpg'])
    assert.equal(listing.draft.photos.length, 3)
    assert.ok(listing.draft.photos.every(p => p.cloudUrl.startsWith('https://kho.test/')))
    // Tiêu đề dài hơn giới hạn của trang: tin gốc giữ nguyên, giá trị riêng của từng trang đã cắt cho vừa.
    const fit = listing.draft.siteOverrides || {}
    assert.ok(fit.batdongsan?.title && fit.batdongsan.title.length <= 99 && LONG_TITLE.startsWith(fit.batdongsan.title.slice(0, 40)), JSON.stringify(fit))
    assert.ok(fit.alonhadat?.title && fit.alonhadat.title.length <= 90 && !/[\s,]$/.test(fit.alonhadat.title), JSON.stringify(fit))
    // Chờ duyệt: chưa thêm data vào chiến dịch.
    assert.equal(S.inputRows.length, 0)
    assert.equal(S.finished.length, 1)
    assert.deepEqual(S.finished[0], r)
  })
  await check('lượt sau: tin đã lấy / đã bỏ qua không mở lại; còn 1 tin trong giới hạn ngày', async () => {
    const S = globalThis.__S
    S.source.todayTaken = 3
    S.opened = []
    const r = await run(S)
    assert.deepEqual(S.opened, [bds(7)])
    assert.equal(r.taken, 1)
    S.source.todayTaken = 4
    S.opened = []
    S.list.push({ url: bds(0), posted: 'hôm nay' })
    S.pages[bds(0)] = page(0)
    const r2 = await run(S)
    assert.equal(r2.taken, 0)
    assert.deepEqual(S.opened, [], 'đủ số tin mỗi ngày thì không mở tin nào')
  })
  await check('mới nhất trước (trang ghi lúc đăng mọi tin); tin không đọc được không ghi sổ, lượt sau thử lại', async () => {
    const S = reset({ settings: { perRun: 2 } })
    S.list = [{ url: bds(1), posted: '3 ngày trước' }, { url: bds(2), posted: 'hôm nay' }, { url: bds(3), posted: '2 giờ trước' }, { url: bds(4), posted: '09/12/2025' }]
    S.pages = { [bds(1)]: page(1), [bds(3)]: page(3), [bds(4)]: page(4) }
    const r = await run(S)
    assert.deepEqual(S.opened, [bds(2), bds(3), bds(1)], 'tin 2 lỗi đọc; lấy 3 rồi 1 (cũ hơn), tin năm ngoái chưa tới lượt')
    assert.equal(r.taken, 2)
    assert.ok(!S.items.some(i => i.key === 'batdongsan:45678902'))
    S.opened = []
    S.pages[bds(2)] = page(2)
    await run(S)
    assert.deepEqual(S.opened, [bds(2), bds(4)], 'lượt sau thử lại tin 2')
  })
  await check('Tự đăng: tin vào hàng đăng ngay (data listing:<mã> từng chiến dịch, bật chạy khi hệ thống có tự đăng), không thêm trùng', async () => {
    const S = reset({ settings: { mode: 'auto', perRun: 2 }, autoPost: true })
    S.campaigns.find(c => c.id === 521).status = 'hoàn thành'
    S.list = [{ url: bds(1), posted: 'hôm nay' }, { url: bds(2), posted: 'hôm nay' }]
    S.pages = { [bds(1)]: page(1), [bds(2)]: page(2) }
    const r = await run(S)
    assert.deepEqual({ taken: r.taken, queued: r.queued, review: r.review }, { taken: 2, queued: 2, review: 0 })
    const items = S.items.filter(i => i.status === 'queued')
    assert.equal(items.length, 2)
    const rows = S.inputRows.map(x => [x.campaignId, x.uid])
    assert.deepEqual(rows, [[511, `listing:${items[0].listingPostId}`], [521, `listing:${items[0].listingPostId}`], [512, `listing:${items[1].listingPostId}`], [521, `listing:${items[1].listingPostId}`]])
    assert.ok(S.inputRows.every(x => x.status === 'chờ xử lý'))
    assert.deepEqual(S.resumed, [511, 512], 'chiến dịch tạm dừng bật chạy')
    assert.deepEqual(S.reopened, [521], 'chiến dịch hoàn thành mở lại một lần (lần sau đã "chờ xử lý")')
  })
  await check('Tự đăng: chiến dịch tạm dừng vì lỗi (hoặc khách tự tạm dừng) không bị bật lại; tin mới nằm chờ tới khi khách bấm Tiếp tục', async () => {
    const S = reset({ settings: { mode: 'auto', perRun: 1 }, autoPost: true })
    S.campaigns.find(c => c.id === 511).note = 'Tin chưa đủ thông tin để đăng lên trang (WP06): … Sửa tin rồi bấm Tiếp tục'
    S.campaigns.find(c => c.id === 521).note = null
    S.list = [{ url: bds(1), posted: 'hôm nay' }]
    S.pages = { [bds(1)]: page(1) }
    await run(S)
    assert.deepEqual(S.inputRows.map(x => x.campaignId), [511, 521], 'vẫn thêm data')
    assert.deepEqual(S.resumed, [], 'không bật lại')
  })
  await check('Tự đăng khi hệ thống chưa bật tự đăng: thêm data, không bật chiến dịch', async () => {
    const S = reset({ settings: { mode: 'auto', perRun: 1 }, autoPost: false })
    S.list = [{ url: bds(1), posted: 'hôm nay' }]
    S.pages = { [bds(1)]: page(1) }
    await run(S)
    assert.equal(S.inputRows.length, 2)
    assert.deepEqual(S.resumed, [])
  })
  await check('tin nguồn có SĐT, có diện tích đất: bỏ SĐT khi đăng lên Alonhadat và Batdongsan (trang chặn số chưa xác thực), giữ ở Mua Bán, điền Diện tích đất cho Mua Bán', async () => {
    const S = reset({ settings: { targets: [{ site: 'batdongsan', accountId: 11 }, { site: 'alonhadat', accountId: 21 }, { site: 'muaban', accountId: 31 }],
      siteSettings: { batdongsan: { packageCode: 'normal', days: null, maxFeeVnd: 0, posterType: null }, alonhadat: { packageCode: 'normal', days: null, maxFeeVnd: null, posterType: null } } } })
    const desc = DESC + ' Liên hệ chính chủ 0909.123.456 để xem nhà.'
    S.list = [{ url: bds(1), posted: 'hôm nay' }]
    S.pages = { [bds(1)]: page(1, { description: desc, text: 'Diện tích đất: 62,5 m²\nMô tả: ' + desc,
      siteFacts: [{ field: 'landArea', value: '62,5', source: 'Batdongsan', quote: 'Diện tích đất: 62,5 m²' }] }) }
    const r = await run(S)
    assert.equal(r.taken, 1)
    const listing = S.listings[S.items[0].listingPostId]
    const over = listing.draft.siteOverrides
    assert.ok(!/0909/.test(over.alonhadat.description), 'Alonhadat: bỏ SĐT')
    assert.match(over.alonhadat.description, /Liên hệ chính chủ để xem nhà\./)
    assert.ok(over.batdongsan && !/0909/.test(over.batdongsan.description), 'Batdongsan chặn số chưa xác thực trong nội dung: bỏ SĐT')
    assert.ok(!over.muaban.description, 'Mua Bán cho SĐT ở mô tả: giữ nguyên tin gốc')
    assert.match(listing.draft.fields.description.value, /0909\.123\.456/, 'tin gốc giữ nguyên')
    assert.equal(over.muaban.landArea, 62.5)
    assert.equal(S.items[0].siteIssues.muaban, undefined, JSON.stringify(S.items[0].siteIssues))
    assert.deepEqual(S.items[0].targets.map(t => t.site).sort(), ['alonhadat', 'batdongsan', 'muaban'])
  })
  await check('tin nguồn thiếu ô riêng của trang (không có dữ kiện AI): không đăng lên trang đó, lý do không có đuôi "Nhập ở phần…"', async () => {
    const S = reset({ settings: { targets: [{ site: 'batdongsan', accountId: 11 }, { site: 'muaban', accountId: 31 }],
      siteSettings: { batdongsan: { packageCode: 'normal', days: null, maxFeeVnd: 0, posterType: null } } } })
    S.list = [{ url: bds(1), posted: 'hôm nay' }]
    S.pages = { [bds(1)]: page(1, { siteFacts: [{ field: 'landArea', value: '62,5', source: 'Batdongsan', quote: 'Diện tích đất: 62,5 m²' }] }) }
    await run(S)
    assert.equal(S.items[0].siteIssues.muaban, 'Mua Bán cần Diện tích đất (m²).', 'trích dẫn không có trong tin nguồn thì không điền')
    assert.deepEqual(S.items[0].targets.map(t => t.site), ['batdongsan'])
  })
  await check('khách đã xoá hết chiến dịch của nguồn: thôi lấy tin (tắt nguồn), không đọc trang', async () => {
    const S = reset()
    S.campaigns = []
    S.list = [{ url: bds(1), posted: 'hôm nay' }]
    S.pages = { [bds(1)]: page(1) }
    const r = await run(S)
    assert.equal(S.listReads, 0)
    assert.equal(S.source.active, false)
    assert.equal(r.taken, 0)
    assert.equal(S.finished.length, 1)
  })
  await check('đọc trang nguồn lỗi: ghi câu lỗi vào kết quả lượt', async () => {
    const S = reset()
    S.listError = 'Trang đang đòi xác minh (Cloudflare).'
    const r = await run(S)
    assert.equal(r.error, 'Trang đang đòi xác minh (Cloudflare).')
    assert.equal(S.finished.length, 1)
  })
  await check('hết giữ chỗ giữa lượt: dừng, không ghi kết quả lượt (lượt khác đang giữ)', async () => {
    const S = reset()
    S.leaseLostAfter = 1
    S.list = [{ url: bds(1), posted: 'hôm nay' }, { url: bds(2), posted: 'hôm nay' }]
    S.pages = { [bds(1)]: page(1), [bds(2)]: page(2) }
    const r = await run(S)
    assert.equal(S.items.length, 1)
    assert.equal(S.finished.length, 0)
    assert.equal(r.error, null)
  })
  await check('huỷ (thoát app / đăng xuất): ném lỗi huỷ, không ghi kết quả', async () => {
    const S = reset()
    S.list = [{ url: bds(1), posted: 'hôm nay' }]
    S.pages = { [bds(1)]: page(1) }
    const controller = new AbortController()
    controller.abort(new Error('dừng'))
    await assert.rejects(() => M.runListingSourceOnce(due(S), controller.signal, () => DAY))
    assert.equal(S.finished.length, 0)
  })
  await check('duyệt: thêm data vào chiến dịch được giao rồi đánh dấu đã duyệt; bỏ: chỉ đánh dấu', async () => {
    const S = reset({ settings: { perRun: 3, perDay: 3 }, autoPost: true })
    S.list = [1, 2, 3].map(n => ({ url: bds(n), posted: 'hôm nay' }))
    S.pages = { [bds(1)]: page(1), [bds(2)]: page(2), [bds(3)]: page(3) }
    await run(S)
    const review = S.items.filter(i => i.status === 'review')
    assert.equal(review.length, 3)
    const a = await M.decideListingSourceItems({ sourceId: 7, itemIds: [review[0].id, review[1].id], decision: 'approve' })
    assert.deepEqual(a, { done: 2, failed: 0 })
    assert.deepEqual(review.slice(0, 2).map(i => i.status), ['approved', 'approved'])
    assert.equal(S.inputRows.length, 4)
    const again = await M.decideListingSourceItems({ sourceId: 7, itemIds: [review[0].id], decision: 'approve' })
    assert.deepEqual(again, { done: 0, failed: 0 }, 'tin đã duyệt không còn trong hàng chờ')
    assert.equal(S.inputRows.length, 4)
    const b = await M.decideListingSourceItems({ sourceId: 7, itemIds: [review[2].id], decision: 'reject' })
    assert.deepEqual(b, { done: 1, failed: 0 })
    assert.equal(review[2].status, 'rejected')
    assert.equal(S.inputRows.length, 4)
  })
  await check('lưu nguồn: mỗi tài khoản một chiến dịch tạm dừng (Copy từ nguồn, chưa có tin); lưu lại không tạo trùng; cài đặt đăng thiếu thì chặn', async () => {
    const S = reset()
    S.campaigns = []
    S.source = null
    const request = { requestId: '22222222-2222-4222-8222-222222222222', groupId: '33333333-3333-4333-8333-333333333333', settings: settings() }
    const r = await M.saveListingSource(request)
    assert.equal(r.campaigns.length, 3)
    assert.ok(r.campaigns.every(c => c.created))
    for (const c of S.campaigns) {
      assert.equal(c.status, 'tạm dừng')
      assert.equal(c.extra_settings.listingPost.source, true)
      assert.equal(c.extra_settings.listingPost.listingPostId, 0)
      assert.equal(c.extra_settings.listingPost.groupId, request.groupId)
      assert.ok(c.name.includes('Copy từ Batdongsan'), c.name)
    }
    assert.ok(M.source.isListingSourceCampaignSettings(S.campaigns[0].extra_settings.listingPost))
    const run2 = await M.saveListingSource(request)
    assert.ok(run2.campaigns.every(c => !c.created))
    assert.equal(S.campaigns.length, 3)
    // Batdongsan tính phí: thiếu phí tối đa thì chặn.
    const missingFee = settings({ siteSettings: { batdongsan: { packageCode: 'normal', days: null, maxFeeVnd: null, posterType: null } } })
    await assert.rejects(() => M.saveListingSource({ ...request, requestId: '44444444-4444-4444-8444-444444444444', groupId: '55555555-5555-4555-8555-555555555555', settings: missingFee }))
  })
  await check('kiểm nguồn: đếm tin, đọc thử tin mới nhất và kiểm từng trang (không ghi gì)', async () => {
    const S = reset()
    S.list = [{ url: bds(1), posted: 'hôm qua' }, { url: bds(2), posted: 'hôm nay' }, { url: bds(3), posted: '2 giờ trước' }]
    S.pages = { [bds(2)]: page(2, { images: ['photo'] }) }
    const r = await M.checkListingSource({ url: settings().url, targets: settings().targets, siteSettings: settings().siteSettings }, new AbortController().signal, DAY)
    assert.equal(r.listed, 3)
    assert.equal(r.sample.url, bds(2), 'tin mới nhất')
    assert.equal(r.sample.photos, 1)
    assert.deepEqual(r.sample.sites.map(s => [s.site, s.ok]), [['batdongsan', false], ['alonhadat', true]], JSON.stringify(r.sample.sites))
    assert.ok(r.sample.sites[0].issues.length)
    assert.equal(S.items.length, 0)
    assert.equal(S.uploads.length, 0, 'kiểm nguồn không tải ảnh lên')
  })

  console.log(`listing-post source service: ${pass} đạt, ${fail} hỏng`)
  if (fail) process.exit(1)
}
main().catch(error => { console.error(error); process.exit(1) })
