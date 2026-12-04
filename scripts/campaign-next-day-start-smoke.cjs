// "Ngày mới chạy tiếp lúc X" (anh chốt 04/12/2026): luật dùng chung src/shared/campaignNextDayStart.ts (bản chép nguyên văn của
// akaAgentWebApp packages/control-api/src/campaignNextDayStart.ts). Không cần DB. Bước cập nhật lịch đầu ngày dùng luật này được kiểm ở
// scripts/campaign-schedule-fixes-smoke.cjs và scripts/schedule-fixes-sim/.
// Chạy: node scripts/campaign-next-day-start-smoke.cjs   (WEBAPP_REPO=<checkout akaAgentWebApp> để so md5 hai bản)
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const ROOT = path.resolve(__dirname, '..')
function load(file) {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const module_ = { exports: {} }
  new Function('module', 'exports', 'require', outputText)(module_, module_.exports, require)
  return module_.exports
}
const m = load('src/shared/campaignNextDayStart.ts')
let cases = 0
const ok = name => { cases++; console.log(`PASS ${name}`) }

const webapp = process.env.WEBAPP_REPO || path.resolve(ROOT, '..', 'akaAgentWebApp')
const original = path.join(webapp, 'packages/control-api/src/campaignNextDayStart.ts')
if (fs.existsSync(original)) {
  const md5 = file => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
  assert.equal(md5(path.join(ROOT, 'src/shared/campaignNextDayStart.ts')), md5(original), 'bản Desktop phải giống hệt bản WebApp')
  ok('bản chép Desktop trùng md5 bản WebApp')
} else console.log(`SKIP so md5 (không thấy ${original})`)

// Đọc giờ.
assert.equal(m.normalizeNextDayStartTime('8:00'), '08:00')
assert.equal(m.normalizeNextDayStartTime('08:00:59'), '08:00')
assert.equal(m.normalizeNextDayStartTime(' 23:58 '), '23:58')
for (const bad of ['', '8', '8:5', '24:00', '12:60', '12:00:60', 'abc', null, undefined, 8, {}]) assert.equal(m.normalizeNextDayStartTime(bad), null, String(bad))
assert.equal(m.nextDayStartTimeFromSettings(undefined), '08:00')
assert.equal(m.nextDayStartTimeFromSettings({ nextDayStartTime: '0:00' }), '00:00')
assert.equal(m.nextDayStartTimeFromSettings({ nextDayStartTime: 'x' }), '08:00')
ok('đọc giờ, mặc định 08:00')

// Loại chiến dịch dùng ô này.
assert.equal(m.campaignUsesNextDayStart({ scheduleType: 'daily', continueNextDay: false, actionId: 'zalo_message_phone' }), true)
assert.equal(m.campaignUsesNextDayStart({ continueNextDay: undefined, actionId: 'facebook_group_post' }), true, 'thiếu loại lịch = hằng ngày, thiếu cờ = không tích')
assert.equal(m.campaignUsesNextDayStart({ scheduleType: 'daily', continueNextDay: true, actionId: 'zalo_message_phone' }), false)
assert.equal(m.campaignUsesNextDayStart({ scheduleType: 'weekly', continueNextDay: false, actionId: 'zalo_message_phone' }), false)
for (const action of ['facebook_newsfeed_interaction', 'zalo_message_birthday', 'zalo_message_group_realtime', 'sms_send', 'voice_call']) {
  assert.equal(m.campaignUsesNextDayStart({ scheduleType: 'daily', continueNextDay: false, actionId: action }), false, action)
  assert.equal(m.supportsNextDayStart(action), false, action)
}
ok('loại chiến dịch dùng ô giờ')

// Kiểm lúc lưu.
assert.equal(m.nextDayStartError('08:00', null), null)
assert.equal(m.nextDayStartError('00:00', '18:00'), null, 'nửa đêm hợp lệ')
assert.equal(m.nextDayStartError('17:59', '18:00'), null)
assert.equal(m.nextDayStartError('18:00', '18:00'), m.NEXT_DAY_START_BEFORE_STOP_ERROR)
assert.equal(m.nextDayStartError('18:00', '18:00:30'), null, 'giờ dừng có giây')
assert.equal(m.nextDayStartError('19:00', '18:00:00'), m.NEXT_DAY_START_BEFORE_STOP_ERROR)
assert.equal(m.nextDayStartError('23:58', ''), null, 'giờ dừng trống = không đặt')
assert.equal(m.nextDayStartError('23:59', null), m.NEXT_DAY_START_DRAIN_ERROR)
assert.equal(m.nextDayStartError('', null), m.NEXT_DAY_START_REQUIRED_ERROR)
assert.equal(m.nextDayStartError('25:00', null), m.NEXT_DAY_START_REQUIRED_ERROR)
ok('kiểm lúc lưu')

// Giờ bước cập nhật lịch đầu ngày dùng.
const run = c => m.resolveNextDayStartTime({ scheduleType: 'daily', continueNextDay: false, actionId: 'zalo_message_phone', ...c })
assert.equal(run({}), '08:00')
assert.equal(run({ dailyStopTime: '20:00:00' }), '08:00')
assert.equal(run({ extraSettings: { nextDayStartTime: '06:30' } }), '06:30')
assert.equal(run({ dailyStopTime: '07:00:00' }), null, 'X mặc định không trước giờ dừng: giờ hẹn gốc')
assert.equal(run({ dailyStopTime: '08:00:00', extraSettings: { nextDayStartTime: '07:00' } }), '07:00')
assert.equal(run({ extraSettings: { nextDayStartTime: '23:59' } }), null)
assert.equal(run({ continueNextDay: true }), null)
assert.equal(run({ actionId: 'zalo_message_group_realtime' }), null)
ok('giờ dùng cho lịch ngày mới')

console.log(`\n${cases}/${cases} đạt`)
