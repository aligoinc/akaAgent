#!/usr/bin/env node
/* Vòng kiểm thử phần thuần của phương án tốc độ (docs/UI_UX_SPEED_PLAN.md): lý do ngắn, chữ trên dòng, tổng "Hôm nay",
 * câu Tổng quan, ô dán danh sách, bảng lệnh, bộ gộp sự kiện (phần nền), kho dòng tiến trình, bộ nhớ trang.
 * Mỗi phần so với đáp án viết lại độc lập theo quy tắc trong code / tài liệu, trên data thật (--pool), data sinh và data sai cố ý.
 *
 *   node scripts/ui-speed-loop/fuzz-pure.cjs --seed 1 --pool <thư mục data ngoài repo> [--n 3000] [--out báo-cáo.json]
 *
 * Thư mục data (đọc từ DB, chỉ đọc; KHÔNG đưa vào repo): campaigns.json, notes.json, inputs.json, actions.json. Thiếu thì chỉ chạy data sinh.
 */
const fs = require('node:fs')
const path = require('node:path')
const { load, rng, issueBook, BAD_TEXT } = require('./lib.cjs')

const args = Object.fromEntries(process.argv.slice(2).reduce((out, item, index, all) => item.startsWith('--') ? [...out, [item.slice(2), all[index + 1]]] : out, []))
const seed = Number(args.seed || 1)
const N = Number(args.n || 3000)
const readPool = name => { try { return JSON.parse(fs.readFileSync(path.join(args.pool || '', `${name}.json`), 'utf8')) || [] } catch { return [] } }
const pool = { campaigns: readPool('campaigns'), notes: readPool('notes'), inputs: readPool('inputs'), actions: readPool('actions') }
const R = rng(seed)
const book = issueBook()
const only = args.only ? new Set(args.only.split(',')) : null
const part = name => !only || only.has(name)

const { campaignShortReason } = load('src/shared/campaignShortReason.ts')
const rowMod = load('src/shared/campaignRowView.ts')
const overview = load('src/shared/campaignOverviewText.ts')
const paste = load('src/shared/quickPaste.ts')
const palette = load('src/shared/commandPalette.ts')
const { CAMPAIGN_REPORT_AUXILIARY_ACTION_CODES: AUX } = load('src/shared/campaignRunReport.ts')

// ---------------------------------------------------------------- giờ Việt Nam (đáp án độc lập, không dùng Intl)
const H = 3_600_000
const DAY = 86_400_000
const pad = n => String(n).padStart(2, '0')
const vn = ms => { const d = new Date(ms + 7 * H); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() } }
const vnKey = ms => { const p = vn(ms); return `${p.y}-${pad(p.mo)}-${pad(p.d)}` }
const expRunAt = (ms, now) => { const p = vn(ms); const t = `${pad(p.h)}:${pad(p.mi)}`; return vnKey(ms) === vnKey(now) ? t : `${t} ${pad(p.d)}/${pad(p.mo)}` }
const expDayWord = (ms, now) => vnKey(ms) === vnKey(now) ? 'hôm nay' : vnKey(ms) === vnKey(now - DAY) ? 'hôm qua' : `${pad(vn(ms).d)}/${pad(vn(ms).mo)}`
const BASE_NOW = Date.parse('2026-12-16T07:00:00.000Z')
const randomNow = () => {
  const day = BASE_NOW + R.int(-10, 10) * DAY
  const startVn = day - (day + 7 * H) % DAY
  return R.pick([startVn + R.int(0, DAY - 1), startVn + DAY - 30_000, startVn, startVn + DAY - 1, startVn + 7 * H - 1, startVn + R.int(0, DAY - 1)])
}

// ---------------------------------------------------------------- 1. lý do ngắn + chữ trên dòng + tổng Hôm nay
const LIVE = new Set(['chờ xử lý', 'đang chạy'])
const actionCodes = pool.actions.length ? pool.actions.map(a => a.id) : ['zalo_message_stranger', 'fb_post_group', 'zalo_find_user', 'sms_send', 'email_send', 'fb_comment']
const iso = ms => new Date(ms).toISOString()

function makeLimitItem(accountId, now) {
  const actions = Array.from({ length: R.int(1, 4) }, () => {
    const dayLimit = R.chance(0.1) ? null : R.int(0, 500)
    const dayUsed = R.chance(0.05) ? null : R.int(0, (dayLimit ?? 50) + 20)
    const windowLimit = R.chance(0.1) ? null : R.int(1, 60)
    const windowMinutes = R.chance(0.1) ? null : R.pick([65, 60, 30, 120])
    const times = Array.from({ length: R.int(0, Math.min(60, windowLimit ?? 5)) }, () => now - R.int(0, (windowMinutes ?? 65) * 60_000)).sort((a, b) => a - b).map(iso)
    const locked = R.chance(0.1)
    return { code: R.pick(actionCodes), name: 'x', limited: R.chance(0.85), dayUsed, dayLimit, windowLimit, windowMinutes, windowUsed: times.length, windowTimes: times,
      windowAtLeast: R.chance(0.05), locked, lockedUntil: locked && R.chance(0.7) ? iso(now + R.int(-30, 600) * 60_000) : null, lockReason: locked ? 'x' : null, sharedCampaigns: R.int(0, 3) }
  })
  return { campaignId: R.int(1, 1e6), accountId, resumeKnown: R.chance(0.8), skippableCodes: [], actions }
}

const CORRUPT = {
  status: ['', null, undefined, 'lỗi', 'ĐANG CHẠY', 'đang xử lý', ' tạm dừng ', 'hoàn thành ', 0],
  note: ['   ', '​', 'null', 'a'.repeat(5000), '⏳ chạy tiếp lúc 25:99 40/13', 123, '\n\n', 'Chạy tiếp lúc  9:05', 'ĐẠT GIỚI HẠN trong ngày'],
  schedule: ['abc', '', null, '0000-00-00', '2026-13-45T99:99', 1700000000000, '9999-12-31T23:59:59Z', '2026-12-16 09:00', '2026-12-16T09:00:00+07:00'],
  count: [-5, NaN, '12', null, 1e12, Infinity, undefined],
  account: [null, undefined, {}, { loginStatus: '' }, { loginStatus: null, isActive: 'false' }, { loginStatus: 'đã đăng nhập', status: 'tạm dừng', isActive: true, flatformType: 'zalo' }]
}

function makeCase(now) {
  const real = pool.campaigns.length && R.chance(0.85) ? R.pick(pool.campaigns) : null
  const acc = real?.acc || { type: R.pick(['zalo', 'facebook', 'sms', 'email', 'web']), login: R.pick(['đã đăng nhập', 'chưa đăng nhập', 'checkpoint']), status: 'chờ xử lý', active: true }
  let status = real?.status || R.pick(['chờ xử lý', 'đang chạy', 'tạm dừng', 'hoàn thành'])
  let note = real?.note || null
  if (pool.notes.length && R.chance(0.45)) { const picked = R.pick(pool.notes); note = picked.note; if (R.chance(0.7)) status = picked.status }
  const total = R.chance(0.1) ? 0 : R.int(1, 5000)
  const campaign = {
    status, note,
    schedule: R.chance(0.6) ? iso(now + R.int(-3 * 24 * 60, 3 * 24 * 60) * 60_000) : real?.schedule ?? null,
    inputDataTotalCount: total, inputDataCompletedCount: R.chance(0.2) ? total : R.int(0, total),
    dataTargetSourceMode: real?.mode || R.pick(['direct', 'data_group']),
    completedAt: R.chance(0.5) ? iso(now - R.int(0, 9 * 24 * 60) * 60_000) : real?.completedAt ?? null,
    lastRunAt: R.chance(0.7) ? iso(now - R.int(0, 9 * 24 * 60) * 60_000) : null
  }
  let account = { loginStatus: acc.login, status: acc.status || 'chờ xử lý', isActive: acc.active !== false, flatformType: acc.type,
    mobileDeviceId: acc.type === 'sms' ? ('device' in acc && R.chance(0.5) ? acc.device : R.pick(['device-1', 'device-1', null, undefined, ''])) : null }
  let corrupt = false
  if (R.chance(0.15)) {
    corrupt = true
    const field = R.pick(['status', 'note', 'schedule', 'count', 'account'])
    if (field === 'status') campaign.status = R.pick(CORRUPT.status)
    if (field === 'note') campaign.note = R.pick(CORRUPT.note)
    if (field === 'schedule') campaign.schedule = R.pick(CORRUPT.schedule)
    if (field === 'count') { campaign.inputDataTotalCount = R.pick(CORRUPT.count); campaign.inputDataCompletedCount = R.pick(CORRUPT.count) }
    if (field === 'account') account = R.pick(CORRUPT.account)
  }
  return { campaign, account, corrupt }
}

const LABELS = { pause: ['Tạm dừng'], resume: ['Chạy tiếp'], login: ['Đăng nhập', 'Xác minh'], clone: ['Nhân bản'], none: [''] }
const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d(?: (0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])(?:\/\d{4})?)?$/

function checkReasonAndRow(now) {
  const { campaign, account, corrupt } = makeCase(now)
  const tag = corrupt ? 'sai lệch' : 'thật/sinh'
  const ex = { campaign: { ...campaign, note: typeof campaign.note === 'string' ? campaign.note.slice(0, 160) : campaign.note }, account, nowVn: expRunAt(now, now - 2 * DAY) }
  let reason
  try { reason = campaignShortReason(campaign, account, now) } catch (error) { book.check(`reason.throw (${tag})`, false, { ...ex, error: String(error) }); return }
  // Đáp án đọc trạng thái như người: bỏ khoảng trắng, không phân biệt hoa thường; ghi chú chỉ là chữ, bỏ ký tự ẩn.
  const status = typeof campaign.status === 'string' ? campaign.status.trim().toLocaleLowerCase('vi') : ''
  const live = LIVE.has(status)
  const sms = account?.flatformType === 'sms'
  const noteText = typeof campaign.note === 'string' ? campaign.note.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').trim() : ''
  if (reason) {
    book.check('reason.text: chữ hỏng hoặc quá dài', typeof reason.text === 'string' && reason.text.length > 0 && reason.text.length <= 40 && !BAD_TEXT.test(reason.text), { ...ex, reason })
    if (reason.text.startsWith('Chạy lúc ')) {
      const ms = Date.parse(campaign.schedule)
      book.check('reason.runAt: giờ "Chạy lúc" sai', reason.text === `Chạy lúc ${expRunAt(ms, now)}` && ms > now + 30_000, { ...ex, reason, expected: `Chạy lúc ${expRunAt(ms, now)}` })
    }
    if (reason.text.startsWith('Chạy tiếp lúc ')) {
      const at = reason.text.slice('Chạy tiếp lúc '.length)
      book.check('reason.waitUntil: giờ chạy tiếp không có trong ghi chú', noteText.includes(at), { ...ex, reason })
      book.check(`reason.waitUntilBadTime: giờ chạy tiếp không hợp lệ (${tag})`, TIME_RE.test(at), { ...ex, reason })
    }
  }
  if (status === 'hoàn thành') book.check('reason.done: chiến dịch xong vẫn có lý do', reason === null, { ...ex, reason })
  // Quy tắc có sẵn (src/shared/accountListView.ts): tài khoản SMS "đăng nhập" = có máy gửi; cột loginStatus của SMS luôn "chưa đăng nhập".
  if (sms && reason) book.check('reason.sms: tài khoản SMS bị báo mất đăng nhập / cần xác minh', !/Mất đăng nhập|cần xác minh/.test(reason.text), { ...ex, reason })
  if (sms && live && (account.mobileDeviceId === null || account.mobileDeviceId === '')) {
    book.check('reason.smsDevice: SMS không có máy gửi mà không báo', reason?.text === 'Chưa có máy gửi' && reason.needsAction && reason.tone === 'warn', { ...ex, reason })
  }
  if (sms && account.mobileDeviceId === undefined && reason) book.check('reason.smsUnknown: SMS chưa biết máy gửi mà báo thiếu máy', reason.text !== 'Chưa có máy gửi', { ...ex, reason })
  if (live && account && !sms && account.loginStatus && account.loginStatus !== 'đã đăng nhập') {
    const want = account.loginStatus === 'checkpoint' ? 'Tài khoản cần xác minh' : 'Mất đăng nhập'
    book.check('reason.login: tài khoản mất đăng nhập mà không báo', reason?.text === want && reason.needsAction, { ...ex, reason })
  }
  if (status === 'tạm dừng' && !(account && live)) {
    book.check('reason.paused: lý do của chiến dịch tạm dừng sai', !!reason && reason.needsAction === !!noteText, { ...ex, reason })
  }

  // Chữ trên dòng
  const limit = R.chance(0.6) ? makeLimitItem(1, now) : null
  const nextDay = R.chance(0.7) ? now + R.int(-60, 600) * 60_000 : 0
  const pending = R.chance(0.05) ? R.pick(['pausing', 'resuming']) : null
  let view
  try { view = rowMod.campaignRowView({ campaign, account, note: campaign.note, limit, nextDayStartsAtMs: nextDay, pending, nowMs: now }) }
  catch (error) { book.check(`row.throw (${tag})`, false, { ...ex, limit, error: String(error) }); return }
  const exRow = { ...ex, view, limit: limit && limit.actions.map(a => ({ code: a.code, limited: a.limited, dayUsed: a.dayUsed, dayLimit: a.dayLimit, locked: a.locked, lockedUntil: a.lockedUntil })) }
  book.check(`row.emptyStatus: chữ trạng thái trống (${tag})`, typeof view.statusWord === 'string' && view.statusWord.trim().length > 0, exRow)
  if (!pending && !status) book.check('row.unknown: trạng thái trống / không phải chữ phải hiện "Không rõ"', view.statusWord === 'Không rõ' && view.mainAction === 'none', exRow)
  for (const field of ['statusWord', 'todayText', 'mainLabel']) {
    book.check(`row.text: chữ hỏng ở ${field}`, typeof view[field] === 'string' && !BAD_TEXT.test(view[field]) && view[field].length <= 60, exRow)
  }
  book.check('row.labelMap: nhãn nút chính không khớp việc', (LABELS[view.mainAction] || []).includes(view.mainLabel), exRow)
  if (!pending) {
    if (live && account && !sms && account.loginStatus && account.loginStatus !== 'đã đăng nhập') book.check('row.login: dòng mất đăng nhập không có nút Đăng nhập', view.mainAction === 'login', exRow)
    if (live && sms) book.check('row.sms: chiến dịch SMS bị báo "Đang kẹt" vì đăng nhập', view.statusWord !== 'Đang kẹt' || reason?.text === 'Tài khoản đang tạm dừng', exRow)
    if (status === 'hoàn thành') {
      const doneAt = Date.parse(campaign.completedAt || campaign.lastRunAt || '')
      book.check('row.done: chữ "Xong …" sai ngày', view.mainAction === 'clone' && view.todayText === (Number.isFinite(doneAt) ? `Xong ${expDayWord(doneAt, now)}` : 'Đã xong'), exRow)
    }
    if (status === 'tạm dừng') book.check('row.paused: chiến dịch tạm dừng không có nút Chạy tiếp', view.mainAction === 'resume' && view.toggle === 'resume', exRow)
    // Màu như Web (anh chốt 16/12/2026): khách tự dừng đỏ nhạt, bị hệ thống dừng đỏ đậm; không bao giờ xám như bản nháp.
    if (status === 'tạm dừng') book.check('row.pausedTone: tạm dừng không phải màu đỏ', noteText ? view.statusTone === 'bad' && view.hintTone === 'bad' && view.hint.length > 0 : view.statusTone === 'paused' && view.hint === '', exRow)
    if (live) book.check('row.liveToggle: chiến dịch đang chờ / chạy không có nút Tạm dừng cạnh trạng thái', view.toggle === 'pause', exRow)
    // Chiến dịch xong: chỉ ghi chú của bộ chạy, chữ xám (như Web, 16/12/2026), không lý do do app dựng, không nút dừng.
    if (status === 'hoàn thành') book.check('row.doneHint: chiến dịch xong có dòng lý do khác ghi chú / có nút dừng', view.hint === noteText && view.hintTone === 'muted' && view.toggle === 'none' && view.statusTone === 'done', exRow)
    const iconOf = { run: ['play'], wait: ['clock'], paused: ['pause'], done: ['check'], bad: ['alert'], idle: ['none', 'busy'] }
    book.check('row.icon: biểu tượng không khớp màu trạng thái', (iconOf[view.statusTone] || []).includes(view.statusIcon), exRow)
    if (live && reason?.tone === 'danger') book.check('row.stuck: lý do khẩn mà dòng không đỏ', view.statusTone === 'bad', exRow)
  } else {
    book.check('row.pending: chữ đang dừng / đang chạy tiếp', view.statusWord === (pending === 'pausing' ? 'Đang dừng…' : 'Đang chạy tiếp…'), exRow)
  }
}

function expectedMain(item) {
  const counted = item.actions.filter(action => action.limited && action.dayLimit !== null)
  return counted.find(action => !AUX.includes(action.code)) || counted[0] || null
}
function checkSum(now) {
  const items = Array.from({ length: R.int(0, 30) }, () => makeLimitItem(R.int(1, 8), now))
  const next = R.chance(0.6) ? now + R.int(-120, 600) * 60_000 : 0
  const seen = new Map()
  for (const item of items) {
    const action = expectedMain(item)
    if (!action) continue
    const key = `${item.accountId}:${action.code}`
    const used = next > 0 && now >= next ? 0 : action.dayUsed ?? 0
    const old = seen.get(key) || { used: 0, limit: 0 }
    seen.set(key, { used: Math.max(old.used, used), limit: Math.max(old.limit, action.dayLimit) })
  }
  const want = seen.size ? [...seen.values()].reduce((sum, value) => ({ used: sum.used + value.used, limit: sum.limit + value.limit }), { used: 0, limit: 0 }) : null
  let got
  try { got = rowMod.sumTodayLimits(items, now, next) } catch (error) { book.check('sum.throw', false, String(error)); return }
  book.check('sum: tổng lượt Hôm nay khác đáp án', JSON.stringify(got) === JSON.stringify(want), { got, want, items: items.length })
  // Đã chạy vượt giới hạn (giới hạn bị hạ giữa ngày) thì hiện đúng số thật, kiểu 130/120: không coi là lỗi.
}

// ---------------------------------------------------------------- 2. câu Tổng quan
// Đáp án: đọc ngày như bộ chạy (parseNumberList, src/main/data/repositories/campaignRepository.ts), viết lại độc lập.
function runnerDays(value, min, max) {
  const out = []
  for (const token of String(value ?? '').split(',')) {
    const item = token.trim()
    if (!/^\+?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(item)) continue
    const day = Number(item)
    if (Number.isInteger(day) && day >= min && day <= max && !out.includes(day)) out.push(day)
  }
  return out.sort((a, b) => a - b)
}
function randomDayList(min, max) {
  const kind = R.int(0, 5)
  if (kind === 0) return Array.from({ length: max - min + 1 }, (_x, i) => String(min + i).padStart(R.chance(0.5) ? 2 : 1, '0')).join(R.pick([',', ', ']))
  if (kind === 1) return R.shuffle(Array.from({ length: max - min + 1 }, (_x, i) => String(min + i))).join(',')
  if (kind === 2) return Array.from({ length: R.int(1, 12) }, () => R.pick([String(R.int(min - 2, max + 2)), `0${R.int(min, Math.min(9, max))}`, 'abc', '', ' ', '1.5', '3.0', '0x1f'])).join(',')
  if (kind === 3) return Array.from({ length: max - min + 1 }, (_x, i) => min + i).filter(() => R.chance(0.6)).join(',')
  return Array.from({ length: R.int(1, 8) }, () => String(R.int(min, max))).join(',')
}
function checkOverview(now) {
  const real = pool.campaigns.length ? R.pick(pool.campaigns) : {}
  const config = {
    actionId: real.action || 'zalo_message_phone', schedule: real.schedule || iso(now), originalSchedule: real.originalSchedule || null,
    dailyStopTime: real.dailyStopTime || null, scheduleType: real.scheduleType || 'daily', scheduleWeekDays: real.weekDays || undefined, scheduleDays: real.days || undefined,
    scheduleEndDate: real.endDate || null, continueNextDay: real.cont === true, extraSettings: { nextDayStartTime: real.nextDay || undefined, actionLimits: real.limits || undefined }
  }
  if (R.chance(0.25)) Object.assign(config, R.pick([{ scheduleType: 'weekly', scheduleWeekDays: randomDayList(2, 8) }, { scheduleType: 'monthly', scheduleDays: randomDayList(1, 31) }]))
  if (R.chance(0.1)) Object.assign(config, R.pick([{ schedule: 'abc' }, { dailyStopTime: '25:61' }, { scheduleWeekDays: '9,0,abc' }, { scheduleDays: ', , ,' }, { extraSettings: null }, { scheduleType: 'yearly' }]))
  let text, limits
  try { text = overview.describeCampaignSchedule(config); limits = overview.describeCampaignLimits(config, R.chance(0.5) ? makeLimitItem(1, now) : null) }
  catch (error) { book.check('overview.throw', false, { config, error: String(error) }); return }
  book.check('overview.text: chữ hỏng', !BAD_TEXT.test(text) && !BAD_TEXT.test(limits) && text.length > 0, { config, text, limits })
  book.check('overview.length: câu lịch quá dài (> 90 ký tự)', text.length <= 90, { config: { type: config.scheduleType, w: config.scheduleWeekDays, d: config.scheduleDays }, text })
  book.check('overview.clock: giờ không có thật', !/(^|\D)(2[4-9]|[3-9]\d):\d\d|:[6-9]\d(\D|$)/.test(text), { stop: config.dailyStopTime, text })
  if (config.scheduleType === 'weekly') {
    const want = runnerDays(config.scheduleWeekDays, 2, 8)
    const names = { 2: 'thứ 2', 3: 'thứ 3', 4: 'thứ 4', 5: 'thứ 5', 6: 'thứ 6', 7: 'thứ 7', 8: 'chủ nhật' }
    const expected = want.length === 7 ? 'Mọi ngày trong tuần' : want.length ? want.map(day => names[day]).join(', ') : 'Theo tuần'
    book.check('overview.week: ngày trong tuần khác cách bộ chạy đọc', text.toLowerCase().startsWith(expected.toLowerCase()), { weekDays: config.scheduleWeekDays, text, expected })
  }
  if (config.scheduleType === 'monthly') {
    const want = runnerDays(config.scheduleDays, 1, 31)
    const listed = text.match(/^Ngày (.*?) mỗi tháng/)
    const counted = text.match(/^(\d+) ngày mỗi tháng/)
    let shown = null
    if (want.length === 0) shown = text.startsWith('Theo tháng') ? [] : null
    else if (want.length === 31) shown = text.startsWith('Mọi ngày trong tháng') ? want : null
    else if (listed) shown = listed[1].split(', ').flatMap(part => { const [a, b] = part.split('–').map(Number); return b ? Array.from({ length: b - a + 1 }, (_x, i) => a + i) : [a] })
    else if (counted) shown = Number(counted[1]) === want.length ? want : null
    book.check('overview.month: ngày trong tháng khác cách bộ chạy đọc', JSON.stringify(shown) === JSON.stringify(want), { days: config.scheduleDays, text, want })
  }
}

// ---------------------------------------------------------------- 3. ô dán danh sách (đáp án biết trước)
const normPhone = value => {
  let digits = String(value).replace(/\D+/g, '')
  if (digits.startsWith('0084') && digits.length >= 13) digits = `0${digits.slice(4)}`
  else if (digits.startsWith('84') && digits.length >= 11) digits = `0${digits.slice(2)}`
  return digits
}
const realPhones = pool.inputs.map(row => normPhone(row.phone || '')).filter(phone => /^0[35789]\d{8}$/.test(phone))
const realNames = pool.inputs.map(row => String(row.name || '').replace(/\s+/g, ' ').trim()).filter(name => name && !/\d{5,}/.test(name) && name.length < 60 && !/[,;:|\t]/.test(name))
const GEN_NAMES = ['Chị Lan', 'Anh Minh', 'Cô Hà', 'Shop Hoa Mai', 'Nguyễn Văn An', 'Trần Thị Bích Ngọc', 'Bác Tư', 'Em Ngọc', 'Đỗ Đức Dũng', 'Phạm Quốc Việt']
const DIGIT_NAMES = ['Phòng 302', 'Nhà số 12', 'Anh Tuấn 1990', 'Lô 12A', 'Kiot 5', 'Căn hộ 1205', 'Chị Mai 85']
const NBSP = ' '
function phoneVariant(phone) {
  const body = phone.slice(1)
  return R.pick([
    () => phone, () => `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}`, () => `${phone.slice(0, 4)}.${phone.slice(4, 7)}.${phone.slice(7)}`,
    () => `${phone.slice(0, 4)}-${phone.slice(4, 7)}-${phone.slice(7)}`, () => `+84 ${body.slice(0, 3)} ${body.slice(3, 6)} ${body.slice(6)}`, () => `84${body}`,
    () => `(+84) ${body}`, () => `+84${body}`, () => `${phone.slice(0, 4)}${NBSP}${phone.slice(4, 7)}${NBSP}${phone.slice(7)}`, () => `0084${body}`,
    () => [...phone].join('\u200B'), () => [...phone].map(ch => String.fromCharCode(ch.charCodeAt(0) + 0xFEE0)).join(''),
    () => `(${phone.slice(0, 4)}) ${phone.slice(4, 7)} ${phone.slice(7)}`, () => `${phone.slice(0, 4)}\u2009${phone.slice(4, 7)}\u2009${phone.slice(7)}`
  ])()
}
function makePasteLine(index) {
  const genPhone = () => `0${R.pick(['3', '5', '7', '8', '9'])}${String(R.int(0, 99_999_999)).padStart(8, '0')}`
  const phone = realPhones.length && R.chance(0.7) ? R.pick(realPhones) : genPhone()
  const phone2 = genPhone()
  const nameKind = R.next()
  const name = nameKind < 0.12 ? R.pick(DIGIT_NAMES) : nameKind < 0.6 && realNames.length ? R.pick(realNames) : R.pick(GEN_NAMES)
  const ph = phoneVariant(phone)
  const i = index + 1
  const templates = [
    ['tên SĐT', `${name} ${ph}`, name], ['SĐT tên', `${ph} ${name}`, name], ['tên, SĐT', `${name}, ${ph}`, name], ['tên⇥SĐT', `${name}\t${ph}`, name],
    ['SĐT⇥tên', `${ph}\t${name}`, name], ['STT⇥tên⇥SĐT', `${i}\t${name}\t${ph}`, name], ['STT. tên SĐT', `${i}. ${name} ${ph}`, name],
    ['STT) tên SĐT', `${i}) ${name} ${ph}`, name], ['STT. SĐT tên', `${i}. ${ph} ${name}`, name], ['tên - SĐT', `${name} - ${ph}`, name], ['tên: SĐT', `${name}: ${ph}`, name],
    ['tên (SĐT)', `${name} (${ph})`, name], ['chỉ SĐT', `${ph}`, ''], ['tên | SĐT', `${name} | ${ph}`, name], ['STT⇥SĐT⇥tên', `${i}\t${ph}\t${name}`, name],
    ['STT - tên SĐT', `${i} - ${name} ${ph}`, name], ['SĐT / SĐT tên', `${ph} / ${phoneVariant(phone2)} ${name}`, name, [phone2]]
  ]
  const [template, line, pickedName, extra = []] = R.pick(templates)
  // Tên chỉ gồm số (tối đa 4 chữ số) đứng trần đầu dòng ngay trước SĐT: app đọc là số thứ tự, tên rỗng (ca mơ hồ, chờ anh quyết).
  const bareNumber = /^\d{1,4}$/.test(name) && ['tên SĐT', 'tên⇥SĐT', 'tên (SĐT)'].includes(template)
  const expectName = bareNumber ? '' : pickedName
  return { line, phone, extraPhones: extra, name: expectName, template, digitName: DIGIT_NAMES.includes(name) }
}

function checkPaste() {
  const count = R.int(1, 40)
  const items = Array.from({ length: count }, (_x, index) => makePasteLine(index))
  const eol = R.pick(['\n', '\r\n', '\r'])
  let text = items.map(item => item.line).join(eol)
  if (R.chance(0.1)) text = `﻿${text}`
  if (R.chance(0.15)) text = `Họ tên\tSố điện thoại${eol}${text}`
  let result
  try { result = paste.parseQuickPaste(text, 'zalo', 'zalo_message_phone') } catch (error) { book.check('paste.throw', false, { text: text.slice(0, 300), error: String(error) }); return }
  const byPhone = new Map(result.rows.map(row => [normPhone(row.phone), row]))
  // Một SĐT dán hai lần thì app giữ dòng đầu: chỉ so tên ở lần xuất hiện đầu tiên.
  const firstOwner = new Map()
  for (const item of items) for (const phone of [item.phone, ...item.extraPhones]) if (!firstOwner.has(phone)) firstOwner.set(phone, item)
  for (const item of items) {
    for (const extra of item.extraPhones) book.check(`paste.${item.template}: mất SĐT thứ hai`, !!byPhone.get(extra), { line: item.line, extra })
    const row = byPhone.get(item.phone)
    const kind = `paste.${item.template}${item.digitName ? ' (tên có số)' : ''}`
    if (!book.check(`${kind}: mất SĐT`, !!row, { line: item.line, expectPhone: item.phone, got: result.rows.slice(0, 3) })) continue
    const want = item.name.replace(/\s+/g, ' ').trim()
    if (firstOwner.get(item.phone) !== item) continue
    if (!book.check(`${kind}: tên sai`, String(row.name || '').trim() === want, { line: item.line, expectName: want, gotName: row.name }) && process.env.PASTE_DUMP && !globalThis.__dumped && ["tên SĐT", "tên - SĐT", "tên, SĐT"].includes(item.template) && !item.line.includes("(") && !item.digitName) {
      globalThis.__dumped = true
      fs.writeFileSync(process.env.PASTE_DUMP, JSON.stringify({ text, line: item.line, row }, null, 1))
    }
  }
  const inputDigits = text.replace(/[\uFF10-\uFF19]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/\D+/g, '')
  for (const row of result.rows) {
    const phone = normPhone(row.phone)
    book.check('paste.phantom: SĐT không có trong chữ dán', items.some(item => item.phone === phone || item.extraPhones.includes(phone)) || inputDigits.includes(phone.slice(1)), { phone, text: text.slice(0, 200) })
    book.check('paste.nameHasPhone: tên còn dính dãy số', !/\d{9,}/.test(String(row.name || '').replace(/[\s.\-()+]/g, '')), { row })
    const name = String(row.name || '')
    book.check('paste.brackets: tên còn ngoặc lẻ / ngoặc rỗng', (name.match(/\(/g) || []).length === (name.match(/\)/g) || []).length && !/\(\s*\)/.test(name), { row })
  }
  book.check('paste.counts: số đếm sai', result.validCount === result.rows.length && result.duplicateCount >= 0 && result.rejectedCount >= 0, { result: { ...result, rows: result.rows.length } })
}

function checkPasteGarbage() {
  const kind = R.pick(['random', 'huge', 'many', 'fullwidth', 'zwsp', 'links', 'empty', 'email', 'landline', 'digits'])
  let text = ''
  if (kind === 'random') text = Array.from({ length: R.int(1, 50) }, () => Array.from({ length: R.int(0, 80) }, () => String.fromCharCode(R.int(1, 0x2fff))).join('')).join('\n')
  if (kind === 'huge') text = `Chị Lan 0909123456 ${'x'.repeat(200_000)}`
  if (kind === 'many') text = Array.from({ length: R.pick([9_999, 10_000, 10_001, 12_000]) }, (_x, i) => `Khách ${i} 09${String(10_000_000 + i).slice(-8)}`).join('\n')
  if (kind === 'fullwidth') text = 'Chị Lan ０９０９１２３４５６'
  if (kind === 'zwsp') text = 'Chị Lan 0909​123​456'
  if (kind === 'links') text = 'https://www.facebook.com/groups/123456789/ Nhóm A\nzalo.me/g/abcxyz Nhóm B'
  if (kind === 'empty') text = R.pick(['', '\n\n\n', '   \t  '])
  if (kind === 'email') text = 'a@b.com Lan\nkhông phải email'
  if (kind === 'landline') text = 'Lan 02838123456 0909123456'
  if (kind === 'digits') text = Array.from({ length: 5000 }, () => String(R.int(0, 9))).join(' ')
  let result
  const started = Date.now()
  try { result = paste.parseQuickPaste(text, 'zalo', 'zalo_message_phone') } catch (error) { book.check(`paste.garbage.throw (${kind})`, false, String(error)); return }
  book.check(`paste.garbage.slow: quá 1,5 giây (${kind})`, Date.now() - started < 1500, { kind, ms: Date.now() - started })
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter(line => line.trim()).length
  if (kind === 'many') book.check('paste.tooMany: quá 10.000 dòng không báo', result.tooMany === (lines > 10_000), { lines, tooMany: result.tooMany })
  if (kind === 'zwsp' || kind === 'fullwidth') book.check(`paste.${kind}: SĐT có ký tự ẩn / toàn khổ bị mất hoặc mất tên`, result.rows.length === 1 && result.rows[0].name === 'Chị Lan', { result: { ...result, rows: result.rows } })
  if (kind === 'landline') book.check('paste.legacyInvalid: số máy bàn phải báo không dùng được', result.rejectedCount >= 1 && result.rows.some(row => row.phone === '0909123456'), { result: { ...result, rows: result.rows } })
  for (const field of ['validCount', 'duplicateCount', 'rejectedCount', 'lineCount']) book.check(`paste.garbage.count (${kind})`, Number.isInteger(result[field]) && result[field] >= 0, { field, value: result[field] })
}

// ---------------------------------------------------------------- 4. bảng lệnh
const foldOracle = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim()
const realCampaignNames = pool.campaigns.map(c => c.name).filter(Boolean)
function checkPalette() {
  const name = realCampaignNames.length && R.chance(0.8) ? R.pick(realCampaignNames) : Array.from({ length: R.int(1, 30) }, () => String.fromCharCode(R.int(32, 0x1ff))).join('')
  book.check('palette.fold: bỏ dấu khác đáp án', palette.foldText(name) === foldOracle(name), { name, got: palette.foldText(name), want: foldOracle(name) })
  if (!realCampaignNames.length) return
  const items = R.shuffle(realCampaignNames).slice(0, 300)
  const target = R.pick(items)
  const query = R.pick([target, target.toUpperCase(), foldOracle(target), `  ${target}  `])
  let ranked
  try { ranked = palette.rankPalette(items, query, item => ({ text: item }), 8) } catch (error) { book.check('palette.throw', false, String(error)); return }
  book.check('palette.exact: gõ đúng tên mà chiến dịch đó không đứng đầu', ranked.length > 0 && foldOracle(ranked[0]) === foldOracle(target), { query, top: ranked.slice(0, 3) })
  checkPaletteItems()
  const weird = R.pick(['(', '[', '\\', '.*', '+++', '🙂', '\u0000', 'a'.repeat(5000), 'tạm dừng', 'dung', 'sua'])
  try { palette.rankPalette(items, weird, item => ({ text: item })); palette.parsePaletteQuery(weird) } catch (error) { book.check('palette.weird.throw', false, { weird, error: String(error) }) }
}

const VERB_WORDS = ['dừng', 'dung', 'Dũng', 'sửa', 'Sữa', 'sua', 'mở', 'xem', 'tạm dừng', 'chạy tiếp', 'nhân bản', 'Tạm Dừng', 'DỪNG LẠI', 'tiếp tục', 'sao chép']
const STATUSES = ['chờ xử lý', 'đang chạy', 'tạm dừng', 'hoàn thành', 'lỗi']
function checkPaletteItems() {
  const campaigns = R.shuffle(pool.campaigns).slice(0, 200).map(c => ({ id: c.id, name: String(c.name || ''), status: c.status || R.pick(STATUSES), sub: '' }))
  if (!campaigns.length) return
  const accounts = Array.from({ length: R.int(0, 20) }, (_x, i) => ({ id: i + 1, name: R.pick(['Dũng Zalo', 'Sữa Mẹ Shop', 'Lan', 'zl QN', 'fb LD', `Tài khoản ${i}`]), keywords: 'Zalo', sub: '' }))
  const target = R.pick(campaigns)
  const mode = R.int(0, 2)
  const query = mode === 0 ? R.pick([target.name, foldOracle(target.name)]) : mode === 1 ? R.pick(VERB_WORDS) : `${R.pick(VERB_WORDS)} ${foldOracle(target.name).split(' ').slice(0, 2).join(' ')}`
  let items
  try { items = palette.buildPaletteItems(query, { campaigns, accounts, screens: [{ key: 'r', label: 'Báo cáo' }] }) } catch (error) { book.check('palette.items.throw', false, { query, error: String(error) }); return }
  const { verb, rest } = palette.parsePaletteQuery(query)
  if (!rest) book.check('palette.verbOnly: gõ mỗi việc mà có mục làm việc trên chiến dịch', items.every(item => item.kind !== 'verb'), { query, top: items.slice(0, 3).map(i => i.label) })
  for (const item of items.filter(i => i.kind === 'verb')) {
    const campaign = campaigns.find(c => c.id === item.campaignId)
    book.check('palette.verbAllowed: việc không làm được với trạng thái này', palette.paletteVerbAllowed(item.verb, campaign.status) && palette.scorePaletteMatch(rest, campaign.name, campaign.sub) > 0, { query, item, status: campaign.status })
  }
  if (mode === 0 && foldOracle(target.name)) {
    const firstNamed = items.findIndex(item => item.kind === 'campaign' || item.kind === 'account')
    const firstVerb = items.findIndex(item => item.kind === 'verb')
    book.check('palette.exactName: gõ đúng tên mà tên đó không đứng đầu / việc đứng trước', firstNamed >= 0 && foldOracle(items[firstNamed].label) === foldOracle(target.name) && (firstVerb < 0 || firstVerb > firstNamed), { query, top: items.slice(0, 4).map(i => `${i.kind}:${i.label}`) })
  }
  const accented = /[\u0300-\u036f]/.test(String(query).normalize('NFD')) && !VERB_WORDS.slice(0, 1).includes(query)
  if (['Dũng', 'Sữa'].includes(query)) book.check('palette.tone: tên có dấu bị đọc thành việc', verb === null, { query, verb })
  void accented
}

// ---------------------------------------------------------------- 5. bộ gộp sự kiện (phần nền) với đồng hồ giả
function fakeClock(offsetJump = 0) {
  let now = 0
  const timers = new Map()
  let jumped = false
  return {
    globals: {
      performance: { now: () => now },
      Date: class extends Date { static now() { return Date.UTC(2026, 11, 16) + now - (jumped ? offsetJump : 0) } },
      setTimeout(fn, ms) { const timer = { at: now + Math.max(0, ms || 0), seq: Math.random() }; timers.set(timer, fn); return timer },
      clearTimeout(timer) { timers.delete(timer) }
    },
    jump() { jumped = true },
    get now() { return now },
    get pending() { return timers.size },
    tick(ms) {
      const end = now + ms
      while (timers.size) {
        const next = [...timers.keys()].sort((a, b) => a.at - b.at)[0]
        if (next.at > end) break
        now = next.at
        const fn = timers.get(next)
        timers.delete(next)
        fn()
      }
      now = end
    }
  }
}
const types = load('src/shared/types.ts')
const { CAMPAIGN_LOG, CAMPAIGN_LOG_UPDATED, CAMPAIGN_STATUS_UPDATED } = types.IPC_EVENTS
function mergeOracle(events) {
  const logs = events.filter(e => e.channel === CAMPAIGN_LOG).map(e => e.payload)
  const valid = id => typeof id === 'number' && Number.isInteger(id) && id > 0
  const ids = []
  for (const e of events) if (e.channel === CAMPAIGN_LOG_UPDATED && valid(e.payload?.id) && !ids.includes(e.payload.id)) ids.push(e.payload.id)
  const order = []
  const signals = new Map()
  for (const e of events) {
    if (e.channel !== CAMPAIGN_STATUS_UPDATED) continue
    const key = valid(e.payload?.id) ? e.payload.id : null
    if (!signals.has(key)) { order.push(key); signals.set(key, key === null ? (e.payload ?? {}) : e.payload); continue }
    if (key === null) { signals.set(null, e.payload ?? {}); continue }
    const previous = signals.get(key)
    const merged = { ...previous }
    for (const [field, value] of Object.entries(e.payload)) if (value !== undefined) merged[field] = value
    if (previous.invalidateConfig === true) merged.invalidateConfig = true
    signals.set(key, merged)
  }
  const dropped = Math.max(0, logs.length - 500)
  return { logs: logs.slice(dropped), droppedLogs: dropped, logUpdatedIds: ids, statusSignals: order.map(key => signals.get(key)) }
}
function checkBatcher() {
  const clock = fakeClock()
  const { CampaignEventsBatcher } = load('src/main/services/campaignEventsBatcher.ts', clock.globals)
  const sent = []
  const batcher = new CampaignEventsBatcher(batch => sent.push({ at: clock.now, batch, events: window.splice(0) }))
  const window = []
  const all = []
  const steps = R.int(1, 300)
  for (let step = 0; step < steps; step++) {
    const burst = R.chance(0.1) ? R.int(100, 900) : R.int(1, 5)
    for (let k = 0; k < burst; k++) {
      const kind = R.next()
      let event
      if (kind < 0.7) event = { channel: CAMPAIGN_LOG, payload: { timestamp: iso(Date.now()), message: `m${all.length}`, campaignId: R.int(1, 20), accountId: R.int(1, 5) } }
      else if (kind < 0.85) event = { channel: CAMPAIGN_LOG_UPDATED, payload: { id: R.pick([R.int(1, 20), R.int(1, 20), 0, -1, 1.5, '3', null]) } }
      else event = { channel: CAMPAIGN_STATUS_UPDATED, payload: R.pick([{ id: R.int(1, 8), status: R.pick(['đang chạy', 'tạm dừng', undefined]), invalidateConfig: R.pick([true, false, undefined]) }, {}, { id: R.int(1, 8) }, { reloadPage: true }]) }
      if (R.chance(0.01)) event = { channel: 'campaign:other', payload: {} }
      const taken = batcher.intercept(event.channel, event.payload)
      const expectTaken = [CAMPAIGN_LOG, CAMPAIGN_LOG_UPDATED, CAMPAIGN_STATUS_UPDATED].includes(event.channel)
      book.check('batcher.intercept: nhận nhầm kênh', taken === expectTaken, { channel: event.channel })
      const keep = expectTaken && !(event.channel === CAMPAIGN_LOG_UPDATED && !(typeof event.payload.id === 'number' && Number.isInteger(event.payload.id) && event.payload.id > 0))
      if (keep) { window.push({ ...event, at: clock.now }); all.push(event) }
    }
    clock.tick(R.pick([0, 1, 10, 100, 249, 250, 251, 1000, 5000]))
  }
  clock.tick(10_000)
  book.check('batcher.drain: còn sự kiện chưa gửi', window.length === 0, { left: window.length })
  let last = -Infinity
  for (const { at, batch, events } of sent) {
    book.check('batcher.rate: hai lô cách nhau dưới 250ms', at - last >= 250, { gap: at - last })
    last = at
    const want = mergeOracle(events)
    book.check('batcher.merge: lô khác đáp án', JSON.stringify(batch) === JSON.stringify(want), { got: { ...batch, logs: batch.logs.length }, want: { ...want, logs: want.logs.length } })
    for (const event of events) book.check('batcher.latency: sự kiện chờ quá 250ms', at - event.at <= 250, { wait: at - event.at })
  }
}

// ---------------------------------------------------------------- 6. kho dòng tiến trình (giao diện), có cả máy bị chỉnh lùi giờ
function checkLogStore() {
  const jumpBack = R.chance(0.6) ? R.pick([3_600_000, 86_400_000, 60_000, -3_600_000]) : 0
  const clock = fakeClock(jumpBack)
  const mod = load('src/renderer/src/stores/campaignLogStore.ts', { ...clock.globals, window: undefined })
  const appended = []
  const flushes = []
  let lastLen = 0
  mod.useCampaignLogStore.subscribe(state => { flushes.push(clock.now); lastLen = state.logs.length })
  const first = [{ timestamp: '', message: 'm-first', campaignId: 1, accountId: 1 }]
  appended.push(...first)
  mod.appendCampaignLogs(first)
  clock.tick(0)
  book.check('logStore.firstFlush: dòng đầu tiên không hiện ngay', flushes.length >= 1 && flushes[0] === 0, { flushes: flushes.slice(0, 2) })
  const steps = R.int(5, 200)
  const jumpAt = R.int(0, steps - 1)
  for (let step = 0; step < steps; step++) {
    if (jumpBack && step === jumpAt) clock.jump()
    const entries = Array.from({ length: R.chance(0.05) ? R.int(400, 1200) : R.int(0, 6) }, () => ({ timestamp: '', message: `m${appended.length}`, campaignId: 1, accountId: 1 }))
    appended.push(...entries)
    mod.appendCampaignLogs(entries)
    clock.tick(R.pick([0, 5, 50, 249, 250, 400, 2000]))
  }
  const lastAppend = clock.now
  clock.tick(300)
  const logs = mod.useCampaignLogStore.getState().logs
  const want = appended.slice(-500).map(entry => entry.message)
  book.check(`logStore.final: thiếu dòng tiến trình sau 300ms${jumpBack ? ' (máy bị chỉnh lùi giờ)' : ''}`, JSON.stringify(logs.map(row => row.message)) === JSON.stringify(want), { jumpBack, got: logs.length, want: want.length, lastAppend, timersLeft: clock.pending })
  for (let i = 1; i < flushes.length; i++) book.check('logStore.rate: vẽ dày hơn 4 lần / giây', flushes[i] - flushes[i - 1] >= 249, { gap: flushes[i] - flushes[i - 1] })
  book.check('logStore.seq: số thứ tự không tăng dần', logs.every((row, i) => i === 0 || row.seq > logs[i - 1].seq), {})
  void lastLen
}

// ---------------------------------------------------------------- 7. bộ nhớ trang
function checkPageCache() {
  const { PageCache, pageCacheKey } = load('src/renderer/src/lib/pageCache.ts')
  const limit = R.int(1, 12)
  const cache = new PageCache(limit)
  const model = []
  for (let step = 0; step < 200; step++) {
    const key = `${R.int(1, 15)}:${R.int(1, 5)}`
    const op = R.next()
    if (op < 0.5) { cache.set(key, step); const i = model.indexOf(key); if (i >= 0) model.splice(i, 1); model.push(key); while (model.length > limit) model.shift() }
    else if (op < 0.85) { const got = cache.get(key); const i = model.indexOf(key); book.check('pageCache.get: khác mô hình LRU', (got !== undefined) === (i >= 0), { key }); if (i >= 0) { model.splice(i, 1); model.push(key) } }
    else { const prefix = `${R.int(1, 15)}:`; cache.drop(prefix); for (let i = model.length - 1; i >= 0; i--) if (model[i].startsWith(prefix)) model.splice(i, 1) }
    book.check('pageCache.size: vượt giới hạn', cache.size === model.length && cache.size <= limit, { size: cache.size, model: model.length })
  }
  const query = { page: R.int(1, 9), status: R.pick(['', 'hoàn thành', null]), search: R.pick(['', 'lan', undefined]), sort: 'id' }
  const shuffled = Object.fromEntries(R.shuffle(Object.entries(query)))
  book.check('pageCacheKey: cùng câu hỏi khác thứ tự ra khoá khác', pageCacheKey(5, query) === pageCacheKey(5, shuffled), { query })
  book.check('pageCacheKey: chiến dịch 1 và 12 trùng tiền tố', !pageCacheKey(12, query).startsWith('1:'), {})
}

// ---------------------------------------------------------------- chạy
const parts = [
  ['row', () => { for (let i = 0; i < N; i++) checkReasonAndRow(randomNow()) }],
  ['sum', () => { for (let i = 0; i < Math.ceil(N / 5); i++) checkSum(randomNow()) }],
  ['overview', () => { for (let i = 0; i < Math.ceil(N / 3); i++) checkOverview(randomNow()) }],
  ['paste', () => { for (let i = 0; i < Math.ceil(N / 10); i++) checkPaste(); for (let i = 0; i < 40; i++) checkPasteGarbage() }],
  ['palette', () => { for (let i = 0; i < Math.ceil(N / 10); i++) checkPalette() }],
  ['batcher', () => { for (let i = 0; i < 60; i++) checkBatcher() }],
  ['logstore', () => { for (let i = 0; i < 60; i++) checkLogStore() }],
  ['pagecache', () => { for (let i = 0; i < 30; i++) checkPageCache() }]
]
const started = Date.now()
for (const [name, run] of parts) {
  if (!part(name)) continue
  const at = Date.now()
  try { run() } catch (error) { book.check(`${name}.harness`, false, String(error && error.stack || error).slice(0, 600)) }
  console.log(`  ${name}: ${Date.now() - at} ms`)
}
const issues = book.list()
const report = { seed, n: N, checks: book.checks, issues, ms: Date.now() - started, pool: Object.fromEntries(Object.entries(pool).map(([k, v]) => [k, v.length])) }
if (args.out) fs.writeFileSync(args.out, JSON.stringify(report, null, 2))
console.log(`Hạt giống ${seed}: ${book.checks} phép kiểm, ${issues.length} loại lỗi`)
for (const issue of issues) console.log(`  ${String(issue.count).padStart(6)}  ${issue.kind}`)
process.exit(issues.length ? 1 : 0)
