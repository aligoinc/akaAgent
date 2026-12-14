#!/usr/bin/env node
// Bài kiểm "Sửa một tin / cả nhóm" của Đăng tin BĐS (đợt 2, phương án docs/BDS_LISTING_POST_PLAN.md mục 3.8): chạy nguyên
// src/main/services/listingPostService.ts (saveListingPost, getListingGroup, updateListingPost) với DB / repository giả trong bộ nhớ,
// kèm hàm dựng form sửa của renderer (listingFormModel.ts). Kiểm: sửa một chiến dịch không đụng chiến dịch khác; sửa cả nhóm bỏ qua chiến
// dịch đã chạy tin / đang đăng; tạm dừng trước khi sửa rồi bật lại đúng trạng thái cũ; dòng data trỏ sang tin gốc mới; thêm trang vào
// nhóm; bấm Lưu lại không tạo trùng; từ chối đổi tài khoản / thêm trang khi sửa một chiến dịch.
// Không ra mạng, không cần DB.   node scripts/listing-post/edit-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { build } = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
const SHARED = path.join(ROOT, 'src/shared/listingPost.ts')
let pass = 0
let fail = 0
async function check(name, fn) {
  try { await fn(); pass += 1 } catch (error) { fail += 1; console.log('FAIL', name); console.log(error && error.stack || error) }
}

// Repository / DB giả: một module thay cho supabaseClient, currentUser, accountRepository, campaignRepository, listingPostRepository.
const FAKES = `
import { DEFAULT_LISTING_SITE_SPECS, LISTING_SITES_READY } from ${JSON.stringify(SHARED)}
const S: any = (globalThis as any).__fake = (globalThis as any).__fake || {}
export function reset() {
  S.campaigns = []; S.inputs = []; S.listings = []; S.calls = []; S.busy = new Set(); S.nextId = 100; S.nextInput = 500; S.reviews = []; S.reviewsError = false
  S.accounts = new Map([
    [11, { id: 11, name: 'BDS A', flatformType: 'web', webSite: 'batdongsan', isDelete: false }],
    [12, { id: 12, name: 'BDS B', flatformType: 'web', webSite: 'batdongsan', isDelete: false }],
    [21, { id: 21, name: 'Nhà Tốt A', flatformType: 'web', webSite: 'nhatot', isDelete: false }]
  ])
}
reset()
export class ListingPostError extends Error {}
export function requireCurrentUser() { return { staffId: 4, organizationId: 1, webPostEnabled: true, webPostAutoPost: true } }
export function getCurrentUser() { return requireCurrentUser() }
export async function getAccount(id: number) { return S.accounts.get(id) ?? null }
export function getListingSiteSpecs() { return Object.fromEntries(LISTING_SITES_READY.map(site => [site, (DEFAULT_LISTING_SITE_SPECS as any)[site]])) }
export async function listListingReviews(campaignIds: number[]) {
  if (S.reviewsError) throw new Error('mất mạng')
  return (S.reviews || []).filter((row: any) => campaignIds.includes(row.campaignId))
}
export async function createListingPost(input: any) {
  const found = S.listings.find((row: any) => row.requestId === input.requestId)
  if (found) return { id: found.id, groupId: found.groupId, existing: true }
  const row = { id: S.listings.length + 1, requestId: input.requestId, groupId: input.groupId, draft: input.draft, title: input.title }
  S.listings.push(row)
  return { id: row.id, groupId: row.groupId, existing: false }
}
const clone = (v: any) => JSON.parse(JSON.stringify(v))
const camel = (row: any) => row && ({ id: row.id, name: row.name, actionId: row.action_id, accountId: row.account_id, status: row.status, note: row.note,
  schedule: row.schedule, originalSchedule: row.original_schedule, extraSettings: clone(row.extra_settings), isDelete: row.is_delete, updatedAt: row.updated_at })
export async function createCampaign(c: any) {
  const row = { id: S.nextId++, name: c.name, action_id: c.actionId, account_id: c.accountId, status: c.status, note: c.note, schedule: c.schedule,
    original_schedule: c.originalSchedule, extra_settings: clone(c.extraSettings), is_delete: false, staff_id: 4, organization_id: 1, updated_at: 'u0' }
  S.campaigns.push(row); S.calls.push(['create', row.id])
  return camel(row)
}
export async function getCampaign(id: number) { return camel(S.campaigns.find((row: any) => row.id === id)) ?? null }
export async function deleteCampaign(id: number) { const row = S.campaigns.find((r: any) => r.id === id); if (row) row.is_delete = true; S.calls.push(['delete', id]) }
export async function updateCampaign(id: number, updates: any, requireEditReady = false) {
  const row = S.campaigns.find((r: any) => r.id === id && !r.is_delete)
  if (!row || (requireEditReady && row.status !== 'tạm dừng')) throw new Error('Chiến dịch đã thay đổi hoặc không còn sẵn sàng sửa.')
  if (updates.name !== undefined) row.name = updates.name
  if (updates.schedule !== undefined) row.schedule = updates.schedule
  if (updates.originalSchedule !== undefined) row.original_schedule = updates.originalSchedule
  if (updates.extraSettings !== undefined) row.extra_settings = clone(updates.extraSettings)
  row.updated_at = 'u' + S.calls.length
  S.calls.push(['update', id, requireEditReady])
  return camel(row)
}
export async function setDesktopCampaignStatusV2(id: number, accountId: number, status: string) {
  S.calls.push(['status', id, status])
  const row = S.campaigns.find((r: any) => r.id === id && r.account_id === accountId && !r.is_delete)
  if (!row) return { ok: false, reason: 'campaign_not_found' }
  if (S.busy.has(id) || row.status === 'đang chạy') return { ok: false, reason: 'runtime_busy' }
  if (row.status === 'hoàn thành') return { ok: false, reason: 'status_not_allowed' }
  row.status = status
  if (S.afterPause && status === 'tạm dừng') S.afterPause(id)
  return { ok: true, reason: 'ok' }
}
export async function createCampaignInputDataBatch(rows: any[]) {
  for (const r of rows) S.inputs.push({ id: S.nextInput++, campaign_id: r.campaignId, uid: r.uid, name: r.name, status: r.status, is_delete: false })
  S.calls.push(['insert', rows.map((r: any) => r.campaignId)])
  return rows.length
}
export async function updateCampaignInputData(id: number, updates: any) {
  const row = S.inputs.find((r: any) => r.id === id)
  Object.assign(row, updates.uid !== undefined ? { uid: updates.uid } : {}, updates.name !== undefined ? { name: updates.name } : {})
  S.calls.push(['input', row.campaign_id, id])
  return row
}
function query(table: string) {
  const filters: Array<(row: any) => boolean> = []
  let head = false
  const pick = (row: any, p: string) => p === 'extra_settings->listingPost->>groupId' ? row.extra_settings?.listingPost?.groupId : row[p]
  const q: any = {
    select(_cols: string, opts?: any) { head = !!opts?.head; return q },
    eq(p: string, v: any) { filters.push(row => String(pick(row, p)) === String(v)); return q },
    in(p: string, v: any[]) { filters.push(row => v.map(String).includes(String(row[p]))); return q },
    order() { return q }, limit() { return q },
    then(resolve: any) {
      const rows = (table === 'auto_campaigns' ? S.campaigns : S.inputs).filter((row: any) => filters.every(f => f(row)))
      return resolve(head ? { count: rows.length, error: null } : { data: clone(rows), error: null })
    }
  }
  return q
}
export function getSupabaseClient() { return { from: query } }
`

async function load() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-post-edit-'))
  fs.writeFileSync(path.join(dir, 'fakes.ts'), FAKES)
  const entry = path.join(dir, 'entry.ts')
  fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/main/services/listingPostService.ts'))}
export * as shared from ${JSON.stringify(SHARED)}
export * as model from ${JSON.stringify(path.join(ROOT, 'src/renderer/src/components/ListingPost/listingFormModel.ts'))}
export * as fake from ${JSON.stringify(path.join(dir, 'fakes.ts'))}
`)
  const out = path.join(dir, 'bundle.cjs')
  const fakePath = path.join(dir, 'fakes.ts')
  await build({
    entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error',
    plugins: [{ name: 'fakes', setup(b) {
      b.onResolve({ filter: /(\/data\/supabaseClient|\/data\/currentUser|\/repositories\/accountRepository|\/repositories\/campaignRepository|\/repositories\/listingPostRepository)$/ },
        () => ({ path: fakePath }))
    } }]
  })
  return require(out)
}

let M
let F
const uuid = () => require('node:crypto').randomUUID()

function sampleDraft(title = 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng') {
  let draft = M.shared.emptyListingDraft()
  const set = (key, value) => { draft = M.shared.setListingFieldByUser(draft, key, value).draft }
  const base = { deal: 'Bán', propertyType: 'Nhà riêng', province: 'Hồ Chí Minh', district: 'Quận 7', oldWard: 'Phường Tân Phong',
    ward: 'Phường Tân Hưng', street: 'Nguyễn Thị Thập', houseNumber: '12/3', area: '62,5', width: '4', length: '15,5', price: '8,5 tỷ',
    priceUnit: 'Tổng giá', legal: 'Sổ hồng', bedrooms: '4', bathrooms: '3', floors: '3', direction: 'Đông Nam', furniture: 'Đầy đủ',
    title, description: 'Nhà hẻm xe hơi đường Nguyễn Thị Thập, Quận 7. Diện tích 62m2, ngang 4m dài 15,5m, 1 trệt 2 lầu, 4 phòng ngủ. Sổ hồng riêng.' }
  for (const [key, value] of Object.entries(base)) set(key, value)
  return { ...draft, photos: [1, 2, 3].map(i => ({ id: `p${i}`, name: `p${i}.jpg`, cloudUrl: `https://kho.test/p${i}.jpg`, source: { kind: 'user' } })) }
}
const settingsFor = sites => Object.fromEntries(sites.map(site => [site, { ...M.shared.defaultListingSiteSettings(M.shared.DEFAULT_LISTING_SITE_SPECS[site]), maxFeeVnd: 50000,
  ...(site === 'nhatot' ? { posterType: 'personal' } : {}) }]))

async function saveGroup(targets) {
  const sites = targets.map(t => t.site)
  return M.saveListingPost({ requestId: uuid(), groupId: uuid(), draft: sampleDraft(), targets, overrides: {}, settings: settingsFor(sites), schedule: { mode: 'now', at: null } })
}
function update(campaignId, scope, targets, extra = {}) {
  const sites = targets.map(t => t.site)
  return M.updateListingPost({ campaignId, scope, requestId: extra.requestId || uuid(), draft: extra.draft || sampleDraft('Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, giá mới 8,2 tỷ, sổ hồng riêng'),
    targets, overrides: extra.overrides || {}, settings: extra.settings || settingsFor(sites), schedule: extra.schedule || { mode: 'now', at: null } })
}
const row = id => F.campaigns.find(r => r.id === id)
const inputOf = id => F.inputs.filter(r => r.campaign_id === id && !r.is_delete)
const lp = id => row(id).extra_settings.listingPost.listingPostId
const BDS = { site: 'batdongsan', accountId: 11 }
const NT = { site: 'nhatot', accountId: 21 }

async function main() {
  M = await load()
  F = globalThis.__fake
  await check('lưu: một nhóm hai chiến dịch, chờ chạy, dòng data trỏ tin gốc', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS, NT])
    assert.equal(saved.campaigns.length, 2)
    const [a, b] = saved.campaigns.map(c => c.campaignId)
    assert.deepEqual([row(a).status, row(b).status], ['chờ xử lý', 'chờ xử lý'])
    assert.deepEqual([inputOf(a)[0].uid, inputOf(b)[0].uid], ['listing:1', 'listing:1'])
  })

  await check('nhóm: cả hai sửa được, có sửa riêng / cài đặt của từng trang', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS, NT])
    const group = await M.getListingGroup(saved.campaigns[0].campaignId)
    assert.equal(group.members.length, 2)
    assert.deepEqual(group.members.map(m => [m.site, m.accountId, m.state, m.listingPostId]), [['batdongsan', 11, 'editable', 1], ['nhatot', 21, 'editable', 1]])
    assert.equal(group.members[0].settings.maxFeeVnd, 50000)
  })

  await check('sửa một chiến dịch: chỉ chiến dịch đó trỏ tin gốc mới, tạm dừng rồi bật lại', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS, NT])
    const [a, b] = saved.campaigns.map(c => c.campaignId)
    F.calls = []
    const result = await update(a, 'one', [BDS], { overrides: { batdongsan: { title: 'Tiêu đề riêng cho Batdongsan nhà hẻm xe hơi Quận 7 giá tốt' } } })
    assert.deepEqual(result.campaigns.map(c => [c.campaignId, c.result]), [[a, 'updated']])
    assert.equal(lp(a), 2)
    assert.equal(lp(b), 1, 'chiến dịch khác không đổi')
    assert.equal(inputOf(a)[0].uid, 'listing:2')
    assert.equal(inputOf(b)[0].uid, 'listing:1')
    assert.match(row(a).name, /^Tiêu đề riêng cho Batdongsan/)
    assert.match(inputOf(a)[0].name, /^Tiêu đề riêng cho Batdongsan/)
    assert.deepEqual(row(a).extra_settings.listingPost.overrides, { title: 'Tiêu đề riêng cho Batdongsan nhà hẻm xe hơi Quận 7 giá tốt' })
    assert.equal(row(a).status, 'chờ xử lý')
    const order = F.calls.filter(c => c[1] === a).map(c => c[0] === 'status' ? `status:${c[2]}` : c[0] === 'update' ? `update:${c[2]}` : c[0])
    assert.deepEqual(order, ['status:tạm dừng', 'update:true', 'input', 'status:chờ xử lý'])
    assert.ok(!F.calls.some(c => c[1] === b), 'không chạm chiến dịch khác')
    assert.equal(F.listings[1].groupId, F.listings[0].groupId, 'tin gốc mới cùng nhóm')
  })

  await check('sửa cả nhóm: chiến dịch đã chạy tin không đổi, chiến dịch còn lại đổi', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS, NT])
    const [a, b] = saved.campaigns.map(c => c.campaignId)
    inputOf(b)[0].status = 'hoàn thành'
    row(b).status = 'hoàn thành'
    const group = await M.getListingGroup(a)
    assert.deepEqual(group.members.map(m => m.state), ['editable', 'locked'])
    assert.equal(group.members[1].reason, M.shared.LISTING_EDIT_TEXT.locked)
    const result = await update(a, 'group', [BDS])
    assert.deepEqual(result.campaigns.map(c => [c.site, c.result]), [['batdongsan', 'updated'], ['nhatot', 'locked']])
    assert.equal(lp(a), 2)
    assert.equal(lp(b), 1, 'tin đã đăng giữ tin gốc cũ')
    assert.equal(row(b).status, 'hoàn thành')
    const message = M.model.listingUpdateMessage(result)
    assert.equal(message.ok, true)
    assert.match(message.text, /Đã lưu thay đổi cho 1 chiến dịch\. Nhà Tốt không đổi: Tin đã chạy/)
  })

  await check('nhóm: trạng thái duyệt mới nhất của tin đã đăng; đọc lỗi thì nhóm vẫn mở', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS, NT])
    const [a, b] = saved.campaigns.map(c => c.campaignId)
    const base = { accountId: 21, listingPostId: 1, site: 'nhatot', title: 't', siteStatus: null, reason: null, checkCount: 1, checkedAt: '2026-12-09T03:00:00Z', nextCheckAt: null }
    F.reviews = [
      { ...base, id: 1, campaignId: b, listingId: '111', link: null, status: 'pending', postedAt: '2026-12-08T01:00:00Z' },
      { ...base, id: 2, campaignId: b, listingId: '222', link: 'https://www.nhatot.com/222.htm', status: 'rejected', reason: 'Ảnh mờ', postedAt: '2026-12-09T01:00:00Z' }
    ]
    const group = await M.getListingGroup(a)
    assert.equal(group.members.find(m => m.campaignId === a).review, null)
    assert.deepEqual(group.members.find(m => m.campaignId === b).review, { listingId: '222', status: 'rejected', label: 'Không được duyệt',
      link: 'https://www.nhatot.com/222.htm', reason: 'Ảnh mờ', checkedAt: '2026-12-09T03:00:00Z' })
    F.reviewsError = true
    const again = await M.getListingGroup(a)
    assert.deepEqual(again.members.map(m => m.review), [null, null])
  })

  await check('sửa cả nhóm: thêm trang chưa có vào nhóm', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS])
    const a = saved.campaigns[0].campaignId
    const result = await update(a, 'group', [BDS, NT])
    assert.deepEqual(result.campaigns.map(c => [c.site, c.result]), [['batdongsan', 'updated'], ['nhatot', 'created']])
    const created = result.campaigns[1].campaignId
    assert.equal(row(created).extra_settings.listingPost.groupId, row(a).extra_settings.listingPost.groupId)
    assert.equal(lp(created), 2)
    assert.equal(inputOf(created)[0].uid, 'listing:2')
    assert.equal(row(created).status, 'chờ xử lý')
  })

  await check('đang đăng: DB từ chối tạm dừng thì bỏ qua, không đổi gì', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS, NT])
    const [a, b] = saved.campaigns.map(c => c.campaignId)
    F.busy.add(b)
    const result = await update(a, 'group', [BDS, NT])
    assert.deepEqual(result.campaigns.map(c => [c.site, c.result]), [['batdongsan', 'updated'], ['nhatot', 'busy']])
    assert.equal(result.campaigns[1].reason, M.shared.LISTING_EDIT_TEXT.busy)
    assert.equal(lp(b), 1)
    assert.equal(row(b).status, 'chờ xử lý')
    assert.match(M.model.listingUpdateMessage(result).text, /Nhà Tốt không đổi: Chiến dịch đang đăng tin/)
  })

  await check('tin vừa chạy xong giữa lúc mở form và lúc Lưu: không sửa, bật lại như cũ', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS])
    const a = saved.campaigns[0].campaignId
    F.afterPause = id => { if (id === a) inputOf(a)[0].status = 'hoàn thành' }
    const result = await update(a, 'group', [BDS])
    F.afterPause = null
    assert.deepEqual(result.campaigns.map(c => c.result), ['locked'])
    assert.equal(lp(a), 1)
    assert.equal(row(a).status, 'chờ xử lý', 'đã trả lại trạng thái trước khi sửa')
    assert.equal(M.model.listingUpdateMessage(result).ok, false)
  })

  await check('chiến dịch đang tạm dừng: sửa xong vẫn tạm dừng', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS])
    const a = saved.campaigns[0].campaignId
    row(a).status = 'tạm dừng'
    F.calls = []
    const result = await update(a, 'one', [BDS])
    assert.deepEqual(result.campaigns.map(c => c.result), ['updated'])
    assert.equal(row(a).status, 'tạm dừng')
    assert.ok(!F.calls.some(c => c[0] === 'status'), 'không gọi đổi trạng thái')
  })

  await check('sửa một chiến dịch đã chạy tin: báo không sửa được', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS])
    const a = saved.campaigns[0].campaignId
    inputOf(a)[0].status = 'hoàn thành'
    await assert.rejects(update(a, 'one', [BDS]), error => error.message === M.shared.LISTING_EDIT_TEXT.locked)
    assert.equal(F.listings.length, 1, 'không tạo tin gốc mới')
  })

  await check('từ chối: đổi tài khoản, thêm trang khi sửa một chiến dịch, thiếu chiến dịch cần sửa', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS, NT])
    const a = saved.campaigns[0].campaignId
    await assert.rejects(update(a, 'group', [{ site: 'batdongsan', accountId: 12 }, NT]), /Không đổi được tài khoản/)
    await assert.rejects(update(a, 'one', [BDS, NT]), /không thêm được trang khác/)
    await assert.rejects(update(a, 'group', [BDS]), /Thiếu thông tin của chiến dịch cần sửa/)
    assert.equal(F.listings.length, 1, 'không tạo tin gốc mới khi bị từ chối')
  })

  await check('bấm Lưu lại cùng mã: không tạo tin gốc / chiến dịch trùng', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS])
    const a = saved.campaigns[0].campaignId
    const requestId = uuid()
    await update(a, 'group', [BDS, NT], { requestId })
    const before = F.campaigns.length
    const again = await update(a, 'group', [BDS, NT], { requestId })
    assert.equal(F.listings.length, 2)
    assert.equal(F.campaigns.length, before, 'không thêm chiến dịch')
    assert.deepEqual(again.campaigns.map(c => [c.site, c.result]), [['batdongsan', 'updated'], ['nhatot', 'updated']])
  })

  await check('giờ hẹn đã qua bị từ chối; giờ hẹn mới ghi vào lịch', async () => {
    M.fake.reset()
    const saved = await saveGroup([BDS])
    const a = saved.campaigns[0].campaignId
    await assert.rejects(update(a, 'one', [BDS], { schedule: { mode: 'at', at: new Date(Date.now() - 3600_000).toISOString() } }), /Giờ hẹn đăng tin đã qua/)
    const at = new Date(Date.now() + 2 * 3600_000).toISOString()
    await update(a, 'one', [BDS], { schedule: { mode: 'at', at } })
    assert.equal(row(a).schedule, at)
    assert.equal(row(a).original_schedule, at)
  })

  await check('form sửa: sửa một chỉ chiến dịch mở; cả nhóm bỏ chiến dịch đã chạy; giữ giờ hẹn tương lai', async () => {
    const base = M.model.newListingFormState()
    const future = new Date(Date.now() + 3 * 3600_000).toISOString()
    const group = { groupId: 'g', campaignId: 1, members: [
      { campaignId: 1, site: 'batdongsan', accountId: 11, status: 'chờ xử lý', state: 'editable', reason: null, listingPostId: 1, overrides: { title: 'x' }, settings: { maxFeeVnd: 1 }, schedule: future },
      { campaignId: 2, site: 'nhatot', accountId: 21, status: 'hoàn thành', state: 'locked', reason: 'đã chạy', listingPostId: 1, overrides: {}, settings: { maxFeeVnd: 2 }, schedule: null }
    ] }
    const one = M.model.listingEditFormState(base, group, 'one')
    assert.deepEqual(one.accounts, { batdongsan: 11 })
    assert.deepEqual(one.overrides, { batdongsan: { title: 'x' } })
    assert.equal(one.schedule.mode, 'at')
    assert.equal(new Date(one.schedule.at).getTime(), Math.floor(new Date(future).getTime() / 60000) * 60000)
    const all = M.model.listingEditFormState(base, group, 'group')
    assert.deepEqual(all.accounts, { batdongsan: 11 })
    assert.deepEqual(M.model.listingEditSkipped(group, 'group').map(m => m.campaignId), [2])
    assert.deepEqual(M.model.listingEditSkipped(group, 'one'), [])
    const past = M.model.listingEditFormState(base, { ...group, members: [{ ...group.members[0], schedule: new Date(Date.now() - 60_000).toISOString() }] }, 'one')
    assert.equal(past.schedule.mode, 'now')
  })

  await check('trạng thái chiến dịch trong nhóm', async () => {
    const s = M.shared.listingMemberState
    assert.equal(s('chờ xử lý', ['chờ xử lý']), 'editable')
    assert.equal(s('tạm dừng', ['tạm dừng']), 'editable')
    assert.equal(s('tạm dừng', []), 'editable')
    assert.equal(s('đang chạy', ['chờ xử lý']), 'busy')
    assert.equal(s('tạm dừng', ['đang chạy']), 'busy')
    assert.equal(s('tạm dừng', ['hoàn thành']), 'locked')
    assert.equal(s('hoàn thành', []), 'locked')
  })

  console.log(`listing-post edit: ${pass} đạt, ${fail} hỏng`)
  if (fail) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })
