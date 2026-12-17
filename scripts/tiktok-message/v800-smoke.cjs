#!/usr/bin/env node
// LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/tiktok-message/v800-smoke.cjs
// PG17 cục bộ. --pglite dùng bản PostgreSQL nhúng có sẵn của ChatApi khi máy không cấp shared memory.
// Không đọc URL DB. Chỉ dựng fixture một lần trong cụm tạm, huỷ cả cụm trong finally.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster, requireFrom } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildSchema } = require('../tiktok/data-group-db.cjs')
const V = require('../build-v800-sql.cjs')
const read = file => fs.readFileSync(path.join(__dirname, '..', '..', 'migrations', file + '.sql'), 'utf8')
const sql = Object.fromEntries(Object.entries(V.NAMES).map(([key, name]) => {
  assert.equal(read(name), V.sql[key], name)
  return [key, read(name)]
}))
const one = async (db, text, params) => (await db.query(text, params)).rows[0]
const value = async (db, text, params) => Object.values(await one(db, text, params))[0]
const rejects = async (db, text, re) => {
  try { await assert.rejects(db.query(text), re) } finally { await db.query('ROLLBACK') }
}
const pass = name => console.log('PASS', name)
const lease = '11111111-2222-4333-8444-555555555555'
const other = '99999999-2222-4333-8444-555555555555'

async function localCluster() {
  if (!process.argv.includes('--pglite')) return startCluster({ port: Number(process.env.TIKTOK_V800_PORT || 55800), label: 'aka-v800-', timeoutMs: 600000 })
  const { PGlite } = requireFrom('@electric-sql/pglite')
  const { pgcrypto } = requireFrom('@electric-sql/pglite/contrib/pgcrypto')
  const pg = new PGlite({ extensions: { pgcrypto } })
  await pg.waitReady
  return {
    connect: async () => ({
      query: async (text, params) => params?.length ? pg.query(text, params) : (await pg.exec(text)).at(-1),
      end: () => pg.close()
    }),
    stop() {}
  }
}

// Fixture Nhóm data V778 + đúng 12 bảng và ràng buộc TikTok của v758-smoke.
// Chuyển bảng cũ trùng tên ra khỏi public trước khi nạp bộ bảng mới.
async function base(db) {
  const errors = await buildSchema(db)
  assert.ok(errors.functions.length <= 2 && !errors.constraints.length && !errors.triggers.length, JSON.stringify(errors).slice(0, 800))
  const tables = fs.readFileSync(path.join(__dirname, '../fixtures/tiktok/live-20261211/tables.sql'), 'utf8')
  await db.query('CREATE SCHEMA old_fixture')
  for (const [, t] of tables.matchAll(/CREATE TABLE public\.(\w+)/g)) {
    await db.query(`ALTER TABLE IF EXISTS public.${t} SET SCHEMA old_fixture`)
  }
  await db.query(tables)
  await db.query(`SET session_replication_role = replica;
    CREATE TABLE IF NOT EXISTS public.auto_journey_enrollments (id bigint PRIMARY KEY, staff_id bigint, organization_id bigint,
      source_kind text, source_campaign_id bigint, source_ref bigint, contact jsonb);
    INSERT INTO public.auto_status (id, code, name, status_key, component_type) VALUES
      (20, 'campaign_detail_success', 'thành công', 'success', 'campaign_detail'),
      (21, 'campaign_detail_failed', 'thất bại', 'failed', 'campaign_detail'),
      (23, 'campaign_detail_not_found', 'không tồn tại', 'not_found', 'campaign_detail');
    INSERT INTO public.category_type (id, namespace, code, name, managed_by, is_active) VALUES (5, 'common', 'data_type', 'Loại dữ liệu', 'system', true);
    INSERT INTO public.auto_automation_data_types (code, name, flatform_type, contact_type, source_column, is_active, is_delete)
      VALUES ('facebook_uid', 'UID Facebook', 'facebook', 'person', 'uid', true, false);
    INSERT INTO public.org_organization (id, name) VALUES (1, 'Thử');
    INSERT INTO public.org_staff (id, organization_id, name, username, is_active) VALUES (4, 1, 'NV', 'nv4', true);
    INSERT INTO public.auto_accounts (id, staff_id, organization_id, name, flatform_type, is_delete, is_active, login_status)
      VALUES (14842, 4, 1, 'TikTok', 'tiktok', false, true, 'đã đăng nhập');
    SET session_replication_role = origin;
    SELECT set_config('request.jwt.claims', '{"role":"service_role"}', false);`)
  await db.query(read('migration_v758_tiktok_comment_seeding_p3'))
  await db.query(read('migration_v778_tiktok_data_group_source'))
  await db.query(read('migration_v793_tiktok_comment_hidden'))
  await db.query(read('migration_v782_keyword_bot_tiktok').match(/INSERT INTO public\.auto_elements [\s\S]+?true\);/)[0])
  for (const f of V.sources) {
    await db.query(f.body)
    await db.query(`REVOKE ALL ON FUNCTION ${f.sig} FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api`)
    // Dựng lại ACL đúng thứ tự cấp trong bản bàn giao, không nới quyền các hàm nội bộ.
    for (const [, role] of f.rights.acl.matchAll(/(\w+)=X\/postgres/g)) {
      if (role !== f.rights.owner) await db.query(`GRANT EXECUTE ON FUNCTION ${f.sig} TO ${role}`)
    }
    assert.deepEqual(await one(db, `SELECT pg_get_userbyid(proowner) AS owner, proacl::text AS acl, prosecdef AS security_definer,
      proconfig AS config, $1::text AS sig FROM pg_proc WHERE oid = $1::text::regprocedure`, [f.sig]), f.rights, f.sig)
  }
  await db.query(`SET check_function_bodies = on;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA private GRANT ALL ON TABLES TO anon, authenticated, service_role;`)
}

async function verify(db, after, meta) {
  for (const f of V.patches) {
    const { checksum, attrs, action } = await one(db, `SELECT md5(pg_get_functiondef(oid)) AS checksum,
      jsonb_build_array(oid, proowner, proacl, prosecdef, provolatile, proconfig) AS attrs,
      position('''tiktok_message''' IN prosrc) > 0 AS action FROM pg_proc WHERE oid = $1::regprocedure`, [f.sig])
    assert.equal(checksum, after ? f.after : f.md5, f.sig)
    assert.equal(action, after, f.sig)
    if (meta.has(f.sig)) assert.deepEqual(attrs, meta.get(f.sig), f.sig)
    else meta.set(f.sig, attrs)
  }
}

async function checkDrift(db, undo, meta) {
  const trial = sql[undo ? 'r2' : 'p2'].replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '')
  const sig = V.patches.at(-1).sig
  const cases = [
    [`GRANT EXECUTE ON FUNCTION ${sig} TO anon`, /sai owner, ACL/],
    [`ALTER FUNCTION ${sig} OWNER TO service_role`, /sai owner, ACL/],
    [`ALTER FUNCTION ${sig} SECURITY INVOKER`, /sai thân hàm|sai owner, ACL/]
  ]
  if (undo) cases.push([`GRANT EXECUTE ON FUNCTION ${V.rpcs[0].sig} TO service_role WITH GRANT OPTION`, /sai thân hoặc quyền/])
  for (const [change, reason] of cases) {
    await db.query('BEGIN')
    await db.query(change)
    await rejects(db, trial, reason)
    await verify(db, undo, meta)
  }
  pass(`${undo ? 'Gỡ' : 'Cài'} p2 từ chối khi lệch ACL, chủ hàm hoặc SECURITY và giữ nguyên các hàm còn lại`)
}

async function main() {
  const cluster = await localCluster()
  let db
  try {
    db = await cluster.connect()
    console.log(await value(db, 'SELECT version()'))
    await base(db)
    const meta = new Map()
    await verify(db, false, meta)
    pass('Nạp bản chụp production cùng dữ liệu V758, V778, V782 và V793')
    await rejects(db, sql.p2, /chưa có p1/)
    await rejects(db, sql.p3, /sai thân hoặc quyền/)
    const trial = key => sql[key].replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '')
    await db.query('BEGIN')
    for (const key of ['p1', 'p2', 'p3']) await db.query(trial(key))
    await verify(db, true, meta)
    await db.query('ROLLBACK')
    await verify(db, false, meta)
    pass('Chạy thử p1–p3 rồi ROLLBACK')
    await db.query(sql.p1)
    const last = V.patches.at(-1)
    await db.query(`ALTER FUNCTION ${last.sig} SET statement_timeout = '2s'`)
    await rejects(db, sql.p2, /sai thân hàm/)
    await db.query(last.body)
    await verify(db, false, meta)
    pass('Sai MD5 hàm thứ mười làm huỷ cả phần p2')
    await checkDrift(db, false, meta)
    await db.query(sql.p2)
    await db.query(sql.p3)
    await verify(db, true, meta)
    for (const key of ['p1', 'p2', 'p3']) await rejects(db, sql[key], /đã có/)
    await rejects(db, sql.r1, /p2 trước/)
    await rejects(db, sql.r2, /p3 trước/)
    pass('Thứ tự, từ chối chạy lại, kiểm MD5 và quyền của cả 10 hàm')
    await checkLedger(db)
    await checkCatalog(db)
    await checkGroups(db)
    await checkJourney(db)
    await checkFinish(db)
    await db.query(sql.r3)
    await checkDrift(db, true, meta)
    for (const key of ['r2', 'r1']) await db.query(sql[key])
    await verify(db, false, meta)
    assert.equal(await value(db, "SELECT to_regclass('private.auto_tiktok_messaged_users') IS NULL"), true)
    for (const { sig } of V.rpcs) assert.equal(await value(db, 'SELECT to_regprocedure($1) IS NULL', [sig]), true)
    assert.equal(await value(db, "SELECT count(*)::int FROM public.auto_error WHERE public_code = 'TT14'"), 1)
    for (const key of ['p1', 'p2', 'p3']) await db.query(sql[key])
    await verify(db, true, meta)
    pass('Gỡ p3–p1 khôi phục nguyên trạng, cài lại thành công')
    // V803: câu cho khách theo kiểu Zalo / Facebook (chỉ dữ liệu). Áp, từ chối chạy lại, gỡ về câu V800, áp lại.
    const v803 = read('migration_v803_tiktok_message_texts')
    const texts = async () => (await db.query(`SELECT e.error_code, e.customer_title, e.error_name, e.noti_campaign,
      (SELECT array_agg(DISTINCT p.log_template) FROM public.auto_outcome_policies p WHERE p.error_code = e.error_code) logs,
      (SELECT array_agg(DISTINCT p.campaign_note_template) FROM public.auto_outcome_policies p WHERE p.error_code = e.error_code) notes
      FROM public.auto_error e WHERE e.error_code LIKE 'err_tiktok_message%' ORDER BY 1`)).rows
    const before = JSON.stringify(await texts())
    await db.query(v803)
    const after = await texts()
    for (const [code, pub, , to] of require('../build-v803-sql.cjs').TEXTS) {
      const row = after.find(r => r.error_code === code)
      assert.deepEqual([row.customer_title, row.error_name, row.noti_campaign], [to, to, to], code)
      assert.deepEqual(row.logs, [to], code)
      assert.deepEqual(row.notes, [pub ? `${to} (${pub}).` : null], code)
    }
    assert.equal(after.find(r => r.error_code === 'err_tiktok_message_partial').customer_title, 'Đã gửi chữ, chưa gửi được ảnh')
    assert.equal(await value(db, "SELECT name FROM public.auto_campaign_actions WHERE id = 'tiktok_message'"), 'TikTok - Gửi tin nhắn đến tài khoản')
    await rejects(db, v803, /không còn đúng câu cũ/)
    await db.query(read('rollback_v803_tiktok_message_texts'))
    assert.equal(JSON.stringify(await texts()), before)
    assert.equal(await value(db, "SELECT name FROM public.auto_campaign_actions WHERE id = 'tiktok_message'"), 'TikTok - Nhắn tin')
    await db.query(v803)
    pass('V803: đổi đúng 8 câu (auto_error + chính sách) và tên loại chiến dịch, TT21 giữ nguyên, không chạy lại, gỡ về câu V800')
  } finally {
    try { await db?.end() } finally { cluster.stop() }
  }
}

async function checkLedger(db) {
  const ledger = 'private.auto_tiktok_messaged_users'
  assert.equal(await value(db, `SELECT relrowsecurity FROM pg_class WHERE oid = '${ledger}'::regclass`), true)
  for (const role of ['anon', 'authenticated', 'aka_agent_chat_api', 'aka_agent_desktop', 'service_role']) {
    assert.equal(await value(db, `SELECT has_table_privilege($1, '${ledger}', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')`, [role]), false)
    for (const { sig } of V.rpcs) {
      assert.equal(await value(db, 'SELECT has_function_privilege($1, $2, $$EXECUTE$$)', [role, sig]),
        ['aka_agent_desktop', 'service_role'].includes(role))
    }
  }

  const uid = '7040416799246484481'
  const load = (ids = [uid], token = lease, run = 1) => value(db, 'SELECT public.aka_agent_tiktok_messaged_v1($1,$2,$3)', [run, token, ids])
  const mark = (id = uid, token = lease, run = 1) => value(db, "SELECT public.aka_agent_tiktok_message_mark_v1($1,$2,$3,'shopabc')", [run, token, id])
  await db.query(`BEGIN;
    INSERT INTO public.auto_engine_leases (account_id, lease_token, runner_id, runtime_target, expires_at) VALUES
      (14842, '${lease}', 'desktop:msg', 'desktop', now() + interval '3 minutes'),
      (14843, '${other}', 'desktop:other', 'desktop', now() + interval '3 minutes');
    INSERT INTO public.auto_engine_target_runs (id, campaign_id, account_id, lease_token, runner_id, runtime_target) VALUES
      (1, 10, 14842, '${lease}', 'desktop:msg', 'desktop'), (2, 10, 14843, '${other}', 'desktop:other', 'desktop'),
      (3, 11, 14842, '${lease}', 'desktop:msg', 'desktop'), (4, 10, 14842, '${lease}', 'desktop:msg', 'desktop');
    SET LOCAL ROLE aka_agent_desktop`)
  const invalid = { ok: false, code: 'lease_invalid' }
  assert.deepEqual(await load([uid], other), invalid)
  assert.deepEqual(await mark(uid, other), invalid)
  assert.deepEqual(await load([uid], lease, 999), invalid)
  assert.deepEqual(await mark('not_uid'), { ok: false, code: 'invalid_uid' })
  assert.deepEqual(await load(Array(201).fill(uid)), { ok: false, code: 'too_many' })
  assert.deepEqual(await load(), { ok: true, messaged: [] })
  assert.deepEqual(await mark(), { ok: true, existed: false })
  assert.deepEqual(await mark(), { ok: true, existed: true })
  assert.deepEqual(await load(Array(200).fill(uid)), { ok: true, messaged: [uid] })
  assert.deepEqual(await load([uid], other, 2), { ok: true, messaged: [] })
  assert.deepEqual(await load([uid], lease, 3), { ok: true, messaged: [] })
  await db.query(`RESET ROLE; UPDATE public.auto_engine_leases SET expires_at = now() - interval '1 second' WHERE account_id = 14843`)
  assert.deepEqual(await mark(uid, other, 2), invalid)
  assert.deepEqual(await load([uid], other, 2), invalid)
  await db.query(`UPDATE public.auto_engine_target_runs SET completed_at = now(), final_target_status = 'hoàn thành',
    close_reason = 'reported', final_error_code = 'err_tiktok_message_unknown' WHERE id = 1`)
  assert.deepEqual(await mark(), invalid)
  assert.deepEqual(await load(), invalid)
  assert.deepEqual(await load([uid], lease, 4), { ok: true, messaged: [uid] })
  assert.deepEqual(await mark(uid, lease, 4), { ok: true, existed: true })
  await db.query(`UPDATE public.auto_engine_target_runs SET final_error_code = 'err_tiktok_message_partial_rate_limited' WHERE id = 1`)
  assert.deepEqual(await load([uid], lease, 4), { ok: true, messaged: [uid] })
  assert.deepEqual(await mark(uid, lease, 4), { ok: true, existed: true })
  await db.query(`UPDATE public.auto_engine_target_runs SET final_error_code = 'err_tiktok_message_rate_limited',
    final_target_status = 'chờ xử lý' WHERE id = 1; SET LOCAL ROLE service_role`)
  assert.deepEqual(await load([uid], lease, 4), { ok: true, messaged: [] })
  assert.deepEqual(await mark(uid, lease, 4), { ok: true, existed: false })
  assert.deepEqual(await mark(uid, lease, 4), { ok: true, existed: true })
  await db.query('RESET ROLE')
  assert.equal(Number(await value(db, `SELECT target_run_id FROM ${ledger}`)), 4)
  await db.query('ROLLBACK')
  pass('RLS, quyền từng role, lease sai/hết hạn/đã đóng, 200/201 UID, chống trùng theo tài khoản và chiến dịch, giữ TT18/TT21, cho lại TT20')
}

async function checkCatalog(db) {
  const action = await one(db, `SELECT is_active, workflow_id, allow_multiple_accounts, allow_secondary_account, limit_check_action_codes
    FROM public.auto_campaign_actions WHERE id = 'tiktok_message' AND flatform_type = 'tiktok' AND name = 'TikTok - Nhắn tin'`)
  assert.deepEqual(action, { is_active: false, workflow_id: null, allow_multiple_accounts: true, allow_secondary_account: false, limit_check_action_codes: ['tiktok_message'] })
  assert.equal(await value(db, "SELECT operation_class FROM public.auto_account_actions WHERE code='tiktok_message'"), 'delivery')
  assert.equal(await value(db, "SELECT value FROM public.auto_system_settings WHERE key='tiktok.message_max_chars' AND is_active"), '1000')
  assert.equal(await value(db, "SELECT description FROM public.aka_crm_status WHERE name='tiktok_message' AND type='content_type'"), 'Tin nhắn TikTok')
  const rows = (await db.query(`SELECT e.public_code, s.name, p.quota_effect, p.target_streak_effect, p.streak_threshold,
      p.target_effect, p.campaign_effect, p.lock_action_codes, p.lock_minutes, p.run_effect
    FROM public.auto_outcome_policies p JOIN public.auto_error e USING(error_code) LEFT JOIN public.auto_status s ON s.id = p.detail_status_id
    WHERE p.source = 'v800' AND e.public_code BETWEEN 'TT15' AND 'TT21' ORDER BY e.public_code, e.error_code`)).rows
  assert.equal(rows.length, 8)
  for (let i = 15; i <= 21; i++) {
    const pause = [17, 19].includes(i)
    assert.deepEqual(rows[i - 15], {
      public_code: 'TT' + i, name: i === 20 ? null : i === 16 ? 'không tồn tại' : 'thất bại',
      quota_effect: [17, 18, 21].includes(i) ? 'count' : 'no_count', target_streak_effect: pause ? 'increment' : 'ignore',
      streak_threshold: pause ? 4 : null, target_effect: i === 20 ? 'requeue' : 'complete', campaign_effect: pause ? 'pause' : 'none',
      lock_action_codes: i === 20 ? ['tiktok_message'] : [], lock_minutes: i === 20 ? 60 : null, run_effect: i === 20 ? 'end_unit' : 'continue'
    })
  }
  assert.deepEqual(rows[7], { ...rows[6], lock_action_codes: ['tiktok_message'], lock_minutes: 60, run_effect: 'end_unit' })
  pass('Danh mục, hạn mức ký tự tạm và chính sách TT15–TT21')
}

async function checkGroups(db) {
  await db.query('BEGIN')
  const videoId = '7301234567890123456'
  const uid = 'https://www.tiktok.com/@shop/video/' + videoId
  const id = Number((await value(db, `SELECT public.aka_agent_create_data_group(4, 1, 'Nhóm thử', '#2563EB', 'req-1', NULL)`)).id)
  const rows = [
    { contact_type: 'person', flatform_type: 'tiktok', uid: '@Shop', name: 'Shop' },
    { contact_type: 'campaign_input', flatform_type: 'tiktok', uid: 'Từ khoá', name: 'Từ khoá' },
    { contact_type: 'campaign_input', flatform_type: 'tiktok', uid: 'https://tiktok.com/@Shop/photo/' + videoId + '?lang=vi', name: 'Ảnh' },
    { contact_type: 'campaign_input', flatform_type: 'tiktok', uid, name: 'Video' }
  ]
  await db.query(`SELECT public.aka_agent_ingest_data_group(4,1,'req-2',$1,'scan',$2::jsonb,NULL,NULL,NULL,NULL,NULL,NULL,NULL)`, [id, JSON.stringify(rows)])
  await db.query(`INSERT INTO public.auto_campaigns (id, staff_id, organization_id, name, action_id, account_id,
    data_target_source_mode, status, is_delete, schedule, provisioning_state, extra_settings, schedule_type)
    SELECT k, 4, 1, 'Thử', 'tiktok_message', 14842, 'direct', 'tạm dừng', false, now(), 'ready', '{}', 'daily'
    FROM generate_series(801,802) k`)
  const preview = await one(db, `SELECT * FROM public.aka_agent_preview_data_group_campaign_targets(4,1,$1,'tiktok_message',ARRAY[14842]::bigint[])`, [id])
  assert.equal(Number(preview.valid_target_count), 2, JSON.stringify(preview))
  assert.equal(Number(preview.duplicate_target_count), 1)
  assert.equal((await one(db, 'SELECT * FROM public.aka_agent_preflight_campaign_data_group_change(4,1,801,$1)', [id])).allowed, true)
  assert.equal((await value(db, `SELECT public.aka_agent_bind_campaign_data_group_source(4,1,'req-3',801,$1,NULL)`, [id])).status, 'active')
  await db.query(`SELECT public.aka_agent_snapshot_data_group_to_direct_campaign_v205_internal(4,1,'req-4',802,$1,now(),'chờ xử lý',NULL,NULL)`, [id])
  for (const campaign of [801, 802]) {
    const inputs = await db.query('SELECT uid,name,canonical_target_key AS key FROM public.auto_campaign_input_data WHERE campaign_id=$1 ORDER BY uid', [campaign])
    assert.deepEqual(inputs.rows, [
      { uid: '@shop', name: '@shop', key: 'portable:tiktok_account:@shop' },
      { uid, name: '@shop · video ' + videoId, key: 'portable:tiktok_video_url:' + uid }
    ])
  }
  await db.query('ROLLBACK')
  pass('Sáu hàm Nhóm data, nhóm trộn, lọc từ khoá, trùng video / ảnh, gắn nhóm và chép trực tiếp')
}

async function checkJourney(db) {
  await db.query(`BEGIN; SET LOCAL session_replication_role = replica;
    INSERT INTO public.auto_campaigns (id, staff_id, organization_id, name, action_id, account_id, extra_settings, schedule_type, is_delete)
    VALUES (701, 4, 1, 'Thử', 'tiktok_message', 14842, '{"repeatAfterCompletionEnabled":true,"repeatAfterCompletionEvery":5,"repeatAfterCompletionUnit":"minute","repeatAfterCompletionMaxRuns":2}', 'daily', false);
    INSERT INTO public.auto_campaign_details (id, campaign_id, account_id, data) VALUES
      (702, 701, 14842, '{"tiktok":{"username":"Recipient","nickname":"Tên người nhận","owner":"khac","ownerName":"Khác"}}');
    INSERT INTO public.auto_journey_enrollments (id,staff_id,organization_id,source_kind,source_campaign_id,source_ref,contact)
      VALUES (703,4,1,'campaign_result',701,702,'{}');
    SET LOCAL session_replication_role = origin`)
  const group = () => value(db, "SELECT private.aka_agent_journey_tiktok_group_row(703, 'tiktok_person', 1)")
  assert.equal(await value(db, "SELECT private.aka_agent_journey_non_person_action('tiktok_message')"), true)
  assert.equal((await value(db, 'SELECT private.aka_agent_campaign_repeat_config(c) FROM public.auto_campaigns c WHERE id=701')).unit, 'minute')
  const { row } = await group()
  assert.equal(row.uid, '@recipient')
  assert.equal(row.name, 'Tên người nhận')
  await db.query("UPDATE public.auto_campaigns SET action_id='tiktok_comment_seeding' WHERE id=701")
  assert.equal((await group()).row.uid, '@khac')
  await db.query('ROLLBACK')
  pass('Nhóm kết quả dùng username/nickname, giữ owner của comment và cho phép lặp theo phút')
}

async function checkFinish(db) {
  // Luôn qua ngày kế để phép thử không phụ thuộc giờ máy. V501 chỉ bổ sung helper của fixture.
  await db.query('BEGIN')
  await db.query(read('migration_v501_engine_schedule_completion')
    .match(/CREATE FUNCTION public\.aka_agent_engine_finalize_v501\([\s\S]*?END \$f\$;/)[0])
  await db.query(`SET LOCAL session_replication_role = replica;
    INSERT INTO public.auto_campaigns (id, staff_id, organization_id, name, action_id, account_id, status, extra_settings, schedule_type, is_delete)
      VALUES (704, 4, 1, 'Thử kết thúc', 'tiktok_message', 14842, 'đang chạy',
        '{"findDataRerunEnabled":true,"findDataRerunAfterHours":24}', 'daily', false);
    INSERT INTO public.auto_engine_leases (account_id, campaign_id, lease_token, runner_id, runtime_target, expires_at)
      VALUES (14842, 704, '${lease}', 'desktop:msg', 'desktop', now() + interval '3 minutes');
    SET LOCAL session_replication_role = origin`)
  const finish = token => value(db, 'SELECT public.aka_agent_engine_finish_campaign_v2(14842,$1,NULL)', [token])
  assert.equal((await finish(other)).reason, 'ownership_lost')
  assert.deepEqual(await finish(lease), { ok: true, reason: 'completed_rerun_next_day', campaignStatus: 'hoàn thành' })
  await db.query('ROLLBACK')
  pass('Kết thúc lượt TikTok kiểm lease và đi qua nhánh chạy lại sau N giờ')
}

// Như v793-smoke: DB engine độc lập. Dùng nguyên report_v1 sau V769, tạo sẵn lease và run để thử chốt từng người.
async function checkReports() {
  const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, readMigration } = require('../engine-v2-facebook/fixture.cjs')
  const cluster = await localCluster()
  let db
  try {
    db = await cluster.connect()
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const f of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(f))
    await db.query('SET check_function_bodies = off')
    await db.query(require('../build-v769-sql.cjs').REPORT_NEW_DEF)
    await db.query(`BEGIN;
      ALTER TABLE public.auto_outcome_policies ADD COLUMN IF NOT EXISTS campaign_hold_minutes integer;
      INSERT INTO public.auto_account_actions (flatform_type, name, code, operation_class) VALUES ('tiktok','Nhắn tin TikTok','tiktok_message','delivery');
      INSERT INTO public.auto_campaign_actions (id, name, flatform_type, is_active) VALUES ('tiktok_message','TikTok - Nhắn tin','tiktok',false);
      INSERT INTO public.auto_error (error_type, error_name, error_code, public_code, error_class)
        VALUES ('engine', 'Lỗi trang TikTok', 'err_tiktok_page_error', 'TT10', 'transient');
      INSERT INTO public.auto_outcome_policies (error_code, lock_action_codes, lock_minutes, lock_mode)
        VALUES ('err_tiktok_page_error', ARRAY['tiktok_comment'], 60, 'fixed_minutes');
      ${V.policies}
      INSERT INTO public.auto_accounts (id, name, flatform_type, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES (14842, 'Thử', 'tiktok', 4, 1, false);
      INSERT INTO public.auto_campaigns (id, name, action_id, account_id, staff_id, organization_id, status, is_delete)
        OVERRIDING SYSTEM VALUE VALUES (801, 'Thử', 'tiktok_message', 14842, 4, 1, 'đang chạy', false);
      INSERT INTO public.auto_engine_leases (account_id, lease_token, runner_id, runtime_target, campaign_id, expires_at)
        VALUES (14842, '${lease}', 'desktop:msg', 'desktop', 801, now() + interval '5 minutes')`)
    const limits = () => value(db, "SELECT public.aka_agent_engine_action_limit(801,14842,'tiktok_message')")
    assert.deepEqual(await limits(), { daily: 30, windowCount: 9, windowMinutes: 65 })
    await db.query(`UPDATE public.auto_campaigns SET extra_settings =
      '{"actionLimits":{"byActionCode":{"tiktok_message":{"dailyLimit":12,"rateLimitCount":4}}}}' WHERE id=801`)
    assert.deepEqual(await limits(), { daily: 12, windowCount: 4, windowMinutes: 65 })
    pass('Hạn mức mặc định 30/ngày, 9/65 phút và cấu hình riêng theo thao tác')
    let run = 0
    const report = async (key, alreadyMarked = false) => {
      run++
      const e = V.errors.find(x => x.key === key)
      const phase = key === 'unknown' ? 'in_flight' : !e || e.count || e.lock ? 'after_send' : 'before_send'
      await db.query(`INSERT INTO public.auto_campaign_input_data (id, campaign_id, uid, status) OVERRIDING SYSTEM VALUE VALUES (${run},801,'@shop','đang chạy');
        INSERT INTO public.auto_engine_target_runs (id, input_data_id, campaign_id, account_id, lease_token, runner_id, runtime_target)
          VALUES (${run},${run},801,14842,'${lease}','desktop:msg','desktop')`)
      if (alreadyMarked || phase !== 'before_send') {
        const mark = await value(db, "SELECT public.aka_agent_engine_mark_sending_v1($1,$2,'tiktok_message','message')", [run, lease])
        assert.equal(mark.ok, true, JSON.stringify(mark))
      }
      const raw = { resultKey: 'v2:' + run + ':message', actionCode: 'tiktok_message', stepKey: 'message', ok: !e, phase,
        ...(e ? { signal: { kind: 'block', errorCode: e.code } } : { customerLog: 'Đã nhắn tin cho @shop', data: { tiktok: { username: 'shop', delivery: 'sent' } } }),
        ...(e?.public === 'TT21' ? { evidence: { partialDelivery: true, partialStage: 'media_after_content', mediaKind: 'image' },
          data: { tiktok: { username: 'shop', delivery: 'partial' } } } : {}) }
      const res = await value(db, 'SELECT public.aka_agent_engine_report_v1($1,$2,$3::jsonb,true,false)', [run, lease, JSON.stringify([raw])])
      assert.equal(res.ok, true, JSON.stringify(res))
      const [out] = res.outcomes
      assert.equal(out.countsTowardLimit, !e || !!e.count, key)
      assert.equal(out.detailId == null, !!e?.suppress, key)
      const details = await db.query('SELECT action_code, action_name, status FROM public.auto_campaign_details WHERE input_data_id=$1', [run])
      assert.deepEqual(details.rows, e?.suppress ? [] : [{
        action_code: 'tiktok_message', action_name: 'Nhắn tin TikTok',
        status: !e ? 'thành công' : e.notFound ? 'không tồn tại' : 'thất bại'
      }], key)
      assert.equal(res.target.status, key === 'rate_limited' ? 'chờ xử lý' : 'hoàn thành', key)
      if (e && !e.public) assert.equal(res.target.note, e.title)
      if (e?.public) assert.equal(out.publicCode, e.public)
      return res
    }
    for (const key of ['self', 'duplicate', 'not_allowed', 'recipient_suspended']) assert.equal((await report(key)).next, 'next_target')
    // Một lượt khác đã đánh dấu sau lúc đọc sổ nhưng trước khi mark trả về existed.
    assert.equal((await report('duplicate', true)).next, 'next_target')
    assert.equal((await report('unknown')).outcomes[0].deliveryState, 'unknown')
    const partial = await report('partial')
    assert.equal(partial.outcomes[0].deliveryState, 'partial')
    assert.equal(partial.next, 'next_target')
    assert.equal((await report('success')).outcomes[0].deliveryState, 'delivered')
    assert.equal(await value(db, `SELECT data #>> '{tiktok,username}' FROM public.auto_campaign_details WHERE input_data_id = ${run}`), 'shop')
    for (const key of ['blocked', 'box_not_found']) {
      await db.query('SAVEPOINT before_streak')
      for (let i = 1; i <= 4; i++) {
        const res = await report(key)
        assert.equal(res.streak.count, i)
        assert.equal(res.campaign.effect, i === 4 ? 'pause' : 'none', key)
      }
      await db.query('ROLLBACK TO before_streak')
    }
    for (const key of ['rate_limited', 'partial_rate_limited']) {
      await db.query('SAVEPOINT before_lock')
      const res = await report(key)
      assert.equal(res.next, 'end_unit')
      const textSent = key === 'partial_rate_limited'
      assert.equal(res.outcomes[0].countsTowardLimit, textSent)
      if (textSent) {
        assert.equal(res.outcomes[0].publicCode, 'TT21')
        assert.equal(res.outcomes[0].deliveryState, 'partial')
        assert.equal(await value(db, `SELECT data #>> '{tiktok,delivery}' FROM public.auto_campaign_details WHERE input_data_id = ${run}`), 'partial')
      }
      assert.equal(await value(db, `SELECT round(extract(epoch FROM date_enable - disabled_at) / 60)::int
        FROM public.auto_account_action_status WHERE account_id=14842 AND action_code='tiktok_message' AND is_disable`), 60)
      assert.deepEqual(await one(db, `SELECT final_error_code, final_target_status FROM public.auto_engine_target_runs
        WHERE id=${run} AND close_reason='reported' AND completed_at IS NOT NULL`), {
        final_error_code: 'err_tiktok_message_' + key, final_target_status: textSent ? 'hoàn thành' : 'chờ xử lý'
      })
      await db.query('ROLLBACK TO before_lock')
    }
    pass('TT20 và TT21 bị giới hạn cùng khoá 60 phút, dừng lượt, chỉ TT20 trả về hàng đợi')
    for (const code of ['tiktok_comment', 'tiktok_message']) {
      const policy = await value(db, `SELECT public.aka_agent_engine_resolve_policy('err_tiktok_page_error',NULL,$1,NULL,'desktop','before_send')`, [code])
      assert.deepEqual(policy.lock_action_codes, [code])
    }
    await db.query('ROLLBACK')
    pass('report_v1 V769 chốt đúng hai ghi chú, kết quả, hạn mức, ngưỡng tạm dừng và khoá 60 phút')
  } finally {
    try { await db?.end() } finally { cluster.stop() }
  }
}

main().then(checkReports).catch(err => {
  console.error(err.message.slice(0, 1000), err.where || '', err.detail || '', err.stack?.split('\n').slice(1, 7).join('\n'))
  process.exitCode = 1
})
