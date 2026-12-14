#!/usr/bin/env node
// Kiểm V788 (Bot sự kiện TikTok) trên PostgreSQL cục bộ dùng một lần, không chạm DB thật.
// Hàm V672 / V758 mà V788 gọi lấy NGUYÊN VĂN từ file migration (config, access, runtime_on, int, blank, desktop_staff, tiktok_org_enabled);
// bảng nền tối thiểu theo cột V788 cần.
// Chạy: PG_MODULE_DIR=<thư mục có node_modules/pg, ví dụ ../akaAgentChatApi> node scripts/tiktok-event-bot/v788-smoke.cjs
//   PG_BIN=<thư mục initdb/pg_ctl> (mặc định thử /opt/homebrew/opt/postgresql@17/bin, @16, /usr/lib/postgresql/16/bin).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '../..')
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
function requirePg() {
  const dirs = [process.env.PG_MODULE_DIR, process.env.CHAT_REPO, ROOT, path.resolve(ROOT, '../akaAgentChatApi'), '/Users/lequangnhut/Repos/akaAgentChatApi'].filter(Boolean)
  for (const dir of dirs) { try { return require(require.resolve('pg', { paths: [dir] })) } catch { /* tiếp */ } }
  throw new Error('Không tìm thấy module pg: đặt PG_MODULE_DIR')
}
const { Client } = requirePg()
const BIN = process.env.PG_BIN || ['/opt/homebrew/opt/postgresql@17/bin', '/opt/homebrew/opt/postgresql@16/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/17/bin']
  .find(d => fs.existsSync(path.join(d, 'initdb')))

function startCluster(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-v788-'))
  const run = (cmd, args) => {
    const r = spawnSync(path.join(BIN, cmd), args, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } })
    if (r.status !== 0) throw new Error(`${cmd}: ${r.stderr || r.stdout}`)
  }
  run('initdb', ['-D', path.join(dir, 'data'), '-U', 'postgres', '-A', 'trust', '--no-sync'])
  run('pg_ctl', ['-D', path.join(dir, 'data'), '-o', `-p ${port} -k ${dir} -c listen_addresses=''`, '-l', path.join(dir, 'log'), '-w', 'start'])
  const stop = () => {
    spawnSync(path.join(BIN, 'pg_ctl'), ['-D', path.join(dir, 'data'), '-m', 'immediate', 'stop'], { encoding: 'utf8' })
    fs.rmSync(dir, { recursive: true, force: true })
  }
  return { host: dir, port, stop }
}

/** Lấy nguyên văn khối CREATE FUNCTION <name>( … $function$; từ một file migration. */
function functionBlock(sql, name) {
  const start = sql.indexOf(`CREATE FUNCTION ${name}(`)
  if (start < 0) throw new Error(`không thấy ${name}`)
  const body = sql.indexOf('$function$', start)
  const end = sql.indexOf('$function$;', body + 10)
  return sql.slice(start, end + '$function$;'.length)
}

const V672 = read('migrations/migration_v672_event_bot.sql')
const V758 = read('migrations/migration_v758_tiktok_comment_seeding_p2.sql')
const UP = read('migrations/migration_v788_tiktok_event_bot.sql')
const DOWN = read('migrations/rollback_v788_tiktok_event_bot.sql')
// --with-v792: apply thêm V792 (nghỉ 6 giờ khi bị ẩn 3 câu liền, anh chốt 14/12/2026) và kiểm số giờ nghỉ.
const WITH_V792 = process.argv.includes('--with-v792')
const V792 = WITH_V792 ? read('migrations/migration_v792_tiktok_event_bot_hidden_pause_6h.sql') : ''

const FIXTURE = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE aka_agent_desktop NOLOGIN; CREATE ROLE aka_agent_chat_api NOLOGIN BYPASSRLS;
CREATE SCHEMA private; CREATE SCHEMA supabase_migrations; CREATE SCHEMA cron;
GRANT USAGE ON SCHEMA private TO anon, authenticated, aka_agent_desktop, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text, command text);
CREATE FUNCTION cron.schedule(text, text, text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job(jobname, schedule, command) VALUES ($1,$2,$3) RETURNING jobid $$;
CREATE FUNCTION cron.unschedule(text) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobname = $1 RETURNING true $$;
CREATE TABLE public.org_staff (id bigint PRIMARY KEY, organization_id bigint, is_admin_akabiz boolean NOT NULL DEFAULT false, is_active boolean, deleted_at timestamptz);
CREATE TABLE public.auto_accounts (id bigint PRIMARY KEY, staff_id bigint, organization_id bigint, name text, username text, flatform_type text,
  login_status text, is_delete boolean);
CREATE TABLE public.auto_system_settings (id bigserial PRIMARY KEY, key text UNIQUE, value text, description text, is_secret boolean, is_active boolean);
CREATE TABLE public.auto_staff_device_presence (id bigserial PRIMARY KEY, staff_id bigint, organization_id bigint, last_seen_at timestamptz,
  ended_at timestamptz, app_version text, runtime_state jsonb);
CREATE FUNCTION private.aka_agent_desktop_data_context() RETURNS TABLE(staff_id bigint, organization_id bigint, system_admin boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $$
 SELECT s.id, s.organization_id, false FROM public.org_staff s WHERE current_setting('role',true)='aka_agent_desktop' AND s.id = NULLIF(current_setting('test.staff', true),'')::bigint $$;
${['private.aka_agent_event_bot_config', 'private.aka_agent_event_bot_access', 'private.aka_agent_event_bot_runtime_on',
   'private.aka_agent_event_bot_blank', 'private.aka_agent_event_bot_int', 'private.aka_agent_event_bot_desktop_staff'].map(n => functionBlock(V672, n)).join('\n')}
${functionBlock(V758, 'public.aka_agent_tiktok_org_enabled')}
INSERT INTO public.auto_system_settings (key, value, is_active) VALUES
  ('event_bot', '{"audience":"orgs","organizationIds":[1],"runtimes":{"desktop":true,"server":true,"fly":false},"pollSeconds":30}', true),
  ('tiktok.campaigns', '{"organizationIds":[1]}', true);
INSERT INTO public.org_staff VALUES (4, 1, false, true, null), (5, 1, false, true, null), (6, 2, false, true, null);
INSERT INTO public.auto_accounts VALUES
  (14842, 4, 1, 'TikTok thử 1', 'kjuenn', 'tiktok', 'đã đăng nhập', false),
  (14843, 4, 1, 'TikTok xoá', 'x1', 'tiktok', 'đã đăng nhập', true),
  (500, 4, 1, 'Zalo 1', null, 'zalo', 'đã đăng nhập', false),
  (14844, 5, 1, 'TikTok của nv 5', 'nv5', 'tiktok', 'đã đăng nhập', false),
  (14845, 6, 2, 'TikTok org 2', 'o2', 'tiktok', 'đã đăng nhập', false);
`

let passed = 0
const ok = (cond, name) => { assert.ok(cond, name); passed += 1 }
const eq = (a, b, name) => { assert.deepEqual(a, b, name); passed += 1 }

async function main() {
  if (!BIN) throw new Error('Không thấy initdb: đặt PG_BIN')
  const port = 56000 + Math.floor(Math.random() * 2000)
  const cluster = startCluster(port)
  const db = new Client({ host: cluster.host, port, user: 'postgres', database: 'postgres' })
  try {
    await db.connect()
    await db.query(FIXTURE)
    await db.query(UP)
    await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ('1','migration_v788_tiktok_event_bot',null)`)
    if (WITH_V792) await db.query(V792)

    const control = async (staff, org, action, payload = {}) => {
      await db.query('SET ROLE service_role')
      try {
        return (await db.query('SELECT public.aka_agent_control_tiktok_event_bot($1,$2,$3,$4::jsonb) AS r', [staff, org, action, JSON.stringify(payload)])).rows[0].r
      } finally { await db.query('RESET ROLE') }
    }
    const desktop = async (staff, sql, params = []) => {
      await db.query(`SET test.staff = '${staff}'`)
      await db.query('SET ROLE aka_agent_desktop')
      try { return (await db.query(sql, params)).rows[0].r } finally { await db.query('RESET ROLE') }
    }
    const sync = staff => desktop(staff, 'SELECT public.aka_agent_desktop_tiktok_event_bot_sync_v1() AS r')
    const comments = (staff, acc, self, list) => desktop(staff, 'SELECT public.aka_agent_desktop_tiktok_event_bot_comments_v1($1,$2::jsonb,$3::jsonb) AS r', [acc, JSON.stringify(self), JSON.stringify(list)])
    const claim = (staff, accs) => desktop(staff, 'SELECT public.aka_agent_desktop_tiktok_event_bot_claim_v1($1,$2,5) AS r', ['runner-1', accs])
    const report = (staff, job, token, result) => desktop(staff, 'SELECT public.aka_agent_desktop_tiktok_event_bot_report_v1($1,$2,$3::jsonb) AS r', [job, token, JSON.stringify(result)])
    const jobs = async acc => (await db.query('SELECT * FROM public.auto_tiktok_event_bot_jobs WHERE account_id = $1 ORDER BY id', [acc])).rows
    const nowSec = async () => Number((await db.query('SELECT floor(extract(epoch FROM clock_timestamp()))::bigint AS t')).rows[0].t)
    const ready = acc => db.query(`UPDATE public.auto_tiktok_event_bot_jobs SET send_after = clock_timestamp() - interval '1 second' WHERE account_id = $1 AND status = 'pending'`, [acc])

    // Quyền
    ok(!(await db.query(`SELECT has_function_privilege('anon','public.aka_agent_control_tiktok_event_bot(bigint,bigint,text,jsonb)','EXECUTE') AS v`)).rows[0].v, 'anon không gọi trang')
    ok(!(await db.query(`SELECT has_function_privilege('service_role','public.aka_agent_desktop_tiktok_event_bot_claim_v1(text,bigint[],integer)','EXECUTE') AS v`)).rows[0].v, 'service_role không gọi claim Desktop')
    ok(!(await db.query(`SELECT has_table_privilege('service_role','public.auto_tiktok_event_bot_jobs','SELECT') AS v`)).rows[0].v, 'bảng đóng')
    ok((await db.query(`SELECT count(*)::int AS n FROM cron.job WHERE jobname = 'aka-agent-tiktok-event-bot-maintenance'`)).rows[0].n === 1, 'job dọn')

    // Công tắc
    eq((await control(4, 1, 'access')).data.enabled, true, 'access tổ chức 1')
    eq((await control(6, 2, 'access')).data.enabled, false, 'access tổ chức 2 tắt')
    eq((await control(6, 2, 'accounts')).code, 'not_enabled', 'tổ chức 2 không mở event_bot')
    await db.query(`UPDATE public.auto_system_settings SET value = '{"audience":"all","runtimes":{"desktop":true}}' WHERE key = 'event_bot'`)
    eq((await control(6, 2, 'accounts')).code, 'tiktok_off', 'tổ chức 2 chưa bật TikTok')
    await db.query(`UPDATE public.auto_system_settings SET value = '{"audience":"orgs","organizationIds":[1],"runtimes":{"desktop":true,"server":true,"fly":false},"pollSeconds":30}' WHERE key = 'event_bot'`)

    // Danh sách + get
    const accounts = (await control(4, 1, 'accounts')).data
    eq(accounts.map(a => a.accountId), [14842], 'chỉ tài khoản TikTok chưa xoá của nhân viên')
    eq((await control(4, 1, 'get', { accountId: 500 })).code, 'account_not_found', 'tài khoản Zalo không mở được')
    eq((await control(4, 1, 'get', { accountId: 14844 })).code, 'account_not_found', 'tài khoản của nhân viên khác')
    const g0 = (await control(4, 1, 'get', { accountId: 14842 })).data
    eq(g0.settings.revision, 0, 'chưa có settings: revision 0')
    eq(g0.settings.config.minGapMinutes, 720, 'mặc định 720 phút')

    // Lưu
    const rule = (name, keywords, message, extra = {}) => ({ name, enabled: true, position: 0, matchWholeWord: true, matchIgnoreAccents: true, message,
      conditions: [{ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords }], ...extra })
    const cfg = { defaultReply: { enabled: true, message: 'Cảm ơn #{FULL_NAME} nhé' }, delay: { minSeconds: 20, maxSeconds: 60 }, minGapMinutes: 720 }
    eq((await control(4, 1, 'save', { accountId: 14842, revision: 0, enabled: true, config: cfg, rules: [rule('', [], 'x')] })).code, 'rule_invalid', 'quy tắc không từ khoá')
    eq((await control(4, 1, 'save', { accountId: 14842, revision: 0, enabled: true, config: { ...cfg, delay: { minSeconds: 70, maxSeconds: 60 } }, rules: [] })).code, 'config_invalid', 'chờ min > max')
    eq((await control(4, 1, 'save', { accountId: 14842, revision: 0, enabled: true, config: { ...cfg, defaultReply: { enabled: true, message: ' \n ' } }, rules: [] })).code, 'config_invalid', 'câu chung rỗng')
    const s1 = await control(4, 1, 'save', { accountId: 14842, revision: 0, enabled: true, config: cfg,
      rules: [rule('Giá', ['giá', 'bao nhiêu'], 'Giá ở link bio nha', { position: 1 }), rule('Ship', ['ship'], 'Có ship toàn quốc', { position: 2 })] })
    ok(s1.ok, 'lưu được')
    eq(s1.data.settings.revision, 1, 'revision 1')
    ok(s1.data.settings.enabledAt, 'ghi enabled_at')
    eq((await control(4, 1, 'save', { accountId: 14842, revision: 0, enabled: true, config: cfg, rules: [] })).code, 'revision_conflict', 'lệch revision')
    const ruleGia = s1.data.rules[0]
    const ruleShip = s1.data.rules[1]

    // Sync
    const sy = await sync(4)
    eq(sy.enabled, true, 'sync bật')
    eq(sy.accounts.length, 1, 'sync 1 tài khoản')
    eq(sy.accounts[0].rules.map(r => r.id), [ruleGia.id, ruleShip.id], 'sync quy tắc theo thứ tự')
    eq(sy.accounts[0].defaultReply.enabled, true, 'sync câu chung bật')
    eq((await sync(6)).enabled, false, 'nhân viên tổ chức 2 không bật')

    // Comment
    await db.query(`UPDATE public.auto_tiktok_event_bot_settings SET enabled_at = clock_timestamp() - interval '2 hours' WHERE account_id = 14842`)
    const t = await nowSec()
    const self = { uid: '6913855099128759297', username: 'kjuenn' }
    await control(4, 1, 'exclusion_add', { accountId: 14842, items: [{ kind: 'username', value: '@SpamBot' }, { kind: 'uid', value: '1111111' }] })
    const c = (id, extra) => ({ commentId: String(7700000000000000000n + BigInt(id)), videoId: '7591559685476568327', uid: String(100000 + id),
      username: 'user' + id, name: 'Khách ' + id, text: 'hỏi giá', createTime: t - 60, ruleId: ruleGia.id, ruleRevision: ruleGia.revision, ...extra })
    const r1 = await comments(4, 14842, self, [
      c(1),
      c(2, { ruleId: null, ruleRevision: null, text: 'video đẹp' }),
      c(3, { uid: self.uid, username: 'kjuenn' }),
      c(4, { createTime: t - 3 * 3600 }),
      c(5, { username: 'spambot' }),
      c(6, { uid: '1111111' }),
      c(7, { ruleRevision: 99 }),
      c(1),
      { commentId: 'abc', videoId: '1', createTime: t }
    ])
    eq([r1.created, r1.skipped], [2, 3], 'tạo 2 việc, bỏ 3 (2 loại trừ, 1 quy tắc đổi)')
    let rows = await jobs(14842)
    eq(rows.map(r => [r.comment_id.slice(-1), r.status, r.reason_code]),
      [['1', 'pending', null], ['2', 'pending', null], ['5', 'skipped', 'excluded'], ['6', 'skipped', 'excluded'], ['7', 'skipped', 'rule_changed']],
      'trạng thái từng comment')
    eq(rows[0].message_template, 'Giá ở link bio nha', 'nội dung theo quy tắc')
    eq(rows[1].message_template, 'Cảm ơn #{FULL_NAME} nhé', 'câu chung')
    ok(rows.every(r => r.dedupe_key.startsWith('tiktok_comment:14842:')), 'khoá chống trùng')
    const delay = (new Date(rows[0].send_after) - new Date(rows[0].created_at)) / 1000
    ok(delay >= 19.5 && delay <= 61, 'chờ 20–60 giây')
    eq((await comments(4, 14842, self, [c(1)])).created, 0, 'gửi lại cùng comment không tạo việc')
    eq((await comments(5, 14842, self, [c(9)])).code, 'account_not_eligible', 'nhân viên khác không gửi comment')

    // Claim / report
    eq((await claim(4, [14842])).jobs.length, 0, 'chưa tới giờ')
    await ready(14842)
    const cl1 = await claim(4, [14842])
    eq(cl1.jobs.length, 1, 'một việc mỗi lượt')
    eq(cl1.jobs[0].selfUsername, 'kjuenn', 'selfUsername')
    eq((await claim(4, [14842])).jobs.length, 0, 'đang có việc sending')
    eq((await report(4, cl1.jobs[0].jobId, '00000000-0000-0000-0000-000000000000', { status: 'sent', replyId: '1' })).code, 'claim_lost', 'sai token')
    const rp1 = await report(4, cl1.jobs[0].jobId, cl1.jobs[0].claimToken, { status: 'sent', replyId: '7719000000000000001', commentStatus: 1 })
    eq(rp1.status, 'sent', 'đã trả lời')
    eq((await report(4, cl1.jobs[0].jobId, cl1.jobs[0].claimToken, { status: 'failed', code: 'x' })).replay, true, 'báo lại trả kết quả cũ')
    // Cùng người comment tiếp: khoảng cách 720 phút
    const r2 = await comments(4, 14842, self, [c(1, { commentId: '7700000000000000101' })])
    eq(r2.skipped, 1, 'cùng người trong 720 phút: min_gap')
    const cl2 = await claim(4, [14842])
    eq(cl2.jobs.length, 1, 'việc câu chung')
    eq(cl2.jobs[0].message, 'Cảm ơn #{FULL_NAME} nhé', 'claim mang nội dung')

    // TikTok ẩn 3 lần liền thì tạm dừng
    await report(4, cl2.jobs[0].jobId, cl2.jobs[0].claimToken, { status: 'sent', replyId: '7719000000000000002', commentStatus: 2 })
    for (let i = 0; i < 2; i++) {
      await comments(4, 14842, self, [c(20 + i, { uid: String(900000 + i) })])
      await ready(14842)
      const cl = await claim(4, [14842])
      const rp = await report(4, cl.jobs[0].jobId, cl.jobs[0].claimToken, { status: 'sent', replyId: '77190000000000001' + i, commentStatus: 2 })
      if (i === 1) ok(rp.pausedUntil, 'ẩn 3 lần liền: tạm dừng')
    }
    let st = (await db.query('SELECT * FROM public.auto_tiktok_event_bot_settings WHERE account_id = 14842')).rows[0]
    eq([st.pause_code, st.hidden_streak], ['hidden', 0], 'mã tạm dừng hidden')
    const hiddenHours = (new Date(st.paused_until) - Date.now()) / 3600e3
    ok(WITH_V792 ? hiddenHours > 5.9 && hiddenHours < 6.1 : hiddenHours > 23.9 && hiddenHours < 24.1, `bị ẩn 3 câu liền: nghỉ ${WITH_V792 ? 6 : 24} giờ`)
    await comments(4, 14842, self, [c(30, { uid: '930000' })])
    await ready(14842)
    const cl3 = await claim(4, [14842])
    eq([cl3.jobs.length, cl3.paused.length], [0, 1], 'đang tạm dừng: không giao việc')
    await db.query('UPDATE public.auto_tiktok_event_bot_settings SET paused_until = NULL, pause_code = NULL WHERE account_id = 14842')

    // Lỗi: captcha tạm dừng 60 phút; comment đã xoá bỏ qua; không replyId = unknown
    const cl4 = await claim(4, [14842])
    eq((await report(4, cl4.jobs[0].jobId, cl4.jobs[0].claimToken, { status: 'failed', code: 'challenge', errorMessage: 'captcha' })).status, 'failed', 'captcha')
    st = (await db.query('SELECT * FROM public.auto_tiktok_event_bot_settings WHERE account_id = 14842')).rows[0]
    ok(st.pause_code === 'challenge' && new Date(st.paused_until) > new Date(Date.now() + 55 * 60e3), 'captcha: tạm dừng 60 phút')
    await db.query('UPDATE public.auto_tiktok_event_bot_settings SET paused_until = NULL, pause_code = NULL WHERE account_id = 14842')
    await comments(4, 14842, self, [c(40, { uid: '940000' }), c(41, { uid: '941000' })])
    await ready(14842)
    let cl5 = await claim(4, [14842])
    eq((await report(4, cl5.jobs[0].jobId, cl5.jobs[0].claimToken, { status: 'skipped', code: 'comment_gone' })).status, 'skipped', 'comment đã xoá')
    cl5 = await claim(4, [14842])
    eq((await report(4, cl5.jobs[0].jobId, cl5.jobs[0].claimToken, { status: 'sent' })).status, 'unknown', 'không replyId: chưa rõ')

    // Sửa quy tắc: việc chờ theo bản cũ bị đóng; tắt câu chung: việc câu chung bị đóng
    await comments(4, 14842, self, [c(50, { uid: '950000' }), c(51, { uid: '951000', ruleId: null, ruleRevision: null })])
    const g1 = (await control(4, 1, 'get', { accountId: 14842 })).data
    const s2 = await control(4, 1, 'save', { accountId: 14842, revision: g1.settings.revision, enabled: true,
      config: { ...cfg, defaultReply: { enabled: false, message: cfg.defaultReply.message } },
      rules: [{ ...g1.rules[0], message: 'Giá mới' }, g1.rules[1]] })
    eq(s2.data.closedJobs, 2, 'đóng 2 việc chờ')
    rows = await jobs(14842)
    eq(rows.slice(-2).map(r => r.reason_code), ['rule_changed', 'rule_off'], 'lý do đóng')
    const r3 = await comments(4, 14842, self, [c(52, { uid: '952000', ruleId: null, ruleRevision: null })])
    eq(r3.skipped, 1, 'câu chung tắt: no_match')
    eq((await jobs(14842)).at(-1).reason_code, 'no_match', 'no_match')

    // Dừng
    await comments(4, 14842, self, [c(60, { uid: '960000', ruleRevision: s2.data.rules[0].revision })])
    const stop = await control(4, 1, 'stop', { accountId: 14842 })
    eq([stop.data.settings.enabled, stop.data.closedJobs], [false, 1], 'dừng bot đóng việc chờ')
    eq((await sync(4)).accounts.length, 0, 'bot tắt: sync rỗng')
    // Bật lại: comment trước lúc bật không trả lời
    const g2 = (await control(4, 1, 'get', { accountId: 14842 })).data
    await control(4, 1, 'save', { accountId: 14842, revision: g2.settings.revision, enabled: true, config: cfg, rules: g2.rules })
    eq((await comments(4, 14842, self, [c(70, { uid: '970000', createTime: t - 120, ruleRevision: s2.data.rules[0].revision })])).created, 0, 'comment trước lúc bật lại: bỏ')

    // Nhật ký / báo cáo
    const log = (await control(4, 1, 'log', { accountId: 14842, days: 7 })).data
    ok(log.items.length > 5 && log.items[0].commentId, 'nhật ký có comment')
    const rep = (await control(4, 1, 'report', { accountId: 14842, days: 7 })).data
    ok(rep.totals.hidden === 3 && rep.totals.sent >= 4, 'báo cáo đếm bị ẩn')
    eq((await control(4, 1, 'log_detail', { accountId: 14842, jobId: rows[0].id })).data.replyId, '7719000000000000001', 'chi tiết có replyId')
    eq((await control(4, 1, 'exclusion_add', { accountId: 14842, items: [{ kind: 'username', value: 'a b' }] })).code, 'exclusion_invalid', 'loại trừ sai')

    // Job dọn
    await db.query(`UPDATE public.auto_tiktok_event_bot_settings SET enabled_at = clock_timestamp() - interval '2 hours' WHERE account_id = 14842`)
    await comments(4, 14842, self, [c(80, { uid: '980000', ruleRevision: s2.data.rules[0].revision })])
    await db.query(`UPDATE public.auto_tiktok_event_bot_jobs SET expires_at = clock_timestamp() - interval '1 second' WHERE account_id = 14842 AND status = 'pending'`)
    const m = (await db.query('SELECT private.aka_agent_tiktok_event_bot_maintenance() AS r')).rows[0].r
    eq(m.expired, 1, 'dọn: hết hạn')

    // Gỡ rồi apply lại
    await db.query(DOWN)
    ok((await db.query(`SELECT to_regclass('public.auto_tiktok_event_bot_jobs') AS t`)).rows[0].t === null, 'gỡ sạch bảng')
    ok((await db.query(`SELECT count(*)::int AS n FROM pg_proc WHERE proname LIKE '%tiktok_event_bot%'`)).rows[0].n === 0, 'gỡ sạch hàm')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations`)
    await db.query(UP)
    ok(true, 'apply lại sau khi gỡ')
    console.log(`v788-smoke: đạt, ${passed} kiểm`)
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

main().catch(error => { console.error(error); process.exit(1) })
