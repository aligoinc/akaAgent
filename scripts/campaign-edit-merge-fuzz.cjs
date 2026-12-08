#!/usr/bin/env node
/**
 * Thử ngẫu nhiên hàm ghép ba bản lúc lưu chiến dịch đã sửa (docs/CAMPAIGN_VIEW_THEN_EDIT_PLAN.md mục 11.5).
 *
 * Mỗi ca dựng từ một cấu hình chiến dịch thật (B, đọc chỉ đọc, để ngoài repo):
 *  - P0: dữ liệu sẽ lưu lúc vào chế độ sửa = B + mặc định form điền cho khoá B chưa có + vài giá trị form chuẩn hoá lại;
 *  - P1: P0 + các ô khách đổi (sửa, thêm, bỏ khoá; có cả khoá bộ chạy tự ghi và lịch);
 *  - D: B + bộ chạy ghi (dời lịch, vị trí xoay vòng, dấu đã lấy danh sách) + phiên khác sửa vài ô (có khi trùng giá trị khách).
 * So kết quả với một mô hình viết riêng (không dùng code của hàm): ô khách đổi phải được ghi, ô khách không đổi giữ giá trị của D,
 * hai bên cùng đổi khác nhau (trừ ô bộ chạy tự ghi) thì xung đột và không ghi gì. Có thêm mốc thay thế khi không có P0.
 *
 * Chạy: node scripts/campaign-edit-merge-fuzz.cjs <mẫu cấu hình .json ngoài repo> [--seed N] [--cases N]
 * Mẫu: mảng các dòng auto_campaigns (id, schedule, schedule_type, …, extra_settings).
 */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const args = process.argv.slice(2)
const samplesPath = args.find(arg => !arg.startsWith('--'))
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? Number(args[index + 1]) : fallback
}
if (!samplesPath) {
  console.error('Cần đường dẫn tệp mẫu cấu hình (ngoài repo).')
  process.exit(2)
}
const seed = option('seed', 1)
const casesPerSample = option('cases', 25)

// MERGE_FUZZ_MUTANT=runtime|stale: làm hỏng hàm cố ý để kiểm chính bộ thử (phải báo lỗi).
const MUTANTS = {
  runtime: ['CAMPAIGN_RUNTIME_OWNED_EXTRA_KEYS.indexOf(key) < 0', 'true'],
  stale: ['const value: Record<string, unknown> = { ...latest }', 'const value: Record<string, unknown> = { ...next }'],
}
let source = fs.readFileSync(path.join(__dirname, '../src/shared/campaignEditMerge.ts'), 'utf8')
const mutant = process.env.MERGE_FUZZ_MUTANT
if (mutant) {
  const [from, to] = MUTANTS[mutant] || []
  assert(from && source.includes(from), `không có bản hỏng ${mutant}`)
  source = source.replace(from, to)
}
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText
const merge = {}
new Function('exports', compiled)(merge)

let state = seed >>> 0 || 1
const random = () => {
  state ^= state << 13; state >>>= 0
  state ^= state >>> 17
  state ^= state << 5; state >>>= 0
  return state / 4294967296
}
const pick = list => list[Math.floor(random() * list.length)]
const chance = p => random() < p

// Mô hình so giá trị riêng: JSON sắp khoá, bỏ khoá undefined, null = undefined.
const canon = value => {
  if (value === undefined || value === null) return 'null'
  if (Array.isArray(value)) return `[${value.map(canon).join(',')}]`
  if (typeof value === 'object') {
    return `{${Object.keys(value).filter(key => value[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${canon(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}
const same = (a, b) => canon(a) === canon(b)
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value))
const present = (record, key) => Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined

const RUNTIME_EXTRA = new Set(merge.CAMPAIGN_RUNTIME_OWNED_EXTRA_KEYS)
const RUNTIME_FIELDS = new Set(merge.CAMPAIGN_RUNTIME_OWNED_FIELDS)
// Danh sách viết tay để kiểm chính danh sách trong code không bị rút bớt.
for (const key of ['sourceLinkIndex', 'contentRotationIndex', 'zaloFriendDataMaterializedAt', 'zaloBirthdayDataMaterializedDate']) {
  assert(RUNTIME_EXTRA.has(key), `thiếu khoá bộ chạy tự ghi ${key}`)
}
assert(RUNTIME_FIELDS.has('schedule'))

const toBody = row => ({
  name: `Chiến dịch ${row.id}`,
  actionId: row.action_id,
  accountId: 7,
  schedule: row.schedule,
  scheduleType: row.schedule_type ?? null,
  scheduleEndDate: row.schedule_end_date ?? null,
  dailyStopTime: row.daily_stop_time ?? null,
  continueNextDay: row.continue_next_day ?? false,
  refreshData: row.refresh_data ?? false,
  timeSleepBetween2: row.time_sleep_between_2 ?? null,
  content: `Nội dung ${row.id}`,
  extraSettings: row.extra_settings && typeof row.extra_settings === 'object' ? clone(row.extra_settings) : {},
})

const TOP_KEYS = ['name', 'accountId', 'schedule', 'scheduleType', 'scheduleEndDate', 'dailyStopTime', 'continueNextDay', 'refreshData', 'timeSleepBetween2', 'content']
const mutateValue = value => {
  if (typeof value === 'number') return value + 1 + Math.floor(random() * 5)
  if (typeof value === 'boolean') return !value
  if (typeof value === 'string') return `${value}~${Math.floor(random() * 1000)}`
  if (Array.isArray(value)) return [...value, `x${Math.floor(random() * 100)}`]
  if (value && typeof value === 'object') return { ...value, fuzz: Math.floor(random() * 100) }
  return pick([1, 'a', true, ['b'], { c: 1 }])
}
const laterSchedule = value => {
  const time = Date.parse(value)
  return Number.isFinite(time) ? new Date(time + (1 + Math.floor(random() * 3)) * 86400000).toISOString() : '2030-01-02T01:00:00.000Z'
}

let checked = 0
let conflicts = 0
let writes = 0
let unchanged = 0
const runtimeKeys = [...RUNTIME_EXTRA]

function runCase(row) {
  const before = toBody(row)
  // P0: form điền mặc định cho vài khoá (kể cả khoá bộ chạy tự ghi B chưa có) và chuẩn hoá vài giá trị.
  const base = clone(before)
  for (let i = 0; i < 3; i++) if (chance(0.5)) base.extraSettings[`formDefault${i}`] = pick([0, false, '', []])
  if (chance(0.4)) base.extraSettings[pick(runtimeKeys)] = 0
  const extraKeys = Object.keys(base.extraSettings)
  if (extraKeys.length && chance(0.3)) {
    const key = pick(extraKeys)
    if (!RUNTIME_EXTRA.has(key)) base.extraSettings[key] = mutateValue(base.extraSettings[key])
  }

  // P1: khách đổi vài ô.
  const next = clone(base)
  const userTop = new Set()
  const userExtra = new Set()
  const editCount = Math.floor(random() * 4)
  for (let i = 0; i < editCount; i++) {
    if (chance(0.35)) {
      const key = pick(TOP_KEYS)
      next[key] = key === 'schedule' ? laterSchedule(next[key]) : mutateValue(next[key])
    } else {
      const keys = Object.keys(next.extraSettings)
      const roll = random()
      if (roll < 0.15 && keys.length) delete next.extraSettings[pick(keys)]
      else if (roll < 0.3) next.extraSettings[`userNew${Math.floor(random() * 3)}`] = mutateValue(undefined)
      else if (roll < 0.38) next.extraSettings[pick(runtimeKeys)] = mutateValue(0)
      else if (keys.length) { const key = pick(keys); next.extraSettings[key] = mutateValue(next.extraSettings[key]) }
    }
  }
  for (const key of new Set([...Object.keys(base), ...Object.keys(next)])) {
    if (key !== 'extraSettings' && !same(base[key], next[key])) userTop.add(key)
  }
  for (const key of new Set([...Object.keys(base.extraSettings), ...Object.keys(next.extraSettings)])) {
    if (!same(base.extraSettings[key], next.extraSettings[key])) userExtra.add(key)
  }

  // D: bộ chạy ghi và phiên khác sửa.
  const latest = clone(before)
  if (chance(0.5)) latest.schedule = laterSchedule(latest.schedule)
  for (let i = 0; i < 2; i++) if (chance(0.4)) latest.extraSettings[pick(runtimeKeys)] = mutateValue(latest.extraSettings[pick(runtimeKeys)] ?? 0)
  if (chance(0.25)) {
    if (chance(0.5)) latest[pick(TOP_KEYS.filter(key => key !== 'schedule'))] = mutateValue('x')
    else {
      const keys = Object.keys(latest.extraSettings)
      if (keys.length) { const key = pick(keys); latest.extraSettings[key] = mutateValue(latest.extraSettings[key]) }
    }
  }
  // Phiên khác đổi đúng ô khách đổi sang cùng giá trị: không phải xung đột.
  if (chance(0.15) && userTop.size) { const key = pick([...userTop]); latest[key] = clone(next[key]) }
  if (chance(0.15) && userExtra.size) {
    const key = pick([...userExtra])
    if (present(next.extraSettings, key)) latest.extraSettings[key] = clone(next.extraSettings[key])
    else delete latest.extraSettings[key]
  }

  const useFallback = chance(0.2)
  const p0 = useFallback ? merge.campaignEditFallbackBase(before, next) : base
  const snapshot = JSON.stringify([p0, next, before, latest])
  const result = merge.mergeCampaignEdit({ base: p0, next, before, latest })
  assert.equal(JSON.stringify([p0, next, before, latest]), snapshot, 'hàm ghép không được sửa đầu vào')

  // Mô hình riêng.
  const changedTop = new Set()
  const changedExtra = new Set()
  for (const key of new Set([...Object.keys(p0), ...Object.keys(next)])) {
    if (key !== 'extraSettings' && !same(p0[key], next[key])) changedTop.add(key)
  }
  const p0Extra = p0.extraSettings || {}
  for (const key of new Set([...Object.keys(p0Extra), ...Object.keys(next.extraSettings)])) {
    if (!same(p0Extra[key], next.extraSettings[key])) changedExtra.add(key)
  }
  const expectConflicts = []
  for (const key of changedTop) {
    const otherChanged = (present(before, key) || present(latest, key)) && !same(before[key], latest[key])
    if (otherChanged && !same(latest[key], next[key]) && !RUNTIME_FIELDS.has(key)) expectConflicts.push(key)
  }
  for (const key of changedExtra) {
    const otherChanged = !same(before.extraSettings[key], latest.extraSettings[key])
    if (otherChanged && !same(latest.extraSettings[key], next.extraSettings[key]) && !RUNTIME_EXTRA.has(key)) expectConflicts.push(`extraSettings.${key}`)
  }
  checked++
  if (expectConflicts.length) {
    conflicts++
    assert.equal(result.kind, 'conflict')
    assert.deepEqual([...result.fields].sort(), expectConflicts.sort())
    return
  }
  if (changedTop.size === 0 && changedExtra.size === 0) {
    unchanged++
    assert.equal(result.kind, 'unchanged')
    return
  }
  writes++
  assert.equal(result.kind, 'write')
  const updates = result.updates
  // Áp như lớp ghi: các khoá gửi thay khoá trong DB, khối extraSettings gửi thay cả khối.
  const final = { ...clone(latest), ...clone(updates) }
  for (const key of new Set([...Object.keys(latest), ...Object.keys(next)])) {
    if (key === 'extraSettings') continue
    const expected = changedTop.has(key) ? next[key] : latest[key]
    assert(same(final[key], expected), `ô ${key}: ghi ${canon(final[key])}, mong ${canon(expected)}`)
  }
  const finalExtra = final.extraSettings || {}
  for (const key of new Set([...Object.keys(latest.extraSettings), ...Object.keys(next.extraSettings), ...Object.keys(finalExtra)])) {
    const expected = changedExtra.has(key) ? next.extraSettings[key] : latest.extraSettings[key]
    assert(same(finalExtra[key], expected), `extraSettings.${key}: ghi ${canon(finalExtra[key])}, mong ${canon(expected)}`)
  }
  // Chỉ gửi ô khách đổi.
  for (const key of Object.keys(updates)) {
    assert(key === 'extraSettings' ? changedExtra.size > 0 : changedTop.has(key), `gửi thừa ô ${key}`)
  }
  // Mốc thay thế: khoá bộ chạy tự ghi khách không đổi không bao giờ đè lên giá trị của bộ chạy.
  if (useFallback) {
    for (const key of RUNTIME_EXTRA) {
      if (!userExtra.has(key) && present(latest.extraSettings, key)) {
        assert(same(finalExtra[key], latest.extraSettings[key]), `mốc thay thế đè ${key}`)
      }
    }
  }
}

const samples = JSON.parse(fs.readFileSync(samplesPath, 'utf8'))
assert(Array.isArray(samples) && samples.length > 0, 'tệp mẫu phải là mảng dòng auto_campaigns')
for (const row of samples) for (let i = 0; i < casesPerSample; i++) runCase(row)
console.log(`PASS ${checked} ca trên ${samples.length} cấu hình thật (hạt giống ${seed}): ghi ${writes}, xung đột ${conflicts}, không đổi ${unchanged}`)
