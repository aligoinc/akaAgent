#!/usr/bin/env node
// Bài kiểm V785 (sắp xếp trang chiến dịch Desktop + accountActivity) trên PostgreSQL dựng tạm, không đọc khoá, không ghi production.
// Dựng thân production đọc 14/12/2026 (scripts/fixtures/campaign-list-sort/live-20261214.json), dữ liệu sinh theo hạt giống, rồi:
//   - md5 pg_get_functiondef của thân cũ trên máy này phải bằng md5 production (nếu không thì md5 trong migration vô nghĩa);
//   - không gửi sort: kết quả trước / sau migration giống hệt từng byte trên một loạt lời gọi (trang, bộ lọc, nháp, chọn nhiều, ẩn loại);
//   - từng cách sắp × chiều ra đúng thứ tự tính độc lập bằng JS (cả bản nháp, chiến dịch chưa chạy, trùng giờ);
//   - ô Thời gian lọc theo cột đang sắp, giữ luật dateTo + 2 ngày; chọn nhiều theo cùng bộ lọc;
//   - accountActivity đúng (bỏ chiến dịch đã xoá, tài khoản phụ, tài khoản của nhân viên khác);
//   - chủ / quyền / cấu hình giữ nguyên; chạy lại bị chặn; thân bị đổi thì dừng; bản gỡ trả đúng thân cũ.
// Chạy: LC_ALL=C node scripts/campaign-list-sort-v785-smoke.cjs [--seed N] [--keep]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const V785 = require('./build-v785-sql.cjs')

const ROOT = path.resolve(__dirname, '..')
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const SEED = Number(arg('--seed') || 785)
const BIN = process.env.AKA_TEST_PG_BIN || ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/opt/homebrew/opt/postgresql@17/bin', '/opt/homebrew/opt/postgresql@16/bin']
  .find(dir => fs.existsSync(path.join(dir, 'initdb')))
if (!BIN) throw new Error('Không thấy PostgreSQL (đặt AKA_TEST_PG_BIN)')
const PORT = 55000 + Math.floor(Math.random() * 900)
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-v785-'))
const env = { ...process.env, LC_ALL: 'C', LANG: 'C' }
const asRoot = typeof process.getuid === 'function' && process.getuid() === 0
if (asRoot) fs.chmodSync(temp, 0o777)
const quote = a => `'${String(a).replace(/'/g, `'\\''`)}'`
const pgRun = (cmd, args) => {
  const r = asRoot
    ? spawnSync('su', ['postgres', '-s', '/bin/sh', '-c', [path.join(BIN, cmd), ...args].map(quote).join(' ')], { encoding: 'utf8', env })
    : spawnSync(path.join(BIN, cmd), args, { encoding: 'utf8', env })
  if (r.status !== 0) throw new Error(r.stderr || r.stdout)
  return r.stdout
}
let started = false
const stop = () => {
  if (!started) return
  started = false
  try { pgRun('pg_ctl', ['-D', path.join(temp, 'db'), '-m', 'immediate', '-w', 'stop']) } catch { /* đã dừng */ }
  if (!process.argv.includes('--keep')) fs.rmSync(temp, { recursive: true, force: true })
}
process.on('exit', stop)
const watchdog = setTimeout(() => { console.error('TIMEOUT'); stop(); process.exit(2) }, 300000)
watchdog.unref()

const sql = (text, { fail = false } = {}) => {
  const r = spawnSync(path.join(BIN, 'psql'), ['-X', '-h', temp, '-p', String(PORT), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'],
    { input: text, encoding: 'utf8', env, maxBuffer: 256 * 1024 * 1024 })
  if (fail) { assert.notEqual(r.status, 0, 'lệnh phải lỗi'); return r.stderr }
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout.replace(/\n$/, '')
}
const lit = s => `'${String(s).replace(/'/g, "''")}'`

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('PASS', name) }

// ---- dữ liệu sinh theo hạt giống --------------------------------------------------------------------------------------------------
let state = SEED >>> 0
const rand = () => { state = (state + 0x6D2B79F5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = a => a[Math.floor(rand() * a.length)]
const BASE = Date.parse('2026-12-14T03:00:00Z')
const DAY = 86400000
const iso = ms => ms === null ? null : new Date(ms).toISOString()

const ACCOUNTS = [
  // id, staff, org, platform, server, web, deleted
  [1, 11, 1, 'facebook', false, false, false], [2, 11, 1, 'zalo', true, false, false], [3, 11, 1, 'zalo', false, false, false],
  [4, 11, 1, 'sms', false, false, false], [5, 11, 1, 'email', false, false, false], [6, 12, 1, 'zalo', true, false, false],
  [7, 11, 1, 'zalo', false, true, true], [8, 13, 1, 'zalo', true, false, false]
]
const ACTIONS = { facebook: ['facebook_group_post', 'facebook_page_post'], zalo: ['zalo_message_phone', 'zalo_message_friend'], sms: ['sms_send'], email: ['email_send'] }
const STATUSES = ['đang chạy', 'chờ xử lý', 'tạm dừng', 'hoàn thành', 'lỗi']
const NAMES = ['Đăng bài nhóm', 'Nhắn tin khách cũ', 'Ưu đãi tháng 12', 'ơn giời', 'Chăm sóc khách', 'đại lý', 'Zalo bạn bè', 'Bất động sản Quận 7',
  'Email chào', 'SMS nhắc lịch', 'Ăn uống', 'Ếch xanh', 'Áo dài', 'Đồng hồ', 'Ốc vít', 'Ủy quyền', 'Yến sào', 'abc', 'ABC', 'Kết bạn']
const campaigns = []
let nextId = 100
const tieCreated = BASE - 5 * DAY
for (let i = 0; i < 280; i++) {
  const owned = ACCOUNTS.filter(a => a[1] === 11)
  const acc = rand() < 0.04 ? ACCOUNTS[5] : pick(owned) // vài chiến dịch của nhân viên 11 mà tài khoản thuộc nhân viên 12 (bị loại)
  const created = i % 37 === 0 ? tieCreated : BASE - Math.floor(rand() * 60 * DAY) + (i % 2 ? 0 : 123)
  const updated = created + Math.floor(rand() * 20 * DAY)
  const lastRun = rand() < 0.3 ? null : created + Math.floor(rand() * 25 * DAY)
  const schedule = rand() < 0.03 ? null : BASE + Math.floor((rand() - 0.6) * 30 * DAY)
  const second = rand() < 0.1 ? pick(owned.filter(a => a[0] !== acc[0]))[0] : null
  campaigns.push({ id: nextId++, staff: 11, org: 1, account: acc[0], second, action: pick(ACTIONS[acc[3]]), name: `${pick(NAMES)} ${i % 13}`,
    status: pick(STATUSES), deleted: rand() < 0.05, created, updated, lastRun, schedule })
}
// Nhân viên khác cùng tổ chức (không được lẫn vào trang / accountActivity của nhân viên 11).
for (let i = 0; i < 20; i++) campaigns.push({ id: nextId++, staff: 12, org: 1, account: 6, second: null, action: 'zalo_message_phone', name: `Khác ${i}`,
  status: 'chờ xử lý', deleted: false, created: BASE - i * DAY, updated: BASE, lastRun: BASE + i * 1000, schedule: BASE })
// Nhân viên 13: 1.200 chiến dịch để đo thời gian.
for (let i = 0; i < 1200; i++) campaigns.push({ id: nextId++, staff: 13, org: 1, account: 8, second: null, action: 'zalo_message_phone', name: `Đo ${i}`,
  status: pick(STATUSES), deleted: false, created: BASE - Math.floor(rand() * 200 * DAY), updated: BASE - Math.floor(rand() * 20 * DAY),
  lastRun: rand() < 0.5 ? null : BASE - Math.floor(rand() * 30 * DAY), schedule: BASE + Math.floor((rand() - 0.5) * 60 * DAY) })

const DRAFTS = [
  { id: 'draft-a', schedule: iso(BASE + 2 * DAY), updatedAt: iso(BASE - 3 * DAY), name: 'Nháp ưu đãi', actionId: 'zalo_message_phone' },
  { id: 'draft-b', schedule: iso(BASE - DAY), updatedAt: iso(BASE - 40 * DAY), name: 'Đăng nháp' },
  { id: 'draft-c', schedule: null, updatedAt: iso(BASE - 10 * DAY), actionId: 'facebook_group_post' },
  { id: 'draft-d', schedule: iso(BASE + 5 * DAY), actionId: 'email_send', name: '  ' }
]

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE aka_agent_desktop;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;
CREATE SCHEMA private; CREATE SCHEMA auth;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}') $$;
CREATE TABLE org_organization(id bigint PRIMARY KEY);
CREATE TABLE org_staff(id bigint PRIMARY KEY,organization_id bigint,username text,password text,is_active boolean DEFAULT true);
CREATE TABLE auto_campaign_actions(id text PRIMARY KEY,name text,flatform_type text,is_active boolean DEFAULT true,is_delete boolean DEFAULT false);
CREATE TABLE auto_accounts(id bigint PRIMARY KEY,staff_id bigint,organization_id bigint,name text,flatform_type text,
  is_zalo_show_web boolean DEFAULT false,is_zalo_server boolean DEFAULT false,is_delete boolean DEFAULT false);
CREATE TABLE auto_campaigns(id bigint PRIMARY KEY,staff_id bigint,organization_id bigint,account_id bigint,secondary_account_id bigint,
  action_id text,name text NOT NULL,status text DEFAULT 'chờ xử lý',is_delete boolean DEFAULT false,schedule timestamptz,
  last_run_at timestamptz,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE INDEX auto_campaigns_staff_id_idx ON auto_campaigns(staff_id);
CREATE INDEX idx_auto_campaigns_last_run_at ON auto_campaigns(staff_id,last_run_at) WHERE is_delete=false;
CREATE FUNCTION public.aka_agent_desktop_campaign_config_version(c public.auto_campaigns) RETURNS text LANGUAGE sql STABLE AS $$ SELECT md5(c.id::text) $$;
CREATE FUNCTION private.aka_agent_campaign_visibility_snapshot(bigint,bigint) RETURNS jsonb LANGUAGE sql STABLE
  AS $$ SELECT '{"hiddenActionIds":["email_send"],"revision":3}'::jsonb $$;
CREATE OR REPLACE FUNCTION public.auto_assert_automation_identity(p_staff_id bigint, p_organization_id bigint, p_auth_username text, p_auth_password text)
 RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_staff s WHERE s.id=p_staff_id AND s.organization_id=p_organization_id AND s.is_active
    AND s.username=p_auth_username AND s.password=p_auth_password) THEN RAISE EXCEPTION 'automation_auth_invalid'; END IF;
END $function$;
GRANT USAGE ON SCHEMA public, private, auth TO aka_agent_desktop, service_role;
INSERT INTO org_organization VALUES (1);
INSERT INTO org_staff VALUES (11,1,'a','pw',true),(12,1,'b','pw',true),(13,1,'c','pw',true);
INSERT INTO auto_campaign_actions(id,name,flatform_type) VALUES ('facebook_group_post','Đăng nhóm','facebook'),('facebook_page_post','Đăng fanpage','facebook'),
  ('zalo_message_phone','Nhắn SĐT','zalo'),('zalo_message_friend','Nhắn bạn bè','zalo'),('sms_send','SMS','sms'),('email_send','Email','email');
`
const seedSql = () => [
  `INSERT INTO auto_accounts(id,staff_id,organization_id,name,flatform_type,is_zalo_server,is_zalo_show_web,is_delete) VALUES ${ACCOUNTS.map(a =>
    `(${a[0]},${a[1]},${a[2]},'Acc ${a[0]}','${a[3]}',${a[4]},${a[5]},${a[6]})`).join(',')};`,
  `INSERT INTO auto_campaigns(id,staff_id,organization_id,account_id,secondary_account_id,action_id,name,status,is_delete,schedule,last_run_at,created_at,updated_at) VALUES ${campaigns.map(c =>
    `(${c.id},${c.staff},${c.org},${c.account},${c.second ?? 'NULL'},'${c.action}',${lit(c.name)},'${c.status}',${c.deleted},${c.schedule === null ? 'NULL' : lit(iso(c.schedule))},${c.lastRun === null ? 'NULL' : lit(iso(c.lastRun))},${lit(iso(c.created))},${lit(iso(c.updated))})`).join(',\n')};`,
  'ANALYZE;'
].join('\n')

const grantLive = `REVOKE ALL ON FUNCTION ${V785.SIG} FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION ${V785.SIG} TO service_role; GRANT EXECUTE ON FUNCTION ${V785.SIG} TO aka_agent_desktop;`
const md5Now = () => sql(`SELECT md5(pg_get_functiondef('${V785.SIG}'::regprocedure))`)
const meta = () => JSON.parse(sql(`SELECT json_build_object('owner',pg_get_userbyid(proowner),'secdef',prosecdef,'volatility',provolatile,'parallel',proparallel,
  'config',proconfig,'acl',proacl::text) FROM pg_proc WHERE oid='${V785.SIG}'::regprocedure`))

// ---- lời gọi ---------------------------------------------------------------------------------------------------------------------
const ACCESS = { facebookCore: true, facebookFanpage: true, zalo: true, sms: true, email: true, qr: true, web: true, server: true }
const call = ({ staff = 11, filters = {}, page = 1, drafts = [], selectedId = null, selection = false, afterId = 0, ids = null, access = ACCESS } = {}) =>
  `public.aka_agent_desktop_campaign_page(${staff},1,${lit(['', 'a', 'b', 'c'][staff - 10])},'pw',${lit(JSON.stringify(access))}::jsonb,${lit(JSON.stringify(filters))}::jsonb,${page},${lit(JSON.stringify(drafts))}::jsonb,${selectedId ?? 'NULL'},${selection},${afterId},${ids ? `ARRAY[${ids.join(',')}]::bigint[]` : 'NULL'})`
const many = list => sql(list.map(c => `SELECT (${c})::text;`).join('\n')).split('\n')
const one = c => JSON.parse(sql(`SELECT (${c})::text`))

// Loạt lời gọi không gửi sort: phải giống hệt từng byte trước / sau migration.
const BATTERY = (() => {
  const list = []
  for (let page = 1; page <= 4; page++) list.push(call({ page }), call({ page, drafts: DRAFTS }), call({ page, filters: { applyDisplaySettings: true }, drafts: DRAFTS }))
  list.push(call({ filters: { dateFrom: '2026-12-07', dateTo: '2026-12-14' } }), call({ filters: { dateFrom: '2026-12-01' } }), call({ filters: { dateTo: '2026-11-30' } }))
  list.push(call({ filters: { search: 'dang' } }), call({ filters: { search: 'Ưu ĐÃI' } }), call({ filters: { statuses: ['tạm dừng', 'hoàn thành'] } }))
  list.push(call({ filters: { accountIds: [3] } }), call({ filters: { filterAccountId: 2 } }), call({ filters: { platforms: ['zalo', 'sms'] } }))
  list.push(call({ filters: { actionIds: ['facebook_group_post'] }, drafts: DRAFTS }), call({ selectedId: 150 }), call({ selectedId: 299 }))
  list.push(call({ selection: true }), call({ selection: true, afterId: 200 }), call({ selection: true, filters: { dateFrom: '2026-12-07', dateTo: '2026-12-14' } }))
  list.push(call({ selection: true, ids: [101, 150, 200, 999] }), call({ ids: [101, 150, 200] }), call({ staff: 12, drafts: DRAFTS }))
  list.push(call({ access: { ...ACCESS, qr: false, sms: false } }), call({ filters: { x: 1 } }))
  return list
})()

// ---- mô hình độc lập bằng JS -----------------------------------------------------------------------------------------------------
const plain = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/Đ/g, 'D').replace(/đ/g, 'd').toLowerCase()
const RANK = { 'đang chạy': 0, 'chờ xử lý': 1, 'tạm dừng': 2, 'hoàn thành': 3 }
const accountOf = id => ACCOUNTS.find(a => a[0] === id)
const vnDay = (date, plusDays) => Date.parse(`${date}T00:00:00+07:00`) + plusDays * DAY
const scoped = staff => campaigns.filter(c => c.staff === staff && c.org === 1 && !c.deleted && accountOf(c.account)[1] === staff)
const column = (c, by) => by === 'created' ? c.created : by === 'last_run' ? c.lastRun : by === 'updated' ? c.updated : c.schedule
const cmpNum = (a, b) => a < b ? -1 : a > b ? 1 : 0
const cmpTail = (a, b) => cmpNum(a.kind === 'campaign' ? 0 : 1, b.kind === 'campaign' ? 0 : 1)
  || (a.id === null || b.id === null ? 0 : cmpNum(b.id, a.id)) || cmpNum(a.key, b.key)
const nullsLast = (x, y, asc) => x === null && y === null ? 0 : x === null ? 1 : y === null ? -1 : asc ? cmpNum(x, y) : cmpNum(y, x)
function expected({ staff = 11, by = 'default', dir = 'desc', drafts = [], dateFrom, dateTo, visibility = false }) {
  const timeBy = ['created', 'last_run', 'updated', 'schedule'].includes(by)
  const rows = scoped(staff).filter(c => {
    if (visibility && c.action === 'email_send') return false
    const t = column(c, timeBy ? by : 'schedule')
    if (dateFrom && !(t !== null && t >= vnDay(dateFrom, 0))) return false
    if (dateTo && !(t !== null && t < vnDay(dateTo, 2))) return false
    return true
  }).map(c => ({ kind: 'campaign', key: String(c.id), id: c.id, rank: RANK[c.status] ?? 99,
    sortTime: ['tạm dừng', 'hoàn thành'].includes(c.status) ? (c.lastRun ?? c.schedule) : c.schedule,
    sTime: timeBy ? column(c, by) : null, sName: by === 'name' ? plain(c.name) : null }))
  for (const d of drafts) {
    if (visibility && (d.actionId || '') === 'email_send') continue
    const sch = d.schedule ? Date.parse(d.schedule) : null, upd = d.updatedAt ? Date.parse(d.updatedAt) : null
    rows.push({ kind: 'draft', key: d.id, id: null, rank: 1, sortTime: sch,
      sTime: by === 'created' || by === 'updated' ? upd : by === 'schedule' ? sch : null,
      sName: by === 'name' && d.name && d.name.trim() ? plain(d.name) : null })
  }
  const asc = dir === 'asc'
  rows.sort((a, b) => {
    if (by === 'default') return cmpNum(a.rank, b.rank) || nullsLast(a.sortTime, b.sortTime, false) || cmpTail(a, b)
    if (timeBy) return nullsLast(a.sTime, b.sTime, asc) || cmpTail(a, b)
    return nullsLast(a.sName, b.sName, asc) || cmpTail(a, b)
  })
  return rows
}
/** Đọc đủ mọi trang (trang quá số trang thì DB trả lại trang cuối nên phải dừng theo total). */
const fullOrder = opts => {
  const first = one(call({ ...opts, page: 1 }))
  const out = [...first.order]
  for (let page = 2; page <= Math.ceil(first.total / 100); page++) out.push(...one(call({ ...opts, page })).order)
  return out
}

function main() {
  pgRun('initdb', ['-D', path.join(temp, 'db'), '-A', 'trust', '-U', 'postgres', '--encoding=UTF8', '--locale=C'])
  pgRun('pg_ctl', ['-D', path.join(temp, 'db'), '-l', path.join(temp, 'pg.log'), '-o', `-h '' -k ${temp} -p ${PORT} -c timezone=UTC`, '-w', 'start'])
  started = true
  sql(SCHEMA)
  sql(V785.OLD + ';\n' + grantLive)
  sql(seedSql())

  check('thân cũ dựng trên máy này ra đúng md5 production 3a16a880…', () => assert.equal(md5Now(), V785.OLD_MD5))
  const META_BEFORE = meta()
  check('chủ / quyền / cấu hình của bản dựng trùng bản đọc production', () => {
    assert.deepEqual(META_BEFORE, { owner: 'postgres', secdef: true, volatility: 's', parallel: 'u', config: V785.META.config, acl: V785.META.acl })
  })
  const baseline = many(BATTERY)
  assert.equal(baseline.length, BATTERY.length)
  // App mới trên DB cũ: luôn gửi sort, nháp kèm giờ lưu + tên. Thân cũ phải bỏ qua các khóa đó, ra đúng như không gửi.
  check('app mới gọi thân cũ (gửi sort, nháp có giờ lưu / tên): giống hệt không gửi, không có sort / accountActivity', () => {
    const richDrafts = DRAFTS.map((d, i) => ({ ...d, updatedAt: `2026-12-1${i % 4}T03:00:00Z`, name: `Nháp ${i}` }))
    const pairs = [
      [call({ filters: { sort: { by: 'created', dir: 'asc' } }, drafts: richDrafts }), call({ drafts: DRAFTS })],
      [call({ filters: { sort: { by: 'name', dir: 'desc' }, applyDisplaySettings: true }, drafts: richDrafts, page: 2 }),
        call({ filters: { applyDisplaySettings: true }, drafts: DRAFTS, page: 2 })],
      [call({ filters: { sort: { by: 'last_run', dir: 'desc' }, dateFrom: '2026-12-07', dateTo: '2026-12-14' } }),
        call({ filters: { dateFrom: '2026-12-07', dateTo: '2026-12-14' } })],
      [call({ selection: true, filters: { sort: { by: 'updated', dir: 'asc' } } }), call({ selection: true })]
    ]
    const rows = many(pairs.flat())
    for (let i = 0; i < pairs.length; i++) {
      assert.equal(rows[i * 2], rows[i * 2 + 1], `cặp ${i} khác`)
      const parsed = JSON.parse(rows[i * 2])
      assert.equal('sort' in parsed || 'accountActivity' in parsed, false)
    }
  })

  // Thời gian chạy thân cũ (nhân viên 13: 1.200 chiến dịch).
  const time = (c, n = 15) => Number(sql(`DO $t$ DECLARE t0 timestamptz; v jsonb; BEGIN
    FOR i IN 1..3 LOOP v := ${c}; END LOOP; t0 := clock_timestamp();
    FOR i IN 1..${n} LOOP v := ${c}; END LOOP;
    PERFORM set_config('aka.t', round((extract(epoch FROM clock_timestamp() - t0) * 1000 / ${n})::numeric, 2)::text, false); END $t$;
    SELECT current_setting('aka.t');`))
  const oldMs = time(call({ staff: 13, drafts: DRAFTS }))

  check('thân bị đổi thì migration dừng, không đổi gì', () => {
    sql(V785.OLD.replace('DECLARE\n', 'DECLARE\n  -- đổi\n') + ';')
    const err = sql(V785.migration, { fail: true })
    assert.match(err, /khác bản đã đọc/)
    sql(V785.OLD + ';')
    assert.equal(md5Now(), V785.OLD_MD5)
  })
  check('sổ migration đã có V785 thì không chạy', () => {
    sql(`CREATE SCHEMA supabase_migrations; CREATE TABLE supabase_migrations.schema_migrations(version text, name text);
      INSERT INTO supabase_migrations.schema_migrations VALUES ('1','${V785.NAME}');`)
    assert.match(sql(V785.migration, { fail: true }), /đã có trong sổ migration/)
    assert.equal(md5Now(), V785.OLD_MD5)
    sql('DELETE FROM supabase_migrations.schema_migrations;')
  })

  sql(V785.migration)
  check('migration ra đúng md5 thân mới, chủ / quyền / cấu hình giữ nguyên', () => {
    assert.equal(md5Now(), V785.NEW_MD5)
    assert.deepEqual(meta(), META_BEFORE)
  })
  check('chạy lại migration bị chặn ở kiểm thân', () => assert.match(sql(V785.migration, { fail: true }), /khác bản đã đọc/))
  check(`không gửi sort: ${BATTERY.length} lời gọi giống hệt bản cũ từng byte`, () => {
    const after = many(BATTERY)
    BATTERY.forEach((c, i) => assert.equal(after[i], baseline[i], `lời gọi ${i} khác: ${c.slice(0, 200)}`))
  })
  check('vai aka_agent_desktop vẫn gọi được', () => {
    const r = JSON.parse(sql(`SET ROLE aka_agent_desktop; SELECT (${call({ filters: { sort: { by: 'created', dir: 'desc' } } })})::text`))
    assert.deepEqual(r.sort, { by: 'created', dir: 'desc' })
  })

  check('"Mặc định" gửi rõ ra đúng thứ tự cũ, kèm sort + accountActivity', () => {
    const plainOrder = fullOrder({ drafts: DRAFTS })
    const withDefault = fullOrder({ drafts: DRAFTS, filters: { sort: { by: 'default', dir: 'asc' } } })
    assert.deepEqual(withDefault, plainOrder)
    assert.deepEqual(plainOrder, expected({ drafts: DRAFTS }).map(r => ({ kind: r.kind, id: r.key })))
    const r = one(call({ drafts: DRAFTS, filters: { sort: { by: 'default', dir: 'asc' } } }))
    assert.deepEqual(r.sort, { by: 'default', dir: 'desc' })
    assert.ok(Array.isArray(r.accountActivity))
  })
  check('giá trị sort lạ = Mặc định', () => {
    for (const s of [{ by: 'xyz', dir: 'asc' }, { by: 'created', dir: 'up' }, 'created', [1], null]) {
      const r = one(call({ drafts: DRAFTS, filters: { sort: s } }))
      const want = s && s.by === 'created' ? { by: 'created', dir: 'desc' } : { by: 'default', dir: 'desc' }
      assert.deepEqual(r.sort, want, JSON.stringify(s))
    }
  })
  for (const by of ['created', 'last_run', 'updated', 'schedule', 'name']) {
    for (const dir of ['desc', 'asc']) {
      check(`sắp ${by} ${dir}: đủ trang, đúng thứ tự (cả nháp, chưa chạy, trùng giờ)`, () => {
        const filters = { sort: { by, dir } }
        const want = expected({ by, dir, drafts: DRAFTS }).map(r => ({ kind: r.kind, id: r.key }))
        const got = fullOrder({ drafts: DRAFTS, filters })
        assert.deepEqual(got, want)
        const p1 = one(call({ drafts: DRAFTS, filters }))
        assert.deepEqual(p1.ids, p1.order.filter(o => o.kind === 'campaign').map(o => Number(o.id)))
        assert.equal(p1.total, want.length)
        assert.deepEqual(p1.sort, { by, dir })
        if (by === 'last_run') {
          const firstNever = got.findIndex(o => o.kind === 'draft' || campaigns.find(c => String(c.id) === o.id).lastRun === null)
          assert.ok(got.slice(firstNever).every(o => o.kind === 'draft' || campaigns.find(c => String(c.id) === o.id).lastRun === null), 'chưa chạy phải ở cuối')
        }
      })
    }
  }
  check('ẩn loại chiến dịch (applyDisplaySettings) vẫn đúng khi sắp', () => {
    const filters = { sort: { by: 'updated', dir: 'asc' }, applyDisplaySettings: true }
    const got = fullOrder({ drafts: DRAFTS, filters })
    assert.deepEqual(got, expected({ by: 'updated', dir: 'asc', drafts: DRAFTS, visibility: true }).map(r => ({ kind: r.kind, id: r.key })))
    assert.equal(one(call({ drafts: DRAFTS, filters })).displaySettings.revision, 3)
  })
  for (const by of ['default', 'created', 'last_run', 'updated', 'schedule', 'name']) {
    check(`ô Thời gian lọc theo cột của ${by} (luật dateTo + 2 ngày)`, () => {
      for (const [dateFrom, dateTo] of [['2026-12-07', '2026-12-14'], ['2026-11-01', '2026-11-20'], ['2026-12-10', undefined], [undefined, '2026-11-25']]) {
        const filters = { sort: { by, dir: 'desc' }, ...(dateFrom ? { dateFrom } : {}), ...(dateTo ? { dateTo } : {}) }
        const want = expected({ by, dir: 'desc', dateFrom, dateTo }).map(r => ({ kind: r.kind, id: r.key }))
        const got = fullOrder({ filters })
        assert.deepEqual(got, want, `${dateFrom}..${dateTo}`)
        const selection = one(call({ selection: true, filters })).items.map(i => i.id)
        assert.deepEqual(selection, want.map(w => Number(w.id)).sort((a, b) => a - b).slice(0, 500))
      }
    })
  }
  check('chọn nhiều không thêm sort / accountActivity', () => {
    const r = one(call({ selection: true, filters: { sort: { by: 'created', dir: 'asc' } } }))
    assert.deepEqual(Object.keys(r), ['items'])
  })
  check('accountActivity = lần chạy gần nhất theo tài khoản chính, bỏ chiến dịch xoá / tài khoản nhân viên khác', () => {
    const want = new Map()
    for (const c of campaigns) {
      if (c.staff !== 11 || c.deleted || c.lastRun === null || accountOf(c.account)[1] !== 11) continue
      want.set(c.account, Math.max(want.get(c.account) ?? -Infinity, c.lastRun))
    }
    const got = one(call({ filters: { sort: { by: 'name', dir: 'asc' } } })).accountActivity
    assert.deepEqual(got.map(a => a.accountId), [...want.keys()].sort((a, b) => a - b))
    for (const a of got) assert.equal(Date.parse(a.lastRunAt), want.get(a.accountId), `tài khoản ${a.accountId}`)
    assert.ok(!got.some(a => a.accountId === 6), 'tài khoản của nhân viên 12 lọt vào')
    assert.deepEqual(one(call({ staff: 12, filters: { sort: { by: 'default', dir: 'desc' } } })).accountActivity.map(a => a.accountId), [6])
  })
  const newMs = time(call({ staff: 13, drafts: DRAFTS }))
  const createdMs = time(call({ staff: 13, drafts: DRAFTS, filters: { sort: { by: 'created', dir: 'asc' } } }))
  const nameMs = time(call({ staff: 13, drafts: DRAFTS, filters: { sort: { by: 'name', dir: 'desc' } } }))
  check(`thời gian 1.200 chiến dịch: cũ ${oldMs} ms, mới không sort ${newMs} ms, Ngày tạo ${createdMs} ms, Tên ${nameMs} ms`, () => {
    assert.ok(newMs <= oldMs * 1.5 + 5, 'bản mới không gửi sort chậm hơn rõ rệt')
    assert.ok(createdMs <= oldMs * 2 + 10 && nameMs <= oldMs * 3 + 20, 'sắp xếp chậm bất thường')
  })

  sql(V785.rollback)
  check('bản gỡ trả đúng thân cũ, quyền giữ nguyên, kết quả lại giống hệt bản cũ', () => {
    assert.equal(md5Now(), V785.OLD_MD5)
    assert.deepEqual(meta(), META_BEFORE)
    const after = many(BATTERY)
    BATTERY.forEach((c, i) => assert.equal(after[i], baseline[i], `lời gọi ${i} khác sau khi gỡ`))
    assert.equal(one(call({ filters: { sort: { by: 'created', dir: 'asc' } } })).sort, undefined)
  })
  check('gỡ lần hai bị chặn', () => assert.match(sql(V785.rollback, { fail: true }), /không phải bản V785/))
  check('tệp migration trong repo trùng bản sinh', () => {
    assert.equal(fs.readFileSync(path.join(ROOT, `migrations/${V785.NAME}.sql`), 'utf8'), V785.migration)
    assert.equal(fs.readFileSync(path.join(ROOT, `migrations/${V785.ROLLBACK_NAME}.sql`), 'utf8'), V785.rollback)
  })
  console.log(`${checks} PASS (PostgreSQL ${sql('SHOW server_version')}, hạt giống ${SEED})`)
}

try { main() } catch (error) { console.error(error); stop(); process.exit(1) }
stop()
