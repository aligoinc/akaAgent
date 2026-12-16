// Kiểm lý do ngắn trên dòng chiến dịch: node scripts/ui-speed-fe/short-reason-smoke.cjs
const path = require('path')
const { buildSync } = require('esbuild')
const root = path.resolve(__dirname, '../..')
const out = buildSync({ entryPoints: [path.join(root, 'src/shared/campaignShortReason.ts')], bundle: true, write: false, platform: 'node', format: 'cjs' })
const mod = { exports: {} }
new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
const { campaignShortReason } = mod.exports

const now = Date.parse('2026-12-16T03:00:00Z') // 10:00 giờ VN
const base = { status: 'chờ xử lý', note: null, schedule: '2026-12-16T02:00:00Z', inputDataCompletedCount: 3, inputDataTotalCount: 10, dataTargetSourceMode: 'direct' }
const ok = { loginStatus: 'đã đăng nhập', status: 'chờ xử lý', isActive: true }
const cases = [
  ['đang chờ, tới giờ, còn data', base, ok, null],
  ['mất đăng nhập', base, { ...ok, loginStatus: 'chưa đăng nhập' }, 'Mất đăng nhập'],
  ['checkpoint', { ...base, status: 'đang chạy' }, { ...ok, loginStatus: 'checkpoint' }, 'Tài khoản cần xác minh'],
  ['tài khoản tạm dừng', base, { ...ok, status: 'tạm dừng' }, 'Tài khoản đang tạm dừng'],
  ['hệ thống dừng', { ...base, status: 'tạm dừng', note: 'Dừng sau 4 data lỗi liên tiếp' }, ok, 'Đã bị dừng, xem lý do'],
  ['khách tự dừng', { ...base, status: 'tạm dừng' }, ok, 'Bạn đã tạm dừng'],
  ['tạm dừng mà mất đăng nhập: báo dừng', { ...base, status: 'tạm dừng', note: 'x' }, { ...ok, loginStatus: 'chưa đăng nhập' }, 'Đã bị dừng, xem lý do'],
  ['câu chờ engine', { ...base, note: '⏳ Kết nối mạng bị gián đoạn, chạy tiếp lúc 10:35 (NET01)' }, ok, 'Chạy tiếp lúc 10:35'],
  ['câu chờ có ngày', { ...base, note: '⏳ Đạt giới hạn ngày, chạy tiếp lúc 00:00 17/12 (LIM01)' }, ok, 'Chạy tiếp lúc 00:00 17/12'],
  ['đạt giới hạn', { ...base, note: 'Đạt giới hạn 30 lượt/ngày' }, ok, 'Đủ lượt, chờ lượt mới'],
  ['hẹn giờ trong ngày', { ...base, schedule: '2026-12-16T07:00:00Z' }, ok, 'Chạy lúc 14:00'],
  ['hẹn ngày khác', { ...base, schedule: '2026-12-17T01:30:00Z' }, ok, 'Chạy lúc 08:30 17/12'],
  ['hết data', { ...base, inputDataCompletedCount: 10 }, ok, 'Đã chạy hết data'],
  ['nhóm data không báo hết data', { ...base, inputDataCompletedCount: 10, dataTargetSourceMode: 'data_group' }, ok, null],
  ['không có data', { ...base, inputDataTotalCount: 0, inputDataCompletedCount: 0 }, ok, null],
  ['hoàn thành', { ...base, status: 'hoàn thành' }, { ...ok, loginStatus: 'chưa đăng nhập' }, null],
  ['đang chạy bình thường', { ...base, status: 'đang chạy' }, ok, null],
  ['không có tài khoản', base, null, null],
  ['lịch hỏng', { ...base, schedule: 'abc' }, ok, null],
  // Vòng kiểm thử 16/12/2026: SMS theo máy gửi, ghi chú lạ, giờ chạy tiếp vô lý.
  ['SMS có máy gửi', base, { ...ok, loginStatus: 'chưa đăng nhập', flatformType: 'sms', mobileDeviceId: 'x' }, null],
  ['SMS không có máy gửi', base, { ...ok, loginStatus: 'chưa đăng nhập', flatformType: 'sms', mobileDeviceId: null }, 'Chưa có máy gửi'],
  ['SMS chưa biết máy gửi', base, { ...ok, loginStatus: 'chưa đăng nhập', flatformType: 'sms' }, null],
  ['SMS tài khoản tạm dừng', base, { ...ok, loginStatus: 'chưa đăng nhập', flatformType: 'sms', mobileDeviceId: 'x', status: 'tạm dừng' }, 'Tài khoản đang tạm dừng'],
  ['ghi chú là số', { ...base, note: 123 }, ok, null],
  ['giờ chạy tiếp vô lý', { ...base, note: '⏳ chạy tiếp lúc 25:99 40/13' }, ok, null],
  ['giờ 24:00', { ...base, note: 'chạy tiếp lúc 24:00' }, ok, null],
  ['ghi chú chỉ ký tự ẩn', { ...base, status: 'tạm dừng', note: '\u200b' }, ok, 'Bạn đã tạm dừng'],
  ['trạng thái có khoảng trắng', { ...base, status: ' tạm dừng ' }, ok, 'Bạn đã tạm dừng'],
]
let failed = 0
for (const [name, campaign, account, expected] of cases) {
  const got = campaignShortReason(campaign, account, now)?.text ?? null
  const pass = got === expected
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}: ${got}${pass ? '' : ` (cần ${expected})`}`)
}
const sms = campaignShortReason(base, { ...ok, flatformType: 'sms', mobileDeviceId: '' }, now)
if (!(sms?.needsAction && sms.tone === 'warn')) { failed++; console.log('FAIL SMS thiếu máy gửi phải cần xử lý, màu vàng') }
const needs = campaignShortReason({ ...base, status: 'tạm dừng', note: 'x' }, ok, now)
if (!needs?.needsAction) { failed++; console.log('FAIL dừng do hệ thống phải cần xử lý') }
console.log(failed ? `${failed} ca hỏng` : `Đạt ${cases.length + 2} ca`)
process.exit(failed ? 1 : 0)
