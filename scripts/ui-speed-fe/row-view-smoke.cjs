#!/usr/bin/env node
/* Chữ trên một dòng chiến dịch của giao diện mới (src/shared/campaignRowView.ts) và bộ nhớ trang (src/renderer/src/lib/pageCache.ts).
 * Chạy: node scripts/ui-speed-fe/row-view-smoke.cjs */
const path = require('node:path')
const esbuild = require('esbuild')
const root = path.resolve(__dirname, '..', '..')
const load = file => {
  const out = esbuild.buildSync({ entryPoints: [path.join(root, file)], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}
const { campaignRowView, formatDayWord, limitUnit, mainLimitAction, sumTodayLimits } = load('src/shared/campaignRowView.ts')
const { PageCache, pageCacheKey } = load('src/renderer/src/lib/pageCache.ts')

let failed = 0
const check = (label, ok, detail) => {
  if (ok) console.log(`PASS ${label}`)
  else { failed++; console.log(`FAIL ${label}${detail !== undefined ? `\n     ${JSON.stringify(detail)}` : ''}`) }
}
// 14:00 giờ Việt Nam 16/12/2026.
const now = Date.parse('2026-12-16T07:00:00.000Z')
const nextDay = Date.parse('2026-12-16T17:00:00.000Z')
const action = (code, over = {}) => ({ code, name: code, limited: true, dayUsed: 12, dayLimit: 30, windowLimit: 9, windowMinutes: 65, windowUsed: 2,
  windowTimes: [], windowAtLeast: false, locked: false, lockedUntil: null, ...over })
const item = (actions, accountId = 11) => ({ campaignId: 1, accountId, resumeKnown: true, skippableCodes: [], actions })
const base = { status: 'đang chạy', note: '', schedule: '2026-12-16T01:00:00.000Z', inputDataCompletedCount: 3, inputDataTotalCount: 10,
  dataTargetSourceMode: 'direct', completedAt: null, lastRunAt: null }
const ok = { loginStatus: 'đã đăng nhập', status: 'đang chạy', isActive: true, flatformType: 'zalo' }

// Ngày theo giờ Việt Nam.
check('hôm nay', formatDayWord(Date.parse('2026-12-15T18:00:00.000Z'), now) === 'hôm nay')
check('hôm qua', formatDayWord(Date.parse('2026-12-15T16:59:00.000Z'), now) === 'hôm qua')
check('ngày khác', formatDayWord(Date.parse('2026-12-10T03:00:00.000Z'), now) === '10/12')

// Đơn vị theo mã việc.
for (const [code, unit] of [['zalo_message_stranger', 'tin'], ['fb_post_group', 'bài'], ['fb_comment', 'comment'], ['zalo_add_friend', 'lời mời'], ['fb_like_post', 'lượt thích'], ['sms_send', 'SMS']]) {
  check(`đơn vị ${code}`, limitUnit(code) === unit, limitUnit(code))
}

// Việc chính bỏ bước tra số.
const phone = item([action('zalo_find_phone_user', { dayUsed: 50, dayLimit: 200 }), action('zalo_message_stranger', { dayUsed: 12, dayLimit: 30 })])
check('việc chính bỏ bước tra số', mainLimitAction(phone)?.code === 'zalo_message_stranger', mainLimitAction(phone))

// Đang chạy: "12/30 tin".
let view = campaignRowView({ campaign: base, account: ok, limit: phone, nextDayStartsAtMs: nextDay, nowMs: now })
check('đang chạy: chữ và nút', view.statusWord === 'Đang chạy' && view.todayText === '12/30 tin' && view.mainAction === 'pause', view)

// Đủ lượt ngày.
view = campaignRowView({ campaign: base, account: ok, limit: item([action('zalo_message_stranger', { dayUsed: 30 })]), nextDayStartsAtMs: nextDay, nowMs: now })
check('đủ lượt ngày', view.todayText === '30/30, đủ lượt', view.todayText)

// Mất đăng nhập: nút Đăng nhập, viền.
view = campaignRowView({ campaign: { ...base, status: 'chờ xử lý' }, account: { ...ok, loginStatus: 'chưa đăng nhập' }, nowMs: now })
check('mất đăng nhập', view.mainAction === 'login' && view.mainLabel === 'Đăng nhập' && view.mainUrgent, view)
view = campaignRowView({ campaign: { ...base, status: 'chờ xử lý' }, account: { ...ok, loginStatus: 'checkpoint' }, nowMs: now })
check('cần xác minh', view.mainLabel === 'Xác minh', view)

// Tạm dừng: bị hệ thống dừng (có ghi chú) khác khách tự dừng.
view = campaignRowView({ campaign: { ...base, status: 'tạm dừng', note: 'Dừng sau 4 data lỗi liên tiếp' }, account: ok, note: 'Dừng sau 4 data lỗi liên tiếp', nowMs: now })
check('bị dừng', view.statusWord === 'Bị dừng' && view.statusTone === 'bad' && view.mainLabel === 'Chạy tiếp' && view.mainUrgent, view)
view = campaignRowView({ campaign: { ...base, status: 'tạm dừng' }, account: ok, nowMs: now })
check('tự tạm dừng', view.statusWord === 'Tạm dừng' && view.todayText === 'Bạn đã tạm dừng' && !view.mainUrgent, view)

// Hoàn thành: "Xong hôm qua", nút Nhân bản.
view = campaignRowView({ campaign: { ...base, status: 'hoàn thành', completedAt: '2026-12-15T10:00:00.000Z' }, account: ok, nowMs: now })
check('hoàn thành', view.todayText === 'Xong hôm qua' && view.mainAction === 'clone', view)

// Đang bấm dừng.
view = campaignRowView({ campaign: base, account: ok, pending: 'pausing', nowMs: now })
check('đang dừng', view.statusWord === 'Đang dừng…', view)

// Sau 00:00: lượt ngày về 0 dù số đọc lúc trước còn cũ.
view = campaignRowView({ campaign: base, account: ok, limit: phone, nextDayStartsAtMs: nextDay, nowMs: nextDay + 60_000 })
check('qua ngày mới thì về 0', view.todayText.startsWith('0/30'), view.todayText)

// Cộng hôm nay: hai chiến dịch cùng tài khoản chỉ tính một lần.
const total = sumTodayLimits([phone, phone, item([action('zalo_message_stranger', { dayUsed: 5, dayLimit: 20 })], 12)], now, nextDay)
check('cộng hôm nay theo tài khoản', total && total.used === 17 && total.limit === 50, total)
check('không có giới hạn thì null', sumTodayLimits([], now, nextDay) === null)

// Bộ nhớ trang: khoá ổn định, bỏ cũ nhất, bỏ theo chiến dịch.
check('khoá không phụ thuộc thứ tự', pageCacheKey(5, { page: 2, status: 'x' }) === pageCacheKey(5, { status: 'x', page: 2 }))
check('khoá bỏ trường trống', pageCacheKey(5, { page: 1, search: '' }) === pageCacheKey(5, { page: 1 }))
const cache = new PageCache(2)
cache.set('5:a', 1); cache.set('5:b', 2); cache.get('5:a'); cache.set('6:c', 3)
check('bỏ trang ít dùng nhất', cache.get('5:b') === undefined && cache.get('5:a')?.value === 1 && cache.size === 2)
cache.drop('5:')
check('bỏ theo chiến dịch', cache.get('5:a') === undefined && cache.get('6:c')?.value === 3)

console.log(failed ? `\n${failed} lỗi` : '\nĐạt hết')
process.exit(failed ? 1 : 0)
