#!/usr/bin/env node
// "Ngày mới chạy tiếp lúc X" (anh chốt 04/12/2026): giả lập ba ngày qua hai lần nửa đêm với đồng hồ giả, chạy cùng kịch bản trên mã mới và
// mã trước đó (mặc định origin/dev_3) để so. Mỗi nhịp (15 phút, cộng các mốc sát X / giờ dừng / 23:59 / 00:00) làm như một lượt quét của
// bộ lập lịch Desktop:
//   - nhịp đầu tiên của ngày VN mới: bước cập nhật lịch đầu ngày thật của Desktop (maintainCampaignSchedules ở campaignRepository.ts,
//     nạp bằng scripts/schedule-fixes-sim/lib.cjs của đúng bản mã đó, kho dữ liệu trong bộ nhớ);
//   - getPendingCampaigns thật (lịch tới giờ, giờ dừng, 23:59);
//   - hai hàm nhận lượt production trên PostgreSQL cục bộ: bộ cũ aka_agent_claim_campaign_runtime_v2 và engine v2
//     aka_agent_engine_claim_target_v1, cùng md5 với DB thật (đối chiếu 04/12/2026). Giờ của DB là giờ giả: dựng DB xong thì đổi now() /
//     clock_timestamp() / current_timestamp… trong thân mọi hàm public / private thành public.sim_now(). Mỗi lần hỏi chạy trong giao dịch
//     rồi huỷ, nên chỉ đo "lúc đó có được chạy không", không đếm lượt.
// "Được chạy" lúc T = getPendingCampaigns trả chiến dịch VÀ hàm nhận lượt bộ cũ đồng ý. Hàm engine được hỏi cùng lúc để thấy chốt chặn
// phía DB (lịch chưa tới giờ: not_due). Không chạm DB thật, không mạng.
// Mặc định DB có V722 (hai hàm nhận lượt dời lịch sang X khi chiến dịch mở lại giữa đêm; migration chạy thật, gỡ rồi apply lại để kiểm bản
// gỡ, và so luật giờ X bằng SQL với bản TS trên nhiều đầu vào). --before-v722: DB như production trước V722 (ca J / K chạy trước X).
//
// Chạy: CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/campaign-next-day-start-overnight-sim.cjs [--old-ref origin/dev_3]
//   [--no-old] [--before-v722] [--out <tệp json>]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')
const { execFileSync } = require('node:child_process')
const ts = require('typescript')

const ROOT = path.resolve(__dirname, '..')
const args = process.argv.slice(2)
const argValue = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
const OLD_REF = argValue('--old-ref') || 'origin/dev_3'
const RUN_OLD = !args.includes('--no-old')
const OUT = argValue('--out')
const WITH_V722 = !args.includes('--before-v722')


// ------------------------------------------------------------------------------------------------ giờ VN
const DAY = 86_400_000
const D1 = '2026-12-10' // thứ Năm
const vnAt = (day, hhmmss) => Date.parse(`${D1}T${hhmmss.length === 5 ? hhmmss + ':00' : hhmmss}+07:00`) + day * DAY
const vnParts = ms => {
  const s = new Date(ms + 7 * 3_600_000).toISOString()
  return { date: s.slice(0, 10), time: s.slice(11, 19), minute: Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16)) }
}
const dayIndex = ms => Math.round((Date.parse(`${vnParts(ms).date}T00:00:00+07:00`) - Date.parse(`${D1}T00:00:00+07:00`)) / DAY)
const label = ms => `N${dayIndex(ms) + 1} ${vnParts(ms).time.slice(0, 5)}`
const hm = text => { const [h, m] = text.split(':').map(Number); return h * 60 + m }

// ------------------------------------------------------------------------------------------------ nạp mã Desktop của một bản
const transpile = (code, module = true) => ts.transpileModule(code, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, ...(module ? { module: ts.ModuleKind.CommonJS } : {}) }
}).outputText

function pickDeclarations(root, rel, names) {
  const text = fs.readFileSync(path.join(root, rel), 'utf8')
  const source = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true)
  return names.map(name => {
    const node = source.statements.find(st =>
      (ts.isFunctionDeclaration(st) && st.name?.text === name) ||
      (ts.isVariableStatement(st) && st.declarationList.declarations.some(d => d.name.getText(source) === name)))
    assert.ok(node, `không thấy ${name} trong ${rel} (${root})`)
    return node.getText(source).replace(/^export\s+/, '')
  }).join('\n')
}

/** lib.cjs của bộ giả lập hẹn giờ ở đúng bản mã: nạp lại kèm export loadDesktopRepository / mapCampaign (không sửa tệp). */
function loadSimLib(root) {
  const file = path.join(root, 'scripts/schedule-fixes-sim/lib.cjs')
  const virtual = path.join(path.dirname(file), '__overnight_sim_lib.cjs')
  const m = new Module(virtual, module)
  m.filename = virtual
  m.paths = Module._nodeModulePaths(path.dirname(file))
  m._compile(`${fs.readFileSync(file, 'utf8')}\nmodule.exports.loadDesktopRepository = loadDesktopRepository; module.exports.mapCampaign = mapCampaign`, virtual)
  return m.exports
}

function loadDesktop(root) {
  const lib = loadSimLib(root)
  const REPO = 'src/main/data/repositories/campaignRepository.ts'
  const code = transpile(pickDeclarations(root, REPO, ['VIETNAM_TIME_ZONE', 'VIETNAM_UTC_OFFSET', 'vietnamDateTimeFormatter', 'pad2',
    'parseVietnamParts', 'parseDatabaseNow', 'formatVietnamTimeForQuery', 'getPendingCampaigns']), false)
  return {
    maintenance: store => lib.loadDesktopRepository(store).maintainCampaignSchedules,
    pending: store => new Function('client', 'requireCurrentUser', 'mapCampaignFromDB', 'MOBILE_MANAGED_SMS_ACTION_IDS', 'CAMPAIGN_SELECT',
      `${code}; return getPendingCampaigns`)(store.client, () => ({ staffId: 1, organizationId: 1 }),
      row => ({ ...lib.mapCampaign(row), accountId: row.account_id }), ['sms_send', 'voice_call'], '*')
  }
}

function checkoutOld(ref) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-next-day-old-'))
  const tar = execFileSync('git', ['-C', ROOT, 'archive', ref, 'src', 'scripts'], { maxBuffer: 1 << 30 })
  execFileSync('tar', ['-x', '-C', dir], { input: tar, maxBuffer: 1 << 30 })
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'))
  return { dir, commit: execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', ref], { encoding: 'utf8' }).trim() }
}

// ------------------------------------------------------------------------------------------------ kho dữ liệu kiểu PostgREST trong bộ nhớ
function makeStore(tables) {
  const isoLike = v => typeof v === 'string' && v.includes('T') && Number.isFinite(Date.parse(v))
  const cmp = (a, b) => (isoLike(a) && isoLike(b) ? Date.parse(a) - Date.parse(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)
  const literal = v => (v === 'null' ? null : v === 'true' ? true : v === 'false' ? false : v)
  const test = (row, [op, key, value]) => {
    if (op === 'or') return value.some(sub => test(row, sub))
    if (key.includes('.')) return true // bộ lọc trên bảng liên kết (tài khoản): mọi tài khoản giả lập đều hợp lệ
    const v = row[key]
    switch (op) {
      case 'eq': return v === value
      case 'neq': return v !== value
      case 'in': return value.includes(v)
      case 'notin': return !value.includes(v)
      case 'is': return value === null ? v == null : v === value
      case 'notis': return value === null ? v != null : v !== value
      case 'lt': return v != null && cmp(v, value) < 0
      case 'lte': return v != null && cmp(v, value) <= 0
      case 'gt': return v != null && cmp(v, value) > 0
      case 'gte': return v != null && cmp(v, value) >= 0
      default: throw new Error(`kho chưa hỗ trợ ${op}`)
    }
  }
  const client = () => ({
    from(table) {
      assert.ok(tables[table], `kho không có bảng ${table}`)
      const st = { filters: [], patch: null, limit: Infinity, order: [] }
      const exec = async () => {
        let rows = tables[table].filter(row => st.filters.every(f => test(row, f)))
        rows.sort((a, b) => {
          for (const [col, asc] of [...st.order, ['id', true]]) { const c = a[col] === b[col] ? 0 : cmp(a[col], b[col]); if (c) return asc ? c : -c }
          return 0
        })
        rows = rows.slice(0, st.limit)
        if (st.patch) for (const row of rows) Object.assign(row, st.patch)
        return { data: rows.map(r => ({ ...r })), error: null }
      }
      const b = {
        select: () => b, update: patch => { st.patch = patch; return b },
        eq: (k, v) => { st.filters.push(['eq', k, v]); return b }, neq: (k, v) => { st.filters.push(['neq', k, v]); return b },
        in: (k, v) => { st.filters.push(['in', k, v]); return b }, lt: (k, v) => { st.filters.push(['lt', k, v]); return b },
        lte: (k, v) => { st.filters.push(['lte', k, v]); return b }, gt: (k, v) => { st.filters.push(['gt', k, v]); return b },
        gte: (k, v) => { st.filters.push(['gte', k, v]); return b },
        not: (k, op, v) => {
          if (op === 'in') st.filters.push(['notin', k, String(v).replace(/^\(|\)$/g, '').split(',')])
          else if (op === 'is') st.filters.push(['notis', k, v])
          else throw new Error(`kho chưa hỗ trợ not.${op}`)
          return b
        },
        or: (text, opts) => {
          if (opts && opts.referencedTable) return b
          st.filters.push(['or', '', text.split(',').map(part => {
            const [col, op, ...rest] = part.split('.')
            return [op, col, literal(rest.join('.'))]
          })])
          return b
        },
        order: (col, opts) => { st.order.push([col, !(opts && opts.ascending === false)]); return b },
        limit: n => { st.limit = n; return b },
        then: (res, rej) => exec().then(res, rej)
      }
      return b
    }
  })
  return { client, tables }
}

// ------------------------------------------------------------------------------------------------ kịch bản
const N1 = 0, N2 = 1, N3 = 2
// expect(ms) → chiến dịch được chạy lúc đó không (mã mới). appOff: khoảng app của nhân viên đó tắt (không có lượt quét).
const BASE_DAILY = (start, stop = 23 * 60 + 59) => ms => { const m = vnParts(ms).minute; return m >= start && m < stop }
const CASES = [
  { key: 'A', title: 'Bỏ tích, không giờ dừng, chưa lưu X (08:00)', action: 'zalo_message_phone', schedule: vnAt(N1, '16:00'), cnd: false,
    expect: ms => (dayIndex(ms) === N1 ? BASE_DAILY(hm('16:00')) : BASE_DAILY(hm('08:00')))(ms) },
  { key: 'B', title: 'Bỏ tích, X = 00:00 (muốn chạy cả đêm)', action: 'zalo_message_phone', schedule: vnAt(N1, '16:00'), cnd: false, x: '00:00',
    expect: ms => (dayIndex(ms) === N1 ? BASE_DAILY(hm('16:00')) : BASE_DAILY(0))(ms) },
  { key: 'C', title: 'Bỏ tích, X = 06:30, giờ dừng 18:00', action: 'zalo_message_phone', schedule: vnAt(N1, '16:00'), cnd: false, x: '06:30', stop: '18:00:00',
    expect: ms => (dayIndex(ms) === N1 ? BASE_DAILY(hm('16:00'), hm('18:00')) : BASE_DAILY(hm('06:30'), hm('18:00')))(ms) },
  { key: 'D', title: 'Có tích, giờ hẹn 21:00', action: 'zalo_message_phone', schedule: vnAt(N1, '21:00'), cnd: true,
    expect: BASE_DAILY(hm('21:00')) },
  { key: 'E', title: 'Có tích, giờ hẹn 16:00, giờ dừng 18:00', action: 'zalo_message_phone', schedule: vnAt(N1, '16:00'), cnd: true, stop: '18:00:00',
    expect: BASE_DAILY(hm('16:00'), hm('18:00')) },
  { key: 'F', title: 'Bỏ tích, giờ dừng 07:00 (X mặc định 08:00 không trước giờ dừng: giờ hẹn gốc 05:00)', action: 'zalo_message_phone',
    schedule: vnAt(N1, '05:00'), cnd: false, stop: '07:00:00', expect: ms => dayIndex(ms) !== N1 && BASE_DAILY(hm('05:00'), hm('07:00'))(ms) },
  { key: 'G', title: 'Nhắn group thời gian thực, bỏ tích (loại không có ô này: giữ như cũ)', action: 'zalo_message_group_realtime',
    schedule: vnAt(N1, '16:00'), cnd: false, sameAsOld: true },
  { key: 'H', title: 'Đăng bài nhóm Facebook, bỏ tích, X = 07:15', action: 'facebook_group_post', platform: 'facebook', schedule: vnAt(N1, '16:00'),
    cnd: false, x: '07:15', expect: ms => (dayIndex(ms) === N1 ? BASE_DAILY(hm('16:00')) : BASE_DAILY(hm('07:15')))(ms) },
  { key: 'I', title: 'Bỏ tích, X = 07:00, app tắt 00:00–09:30 ngày 2 (mở lại muộn hơn X thì chạy luôn)', action: 'zalo_message_phone',
    schedule: vnAt(N1, '16:00'), cnd: false, x: '07:00', staff: 2, appOff: [[vnAt(N2, '00:00'), vnAt(N2, '09:30')]],
    expect: ms => (dayIndex(ms) === N1 ? BASE_DAILY(hm('16:00')) : dayIndex(ms) === N2 ? BASE_DAILY(hm('09:30')) : BASE_DAILY(hm('07:00')))(ms) },
  // Hai ca dưới: lịch còn của hôm qua sau lượt cập nhật lịch đầu ngày. Có V722: hàm nhận lượt dời lịch sang X, chạy từ X. Trước V722 (giới
  // hạn đã biết): hàm nhận lượt cho chạy ngay, kể cả trước X (gapExpect).
  { key: 'J', title: 'Bỏ tích, tạm dừng 23:00 ngày 1, khách bấm Tiếp tục 02:00 ngày 2', action: 'zalo_message_phone', schedule: vnAt(N1, '16:00'),
    cnd: false, gapAt: '02:00',
    events: [[vnAt(N1, '23:00'), (c) => { c.status = 'tạm dừng' }], [vnAt(N2, '02:00'), (c) => { c.status = 'chờ xử lý'; c.note = null }]],
    expect: ms => (dayIndex(ms) === N1 ? BASE_DAILY(hm('16:00'), hm('23:00')) : BASE_DAILY(hm('08:00')))(ms) },
  { key: 'K', title: 'Bỏ tích, hết data 22:00 ngày 1, có data mới 03:00 ngày 2 (mở lại chiến dịch đã hoàn thành)', action: 'zalo_message_phone',
    schedule: vnAt(N1, '16:00'), cnd: false, gapAt: '03:00',
    events: [[vnAt(N1, '22:00'), (c, inputs) => { c.status = 'hoàn thành'; for (const i of inputs) i.status = 'hoàn thành' }],
      [vnAt(N2, '03:00'), (c, inputs) => { inputs[0].status = 'chờ xử lý'; c.status = 'chờ xử lý'; c.note = null }]],
    expect: ms => (dayIndex(ms) === N1 ? BASE_DAILY(hm('16:00'), hm('22:00')) : BASE_DAILY(hm('08:00')))(ms) },
  // Thêm cho V722: Tiếp tục lúc 02:00 với X = 00:00 thì chạy ngay (đã quá X); X = 05:00 + giờ dừng 06:00 thì chạy 05:00–05:59; X sau giờ dừng
  // (07:00 / dừng 06:30) thì giờ hẹn gốc 05:30.
  { key: 'L', title: 'Bỏ tích, X = 00:00, tạm dừng 23:00 ngày 1, Tiếp tục 02:00 ngày 2', action: 'zalo_message_phone', schedule: vnAt(N1, '16:00'),
    cnd: false, x: '00:00',
    events: [[vnAt(N1, '23:00'), (c) => { c.status = 'tạm dừng' }], [vnAt(N2, '02:00'), (c) => { c.status = 'chờ xử lý'; c.note = null }]],
    expect: ms => (dayIndex(ms) === N1 ? BASE_DAILY(hm('16:00'), hm('23:00')) : dayIndex(ms) === N2 ? BASE_DAILY(hm('02:00')) : BASE_DAILY(0))(ms) },
  { key: 'M', title: 'Bỏ tích, X = 07:00 sau giờ dừng 06:30 (giờ hẹn gốc 05:30), tạm dừng 06:00 ngày 2, Tiếp tục 01:00 ngày 3', action: 'zalo_message_phone',
    schedule: vnAt(N1, '05:30'), cnd: false, x: '07:00', stop: '06:30:00', gapAt: '01:00',
    events: [[vnAt(N2, '06:00'), (c) => { c.status = 'tạm dừng' }], [vnAt(N3, '01:00'), (c) => { c.status = 'chờ xử lý'; c.note = null }]],
    expect: ms => dayIndex(ms) !== N1 && BASE_DAILY(hm('05:30'), dayIndex(ms) === N2 ? hm('06:00') : hm('06:30'))(ms) }
]

function buildTicks() {
  const set = new Set()
  for (let t = vnAt(N1, '15:00'); t <= vnAt(N3, '21:00'); t += 15 * 60_000) set.add(t)
  const extra = ['00:00:00', '00:00:30', '00:59', '01:00', '01:59', '02:00', '05:29', '05:30', '05:59', '06:00', '02:59', '03:00', '04:59', '05:00', '06:29', '06:30', '06:59', '07:00', '07:14', '07:15',
    '07:59', '08:00', '09:29', '09:30', '15:59', '16:00', '17:59', '18:00', '20:59', '21:00', '21:59', '22:00', '22:59', '23:00', '23:58', '23:59:00', '23:59:30']
  for (const day of [N1, N2, N3]) for (const t of extra) { const ms = vnAt(day, t); if (ms >= vnAt(N1, '15:00') && ms <= vnAt(N3, '21:00')) set.add(ms) }
  return [...set].sort((a, b) => a - b)
}

const { openDb: openNextDayDb } = require('./fixtures/campaign-next-day-start/db.cjs')
const openDb = () => openNextDayDb({ withV722: WITH_V722, fakeClock: true, label: 'aka-next-day-overnight-' })

async function seedDb(db, runs) {
  await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES (9801, 'Sim', false) ON CONFLICT (id) DO NOTHING`)
  for (const staff of [98011, 98012]) {
    await db.query(`INSERT INTO public.org_staff(id, organization_id) VALUES ($1, 9801) ON CONFLICT (id) DO NOTHING`, [staff])
    await db.query(`UPDATE public.org_staff SET is_active = true, deleted_at = NULL, expiration_date = NULL WHERE id = $1`, [staff])
  }
  for (const product of [3, 18]) {
    await db.query(`INSERT INTO public.org_organization_product (organization_id, product_id, package_type, expiration_date)
      VALUES (9801, $1, 'paid', timestamptz '2027-12-31')`, [product])
  }
  await db.query(`UPDATE public.auto_system_settings SET value = $1 WHERE key = 'engine.facebook'`, [JSON.stringify({ mode: 'all', organizationIds: [] })])
  for (const run of runs) {
    for (const c of run.campaigns) {
      const k = c.__case
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id,
          is_zalo_server, is_zalo_show_web) OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, 'đã đăng nhập', 'chờ xử lý', true, false, $4, 9801, false, false)`,
        [c.account_id, `TK ${k.key}${run.tag}`, k.platform || 'zalo', c.__dbStaff])
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, original_schedule, schedule_type, continue_next_day,
          provisioning_state, data_target_source_mode, extra_settings, daily_stop_time, is_delete, staff_id, organization_id, refresh_data)
        OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, 'chờ xử lý', $5, $5, 'daily', $6, 'ready', 'direct', $7::jsonb, $8::time, false, $9, 9801, false)`,
        [c.id, c.name, c.action_id, c.account_id, c.schedule, c.continue_next_day, JSON.stringify(c.extra_settings), c.daily_stop_time, c.__dbStaff])
      for (const i of c.__inputs) {
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, uid, status, is_delete, note)
          OVERRIDING SYSTEM VALUE VALUES ($1, $2, 'Khách', $3, $4, 'chờ xử lý', false, '')`, [i.id, c.id, `0912${String(i.id).slice(-6)}`, k.platform === 'facebook' ? `https://facebook.com/groups/${i.id}` : null])
      }
    }
  }
}

async function mirror(db, c) {
  await db.query(`UPDATE public.auto_campaigns SET status = $2, schedule = $3, note = $4 WHERE id = $1`, [c.id, c.status, c.schedule, c.note ?? null])
  for (const i of c.__inputs) await db.query(`UPDATE public.auto_campaign_input_data SET status = $2 WHERE id = $1`, [i.id, i.status])
  await db.query(`UPDATE public.auto_accounts SET status = 'chờ xử lý' WHERE id = $1`, [c.account_id])
}

async function probe(db, c, ms) {
  await db.query('UPDATE public.sim_clock SET t = $1', [new Date(ms).toISOString()])
  const out = {}
  await db.query('BEGIN')
  try {
    const r = (await db.query(`SELECT ok, reason FROM public.aka_agent_claim_campaign_runtime_v2($1, $2, $3, 'desktop', gen_random_uuid())`,
      [c.id, c.account_id, c.__dbStaff])).rows[0]
    out.legacy = r.ok ? 'ok' : r.reason
  } finally { await db.query('ROLLBACK') }
  await db.query('BEGIN')
  try {
    const actions = c.__case.platform === 'facebook' ? [{ code: 'fb_post_group' }] : [{ code: 'zalo_find_phone_user' }, { code: 'zalo_message_stranger' }]
    const ctx = { staffId: c.__dbStaff, accountId: c.account_id, campaignId: c.id, runnerId: 'desktop:sim', runtimeTarget: 'desktop', leaseToken: null,
      actions, sendExclusionRunner: 'desktop:sim' }
    const r = (await db.query(`SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) r`, [JSON.stringify(ctx)])).rows[0].r
    out.engine = r.status
  } finally { await db.query('ROLLBACK') }
  return out
}

// ------------------------------------------------------------------------------------------------ một lượt giả lập trên một bản mã
async function simulate(desktop, db, tag, idBase) {
  const stores = new Map()
  const campaigns = []
  let nextInput = idBase + 900
  CASES.forEach((k, index) => {
    const staff = k.staff || 1
    if (!stores.has(staff)) stores.set(staff, { store: makeStore({ auto_campaigns: [], auto_campaign_input_data: [] }), lastDay: null, campaigns: [] })
    const group = stores.get(staff)
    const id = idBase + index + 1
    const c = {
      id, name: `${k.key}${tag}`, action_id: k.action, account_id: id, staff_id: 1, status: 'chờ xử lý', schedule: new Date(k.schedule).toISOString(),
      original_schedule: new Date(k.schedule).toISOString(), schedule_type: 'daily', continue_next_day: k.cnd, daily_stop_time: k.stop || null,
      extra_settings: k.x ? { nextDayStartTime: k.x } : {}, is_delete: false, provisioning_state: 'ready', note: null, refresh_data: false,
      data_target_source_mode: 'direct', created_at: new Date(vnAt(N1, '09:00')).toISOString(), schedule_week_days: null, schedule_days: null,
      schedule_end_date: null, __case: k, __dbStaff: staff === 2 ? 98012 : 98011, __inputs: [], __log: []
    }
    for (let n = 0; n < 5; n++) {
      const row = { id: ++nextInput, campaign_id: id, status: 'chờ xử lý', is_delete: false, note: '' }
      c.__inputs.push(row)
      group.store.tables.auto_campaign_input_data.push(row)
    }
    group.store.tables.auto_campaigns.push(c)
    group.campaigns.push(c)
    campaigns.push(c)
  })
  for (const group of stores.values()) {
    group.maintain = desktop.maintenance(group.store)
    group.pending = desktop.pending(group.store)
  }
  return {
    campaigns,
    async run(ticks) {
      for (const ms of ticks) {
        for (const c of campaigns) for (const [at, fn] of c.__case.events || []) if (at === ms) fn(c, c.__inputs)
        for (const group of stores.values()) {
          const off = group.campaigns.some(c => (c.__case.appOff || []).some(([a, b]) => ms >= a && ms < b))
          if (off) { for (const c of group.campaigns) c.__log.push({ ms, off: true }); continue }
          const day = vnParts(ms).date
          if (group.lastDay !== null && day !== group.lastDay) await group.maintain(day)
          group.lastDay = day
          // getPendingCampaigns lọc theo tài khoản (mỗi ca một tài khoản): hỏi từng tài khoản như lượt quét hỏi từng tài khoản.
          for (const c of group.campaigns) {
            const ids = (await group.pending(c.account_id, new Date(ms).toISOString())).map(p => p.id)
            await mirror(db, c)
            const p = await probe(db, c, ms)
            const entry = { ms, pending: ids.includes(c.id), legacy: p.legacy, engine: p.engine, status: c.status, schedule: c.schedule,
              closed: c.__inputs.filter(i => i.note && i.note.includes('ngày đầu')).length }
            c.__log.push(entry)
            // Lượt chạy đầu tiên trong ngày gửi xong một data (giữ lại ít nhất một data chờ để chiến dịch không hết data): bước cập nhật lịch
            // của bản trước phân biệt chiến dịch đã chạy hay chưa theo việc có data "hoàn thành".
            const day = vnParts(ms).date
            if (runs(entry) && c.__ranDay !== day) {
              c.__ranDay = day
              const waiting = c.__inputs.filter(i => !i.is_delete && i.status === 'chờ xử lý')
              if (waiting.length > 1) waiting[0].status = 'hoàn thành'
            }
          }
        }
      }
    }
  }
}

const runs = entry => entry.pending && entry.legacy === 'ok'
function segments(log) {
  // Các khoảng "được chạy" liền nhau theo nhịp.
  const out = []
  let cur = null
  for (const e of log) {
    if (e.off) { if (cur) { out.push(cur); cur = null } continue }
    if (runs(e)) { if (!cur) cur = { from: e.ms, to: e.ms }; else cur.to = e.ms } else if (cur) { out.push(cur); cur = null }
  }
  if (cur) out.push(cur)
  return out
}
const fmtSegments = log => segments(log).map(s => `${label(s.from)}–${vnParts(s.to).time.slice(0, 5)}`).join(', ') || '(không chạy)'

async function main() {
  const ticks = buildTicks()
  const T = await openDb()
  const report = { ticks: ticks.length, rewrittenFunctions: T.rewritten, withV722: WITH_V722, parity: T.parity, cases: [] }
  const problems = []
  try {
    const desktopNew = loadDesktop(ROOT)
    let old = null
    let desktopOld = null
    if (RUN_OLD) { old = checkoutOld(OLD_REF); desktopOld = loadDesktop(old.dir) }
    const simNew = await simulate(desktopNew, T.db, '', 9_810_000)
    const simOld = desktopOld ? await simulate(desktopOld, T.db, ' (cũ)', 9_820_000) : null
    await seedDb(T.db, [simNew, ...(simOld ? [simOld] : [])].map((s, i) => ({ tag: i ? ' (cũ)' : '', campaigns: s.campaigns })))
    await simNew.run(ticks)
    if (simOld) await simOld.run(ticks)

    console.log(`Nhịp quét: ${ticks.length} (${label(ticks[0])} → ${label(ticks.at(-1))}); hàm DB đổi sang giờ giả: ${T.rewritten}` +
      (old ? `; bản trước: ${OLD_REF} (${old.commit})` : ''))
    console.log(WITH_V722 ? `DB có V722 (apply, từ chối chạy lại, gỡ, apply lại đều đạt; luật giờ X SQL = TS ở ${T.parity.cases} đầu vào, ${T.parity.uses} ca dùng luật; quyền gọi hàm dời lịch: ${T.parity.rolesChecked.join(', ')})`
      : 'DB như production trước V722')
    for (const [index, c] of simNew.campaigns.entries()) {
      const k = c.__case
      const oldC = simOld ? simOld.campaigns[index] : null
      const gap = !WITH_V722 && !!k.gapAt
      const wrong = []
      for (const e of c.__log) {
        if (e.off) continue
        if (k.sameAsOld) continue
        const want = k.expect(e.ms)
        if (runs(e) !== want) wrong.push(`${label(e.ms)} ${runs(e) ? 'chạy' : 'không chạy'} (pending=${e.pending}, bộ cũ=${e.legacy}, engine=${e.engine})`)
        // Chốt chặn DB: lịch chưa tới giờ thì engine trả not_due.
        if (!e.pending && e.status === 'chờ xử lý' && Date.parse(e.schedule) > e.ms && e.engine !== 'not_due') {
          wrong.push(`${label(e.ms)} lịch chưa tới mà engine trả ${e.engine}`)
        }
        if (e.closed) wrong.push(`${label(e.ms)} có ${e.closed} data bị đóng "chỉ chạy ngày đầu"`)
      }
      if (k.sameAsOld && oldC) {
        const a = c.__log.map(runs).join(), b = oldC.__log.map(runs).join()
        if (a !== b) wrong.push('khác bản trước dù là loại không có ô này')
      }
      // Trước V722, ca mở lại giữa đêm là giới hạn đã biết: ghi lại các nhịp chạy ngoài kỳ vọng thay vì báo sai.
      const earlyRuns = c.__log.filter(e => !e.off && k.expect && runs(e) && !k.expect(e.ms))
      const entry = {
        key: k.key, title: k.title, knownGap: gap, new: fmtSegments(c.__log), old: oldC ? fmtSegments(oldC.__log) : null,
        oldClosed: oldC ? Math.max(0, ...oldC.__log.map(e => e.closed || 0)) : null, oldFinalStatus: oldC ? oldC.__log.at(-1).status : null,
        wrong: gap ? [] : wrong, knownGapRuns: gap ? earlyRuns.map(e => label(e.ms)) : []
      }
      entry.answers = {}
      for (const e of c.__log) if (!e.off) { const key = `${e.pending ? 'tới lịch' : 'chưa tới / ngoài giờ'} · bộ cũ ${e.legacy} · engine ${e.engine}`; entry.answers[key] = (entry.answers[key] || 0) + 1 }
      report.cases.push(entry)
      if (entry.wrong.length) problems.push(...entry.wrong.map(w => `${k.key}: ${w}`))
      console.log(`\n${k.key}. ${k.title}${gap ? '  [giới hạn đã biết trước V722]' : ''}`)
      console.log(`   mới : ${entry.new}`)
      if (oldC) console.log(`   cũ  : ${entry.old}${entry.oldClosed ? `  (đóng ${entry.oldClosed} data, trạng thái cuối "${entry.oldFinalStatus}")` : ''}`)
      if (gap) console.log(`   chạy ngoài giờ kỳ vọng: ${entry.knownGapRuns.length ? `${entry.knownGapRuns[0]} … ${entry.knownGapRuns.at(-1)} (${entry.knownGapRuns.length} nhịp)` : 'không'}`)
      if (process.env.SIM_VERBOSE) for (const [key, n] of Object.entries(entry.answers)) console.log(`   ${n} × ${key}`)
      for (const w of entry.wrong.slice(0, 5)) console.log(`   SAI ${w}`)
    }
    if (old) fs.rmSync(old.dir, { recursive: true, force: true })
  } finally { await T.stop() }
  report.problems = problems
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(report, null, 1))
  console.log(`\n${problems.length ? `${problems.length} chỗ sai` : 'Mã mới đúng kỳ vọng ở mọi nhịp'} (${report.cases.length} ca)`)
  process.exit(problems.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(2) })
