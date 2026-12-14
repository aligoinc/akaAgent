#!/usr/bin/env node
// Kiểm giao diện nối DB thật (docs/ACCOUNT_CAMPAIGN_LIST_SORT_PLAN.md mục 9): trang Chiến dịch thật trên Chromium, mỗi lần đọc trang chiến dịch
// đi qua mã thật của src/main/data/repositories/desktopUiRepository.ts (scope, kiểm bộ lọc, mốc nháp, giữ sort / accountActivity) rồi
// hàm SQL thật `aka_agent_desktop_campaign_page` trên PostgreSQL cục bộ, vai aka_agent_desktop. Không kết nối production.
//   1. Thân production 14/12 (chưa có V785): ô Sắp xếp khoá kèm câu báo, danh sách theo thứ tự cũ, cột tài khoản không có "Hoạt động…".
//   2. Apply V785: từng cách sắp × chiều, nhiều trang, ô Thời gian theo cột đang sắp, tìm kiếm, lọc theo tài khoản, bản nháp,
//      cột ngày, cột tài khoản sắp theo "Hoạt động gần nhất" lấy từ accountActivity thật; rồi chuỗi thao tác ngẫu nhiên.
//   3. Gỡ V785: giao diện về như bước 1.
// Sau mỗi bước, so với mô hình tính độc lập bằng JS từ dữ liệu sinh: thứ tự id do repository trả, dòng hiện trên bảng (tên + cột ngày),
// ô phân trang, bộ lọc giao diện gửi đi, cột tài khoản (nhóm, thứ tự, dòng mốc).
// Chạy: LC_ALL=C node scripts/run-campaign-list-sort-db-ui-smoke.cjs [--seed N] [--walk 60] [--keep]
//   DB_UI_CHROMIUM=<đường dẫn> để dùng Chrome khác; DB_UI_SHOTS=<thư mục> để chụp màn hình; DB_UI_DEBUG=1 in lỗi / console của trang.
//   DB_UI_MUTANT=sql-tie cài bản V785 đảo thứ tự id khi trùng giờ / trùng tên: bài phải hỏng (kiểm chính bài kiểm).
// Bản giả chỉ thay phần không thuộc trang này: IPC khác trả rỗng, bộ hẹn giờ đọc lại trang là useDesktopUiPolling thật (như App.tsx).
'use strict'
const assert = require('node:assert/strict')
const { isDeepStrictEqual } = require('node:util')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { build } = require('esbuild')
const { chromium } = require('playwright')
const V785 = require('./build-v785-sql.cjs')
const { SCHEMA, startPg, lit } = require('./campaign-list-sort-pg.cjs')

const ROOT = path.resolve(__dirname, '..')
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const SEED = Number(arg('--seed') || 785)
const WALK = Number(arg('--walk') || 60)
const STAFF = 41
const ORG = 1

// ---- dữ liệu sinh theo hạt giống ----------------------------------------------------------------------------------------------------
let seedState = SEED >>> 0
const rand = () => { seedState = (seedState + 0x6D2B79F5) >>> 0; let t = seedState; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = list => list[Math.floor(rand() * list.length)]
const NOW = Math.floor(Date.now() / 1000) * 1000
const MIN = 60000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const iso = ms => ms === null ? null : new Date(ms).toISOString()

// Tài khoản trên giao diện (store) và trong DB. 208 đã xoá, 209 của nhân viên 42: chỉ có trong DB.
const UI_ACCOUNTS = [
  { id: 201, name: 'Zalo Lan', flatformType: 'zalo', status: 'đang chạy', created: NOW - 40 * DAY },
  { id: 202, name: 'Zalo Mai', flatformType: 'zalo', isZaloShowWeb: true, created: NOW - 30 * DAY },
  { id: 203, name: 'Zalo Cúc', flatformType: 'zalo', isZaloServer: true, status: 'tạm dừng', created: NOW - 20 * DAY },
  { id: 210, name: 'Zalo Đào', flatformType: 'zalo', created: NOW - 5 * DAY },
  { id: 204, name: 'FB An', flatformType: 'facebook', created: NOW - 50 * DAY },
  { id: 205, name: 'FB Bảo', flatformType: 'facebook', created: NOW - 10 * DAY },
  { id: 211, name: 'FB Chi', flatformType: 'facebook', loginStatus: 'checkpoint', created: NOW - 3 * DAY },
  { id: 212, name: 'FB Dung', flatformType: 'facebook', loginStatus: 'chưa đăng nhập', created: NOW - 8 * DAY },
  { id: 214, name: 'fb an phụ', flatformType: 'facebook', created: NOW - 50 * DAY },
  { id: 206, name: 'SMS Hà', flatformType: 'sms', loginStatus: 'chưa đăng nhập', mobileDeviceId: 'dev-1', created: NOW - 12 * DAY },
  { id: 213, name: 'SMS Hùng', flatformType: 'sms', loginStatus: 'đã đăng nhập', created: NOW - 15 * DAY },
  { id: 207, name: 'Mail Khoa', flatformType: 'email', isActive: false, created: NOW - 60 * DAY }
].map(account => ({
  isActive: true, isDelete: false, isZaloServer: false, isZaloShowWeb: false, status: 'chờ xử lý', loginStatus: 'đã đăng nhập',
  staffId: STAFF, organizationId: ORG, accountGroupId: null, proxyId: null, webSite: null, hasDisabledActions: false, mobileDeviceId: null,
  ...account, createdAt: iso(account.created)
}))
const DB_ACCOUNTS = [
  ...UI_ACCOUNTS.map(a => ({ id: a.id, staff: STAFF, name: a.name, platform: a.flatformType, server: a.isZaloServer, web: a.isZaloShowWeb, deleted: false })),
  { id: 208, staff: STAFF, name: 'FB đã xoá', platform: 'facebook', server: false, web: false, deleted: true },
  { id: 209, staff: 42, name: 'Zalo người khác', platform: 'zalo', server: false, web: false, deleted: false }
]
const accountById = new Map(DB_ACCOUNTS.map(a => [a.id, a]))
const ACTIONS = [
  { id: 'facebook_group_post', name: 'Đăng nhóm', flatformType: 'facebook' }, { id: 'facebook_page_post', name: 'Đăng fanpage', flatformType: 'facebook' },
  { id: 'zalo_message_phone', name: 'Nhắn SĐT', flatformType: 'zalo' }, { id: 'zalo_message_friend', name: 'Nhắn bạn bè', flatformType: 'zalo' },
  { id: 'sms_send', name: 'SMS', flatformType: 'sms' }, { id: 'email_send', name: 'Email', flatformType: 'email' }
].map(action => ({ ...action, isActive: true, isDelete: false }))
const ACTIONS_BY_PLATFORM = { facebook: ['facebook_group_post', 'facebook_page_post'], zalo: ['zalo_message_phone', 'zalo_message_friend'], sms: ['sms_send'], email: ['email_send'] }
const NAMES = ['Chăm sóc khách', 'chăm sóc khách', 'Cham soc khach', 'Ưu đãi tháng 12', 'ơn giời', 'Đại lý miền Tây', 'đại lý', 'Zalo bạn bè', 'Bất động sản Quận 7',
  'Email chào', 'SMS nhắc lịch', 'Ăn uống', 'Ếch xanh', 'Áo dài', 'Đồng hồ', 'Ốc vít', 'Ủy quyền', 'Yến sào', 'abc', 'ABC', 'Kết bạn', 'Nhắn tin khách cũ']
const STATUSES = ['đang chạy', 'chờ xử lý', 'chờ xử lý', 'tạm dừng', 'hoàn thành', 'hoàn thành', 'lỗi']
const campaigns = []
let nextId = 1000
const tieCreated = NOW - 6 * DAY
const tieRun = NOW - 3 * DAY
const ownedIds = [201, 202, 203, 204, 205, 206, 207, 208, 211, 212, 213, 214]
for (let i = 0; i < 280; i++) {
  const accountId = rand() < 0.03 ? 209 : pick(ownedIds)
  const account = accountById.get(accountId)
  const created = i % 29 === 0 ? tieCreated : NOW - Math.floor(rand() * 90 * DAY)
  const updated = Math.min(NOW - MIN, created + Math.floor(rand() * 20 * DAY))
  const lastRun = rand() < 0.25 ? null : i % 23 === 0 ? tieRun : Math.min(NOW - 2 * HOUR - Math.floor(rand() * 5 * HOUR), created + Math.floor(rand() * 25 * DAY))
  const schedule = rand() < 0.03 ? null : NOW + Math.floor((rand() - 0.5) * 90 * DAY)
  const second = rand() < 0.1 ? pick(ownedIds.filter(id => id !== accountId && id !== 208)) : null
  const name = rand() < 0.4 ? pick(NAMES) : `${pick(NAMES)} ${i % 17}`
  campaigns.push({ id: nextId++, staff: STAFF, account: accountId, second, action: pick(ACTIONS_BY_PLATFORM[account.platform]), name,
    status: pick(STATUSES), deleted: rand() < 0.05, created, updated, lastRun, schedule })
}
// Nhân viên khác: không được lẫn vào trang / accountActivity.
for (let i = 0; i < 15; i++) campaigns.push({ id: nextId++, staff: 42, account: 209, second: null, action: 'zalo_message_phone', name: `Khác ${i}`,
  status: 'chờ xử lý', deleted: false, created: NOW - i * HOUR, updated: NOW - MIN, lastRun: NOW - 10 * MIN, schedule: NOW })
const campaignById = new Map(campaigns.map(c => [c.id, c]))

const DRAFTS = [
  { id: '7b9d1a00-0000-4000-8000-000000000001', name: 'Nháp ưu đãi', actionId: 'zalo_message_phone', accountIds: [201], schedule: iso(NOW + 2 * DAY), updatedAt: iso(NOW - DAY) },
  { id: '7b9d1a00-0000-4000-8000-000000000002', name: 'Đăng nháp cuối tuần', actionId: 'facebook_group_post', accountIds: [204], schedule: iso(NOW - 3 * DAY), updatedAt: iso(NOW - 20 * DAY) },
  { id: '7b9d1a00-0000-4000-8000-000000000003', name: 'ơn giời nháp', actionId: 'sms_send', accountIds: [206, 213], schedule: iso(NOW + 10 * DAY), updatedAt: iso(NOW - 2 * HOUR) },
  { id: '7b9d1a00-0000-4000-8000-000000000004', name: 'Email nháp', actionId: 'email_send', accountIds: [207], schedule: iso(NOW + DAY), updatedAt: iso(NOW - 5 * DAY) },
  { id: '7b9d1a00-0000-4000-8000-000000000005', name: 'Chăm sóc khách', actionId: 'facebook_page_post', accountIds: [205], schedule: iso(NOW - 40 * DAY), updatedAt: iso(tieCreated) }
].map(draft => ({ ...draft, revision: 1 }))

const seedSql = () => [
  `INSERT INTO org_staff VALUES (${STAFF},${ORG},'u41','pw',true),(42,${ORG},'u42','pw',true);`,
  `INSERT INTO auto_accounts(id,staff_id,organization_id,name,flatform_type,is_zalo_server,is_zalo_show_web,is_delete) VALUES ${DB_ACCOUNTS.map(a =>
    `(${a.id},${a.staff},${ORG},${lit(a.name)},'${a.platform}',${a.server},${a.web},${a.deleted})`).join(',')};`,
  `INSERT INTO auto_campaigns(id,staff_id,organization_id,account_id,secondary_account_id,action_id,name,status,is_delete,schedule,last_run_at,created_at,updated_at) VALUES ${campaigns.map(c =>
    `(${c.id},${c.staff},${ORG},${c.account},${c.second ?? 'NULL'},'${c.action}',${lit(c.name)},'${c.status}',${c.deleted},${c.schedule === null ? 'NULL' : lit(iso(c.schedule))},${c.lastRun === null ? 'NULL' : lit(iso(c.lastRun))},${lit(iso(c.created))},${lit(iso(c.updated))})`).join(',\n')};`,
  'ANALYZE;'
].join('\n')
const grantLive = `REVOKE ALL ON FUNCTION ${V785.SIG} FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION ${V785.SIG} TO service_role; GRANT EXECUTE ON FUNCTION ${V785.SIG} TO aka_agent_desktop;`

// ---- mô hình độc lập ----------------------------------------------------------------------------------------------------------------
const plain = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/Đ/g, 'D').replace(/đ/g, 'd').toLowerCase()
const pad = n => String(n).padStart(2, '0')
const vn = ms => { const d = new Date(ms + 7 * HOUR); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() } }
const vnCompact = ms => { if (ms === null || ms === undefined) return '-'; const t = vn(ms); return `${pad(t.h)}:${pad(t.mi)} ${pad(t.d)}/${pad(t.m)}/${t.y}` }
const vnDateKey = ms => { const t = vn(ms); return `${t.y}-${pad(t.m)}-${pad(t.d)}` }
const addDays = (key, n) => { const d = new Date(`${key}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const vnDayStart = key => Date.parse(`${key}T00:00:00+07:00`)
const TODAY = vnDateKey(Date.now())
const PRESETS = {
  'Tất cả': null,
  'Hôm nay': [TODAY, TODAY],
  'Hôm qua': [addDays(TODAY, -1), addDays(TODAY, -1)],
  '7 ngày': [addDays(TODAY, -7), TODAY],
  '30 ngày': [addDays(TODAY, -30), TODAY],
  'Tháng này': [`${TODAY.slice(0, 8)}01`, addDays(`${addDays(`${TODAY.slice(0, 8)}01`, 32).slice(0, 8)}01`, -1)],
  'Tháng trước': [`${addDays(`${TODAY.slice(0, 8)}01`, -1).slice(0, 8)}01`, addDays(`${TODAY.slice(0, 8)}01`, -1)],
  '60 ngày': [addDays(TODAY, -60), TODAY],
  '90 ngày': [addDays(TODAY, -90), TODAY]
}
const SORT_LABELS = { default: 'Mặc định', created: 'Ngày tạo', last_run: 'Ngày chạy', updated: 'Ngày cập nhật', schedule: 'Lịch gửi', name: 'Tên' }
const SORT_HEADERS = { default: 'Ngày gửi', created: 'Ngày tạo', last_run: 'Chạy gần nhất', updated: 'Cập nhật', schedule: 'Ngày gửi', name: 'Ngày gửi' }
const TIME_COLUMN = { default: 'Lịch gửi', created: 'Ngày tạo', last_run: 'Ngày chạy', updated: 'Ngày cập nhật', schedule: 'Lịch gửi', name: 'Lịch gửi' }
const DIR_LABEL = { desc: { default: 'Gần nhất', created: 'Gần nhất', last_run: 'Gần nhất', updated: 'Gần nhất', schedule: 'Muộn nhất', name: 'Z → A' },
  asc: { default: 'Cũ nhất', created: 'Cũ nhất', last_run: 'Cũ nhất', updated: 'Cũ nhất', schedule: 'Sớm nhất', name: 'A → Z' } }
const defaultDir = by => by === 'schedule' || by === 'name' ? 'asc' : 'desc'
const field = (c, by) => by === 'created' ? c.created : by === 'last_run' ? c.lastRun : by === 'updated' ? c.updated : c.schedule
const draftTime = (d, by) => by === 'last_run' ? null : by === 'created' || by === 'updated' ? Date.parse(d.updatedAt) : Date.parse(d.schedule)
const RANK = { 'đang chạy': 0, 'chờ xử lý': 1, 'tạm dừng': 2, 'hoàn thành': 3 }
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0
const nullsLast = (x, y, asc) => x === null && y === null ? 0 : x === null ? 1 : y === null ? -1 : asc ? cmp(x, y) : cmp(y, x)
const tail = (a, b) => cmp(a.kind === 'campaign' ? 0 : 1, b.kind === 'campaign' ? 0 : 1) || (a.kind === 'campaign' && b.kind === 'campaign' ? cmp(b.id, a.id) : 0) || cmp(a.key, b.key)

/** Nháp giao diện gửi kèm trang: lọc ở máy (tài khoản, tìm, ô Thời gian theo cột đang sắp), mốc theo cách sắp đã chọn. */
function expectedDrafts(ui, serverSort) {
  const effective = serverSort ? ui.sort.by : 'default'
  const range = PRESETS[ui.preset]
  const query = plain(ui.search).trim()
  return DRAFTS.filter(d => {
    if (ui.filterAccountId && !d.accountIds.includes(ui.filterAccountId)) return false
    if (query && !plain(d.name).includes(query)) return false
    if (range) {
      const t = draftTime(d, effective)
      if (t === null || Number.isNaN(t)) return false
      if (t < vnDayStart(range[0])) return false
      if (t >= vnDayStart(addDays(range[1], 2))) return false
    }
    return true
  }).map(d => ({ id: d.id, schedule: d.schedule, actionId: d.actionId,
    ...(ui.sort.by === 'created' || ui.sort.by === 'updated' ? { updatedAt: d.updatedAt } : {}),
    ...(ui.sort.by === 'name' ? { name: d.name } : {}) }))
}
function expectedFilters(ui) {
  const range = PRESETS[ui.preset]
  return { applyDisplaySettings: true, sort: { by: ui.sort.by, dir: ui.sort.dir },
    ...(ui.search.trim() ? { search: ui.search.trim() } : {}),
    ...(range ? { dateFrom: range[0], dateTo: range[1] } : {}),
    ...(ui.filterAccountId ? { filterAccountId: ui.filterAccountId } : {}) }
}
/** Thứ tự đầy đủ mà DB phải trả (V785 khi serverSort, thân cũ thì luôn Mặc định và lọc ngày theo lịch gửi). */
function expectedOrder(ui, serverSort) {
  const by = serverSort ? ui.sort.by : 'default'
  const asc = ui.sort.dir === 'asc'
  const timeBy = ['created', 'last_run', 'updated', 'schedule'].includes(by)
  const range = PRESETS[ui.preset]
  const query = plain(ui.search).trim()
  const rows = campaigns.filter(c => {
    if (c.staff !== STAFF || c.deleted || accountById.get(c.account).staff !== STAFF) return false
    if (c.action === 'email_send') return false // ẩn theo cài đặt hiển thị (applyDisplaySettings)
    if (ui.filterAccountId && c.account !== ui.filterAccountId && c.second !== ui.filterAccountId) return false
    if (query && !plain(c.name).includes(query)) return false
    if (range) {
      const t = field(c, timeBy ? by : 'schedule')
      if (t === null || t < vnDayStart(range[0]) || t >= vnDayStart(addDays(range[1], 2))) return false
    }
    return true
  }).map(c => ({ kind: 'campaign', key: String(c.id), id: c.id, rank: RANK[c.status] ?? 99,
    sortTime: ['tạm dừng', 'hoàn thành'].includes(c.status) ? (c.lastRun ?? c.schedule) : c.schedule,
    sTime: timeBy ? field(c, by) : null, sName: by === 'name' ? plain(c.name) : null }))
  for (const anchor of expectedDrafts(ui, serverSort)) {
    if (anchor.actionId === 'email_send') continue
    const d = DRAFTS.find(item => item.id === anchor.id)
    rows.push({ kind: 'draft', key: d.id, id: null, rank: 1, sortTime: Date.parse(d.schedule),
      sTime: by === 'created' || by === 'updated' ? Date.parse(d.updatedAt) : by === 'schedule' ? Date.parse(d.schedule) : null,
      sName: by === 'name' ? plain(d.name) : null })
  }
  rows.sort((a, b) => {
    if (by === 'default') return cmp(a.rank, b.rank) || nullsLast(a.sortTime, b.sortTime, false) || tail(a, b)
    if (timeBy) return nullsLast(a.sTime, b.sTime, asc) || tail(a, b)
    return nullsLast(a.sName, b.sName, asc) || tail(a, b)
  })
  return rows.map(r => ({ kind: r.kind, id: r.key }))
}
/** Dòng hiện trên bảng: tên + chữ ở cột ngày cuối bảng. */
function expectedRows(order, ui, serverSort) {
  const by = serverSort ? ui.sort.by : 'default'
  return order.map(o => {
    if (o.kind === 'draft') {
      const d = DRAFTS.find(item => item.id === o.id)
      return { kind: 'draft', name: d.name, date: by === 'last_run' ? 'Chưa chạy' : vnCompact(draftTime(d, by)) }
    }
    const c = campaignById.get(Number(o.id))
    const t = field(c, by === 'default' || by === 'name' ? 'schedule' : by)
    return { kind: 'campaign', name: c.name, date: t === null && by === 'last_run' ? 'Chưa chạy' : vnCompact(t) }
  })
}
/** Lần chạy gần nhất theo tài khoản chính (accountActivity của V785), tính từ dữ liệu sinh. */
const ACTIVITY = (() => {
  const map = new Map()
  for (const c of campaigns) {
    if (c.staff !== STAFF || c.deleted || c.lastRun === null || accountById.get(c.account).staff !== STAFF) continue
    map.set(c.account, Math.max(map.get(c.account) ?? -Infinity, c.lastRun))
  }
  return map
})()
const GROUP_ORDER = { zalo_qr: 0, zalo_web: 1, zalo_server: 2, facebook: 10, sms: 20, email: 30 }
const groupKey = a => a.flatformType === 'zalo' ? (a.isZaloShowWeb ? 'zalo_web' : a.isZaloServer ? 'zalo_server' : 'zalo_qr') : a.flatformType
const loggedIn = a => a.flatformType === 'sms' ? !!a.mobileDeviceId : a.loginStatus === 'đã đăng nhập'
const tier = a => !a.isActive ? 7 : a.flatformType !== 'sms' && a.loginStatus === 'checkpoint' ? 5 : !loggedIn(a) ? 6
  : a.status === 'đang chạy' ? 1 : a.status === 'chờ xử lý' ? 2 : a.status === 'tạm dừng' ? 3 : 4
function runAgo(time, now) {
  const minutes = Math.max(1, Math.floor((now - time) / MIN))
  if (minutes < 60) return `${minutes} phút trước`
  const a = vn(now), b = vn(time)
  if (a.y === b.y && a.m === b.m && a.d === b.d) return `${Math.floor(minutes / 60)} giờ trước`
  return b.y === a.y ? `${pad(b.d)}/${pad(b.m)}` : `${pad(b.d)}/${pad(b.m)}/${b.y}`
}
/** Cột tài khoản: [[nhóm, [[tên, dòng mốc], …]], …] theo cách sắp; `activity` null = DB cũ. */
function expectedAccounts(sortKey, activity, search, now) {
  const effective = activity === null && sortKey.startsWith('activity') ? (sortKey === 'activity_asc' ? 'created_asc' : 'created_desc') : sortKey
  const query = plain(search).trim()
  const time = a => effective.startsWith('activity') ? (activity.get(a.id) ?? a.created) : a.created
  const groups = new Map()
  for (const a of UI_ACCOUNTS) {
    if (query && !plain(a.name).includes(query)) continue
    const key = groupKey(a)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(a)
  }
  return [...groups.entries()].sort((x, y) => GROUP_ORDER[x[0]] - GROUP_ORDER[y[0]]).map(([key, list]) => [key, list.sort((a, b) => {
    const byTier = tier(a) - tier(b)
    if (byTier) return byTier
    if (effective === 'name') return plain(a.name).localeCompare(plain(b.name), 'en') || b.id - a.id
    const ta = time(a), tb = time(b)
    if (ta !== tb) return effective.endsWith('_asc') ? ta - tb : tb - ta
    return b.id - a.id
  }).map(a => [a.name, effective.startsWith('activity')
    ? (activity.has(a.id) ? `Chạy ${runAgo(activity.get(a.id), now)}` : 'Chưa chạy')
    : effective.startsWith('created') ? `Tạo ${pad(vn(a.created).d)}/${pad(vn(a.created).m)}/${vn(a.created).y}` : ''])])
}

// ---- repository thật, Supabase thay bằng psql --------------------------------------------------------------------------------------
const STUBS = {
  'src/main/data/supabaseClient': `
export const getSupabaseClient = () => ({
  rpc: (name: string, params: Record<string, unknown>) => {
    const run = () => (globalThis as any).__akaDb.rpc(name, params)
    return { abortSignal: () => Promise.resolve().then(run), then: (ok: any, fail: any) => Promise.resolve().then(run).then(ok, fail) }
  },
  from: (table: string) => { throw new Error('Bài kiểm không cho đọc bảng ' + table + ' qua PostgREST') }
})
export const desktopSession = { clear() {}, matches() { return true } }
export const isTrustedServerSupabaseConfigured = () => false`,
  'src/main/data/currentUser': `
export const requireCurrentUser = () => (globalThis as any).__akaUser
export const getCurrentUser = () => (globalThis as any).__akaUser
export const requireCurrentUserCredentials = () => ({ username: 'u41', password: 'pw' })`,
  'src/main/data/repositories/entitlementRepository': `
export const loadCurrentUserEffectiveEntitlements = async () => ({ facebookCore: true, facebookFanpage: true, zalo: true, sms: true, email: true })
export const loadCurrentUserZaloAccountCapabilities = () => ({ qr: true, web: true, server: true })`,
  'src/main/data/repositories/campaignRepository': `
import { mapCampaignListItemFromDB } from '../mappers'
export async function listCampaignSummariesForPage(ids: number[], extraAccounts: Array<{ id: number; name: string }> = []) {
  if (ids.length === 0) return []
  if (ids.length > 101) throw new Error('Campaign page exceeds 101 IDs')
  const names = new Map(extraAccounts.map(account => [account.id, account.name]))
  return (globalThis as any).__akaDb.rows(ids).map((row: any) => mapCampaignListItemFromDB(row))
    .map((campaign: any) => ({ ...campaign, secondaryAccountName: campaign.secondaryAccountId ? names.get(campaign.secondaryAccountId) : undefined }))
}
export const attachCampaignSecondaryAccountNames = async (rows: any) => rows
export const attachCampaignDataGroupSourceSummaries = async (rows: any) => rows`,
  'src/main/data/repositories/listingPostRepository': 'export const isListingPostDbReady = () => false',
  'src/main/services/contentSyntaxGuard': `export const setContentSyntaxGuardMode = () => 'block'`
}
const stubPlugin = {
  name: 'aka-db-stubs',
  setup(b) {
    const byPath = new Map(Object.entries(STUBS).map(([rel, code]) => [path.join(ROOT, rel), code]))
    b.onResolve({ filter: /^\./ }, args => {
      const resolved = path.resolve(args.resolveDir, args.path).replace(/\.(ts|tsx|js)$/, '')
      return byPath.has(resolved) ? { path: resolved, namespace: 'aka-stub' } : undefined
    })
    b.onLoad({ filter: /.*/, namespace: 'aka-stub' }, args => ({ contents: byPath.get(args.path), loader: 'ts', resolveDir: path.dirname(args.path) }))
  }
}
const PARAM_TYPES = { p_staff_id: 'bigint', p_organization_id: 'bigint', p_auth_username: 'text', p_auth_password: 'text', p_access: 'jsonb',
  p_filters: 'jsonb', p_page: 'integer', p_drafts: 'jsonb', p_selected_id: 'bigint', p_selection: 'boolean', p_after_id: 'bigint', p_ids: 'bigint[]' }

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-db-ui-'))
  const pg = startPg({ label: 'aka-v785-ui', timeoutMs: 1200000 })
  const { sql } = pg
  sql(SCHEMA)
  // Cài đặt hiển thị đủ trường như production (giao diện kiểm organizationId / updatedAt / canEdit trước khi nhận trang).
  sql(`CREATE OR REPLACE FUNCTION private.aka_agent_campaign_visibility_snapshot(bigint,bigint) RETURNS jsonb LANGUAGE sql STABLE
    AS $$ SELECT jsonb_build_object('organizationId',$2,'revision',3,'hiddenActionIds','["email_send"]'::jsonb,'updatedAt',NULL,'canEdit',false) $$;`)
  sql(V785.OLD + ';\n' + grantLive)
  sql(seedSql())
  assert.equal(sql(`SELECT md5(pg_get_functiondef('${V785.SIG}'::regprocedure))`), V785.OLD_MD5)

  const calls = []
  globalThis.__akaUser = { id: STAFF, staffId: STAFF, organizationId: ORG, webScanEnabled: false, webPostEnabled: false, tiktokEnabled: false }
  globalThis.__akaDb = {
    rpc(name, params) {
      if (name !== 'aka_agent_desktop_campaign_page') return { data: null, error: { message: `RPC lạ: ${name}` } }
      const args = Object.entries(params).map(([key, value]) => {
        const type = PARAM_TYPES[key]
        if (!type) throw new Error(`Tham số lạ ${key}`)
        if (value === null || value === undefined) return `${key} => NULL::${type}`
        if (type === 'jsonb') return `${key} => ${lit(JSON.stringify(value))}::jsonb`
        if (type === 'text') return `${key} => ${lit(value)}`
        if (type === 'bigint[]') return `${key} => ${value.length ? `ARRAY[${value.map(Number).join(',')}]` : "'{}'"}::bigint[]`
        return `${key} => ${JSON.stringify(value)}::${type}`
      })
      try {
        const out = sql(`SET ROLE aka_agent_desktop;\nSELECT public.aka_agent_desktop_campaign_page(${args.join(', ')})::text;`)
        return { data: JSON.parse(out), error: null }
      } catch (error) { return { data: null, error: { message: String(error.message).trim() } } }
    },
    rows(ids) {
      return JSON.parse(sql(`SELECT coalesce(json_agg(json_build_object('id',c.id,'name',c.name,'action_id',c.action_id,'account_id',c.account_id,
        'secondary_account_id',c.secondary_account_id,'status',c.status,'schedule',c.schedule,'is_delete',c.is_delete,'created_at',c.created_at,
        'updated_at',c.updated_at,'last_run_at',c.last_run_at,'auto_campaign_actions',json_build_object('name',ca.name),
        'primary_account',json_build_object('name',a.name,'flatform_type',a.flatform_type,'is_zalo_show_web',a.is_zalo_show_web,'is_zalo_server',a.is_zalo_server))
        ORDER BY c.created_at DESC),'[]')::text FROM auto_campaigns c LEFT JOIN auto_campaign_actions ca ON ca.id=c.action_id
        LEFT JOIN auto_accounts a ON a.id=c.account_id
        WHERE c.staff_id=${STAFF} AND c.organization_id=${ORG} AND c.is_delete=false AND c.id = ANY(ARRAY[${ids.map(Number).join(',')}]::bigint[])`))
    }
  }
  await build({ entryPoints: [path.join(ROOT, 'src/main/data/repositories/desktopUiRepository.ts')], outfile: path.join(temp, 'repo.cjs'),
    bundle: true, platform: 'node', format: 'cjs', target: 'node20', plugins: [stubPlugin], logLevel: 'error', external: ['electron'] })
  const repo = require(path.join(temp, 'repo.cjs'))

  await build({ entryPoints: [path.join(__dirname, 'campaign-list-sort-db-ui-smoke.tsx')], outdir: temp,
    bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///smoke"', 'import.meta.env': '{"BASE_URL":"/"}' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.xlsx': 'dataurl' }, logLevel: 'error' })
  fs.writeFileSync(path.join(temp, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="campaign-list-sort-db-ui-smoke.css"><body><div id="root"></div><script src="campaign-list-sort-db-ui-smoke.js"></script></body></html>')

  const executablePath = process.env.DB_UI_CHROMIUM
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] })
    .catch(error => { if (executablePath) throw error; return chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] }) })
  const shots = process.env.DB_UI_SHOTS
  if (shots) fs.mkdirSync(shots, { recursive: true })
  let passed = 0
  const pass = text => { passed++; console.log('PASS', text) }
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, timezoneId: 'Asia/Ho_Chi_Minh', locale: 'vi-VN' })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const pageErrors = []
    page.on('pageerror', error => { pageErrors.push(error.message); if (process.env.DB_UI_DEBUG) console.error('pageerror', error.message) })
    if (process.env.DB_UI_DEBUG) page.on('console', message => console.error('console', message.type(), message.text().slice(0, 300)))
    await page.route(/^https?:/, route => route.abort())
    await page.exposeFunction('akaDbFixture', () => ({ accounts: UI_ACCOUNTS, drafts: DRAFTS, actions: ACTIONS }))
    await page.exposeFunction('akaDbPage', async (query, options) => {
      const call = { query, options }
      calls.push(call)
      try { call.result = await repo.getDesktopCampaignPage(query, options ?? undefined); return call.result } catch (error) { call.error = error.message; throw error }
    })
    await page.exposeFunction('akaDbSelection', async query => repo.getDesktopCampaignSelection(query))
    await page.goto(pathToFileURL(path.join(temp, 'index.html')).href)
    await page.waitForFunction(() => !!window.dbUi)
    const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }) }

    // ---- thao tác + kiểm -------------------------------------------------------------------------------------------------------------
    const ui = { sort: { by: 'default', dir: 'desc' }, preset: '7 ngày', search: '', filterAccountId: null, page: 1, accountSort: 'activity_desc' }
    const sortButton = page.locator('[data-campaign-filter="sort"]')
    const dirButton = page.locator('.campaign-sort-dir-button')
    const timeButton = page.locator('[data-campaign-filter="time"]')
    const header = page.locator('.campaign-table-header .col-send-date')
    const accountSelect = page.getByRole('combobox', { name: 'Sắp xếp', exact: true })
    const readRows = () => page.evaluate(() => [...document.querySelectorAll('.campaign-table-row')].map(node => {
      const draftName = node.querySelector('.campaign-draft-name')
      const line = node.querySelector('.campaign-name-line')
      const date = node.querySelector('.campaign-send-time-line')
      return { kind: draftName ? 'draft' : 'campaign', name: draftName ? draftName.textContent.trim() : line ? line.childNodes[0].textContent.trim() : '?',
        date: date ? date.textContent.trim() : '?' }
    }))
    const readPager = () => page.evaluate(() => document.querySelector('.campaign-filter-pager span')?.textContent.trim() || '')
    const readAccounts = () => page.evaluate(() => [...document.querySelectorAll('.account-type-group[data-group]')].map(group => [
      group.getAttribute('data-group'), [...group.querySelectorAll('.account-card')].map(card => [
        card.querySelector('.account-card-name-text')?.textContent || '', card.querySelector('.account-card-time')?.textContent || ''])]))
    let serverSort = false
    let step = 0
    const describe = () => JSON.stringify({ ...ui, serverSort })

    /** Chờ giao diện về đúng trạng thái mô hình rồi so từng phần; sai thì in chỗ lệch đầu tiên. */
    async function verify(label) {
      step++
      const order = expectedOrder(ui, serverSort)
      const pages = Math.max(1, Math.ceil(order.length / 100))
      assert.ok(ui.page <= pages, `trang ${ui.page} quá ${pages}`)
      const slice = order.slice((ui.page - 1) * 100, ui.page * 100)
      const rows = expectedRows(slice, ui, serverSort)
      const campaignTotal = order.filter(o => o.kind === 'campaign').length
      const pager = `${order.length} chiến dịch${order.length > campaignTotal ? ' / bản nháp' : ''} · ${ui.page}/${pages}`
      // Chờ lượt đọc mang đúng câu hỏi mong đợi đã trả lời (ô tìm chờ 300 ms mới gửi): hai trạng thái cùng 0 dòng trông giống hệt nhau.
      const wantQuery = { filters: expectedFilters(ui), page: ui.page, drafts: expectedDrafts(ui, serverSort) }
      const sameQuery = call => !!call && isDeepStrictEqual({ filters: call.query.filters, page: call.query.page, drafts: call.query.drafts }, wantQuery)
      for (const until = Date.now() + 20000; !(sameQuery(calls.at(-1)) && (calls.at(-1).result || calls.at(-1).error)) && Date.now() < until;) {
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      // Nháp phía máy (kể cả loại bị ẩn như email, máy chủ bỏ ra) vẫn được đếm: còn nháp thì giữ khung bảng rỗng thay vì câu báo trống
      // (có từ trước tính năng sắp xếp).
      const emptyText = rows.length === 0 && expectedDrafts(ui, serverSort).length === 0
      const settled = await page.waitForFunction(({ rows, pager, emptyText }) => {
        const got = [...document.querySelectorAll('.campaign-table-row')].map(node => {
          const draftName = node.querySelector('.campaign-draft-name')
          const line = node.querySelector('.campaign-name-line')
          const date = node.querySelector('.campaign-send-time-line')
          return { kind: draftName ? 'draft' : 'campaign', name: draftName ? draftName.textContent.trim() : line ? line.childNodes[0].textContent.trim() : '?',
            date: date ? date.textContent.trim() : '?' }
        })
        const text = document.querySelector('.campaign-filter-pager span')?.textContent.trim() || ''
        // 0 dòng: bảng được thay bằng câu báo trống (không còn tiêu đề cột), chờ đúng câu đó thay vì dòng "đang tải".
        const empty = document.querySelector('.campaign-table-scroll .empty-state-text')?.textContent.trim() || ''
        const loading = !!document.querySelector('.campaign-table-loading-row')
        return JSON.stringify(got) === JSON.stringify(rows) && text === pager && !loading
          && (emptyText ? empty === 'Không có chiến dịch phù hợp bộ lọc' : empty === '')
      }, { rows, pager, emptyText }, { timeout: 20000 }).then(() => true, () => false)
      const gotRows = await readRows()
      if (!settled) {
        const first = rows.findIndex((row, i) => JSON.stringify(row) !== JSON.stringify(gotRows[i]))
        throw new Error(`[${label}] bảng lệch mô hình. trạng thái ${describe()}\n  phân trang: muốn "${pager}", có "${await readPager()}"\n  dòng ${first}: muốn ${JSON.stringify(rows[first])}, có ${JSON.stringify(gotRows[first])}\n  số dòng muốn ${rows.length}, có ${gotRows.length}\n  lần đọc cuối: ${JSON.stringify(calls.at(-1)?.query)} ${calls.at(-1)?.error || ''}`)
      }
      // Lần đọc cuối do giao diện gửi: đúng bộ lọc, trang, mốc nháp; repository trả đúng thứ tự id của DB.
      const last = calls.at(-1)
      assert.ok(last && last.result, `[${label}] không có lần đọc thành công: ${last?.error}`)
      assert.deepEqual(last.query.filters, expectedFilters(ui), `[${label}] bộ lọc gửi đi`)
      assert.equal(last.query.page, ui.page, `[${label}] trang gửi đi`)
      assert.deepEqual(last.query.drafts, expectedDrafts(ui, serverSort), `[${label}] mốc nháp gửi đi`)
      assert.deepEqual(last.result.order, slice, `[${label}] thứ tự repository trả`)
      assert.deepEqual(last.result.items.map(item => item.id), slice.filter(o => o.kind === 'campaign').map(o => Number(o.id)), `[${label}] chiến dịch trong trang`)
      assert.equal(last.result.total, order.length)
      assert.equal(last.result.campaignTotal, campaignTotal)
      if (serverSort) {
        assert.deepEqual(last.result.sort, { by: ui.sort.by, dir: ui.sort.by === 'default' ? 'desc' : ui.sort.dir }, `[${label}] sort DB trả`)
        assert.deepEqual(last.result.accountActivity.map(a => [a.accountId, Date.parse(a.lastRunAt)]),
          [...ACTIVITY.entries()].sort((a, b) => a[0] - b[0]), `[${label}] accountActivity`)
      } else {
        assert.equal('sort' in last.result, false, `[${label}] DB cũ không được có sort`)
        assert.equal('accountActivity' in last.result, false)
      }
      // Ô Sắp xếp, nút chiều, tiêu đề cột ngày, ô Thời gian.
      const effective = serverSort ? ui.sort.by : 'default'
      if (!emptyText) assert.equal((await header.textContent()).trim(), SORT_HEADERS[effective], `[${label}] tiêu đề cột ngày`)
      else assert.equal(await header.count(), 0, `[${label}] 0 dòng, 0 nháp thì không có bảng`)
      assert.equal(await sortButton.isDisabled(), !serverSort)
      assert.equal(await page.locator('.campaign-sort-outdated').count(), serverSort ? 0 : 1)
      assert.ok((await sortButton.innerText()).includes(SORT_LABELS[effective]), `[${label}] chữ ô Sắp xếp`)
      if (serverSort && ui.sort.by !== 'default') assert.equal((await dirButton.innerText()).trim(), DIR_LABEL[ui.sort.dir][ui.sort.by])
      else assert.equal(await dirButton.count(), 0)
      // Nút luôn có title "Thời gian: <cột> · <khoảng>"; chữ "<cột> · <khoảng>" chỉ hiện khi khoảng khác Tất cả.
      assert.equal(await timeButton.getAttribute('title'), `Thời gian: ${TIME_COLUMN[effective]} · ${ui.preset}`, `[${label}] title ô Thời gian`)
      assert.equal((await timeButton.innerText()).includes(`${TIME_COLUMN[effective]} · ${ui.preset}`), ui.preset !== 'Tất cả', `[${label}] chữ ô Thời gian`)
      // Cột tài khoản: hoạt động lấy từ accountActivity thật; dòng mốc chấp nhận lệch một phút (đồng hồ của trang).
      const activity = serverSort ? ACTIVITY : null
      const accountsNow = await readAccounts()
      const want = [Date.now() - MIN, Date.now(), Date.now() + MIN].map(now => JSON.stringify(expectedAccounts(ui.accountSort, activity, '', now)))
      assert.ok(want.includes(JSON.stringify(accountsNow)), `[${label}] cột tài khoản\n  muốn ${want[1]}\n  có   ${JSON.stringify(accountsNow)}`)
      const options = await accountSelect.locator('option').evaluateAll(nodes => nodes.map(node => node.value))
      assert.deepEqual(options, serverSort ? ['activity_desc', 'activity_asc', 'created_desc', 'created_asc', 'name'] : ['created_desc', 'created_asc', 'name'])
      const effectiveAccountSort = !serverSort && ui.accountSort.startsWith('activity') ? (ui.accountSort === 'activity_asc' ? 'created_asc' : 'created_desc') : ui.accountSort
      assert.equal(await accountSelect.inputValue(), effectiveAccountSort)
    }

    const chooseSort = async by => {
      await sortButton.click()
      const popover = page.getByRole('dialog', { name: 'Sắp xếp chiến dịch' })
      await popover.waitFor()
      await popover.getByRole('button', { name: SORT_LABELS[by], exact: true }).click()
      await popover.waitFor({ state: 'detached' })
      if (by !== ui.sort.by) { ui.sort = { by, dir: defaultDir(by) }; ui.page = 1 }
    }
    const flipDir = async () => {
      await dirButton.click()
      ui.sort = { ...ui.sort, dir: ui.sort.dir === 'asc' ? 'desc' : 'asc' }
      ui.page = 1
    }
    const chooseTime = async label => {
      const popover = page.locator('.campaign-time-filter-popover')
      if (!(await popover.isVisible())) await timeButton.click()
      await popover.waitFor()
      const column = (await popover.locator('.campaign-time-filter-column').innerText()).trim()
      assert.equal(column, `Lọc theo ${TIME_COLUMN[serverSort ? ui.sort.by : 'default']}`)
      await popover.getByRole('button', { name: label, exact: true }).click()
      // Chọn xong bảng vẫn mở (giao diện vốn vậy): bấm lại nút để đóng như người dùng.
      if (await popover.isVisible()) await timeButton.click()
      await popover.waitFor({ state: 'detached' })
      if (label !== ui.preset) ui.page = 1
      ui.preset = label
    }
    const typeSearch = async text => {
      await page.getByLabel('Tìm chiến dịch').fill(text)
      if (text.trim() !== ui.search.trim()) ui.page = 1
      ui.search = text
    }
    const filterAccount = async accountId => {
      const card = page.locator('.account-card', { has: page.locator('.account-card-name-text', { hasText: new RegExp(`^${UI_ACCOUNTS.find(a => a.id === accountId).name}$`) }) })
      await card.click({ button: 'right' })
      await page.locator('.context-menu-item', { hasText: 'Hiển thị chiến dịch' }).click()
      if (accountId !== ui.filterAccountId) ui.page = 1
      ui.filterAccountId = accountId
    }
    const clearAccountFilter = async () => {
      await page.locator('.campaign-filter-bar button[title="Bỏ lọc"]').click()
      ui.filterAccountId = null
      ui.page = 1
    }
    const turnPage = async delta => {
      await page.getByRole('button', { name: delta > 0 ? 'Trang chiến dịch sau' : 'Trang chiến dịch trước' }).click()
      ui.page += delta
    }
    const chooseAccountSort = async key => {
      await accountSelect.selectOption(key)
      ui.accountSort = key
    }
    const reopen = async () => {
      // Mở lại trang: giữ cách sắp chiến dịch và cách sắp tài khoản (lưu máy), ô Thời gian / tìm / lọc tài khoản về mặc định.
      await page.evaluate(() => window.dbUi.remount())
      ui.preset = '7 ngày'
      ui.search = ''
      ui.filterAccountId = null
      ui.page = 1
    }

    // 1. DB cũ (thân production 14/12): khoá ô Sắp xếp, thứ tự cũ, cột tài khoản theo ngày tạo, không có "Hoạt động…".
    await page.locator('.campaign-table-row').first().waitFor()
    await verify('DB cũ: mở trang')
    await chooseTime('Tất cả')
    await verify('DB cũ: Tất cả')
    await turnPage(1)
    await verify('DB cũ: trang 2')
    await shot('01-db-cu')
    pass('DB cũ: ô Sắp xếp khoá kèm câu báo, danh sách và phân trang theo thứ tự cũ, cột tài khoản không có "Hoạt động…"')

    // 2. Apply V785 rồi mở lại trang.
    // DB_UI_MUTANT=sql-tie: cài bản V785 đảo thứ tự id khi trùng giờ / trùng tên, để kiểm chính bài kiểm (phải hỏng).
    if (process.env.DB_UI_MUTANT === 'sql-tie') {
      assert.ok(V785.NEW.includes('kind, id DESC, key ASC'))
      sql(V785.NEW.split('kind, id DESC, key ASC').join('kind, id ASC, key ASC'))
    } else {
      sql(V785.migration)
      assert.equal(sql(`SELECT md5(pg_get_functiondef('${V785.SIG}'::regprocedure))`), V785.NEW_MD5)
    }
    serverSort = true
    await reopen()
    await verify('V785: mở lại trang')
    await chooseTime('Tất cả')
    await verify('V785: Tất cả')
    pass('V785: ô Sắp xếp mở, cột tài khoản "Hoạt động gần nhất" theo accountActivity thật')

    // 3. Mỗi cách sắp × chiều, đọc đủ trang 1 → 3.
    for (const by of ['created', 'last_run', 'updated', 'schedule', 'name', 'default']) {
      await chooseSort(by)
      for (const flip of by === 'default' ? [false] : [false, true]) {
        if (flip) await flipDir()
        await verify(`${by} ${ui.sort.dir} trang 1`)
        const pages = Math.ceil(expectedOrder(ui, serverSort).length / 100)
        for (let p = 2; p <= pages; p++) { await turnPage(1); await verify(`${by} ${ui.sort.dir} trang ${p}`) }
        if (pages > 1) { await turnPage(-1); await verify(`${by} ${ui.sort.dir} lùi trang`) }
      }
      await shot(`02-${by}`)
    }
    pass('mỗi cách sắp × chiều: mọi trang đúng thứ tự DB (cả nháp, chưa chạy, trùng giờ, trùng tên), cột ngày, nút chiều, phân trang')

    // 4. Ô Thời gian lọc theo cột đang sắp.
    for (const [by, presets] of [['created', ['30 ngày', 'Tháng này', '7 ngày']], ['last_run', ['Hôm nay', 'Hôm qua', '60 ngày']],
      ['updated', ['Tháng trước', '90 ngày']], ['schedule', ['7 ngày', 'Tháng này']], ['name', ['30 ngày']], ['default', ['60 ngày']]]) {
      await chooseSort(by)
      for (const preset of presets) { await chooseTime(preset); await verify(`${by} + ${preset}`) }
    }
    await chooseTime('Tất cả')
    pass('ô Thời gian lọc theo cột đang sắp (Ngày tạo / Ngày chạy / Ngày cập nhật / Lịch gửi), nháp lọc cùng luật')

    // 5. Tìm kiếm (bỏ dấu, hoa thường) và lọc theo tài khoản (cả tài khoản phụ), kết hợp cách sắp.
    await chooseSort('name')
    for (const text of ['cham soc', 'ƯU ĐÃI', 'dai ly', 'nháp', '12']) { await typeSearch(text); await verify(`tìm "${text}"`) }
    await typeSearch('')
    await filterAccount(204)
    await verify('lọc FB An')
    await chooseSort('last_run')
    await verify('lọc FB An, Ngày chạy')
    await filterAccount(206)
    await verify('lọc SMS Hà (nháp có hai tài khoản)')
    await clearAccountFilter()
    await verify('bỏ lọc tài khoản')
    await shot('03-tim-loc')
    pass('tìm kiếm bỏ dấu và lọc theo tài khoản (chính / phụ) đúng với cách sắp, nháp lọc theo tài khoản')

    // 6. Cột tài khoản: từng cách sắp, tìm kiếm không đổi accountActivity.
    for (const key of ['activity_asc', 'created_desc', 'created_asc', 'name', 'activity_desc']) { await chooseAccountSort(key); await verify(`tài khoản ${key}`) }
    await typeSearch('cham soc')
    await verify('tài khoản: tìm chiến dịch không đổi accountActivity')
    await typeSearch('')
    pass('cột tài khoản: Hoạt động gần nhất / lâu nhất, Tạo gần nhất / cũ nhất, Tên; dòng mốc từ accountActivity')

    // 7. Mở lại trang: giữ cách sắp đã lưu, bộ lọc về mặc định.
    await chooseSort('updated')
    await flipDir()
    await reopen()
    await verify('mở lại: giữ Ngày cập nhật Cũ nhất, ô Thời gian về 7 ngày')
    pass('mở lại: giữ cách sắp chiến dịch và tài khoản, ô Thời gian / tìm / lọc tài khoản về mặc định')

    // 8. Thao tác ngẫu nhiên, so với mô hình sau mỗi bước.
    const SEARCHES = ['cham soc', 'Chăm Sóc', 'ưu đãi', 'dai ly', 'nháp', 'abc', '1', 'quan 7', 'kết', 'zzz-không-có']
    const PRESET_LABELS = Object.keys(PRESETS)
    const ACCOUNT_SORTS = ['activity_desc', 'activity_asc', 'created_desc', 'created_asc', 'name']
    const actionsDone = {}
    for (let i = 0; i < WALK; i++) {
      const pages = Math.max(1, Math.ceil(expectedOrder(ui, serverSort).length / 100))
      const choices = ['sort', 'sort', 'time', 'time', 'search', 'account', 'accountSort', 'reopen']
      if (ui.sort.by !== 'default') choices.push('flip', 'flip')
      if (ui.page < pages) choices.push('next', 'next')
      if (ui.page > 1) choices.push('prev')
      if (ui.filterAccountId) choices.push('clearAccount')
      if (ui.search) choices.push('clearSearch')
      const action = pick(choices)
      actionsDone[action] = (actionsDone[action] || 0) + 1
      if (action === 'sort') await chooseSort(pick(Object.keys(SORT_LABELS)))
      else if (action === 'flip') await flipDir()
      else if (action === 'time') await chooseTime(pick(PRESET_LABELS))
      else if (action === 'search') await typeSearch(pick(SEARCHES))
      else if (action === 'clearSearch') await typeSearch('')
      else if (action === 'account') await filterAccount(pick(UI_ACCOUNTS).id)
      else if (action === 'clearAccount') await clearAccountFilter()
      else if (action === 'next') await turnPage(1)
      else if (action === 'prev') await turnPage(-1)
      else if (action === 'accountSort') await chooseAccountSort(pick(ACCOUNT_SORTS))
      else if (action === 'reopen') await reopen()
      await verify(`ngẫu nhiên ${i + 1}: ${action}`)
    }
    pass(`thao tác ngẫu nhiên ${WALK} bước (hạt giống ${SEED}): ${Object.entries(actionsDone).map(([k, v]) => `${k} ${v}`).join(', ')}`)

    // 9. Gỡ V785: giao diện về như DB cũ, cách sắp đã lưu vẫn giữ.
    sql(V785.rollback)
    assert.equal(sql(`SELECT md5(pg_get_functiondef('${V785.SIG}'::regprocedure))`), V785.OLD_MD5)
    serverSort = false
    await reopen()
    await verify('gỡ V785: mở lại')
    await chooseTime('Tất cả')
    await verify('gỡ V785: Tất cả')
    await shot('04-go-v785')
    pass('gỡ V785: ô Sắp xếp khoá lại, thứ tự cũ, cột tài khoản theo ngày tạo, cách sắp đã lưu vẫn giữ')

    assert.deepEqual(pageErrors, [])
    assert.deepEqual(await page.evaluate(() => window.dbUi.state.errors), [])
    assert.ok(calls.every(call => !call.error), `có lần đọc lỗi: ${calls.filter(call => call.error).map(call => call.error).join('; ')}`)
    pass(`không có lỗi trang, ${calls.length} lần đọc qua repository thật đều thành công, ${step} lần so mô hình`)
  } catch (error) {
    // In chẩn đoán: lỗi trang, lần đọc cuối và ảnh màn hình (DB_UI_SHOTS) trước khi báo lỗi.
    const page = browser.contexts()[0]?.pages()[0]
    if (page) {
      console.error('pageErrors:', JSON.stringify(await page.evaluate(() => window.dbUi?.state.errors).catch(() => null)))
      console.error('store:', JSON.stringify(await page.evaluate(() => { const s = window.dbUi?.store?.getState(); return s && { query: s.campaignPageQuery, resultKey: s.campaignPageResultKey, active: s.campaignPageActive, dirty: s.campaignPageDirty, error: s.campaignPageError, visibility: document.visibilityState } }).catch(error => String(error))))
      if (shots) await page.screenshot({ path: path.join(shots, 'loi.png') }).catch(() => {})
    }
    console.error('số lần đọc:', calls.length, 'lần cuối:', JSON.stringify(calls.at(-1)?.query), calls.at(-1)?.error || '')
    throw error
  } finally {
    await browser.close()
    fs.rmSync(temp, { recursive: true, force: true })
    pg.stop()
  }
  console.log(`campaign list sort DB UI: ${passed} nhóm đạt (hạt giống ${SEED})`)
}

main().catch(error => { console.error(error); process.exit(1) })
