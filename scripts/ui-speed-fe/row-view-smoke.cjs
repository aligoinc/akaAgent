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
check('bị dừng: dòng lý do đỏ là ghi chú, nút chạy tiếp, biểu tượng cảnh báo', view.hint === 'Dừng sau 4 data lỗi liên tiếp' && view.hintTone === 'bad' && view.toggle === 'resume' && view.statusIcon === 'alert', view)
view = campaignRowView({ campaign: { ...base, status: 'tạm dừng' }, account: ok, nowMs: now })
check('tự tạm dừng', view.statusWord === 'Tạm dừng' && view.todayText === 'Bạn đã tạm dừng' && !view.mainUrgent, view)
// Anh chốt 16/12/2026: tạm dừng màu đỏ nhạt như Web, không xám như bản nháp.
check('tự tạm dừng: tông đỏ nhạt, biểu tượng tạm dừng, không có dòng lý do', view.statusTone === 'paused' && view.statusIcon === 'pause' && view.toggle === 'resume' && view.hint === '', view)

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

// Vòng kiểm thử 16/12/2026: trạng thái lạ, lịch tuần / tháng đọc như bộ chạy.
for (const status of ['', null, undefined, 0]) {
  const odd = campaignRowView({ campaign: { ...base, status }, account: ok, nowMs: now })
  check(`trạng thái ${JSON.stringify(status)} hiện "Không rõ"`, odd.statusWord === 'Không rõ' && odd.mainAction === 'none', odd)
}
check('" tạm dừng " là tạm dừng', campaignRowView({ campaign: { ...base, status: ' tạm dừng ' }, account: ok, nowMs: now }).mainAction === 'resume')
check('"ĐANG CHẠY" là đang chạy', campaignRowView({ campaign: { ...base, status: 'ĐANG CHẠY' }, account: ok, nowMs: now }).statusWord === 'Đang chạy')
check('"đang xử lý" hiện nguyên chữ', campaignRowView({ campaign: { ...base, status: 'đang xử lý' }, account: ok, nowMs: now }).statusWord === 'Đang xử lý')
check('ghi chú là số không lỗi', typeof campaignRowView({ campaign: { ...base, status: 'tạm dừng', note: 123 }, account: ok, note: 123, nowMs: now }).statusWord === 'string')
const { describeCampaignSchedule } = load('src/shared/campaignOverviewText.ts')
const sched = (type, value) => describeCampaignSchedule({ scheduleType: type, scheduleWeekDays: type === 'weekly' ? value : undefined, scheduleDays: type === 'monthly' ? value : undefined, schedule: '2026-12-16T01:00:00Z', extraSettings: {} })
const allMonth = Array.from({ length: 31 }, (_x, i) => String(i + 1).padStart(2, '0')).join(', ')
for (const [type, value, start] of [
  ['weekly', '3,4,5,6,8,7,2', 'Mọi ngày trong tuần'], ['weekly', '8,2,2,4', 'Thứ 2, thứ 4, chủ nhật'], ['weekly', '9,0,abc', 'Theo tuần'],
  ['monthly', allMonth, 'Mọi ngày trong tháng'], ['monthly', '1,2,3,4,5,6,7,8,9,10,11,12,13,14,1,5,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31', 'Ngày 1–14, 16–31 mỗi tháng'],
  ['monthly', '1,3,5,7,9,11,13,15,17,19,21,23,25,27,29,31', '16 ngày mỗi tháng'], ['monthly', '05,1', 'Ngày 1, 5 mỗi tháng'], ['monthly', ', , ,', 'Theo tháng']
]) {
  const text = sched(type, value)
  check(`lịch ${type} "${value.slice(0, 20)}" → ${start}`, text.startsWith(start), text)
}
check('giờ dừng 25:61 bị bỏ', !describeCampaignSchedule({ scheduleType: 'daily', schedule: '2026-12-16T01:00:00Z', dailyStopTime: '25:61', extraSettings: {} }).includes('25:61'))

console.log(failed ? `\n${failed} lỗi` : '\nĐạt hết')
process.exit(failed ? 1 : 0)
