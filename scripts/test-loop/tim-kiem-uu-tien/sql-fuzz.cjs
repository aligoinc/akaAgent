// Kiểm thử ngẫu nhiên hàm SQL V806 (tình trạng nick) và V807 (mức ưu tiên) trên Postgres thật (PGlite hoặc PG17).
// So kết quả của hàm với bản tính độc lập viết theo docs/TIM_KIEM_UU_TIEN_CHIEN_DICH_PLAN.md (kho Web) mục 2, 3, 5.
//
// Chạy (PGlite, không cần Postgres trên máy):
//   CHAT_REPO=<akaAgentChatApi có node_modules> LC_ALL=C node -r ./scripts/fixtures/pglite/cluster.cjs \
//     scripts/test-loop/tim-kiem-uu-tien/sql-fuzz.cjs --seed 1 [--internal <thư mục data nội bộ>] [--staff 30] [--queries 25]
//     [--out <tệp ca lỗi>] [--replay <tệp ca lỗi cũ>]
// Data nội bộ (internal-campaigns.json: chiến dịch / nick thật, không tên) đọc ngoài kho, không ghi vào kho.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { ROOT, startCluster, buildFixture } = require('../../fixtures/campaign-outcome-engine/pg-fixture.cjs')

const args = process.argv.slice(2)
const arg = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback }
const seed = Number(arg('--seed', '1'))
const internalDir = arg('--internal')
const STAFF = Number(arg('--staff', '30'))
const QUERIES = Number(arg('--queries', '25'))
const outFile = arg('--out')
const replayFile = arg('--replay')
const sql = name => fs.readFileSync(ROOT + '/migrations/' + name + '.sql', 'utf8')

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const rnd = mulberry32(seed * 104729 + 3)
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1))
const pick = xs => xs[Math.floor(rnd() * xs.length)]
const chance = p => rnd() < p

const failures = []
const counts = {}
const ran = s => { counts[s] ??= { run: 0, fail: 0 }; counts[s].run++ }
const fail = (s, kind, input, got, want) => { counts[s] ??= { run: 0, fail: 0 }; counts[s].fail++; failures.push({ sample: s, kind, input, got, want }) }

async function fixture(db) {
  await buildFixture(db, [])
  await require('../../fixtures/campaign-parallel-run/setup.cjs').installLive(db, [], {
    skip: Object.keys(require('../../build-v670-sql.cjs').defs), ledger: false
  })
  for (const part of [1, 2]) await db.query(sql('migration_v670_campaign_parallel_run_p' + part))
  const v670 = sql('migration_v670_campaign_parallel_run_p3')
  await db.query(v670.slice(v670.indexOf('CREATE OR REPLACE FUNCTION public.create_control_campaign_v2'),
    v670.indexOf('CREATE OR REPLACE FUNCTION public.aka_agent_engine_parallel_wait_v1')))
  await db.query(`
    CREATE FUNCTION private.aka_agent_desktop_data_context() RETURNS TABLE(staff_id bigint,organization_id bigint,system_admin boolean)
      LANGUAGE sql STABLE AS $$ SELECT current_setting('fixture.staff')::bigint, current_setting('fixture.org')::bigint, false
        WHERE current_setting('role')='aka_agent_desktop' AND current_setting('fixture.staff', true) <> '' $$;
    CREATE FUNCTION public.aka_agent_lock_campaign_input_serialization(bigint) RETURNS void LANGUAGE sql AS $$ SELECT $$;
    CREATE SCHEMA supabase_migrations;
    CREATE TABLE supabase_migrations.schema_migrations(name text PRIMARY KEY);
    CREATE TABLE public.org_staff(id bigint PRIMARY KEY, organization_id bigint, is_admin_akabiz boolean, is_active boolean, deleted_at timestamptz);
  `)
  await db.query(sql('migration_v806_account_campaign_load'))
  await db.query(sql('migration_v807_run_priority_p1'))
  await db.query(sql('migration_v807_run_priority_p2_index'))
  await db.query("INSERT INTO supabase_migrations.schema_migrations VALUES ('migration_v806_account_campaign_load'),('migration_v807_run_priority_p1')")
  await db.query(sql('migration_v807_run_priority_p3'))
}

// ---------- dữ liệu ----------
const ACTIONS_KNOWN = new Set()
const staffs = new Map() // id -> { org, admin, active, deleted }
const accounts = new Map() // id -> { id, staff, org, isDelete, platform }
const campaigns = new Map() // id -> {...}
const TODAY_VN = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)

function loadInternal() {
  const file = internalDir && `${internalDir}/internal-campaigns.json`
  if (!file || !fs.existsSync(file)) return 0
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  for (const [id, staff, org, isDelete, platform] of data.accounts) accounts.set(id, { id, staff, org, isDelete, platform })
  for (const c of data.campaigns) {
    const [id, staff, org, account, secondary, action, status, schedule, scheduleType, endDate, parallel, isDelete] = c
    campaigns.set(id, { id, staff, org, account, secondary, action, status, schedule, scheduleType, endDate, parallel, isDelete,
      priority: pick([0, 0, 0, 1, -1]), source: 'internal' })
  }
  for (const c of campaigns.values()) if (!staffs.has(c.staff)) staffs.set(c.staff, { org: c.org, admin: chance(0.2), active: true, deleted: false })
  for (const a of accounts.values()) if (!staffs.has(a.staff)) staffs.set(a.staff, { org: a.org, admin: false, active: true, deleted: false })
  // Nick được chiến dịch dùng mà không có trong mẫu (thuộc nhân viên khác): thêm để khoá ngoại không hỏng.
  for (const c of campaigns.values()) for (const id of [c.account, c.secondary]) {
    if (id && !accounts.has(id)) accounts.set(id, { id, staff: 999999, org: 999999, isDelete: false, platform: 'zalo' })
  }
  staffs.set(999999, { org: 999999, admin: false, active: true, deleted: false })
  return data.campaigns.length
}

const STATUS_POOL = ['đang chạy', 'chờ xử lý', 'tạm dừng', 'hoàn thành', 'hoàn thành', 'chờ xử lý', 'lỗi', 'đã hủy', 'Đang chạy', '', 'running']
const TYPE_POOL = ['daily', 'daily', 'weekly', 'monthly', null, 'Weekly', 'once', '']
const ACTION_POOL = ['zalo_message_friend', 'zalo_message_phone', 'zalo_message_group', 'sms_send', 'voice_call', 'facebook_group_post',
  'zalo_add_group_member', 'email_send', 'zalo_join_group_link']
function genStaff(n) {
  let nextAccount = 20_000_000, nextCampaign = 50_000_000
  for (let s = 0; s < n; s++) {
    const staff = 9_000_000 + seed * 1000 + s
    const org = pick([800_000 + s, 800_000 + s, 800_001]) // có tổ chức dùng chung nhiều nhân viên
    staffs.set(staff, { org, admin: chance(0.3), active: !chance(0.05), deleted: chance(0.03) })
    const nAcc = pick([0, 1, 3, 9, 20, int(1, 60)])
    const own = []
    for (let i = 0; i < nAcc; i++) {
      const id = nextAccount++
      accounts.set(id, { id, staff, org: chance(0.03) ? org + 1 : org, isDelete: chance(0.1), platform: pick(['zalo', 'zalo', 'facebook', 'sms']) })
      own.push(id)
    }
    const nCamp = own.length ? pick([0, 5, 30, int(0, 300)]) : 0
    const now = Date.now()
    for (let i = 0; i < nCamp; i++) {
      const id = nextCampaign++
      const status = pick(STATUS_POOL)
      const scheduleType = pick(TYPE_POOL)
      const dayOffset = pick([-40, -2, -1, 0, 0, 1, 2, 30, null])
      // Ngày kết thúc quanh hôm nay theo giờ VN (biên của "chờ kỳ sau").
      let endDate = null
      if (dayOffset !== null) {
        const base = new Date(TODAY_VN() + 'T00:00:00+07:00').getTime() + dayOffset * 86400e3
        endDate = new Date(base + pick([0, 1, 3600e3 * 6, 3600e3 * 16 + 59 * 60e3, 86400e3 - 1000])).toISOString()
      }
      const account = chance(0.95) ? pick(own) : pick([...accounts.keys()])
      let secondary = null
      // DB chặn nick phụ trùng nick chính (auto_campaigns_secondary_account_diff_check).
      if (chance(0.15)) { secondary = pick([pick(own), pick(own), pick([...accounts.keys()])]); if (secondary === account) secondary = null }
      campaigns.set(id, {
        id, staff: chance(0.97) ? staff : pick([...staffs.keys()]), org: chance(0.97) ? org : org + 7, account, secondary,
        action: pick(ACTION_POOL), status, schedule: chance(0.85) ? new Date(now + int(-3e9, 3e9)).toISOString() : null,
        scheduleType, endDate, parallel: pick([true, false, false]), isDelete: pick([false, false, false, false, true, null]),
        priority: pick([0, 0, 1, -1]), source: 'gen',
      })
    }
    // Vài chiến dịch trùng giờ hẹn để thử thứ tự khi bằng nhau.
    if (nCamp > 4) {
      const same = new Date(now).toISOString()
      for (let i = 0; i < 3; i++) { const id = nextCampaign++; campaigns.set(id, { ...campaigns.get(nextCampaign - 2 - i), id, schedule: same }) }
    }
  }
}

async function insertAll(db) {
  const orgs = new Set([...staffs.values()].map(s => s.org).concat([...accounts.values()].map(a => a.org)).concat([...campaigns.values()].map(c => c.org)))
  await db.query(`INSERT INTO public.org_organization(id, name) SELECT x::bigint, 'Tổ chức ' || x FROM jsonb_array_elements_text($1::jsonb) t(x)
    ON CONFLICT DO NOTHING`, [JSON.stringify([...orgs].map(String))])
  await db.query(`INSERT INTO public.org_staff SELECT (r->>'id')::bigint, (r->>'org')::bigint, (r->>'admin')::boolean, (r->>'active')::boolean,
      CASE WHEN (r->>'deleted')::boolean THEN now() END FROM jsonb_array_elements($1::jsonb) r ON CONFLICT DO NOTHING`,
  [JSON.stringify([...staffs].map(([id, s]) => ({ id, ...s })))])
  const actionIds = [...new Set([...campaigns.values()].map(c => c.action))]
  await db.query(`INSERT INTO public.auto_campaign_actions(id, name, flatform_type) SELECT x, x, split_part(x,'_',1)
    FROM jsonb_array_elements_text($1::jsonb) t(x) ON CONFLICT DO NOTHING`, [JSON.stringify(actionIds)])
  const accRows = [...accounts.values()]
  for (let i = 0; i < accRows.length; i += 2000) {
    await db.query(`INSERT INTO public.auto_accounts(id, staff_id, organization_id, name, is_active, is_zalo_server, is_zalo_show_web, flatform_type, is_delete)
      OVERRIDING SYSTEM VALUE SELECT (r->>'id')::bigint, (r->>'staff')::bigint, (r->>'org')::bigint, 'Nick ' || (r->>'id'), true, false, false,
        r->>'platform', (r->>'isDelete')::boolean FROM jsonb_array_elements($1::jsonb) r`, [JSON.stringify(accRows.slice(i, i + 2000))])
  }
  const rows = [...campaigns.values()]
  for (let i = 0; i < rows.length; i += 2000) {
    await db.query(`INSERT INTO public.auto_campaigns(id, staff_id, organization_id, account_id, secondary_account_id, action_id, name, status,
        schedule, schedule_type, schedule_end_date, parallel_run_enabled, is_delete, run_priority)
      OVERRIDING SYSTEM VALUE SELECT (r->>'id')::bigint, (r->>'staff')::bigint, (r->>'org')::bigint, (r->>'account')::bigint,
        (r->>'secondary')::bigint, r->>'action', 'CD ' || (r->>'id'), r->>'status', (r->>'schedule')::timestamptz, r->>'scheduleType',
        (r->>'endDate')::timestamptz, (r->>'parallel')::boolean, (r->>'isDelete')::boolean, (r->>'priority')::smallint
      FROM jsonb_array_elements($1::jsonb) r`, [JSON.stringify(rows.slice(i, i + 2000))])
  }
}

// ---------- bản tính độc lập ----------
const vnDate = iso => new Date(new Date(iso).getTime() + 7 * 3600e3).toISOString().slice(0, 10)
function bucketOf(c) {
  if (c.status === 'đang chạy') return 1
  if (c.status === 'chờ xử lý') return 2
  if (c.status === 'hoàn thành') return 3
  return 4
}
function counted(c, staff, org, exclude) {
  if (c.staff !== staff || c.org !== org || c.isDelete !== false || c.id === exclude) return false
  if (['đang chạy', 'chờ xử lý', 'tạm dừng', 'lỗi'].includes(c.status)) return true
  return c.status === 'hoàn thành' && (c.scheduleType === 'weekly' || c.scheduleType === 'monthly')
    && (c.endDate === null || vnDate(c.endDate) >= TODAY_VN())
}
const cmpC = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
function oracleLoad(staff, org, ids, exclude) {
  const st = staffs.get(staff)
  const audience = settings.audience
  const enabled = audience === 'all' || (audience === 'admin_akabiz' && !!st && st.org === org && st.active && !st.deleted && st.admin)
  const priorityCampaigns = [...campaigns.values()]
    .filter(c => c.staff === staff && c.org === org && c.priority !== 0 && c.isDelete !== true)
    .sort((a, b) => a.id - b.id).slice(0, 2000).map(c => ({ id: c.id, runPriority: c.priority }))
  const owned = [...new Set(ids)].filter(id => { const a = accounts.get(id); return a && a.staff === staff && a.org === org && a.isDelete === false })
    .sort((a, b) => a - b)
  if (!owned.length) return { runPriorityEnabled: settings.valid ? enabled : false, accounts: [], priorityCampaigns }
  const list = [...campaigns.values()].filter(c => counted(c, staff, org, exclude))
  const out = owned.map(nick => {
    const matches = []
    for (const c of list) {
      if (c.account === nick) matches.push({ c, primary: true })
      if (c.secondary === nick) matches.push({ c, primary: false })
    }
    const b = m => bucketOf(m.c)
    const byActionMap = new Map()
    for (const m of matches) if (m.primary && b(m) <= 2) {
      const e = byActionMap.get(m.c.action) ?? { actionId: m.c.action, active: 0, activeExclusive: 0 }
      e.active++; if (!m.c.parallel) e.activeExclusive++
      byActionMap.set(m.c.action, e)
    }
    const sorted = [...matches].sort((x, y) => b(x) - b(y)
      || (x.c.schedule === null ? (y.c.schedule === null ? 0 : 1) : y.c.schedule === null ? -1 : Date.parse(x.c.schedule) - Date.parse(y.c.schedule))
      || x.c.id - y.c.id)
    return {
      accountId: nick,
      running: matches.filter(m => m.primary && b(m) === 1).length,
      waiting: matches.filter(m => m.primary && b(m) === 2).length,
      paused: matches.filter(m => m.primary && b(m) === 4).length,
      betweenPeriods: matches.filter(m => m.primary && b(m) === 3).length,
      secondary: matches.filter(m => !m.primary && b(m) <= 2).length,
      byAction: [...byActionMap.values()].sort((x, y) => cmpC(Buffer.from(x.actionId), Buffer.from(y.actionId)) || 0),
      campaigns: sorted.slice(0, 5).map(m => ({ id: m.c.id, name: 'CD ' + m.c.id, actionId: m.c.action, status: m.c.status,
        schedule: m.c.schedule === null ? null : Date.parse(m.c.schedule), role: m.primary ? 'primary' : 'secondary',
        parallelRun: !!m.c.parallel, runPriority: m.c.priority })),
      campaignsTotal: matches.length,
    }
  })
  return { runPriorityEnabled: settings.valid ? enabled : false, accounts: out, priorityCampaigns }
}
function normalizeGot(r) {
  return { runPriorityEnabled: r.runPriorityEnabled, priorityCampaigns: r.priorityCampaigns.map(p => ({ id: Number(p.id), runPriority: p.runPriority })),
    accounts: r.accounts.map(a => ({ accountId: Number(a.accountId), running: a.running, waiting: a.waiting, paused: a.paused,
      betweenPeriods: a.betweenPeriods, secondary: a.secondary,
      byAction: a.byAction.map(x => ({ actionId: x.actionId, active: x.active, activeExclusive: x.activeExclusive })),
      campaigns: a.campaigns.map(c => ({ id: Number(c.id), name: c.name, actionId: c.actionId, status: c.status,
        schedule: c.schedule === null ? null : Date.parse(c.schedule), role: c.role, parallelRun: c.parallelRun, runPriority: c.runPriority })),
      campaignsTotal: a.campaignsTotal })) }
}

const settings = { audience: 'off', valid: true }
async function setAudience(db, mode) {
  const values = { off: '{"audience":"off"}', all: '{"audience":"all"}', admin: '{"audience":"admin_akabiz"}', bad: '{audience:', missing: null, other: '{"audience":"ALL"}' }
  if (mode === 'missing') await db.query("DELETE FROM auto_system_settings WHERE key='campaign.run_priority'")
  else {
    await db.query("DELETE FROM auto_system_settings WHERE key='campaign.run_priority'")
    await db.query(`INSERT INTO auto_system_settings(key, value, description, is_active, is_secret) VALUES ('campaign.run_priority', $1, 'x', $2, false)`,
      [values[mode], mode !== 'inactive'])
  }
  settings.audience = mode === 'all' ? 'all' : mode === 'admin' ? 'admin_akabiz' : 'off'
  settings.valid = true
}

// ---------- S1: tình trạng nick ----------
async function sampleS1(db, staff, queries) {
  const st = staffs.get(staff)
  const own = [...accounts.values()].filter(a => a.staff === staff).map(a => a.id)
  const others = [...accounts.keys()]
  const camps = [...campaigns.values()].filter(c => c.staff === staff).map(c => c.id)
  for (let q = 0; q < queries; q++) {
    ran('S1')
    let ids = []
    const kind = int(0, 6)
    if (kind === 0) ids = []
    else if (kind <= 3) ids = own.filter(() => chance(0.6))
    else if (kind === 4) ids = [...own, ...Array.from({ length: 5 }, () => pick(others)), 999_999_999]
    else if (kind === 5) ids = own.length ? [own[0], own[0], ...own.slice(0, 3)] : [1]
    else ids = own.slice()
    ids = ids.slice(0, 500)
    const exclude = chance(0.3) && camps.length ? pick(camps) : chance(0.1) ? 123456789 : null
    const org = chance(0.9) ? st.org : st.org + 1
    const input = { staff, org, ids, exclude, audience: settings.audience }
    let got
    try {
      got = (await db.query('SELECT public.aka_agent_control_account_campaign_load($1,$2,$3::bigint[],$4) AS r', [staff, org, ids, exclude])).rows[0].r
    } catch (e) { fail('S1', 'exception', input, e.message, 'kết quả'); continue }
    const want = oracleLoad(staff, org, ids, exclude)
    const g = normalizeGot(got)
    if (JSON.stringify(g.accounts) !== JSON.stringify(want.accounts)) {
      const a = g.accounts.find((x, i) => JSON.stringify(x) !== JSON.stringify(want.accounts[i]))
      const w = want.accounts.find(x => x.accountId === a?.accountId)
      fail('S1', 'accounts', input, a ?? g.accounts.length, w ?? want.accounts.length)
    }
    if (JSON.stringify(g.priorityCampaigns) !== JSON.stringify(want.priorityCampaigns)) fail('S1', 'priorityCampaigns', input, g.priorityCampaigns.length, want.priorityCampaigns.length)
    if (g.runPriorityEnabled !== want.runPriorityEnabled) fail('S1', 'enabled', input, g.runPriorityEnabled, want.runPriorityEnabled)
    // Desktop: cùng kết quả qua phiên Desktop (nhân viên / tổ chức lấy từ phiên, không từ tham số).
    if (chance(0.25) && org === st.org) {
      ran('S1')
      await db.query(`SELECT set_config('fixture.staff',$1,false), set_config('fixture.org',$2,false)`, [String(staff), String(org)])
      await db.query('SET ROLE aka_agent_desktop')
      try {
        const d = (await db.query('SELECT public.aka_agent_desktop_account_campaign_load($1::bigint[],$2) AS r', [ids, exclude])).rows[0].r
        const a = JSON.stringify(normalizeGot(d)), b = JSON.stringify(g)
        if (a !== b) fail('S1', 'desktop_parity', input, a.slice(0, 300), b.slice(0, 300))
      } catch (e) { fail('S1', 'desktop_exception', input, e.message, 'kết quả') }
      finally { await db.query('RESET ROLE'); await db.query(`SELECT set_config('fixture.staff','',false)`) }
    }
    // Bất biến: kết quả đọc được bằng bộ đọc dùng chung (parseAccountCampaignLoad) phải là việc của Web: kiểm khuôn cơ bản ở đây.
    for (const a of got.accounts) {
      if (a.campaigns.length > 5) fail('S1', 'too_many_campaigns', input, a.campaigns.length, 5)
      for (const x of a.byAction) if (x.activeExclusive > x.active) fail('S1', 'exclusive_gt_active', input, x, '≤')
    }
  }
}

// ---------- S2: mức ưu tiên ----------
async function sampleS2(db, staff, rounds) {
  const st = staffs.get(staff)
  const mine = [...campaigns.values()].filter(c => c.staff === staff)
  if (!mine.length) return
  for (let r = 0; r < rounds; r++) {
    ran('S2')
    const c = chance(0.9) ? pick(mine) : pick([...campaigns.values()])
    const value = pick([1, 0, -1, 1, -1, 2, -2, null])
    const callStaff = chance(0.9) ? staff : pick([...staffs.keys()])
    const org = chance(0.95) ? st.org : st.org + 1
    const input = { staff: callStaff, org, campaign: c.id, value, audience: settings.audience }
    // bản tính độc lập
    let want
    const owner = c.staff === callStaff && c.org === org && c.isDelete !== true
    const cs = staffs.get(callStaff)
    const enabled = settings.audience === 'all' || (settings.audience === 'admin_akabiz' && cs && cs.org === org && cs.active && !cs.deleted && cs.admin)
    if (value === null || ![-1, 0, 1].includes(value)) want = 'invalid_run_priority'
    else if (!owner) want = 'campaign_not_found'
    else if (c.action === 'sms_send' || c.action === 'voice_call') want = 'invalid_run_priority'
    else if (!enabled) want = 'run_priority_disabled'
    else want = 'ok'
    let got
    try {
      const res = (await db.query('SELECT public.aka_agent_control_set_campaign_run_priority($1,$2,$3,$4::smallint) AS r', [callStaff, org, c.id, value])).rows[0].r
      got = Number(res.campaignId) === c.id && res.runPriority === value ? 'ok' : 'wrong_result'
    } catch (e) { got = e.message }
    if (got !== want) fail('S2', 'set', input, got, want)
    if (got === 'ok') c.priority = value
    const stored = Number((await db.query('SELECT run_priority FROM auto_campaigns WHERE id=$1', [c.id])).rows[0].run_priority)
    if (stored !== c.priority) fail('S2', 'stored', input, stored, c.priority)
  }
  // Sửa chiến dịch kèm runPriority sai kiểu: không được ghi giá trị ngoài -1/0/1, không đổi khi báo lỗi.
  const editable = mine.filter(c => c.staff === staff && c.isDelete === false && c.status === 'tạm dừng' && staffs.get(staff).org === c.org)
  for (const c of editable.slice(0, 3)) {
    for (const v of [2, '7', 'cao', null, 1.5, true, '1', -1]) {
      ran('S2')
      const before = Number((await db.query('SELECT run_priority FROM auto_campaigns WHERE id=$1', [c.id])).rows[0].run_priority)
      let result, err
      try {
        result = (await db.query(`SELECT public.update_control_campaign_atomic($1,$2,$3,(SELECT updated_at FROM auto_campaigns WHERE id=$3),$4::jsonb) AS r`,
          [staff, c.org, c.id, JSON.stringify({ runPriority: v })])).rows[0].r
      } catch (e) { err = e.message }
      const after = Number((await db.query('SELECT run_priority FROM auto_campaigns WHERE id=$1', [c.id])).rows[0].run_priority)
      if (![-1, 0, 1].includes(after)) fail('S2', 'edit_out_of_range', { id: c.id, v }, after, '-1/0/1')
      // Nick SMS hoặc loại SMS / gọi tự động: luôn 0 (V807 vá update_control_campaign_atomic).
      const sms = c.action === 'sms_send' || c.action === 'voice_call' || accounts.get(c.account)?.platform === 'sms'
      const wantAfter = sms ? 0 : (v === '1' ? 1 : v === -1 ? -1 : before)
      if (!err && result?.updated && after !== wantAfter) fail('S2', 'edit_value', { id: c.id, v, result }, after, wantAfter)
      if (err && after !== before) fail('S2', 'edit_changed_on_error', { id: c.id, v, err }, after, before)
      c.priority = after
    }
  }
}

async function run() {
  const internalCount = loadInternal()
  genStaff(STAFF)
  const cluster = startCluster({ port: 55807, label: 'tkut-sql-', timeoutMs: 1_800_000 })
  const db = await cluster.connect()
  const t0 = Date.now()
  try {
    await fixture(db)
    await insertAll(db)
    console.log(`seed ${seed}: ${staffs.size} nhân viên, ${accounts.size} nick, ${campaigns.size} chiến dịch (nội bộ ${internalCount}), dựng ${Date.now() - t0} ms`)
    const staffIds = [...staffs.keys()].filter(s => s !== 999999)
    for (const mode of ['off', 'all', 'admin', 'bad', 'missing', 'other', 'inactive']) {
      await setAudience(db, mode)
      for (const staff of staffIds) await sampleS1(db, staff, mode === 'all' ? QUERIES : 3)
    }
    await setAudience(db, pick(['all', 'admin']))
    for (const staff of staffIds) await sampleS2(db, staff, 8)
    await setAudience(db, 'all')
    for (const staff of staffIds) await sampleS1(db, staff, 4)
    // Hiệu năng: nhân viên nhiều chiến dịch nhất, đủ nick.
    const big = staffIds.map(s => [s, [...campaigns.values()].filter(c => c.staff === s).length]).sort((a, b) => b[1] - a[1])[0]
    const ids = [...accounts.values()].filter(a => a.staff === big[0]).map(a => a.id).slice(0, 500)
    const t1 = Date.now()
    for (let i = 0; i < 5; i++) await db.query('SELECT public.aka_agent_control_account_campaign_load($1,$2,$3::bigint[],NULL)', [big[0], staffs.get(big[0]).org, ids])
    console.log(`hiệu năng: nhân viên ${big[0]} (${big[1]} chiến dịch, ${ids.length} nick): ${Math.round((Date.now() - t1) / 5)} ms / lượt (PGlite)`)
  } finally { await db.end(); cluster.stop() }
  const summary = Object.entries(counts).map(([s, c]) => `${s} ${c.fail ? 'LỖI' : 'đạt'} (${c.run} ca, ${c.fail} sai)`).join(' · ')
  console.log(`seed ${seed}: ${summary}`)
  const byKind = new Map()
  for (const f of failures) byKind.set(`${f.sample}/${f.kind}`, [...(byKind.get(`${f.sample}/${f.kind}`) ?? []), f])
  for (const [k, list] of byKind) {
    console.log(`\n${k}: ${list.length} ca. Ví dụ:`)
    for (const f of list.slice(0, 3)) console.log('  ', JSON.stringify({ input: f.input, got: f.got, want: f.want }).slice(0, 900))
  }
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(failures, null, 1))
  process.exitCode = failures.length ? 1 : 0
}
run().catch(e => { console.error(e); process.exitCode = 2 })
