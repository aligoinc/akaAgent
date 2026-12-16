#!/usr/bin/env node
// Kiểm luật lọc / sắp xếp cột tài khoản (src/shared/accountListView.ts).
// Chạy: node scripts/account-list-view-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { build } = require('esbuild')

const root = resolve(__dirname, '..')

async function load() {
  const dir = mkdtempSync(join(tmpdir(), 'account-list-view-'))
  const out = join(dir, 'accountListView.cjs')
  await build({
    entryPoints: [join(root, 'src/shared/accountListView.ts')],
    bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'silent'
  })
  try { return require(out) } finally { rmSync(dir, { recursive: true, force: true }) }
}

const T = text => new Date(`${text}:00+07:00`).toISOString()
const NOW = Date.parse('2026-12-14T10:30:00+07:00')

const base = { loginStatus: 'đã đăng nhập', status: 'chờ xử lý', isActive: true }
const accounts = [
  { ...base, id: 1, name: 'Zalo QR chạy', flatformType: 'zalo', status: 'đang chạy', createdAt: T('2026-09-01T09:00') },
  { ...base, id: 2, name: 'Zalo QR chờ', flatformType: 'zalo', createdAt: T('2026-10-01T09:00'), zaloPhone: '84909123456', zaloDisplayName: 'Linh Bán Hàng' },
  { ...base, id: 3, name: 'Zalo QR chưa đăng nhập', flatformType: 'zalo', loginStatus: 'chưa đăng nhập', createdAt: T('2026-08-01T09:00') },
  { ...base, id: 4, name: 'Zalo Server tạm dừng', flatformType: 'zalo', isZaloServer: true, status: 'tạm dừng', accountGroupId: 7, createdAt: T('2026-07-01T09:00') },
  { ...base, id: 5, name: 'Zalo trình duyệt', flatformType: 'zalo', isZaloShowWeb: true, isZaloServer: true, createdAt: T('2026-07-02T09:00') },
  { ...base, id: 6, name: 'Facebook chạy', flatformType: 'facebook', status: 'đang chạy', createdAt: T('2026-06-01T09:00') },
  { ...base, id: 7, name: 'Facebook checkpoint', flatformType: 'facebook', loginStatus: 'checkpoint', createdAt: T('2026-05-01T09:00') },
  { ...base, id: 8, name: 'Facebook vô hiệu hóa', flatformType: 'facebook', isActive: false, createdAt: T('2026-11-03T09:00') },
  { ...base, id: 9, name: 'SMS có máy', flatformType: 'sms', loginStatus: 'chưa đăng nhập', mobileDeviceId: 'dev-1', createdAt: T('2026-12-09T15:00') },
  { ...base, id: 10, name: 'SMS chưa có máy', flatformType: 'sms', loginStatus: 'chưa đăng nhập', mobileDeviceId: null, createdAt: T('2026-11-20T08:00') },
  { ...base, id: 11, name: 'sale@hoamai.vn', flatformType: 'email', hasDisabledActions: true, accountGroupId: 7, createdAt: T('2026-09-30T10:00') },
  { ...base, id: 12, name: 'BĐS Nhà Tốt', flatformType: 'web', webSite: 'nhatot', createdAt: T('2026-12-02T13:00') },
  { ...base, id: 13, name: 'BĐS Batdongsan', flatformType: 'web', webSite: 'batdongsan', loginStatus: 'chưa đăng nhập', createdAt: T('2026-12-01T13:00') },
  { ...base, id: 14, name: 'Website chung', flatformType: 'web', webSite: null, loginStatus: 'chưa đăng nhập', createdAt: T('2026-12-03T13:00') },
  { ...base, id: 15, name: 'TikTok', flatformType: 'tiktok', createdAt: T('2026-12-04T13:00') },
  { ...base, id: 16, name: 'Facebook làm giàu lịch sử', flatformType: 'facebook', createdAt: T('2026-04-01T09:00') }
]
const lastRun = new Map([
  [1, T('2026-12-14T10:25')], [2, T('2026-12-14T08:40')], [6, T('2026-12-14T10:29')],
  [7, T('2026-12-11T09:12')], [11, T('2026-12-13T17:45')], [16, T('2026-12-12T09:00')]
])
const enriching = new Set([16])
const isRunning = id => enriching.has(id)

async function main() {
  const m = await load()
  const byId = new Map(accounts.map(a => [a.id, a]))
  let checks = 0
  const check = (name, fn) => { fn(); checks++; console.log(`PASS ${name}`) }

  check('nhóm nền tảng: Zalo QR → trình duyệt → Server → Facebook → SMS → Email → BĐS theo trang → Website chung → TikTok', () => {
    const groups = m.buildAccountListGroups(accounts, m.DEFAULT_ACCOUNT_LIST_VIEW, { lastRunAt: lastRun, isRunning })
    assert.deepEqual(groups.map(g => g.key), ['zalo_qr', 'zalo_web', 'zalo_server', 'facebook', 'sms', 'email', 'web:batdongsan', 'web:nhatot', 'web:general', 'tiktok'])
  })

  check('bậc trạng thái: đang chạy (kể cả làm giàu lịch sử) → chờ → checkpoint → vô hiệu hóa', () => {
    const groups = m.buildAccountListGroups(accounts, m.DEFAULT_ACCOUNT_LIST_VIEW, { lastRunAt: lastRun, isRunning })
    const fb = groups.find(g => g.key === 'facebook').accounts.map(a => a.id)
    assert.deepEqual(fb, [6, 16, 7, 8])
    const zaloQr = groups.find(g => g.key === 'zalo_qr').accounts.map(a => a.id)
    assert.deepEqual(zaloQr, [1, 2, 3])
  })

  check('SMS: có máy gửi là đã đăng nhập, Website chung luôn đã đăng nhập', () => {
    assert.equal(m.isAccountLoggedIn(byId.get(9)), true)
    assert.equal(m.isAccountLoggedIn(byId.get(10)), false)
    assert.equal(m.isAccountLoggedIn(byId.get(14)), true)
    assert.equal(m.isAccountLoggedIn(byId.get(13)), false)
    assert.equal(m.accountStatusTier(byId.get(9)), 2)
    assert.equal(m.accountStatusTier(byId.get(10)), 6)
    assert.equal(m.accountStatusTier(byId.get(14)), 2)
  })

  check('vô hiệu hóa luôn cuối kể cả đang đăng nhập; checkpoint đứng trước chưa đăng nhập', () => {
    assert.equal(m.accountStatusTier(byId.get(8)), 7)
    assert.equal(m.accountStatusTier(byId.get(7)), 5)
    assert.equal(m.accountStatusTier(byId.get(3)), 6)
    assert.equal(m.accountStatusTier({ ...byId.get(6), isActive: false }), 7)
    assert.equal(m.accountStatusTier(byId.get(4)), 3)
    assert.equal(m.accountStatusTier({ ...byId.get(2), status: 'lạ' }), 4)
  })

  check('cùng bậc: hoạt động gần nhất, chưa chạy thì ngày tạo; lâu nhất thì ngược lại', () => {
    const pair = [
      { ...base, id: 20, name: 'A', flatformType: 'email', createdAt: T('2026-12-10T09:00') },
      { ...base, id: 21, name: 'B', flatformType: 'email', createdAt: T('2026-01-01T09:00') },
      { ...base, id: 22, name: 'C', flatformType: 'email', createdAt: T('2026-02-01T09:00') }
    ]
    const runs = new Map([[21, T('2026-12-12T09:00')]])
    const order = sort => m.buildAccountListGroups(pair, { ...m.DEFAULT_ACCOUNT_LIST_VIEW, sort }, { lastRunAt: runs })[0].accounts.map(a => a.id)
    assert.deepEqual(order('activity_desc'), [21, 20, 22])
    assert.deepEqual(order('activity_asc'), [22, 20, 21])
    assert.deepEqual(order('created_desc'), [20, 22, 21])
    assert.deepEqual(order('created_asc'), [21, 22, 20])
  })

  check('tên A → Z không phân biệt dấu; trùng mốc thì id lớn trước', () => {
    const named = ['Đức', 'An', 'ăn uống', 'Bình'].map((name, i) => ({ ...base, id: 30 + i, name, flatformType: 'email', createdAt: T('2026-12-01T09:00') }))
    const order = m.buildAccountListGroups(named, { ...m.DEFAULT_ACCOUNT_LIST_VIEW, sort: 'name' }, { lastRunAt: null })[0].accounts.map(a => a.name)
    assert.deepEqual(order, ['An', 'ăn uống', 'Bình', 'Đức'])
    const same = m.buildAccountListGroups(named, { ...m.DEFAULT_ACCOUNT_LIST_VIEW, sort: 'created_desc' }, { lastRunAt: null })[0].accounts.map(a => a.id)
    assert.deepEqual(same, [33, 32, 31, 30])
  })

  check('DB cũ (không có số liệu hoạt động): "Hoạt động…" xếp theo ngày tạo', () => {
    assert.equal(m.effectiveAccountSort('activity_desc', false), 'created_desc')
    assert.equal(m.effectiveAccountSort('activity_asc', false), 'created_asc')
    assert.equal(m.effectiveAccountSort('name', false), 'name')
    assert.equal(m.effectiveAccountSort('activity_desc', true), 'activity_desc')
  })

  check('lọc nền tảng / đăng nhập / trạng thái chạy / nhóm', () => {
    const ids = filters => accounts.filter(a => m.matchesAccountFilters(a, { ...m.DEFAULT_ACCOUNT_LIST_FILTERS, ...filters }, isRunning(a.id))).map(a => a.id)
    assert.deepEqual(ids({ platform: 'zalo' }), [1, 2, 3, 4, 5])
    assert.deepEqual(ids({ platform: 'bds' }), [12, 13])
    assert.deepEqual(ids({ platform: 'web' }), [14])
    assert.deepEqual(ids({ login: 'checkpoint' }), [7])
    assert.deepEqual(ids({ login: 'not_logged' }), [3, 10, 13])
    assert.deepEqual(ids({ login: 'logged' }), [1, 2, 4, 5, 6, 8, 9, 11, 12, 14, 15, 16])
    assert.deepEqual(ids({ run: 'running' }), [1, 6, 16])
    assert.deepEqual(ids({ run: 'pending' }), [2, 3, 5, 7, 9, 10, 11, 12, 13, 14, 15])
    assert.deepEqual(ids({ run: 'paused' }), [4])
    assert.deepEqual(ids({ run: 'disabled' }), [8])
    assert.deepEqual(ids({ run: 'restricted' }), [11])
    assert.deepEqual(ids({ group: 7 }), [4, 11])
    assert.deepEqual(ids({ platform: 'zalo', run: 'pending' }), [2, 3, 5])
    assert.equal(m.countActiveAccountFilters({ platform: 'zalo', login: 'all', run: 'pending', group: 'all' }), 2)
  })

  check('tìm theo tên, tên Zalo, SĐT Zalo (0… khớp 84…)', () => {
    const find = q => accounts.filter(a => m.matchesAccountSearch(a, q)).map(a => a.id)
    assert.deepEqual(find('linh ban'), [2])
    assert.deepEqual(find('0909 123'), [2])
    assert.deepEqual(find('trinh duyet'), [5])
    assert.deepEqual(find(''), accounts.map(a => a.id))
  })

  check('dòng mốc trên thẻ', () => {
    assert.equal(m.accountTimeLine(byId.get(1), 'activity_desc', lastRun, NOW), 'Chạy 5 phút trước')
    assert.equal(m.accountTimeLine(byId.get(2), 'activity_desc', lastRun, NOW), 'Chạy 1 giờ trước')
    assert.equal(m.accountTimeLine(byId.get(7), 'activity_desc', lastRun, NOW), 'Chạy 11/12')
    assert.equal(m.accountTimeLine(byId.get(3), 'activity_desc', lastRun, NOW), 'Chưa chạy')
    assert.equal(m.accountTimeLine(byId.get(8), 'created_desc', lastRun, NOW), 'Tạo 03/11/2026')
    assert.equal(m.accountTimeLine(byId.get(8), 'name', lastRun, NOW), '')
    assert.equal(m.accountTimeLine(byId.get(8), 'activity_desc', null, NOW), 'Tạo 03/11/2026')
  })

  check('tình trạng trên nút Tài khoản: đang chạy → vô hiệu hóa → cần xử lý → tạm dừng → sẵn sàng, mỗi tài khoản đúng một nhóm', () => {
    const zalo = extra => ({ ...base, id: 900, name: 'x', flatformType: 'zalo', ...extra })
    assert.equal(m.accountPanelGroupOf(zalo({})), 'ready')
    assert.equal(m.accountPanelGroupOf(zalo({}), true), 'running')
    assert.equal(m.accountPanelGroupOf(zalo({ status: 'đang chạy', isActive: false })), 'running')
    assert.equal(m.accountPanelGroupOf(zalo({ isActive: false, loginStatus: 'chưa đăng nhập' })), 'disabled')
    assert.equal(m.accountPanelGroupOf(zalo({ loginStatus: 'checkpoint', status: 'tạm dừng' })), 'attention')
    assert.equal(m.accountPanelGroupOf(zalo({ status: 'tạm dừng' })), 'paused')
    assert.equal(m.accountPanelGroupOf(zalo({ flatformType: 'sms', loginStatus: 'chưa đăng nhập' })), 'attention')
    assert.equal(m.accountPanelGroupOf(zalo({ flatformType: 'sms', loginStatus: 'chưa đăng nhập', mobileDeviceId: 'm1' })), 'ready')
    const counts = m.countAccountPanelGroups(accounts, id => id === 2)
    assert.equal(Object.values(counts).reduce((sum, value) => sum + value, 0), accounts.length)
    assert.ok(counts.running >= 2)
  })

  check('đọc lựa chọn đã lưu: hỏng / lạ về mặc định, nhóm đã xóa bỏ điều kiện', () => {
    assert.deepEqual(m.parseAccountListView(null), m.DEFAULT_ACCOUNT_LIST_VIEW)
    assert.deepEqual(m.parseAccountListView('{hỏng'), m.DEFAULT_ACCOUNT_LIST_VIEW)
    assert.deepEqual(m.parseAccountListView('[1,2]'), m.DEFAULT_ACCOUNT_LIST_VIEW)
    const saved = m.serializeAccountListView({ sort: 'created_asc', filters: { platform: 'sms', login: 'logged', run: 'paused', group: 7 } })
    assert.deepEqual(m.parseAccountListView(saved, new Set([7])), { sort: 'created_asc', filters: { platform: 'sms', login: 'logged', run: 'paused', group: 7 } })
    assert.equal(m.parseAccountListView(saved, new Set([8])).filters.group, 'all')
    const odd = JSON.stringify({ sort: 'xyz', filters: { platform: 'fax', login: 'ok', run: 'ready', group: -1 } })
    assert.deepEqual(m.parseAccountListView(odd), m.DEFAULT_ACCOUNT_LIST_VIEW)
    assert.equal(m.accountListStorageKey(1, 4), 'aka.accountListView.v1:1:4')
  })

  console.log(`\n${checks}/${checks} nhóm đạt`)
}

main().catch(error => { console.error(error); process.exit(1) })
