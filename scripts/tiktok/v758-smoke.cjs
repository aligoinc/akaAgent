#!/usr/bin/env node
// Kiểm V758 (TikTok - Comment seeding) trên PostgreSQL 17 cục bộ, không chạm DB thật:
//   LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/tiktok/v758-smoke.cjs
// Nền DB: cấu trúc 12 bảng production đọc chỉ đọc 11/12/2026 (scripts/fixtures/tiktok/live-20261211/tables.sql: cột, mặc định, CHECK,
// UNIQUE, khoá ngoại giữa các bảng này) + nguyên văn 5 thân hàm production mà p2 vá (nạp không kiểm thân, như production đã có đủ đối tượng).
// Kiểm: thứ tự p1 → p3, chạy lại bị từ chối, md5 thân sau vá = bộ sinh, đoạn vá có mặt, chủ sở hữu + quyền giữ nguyên, RPC sổ video đã
// comment (xác thực lease, chỉ Desktop / service_role gọi được), công tắc tổ chức, dữ liệu p3 qua đủ CHECK / khoá ngoại production, gỡ
// p3 → p2 → p1 trả đúng md5 production, apply lại được. Không chạy claim thật (thân 11/12 cần cả DB engine); cổng tiktok trong claim kiểm
// bằng md5 + đoạn vá, như bài kiểm V740.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const V = require('../build-v758-sql.cjs')

const PORT = Number(process.env.TIKTOK_V758_PORT || 55758)
const LIVE_DIR = path.join(__dirname, '../fixtures/tiktok/live-20261211')
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0]
async function rejects(db, sql, pattern) {
  try { await db.query(sql) } catch (error) {
    await db.query('ROLLBACK').catch(() => undefined)
    assert.match(String(error.message), pattern)
    return
  }
  assert.fail('câu lệnh phải bị từ chối')
}
const md5Of = async (db, sig) => (await one(db, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [sig])).m
const aclOf = async (db, sig) => (await one(db, `SELECT coalesce(proacl::text, '') || '|' || pg_get_userbyid(proowner) AS a FROM pg_proc WHERE oid = $1::regprocedure`, [sig])).a
const asRole = async (db, role, sql, params = []) => {
  await db.query('BEGIN')
  try {
    await db.query(`SET LOCAL ROLE ${role}`)
    const row = await one(db, sql, params)
    await db.query('COMMIT')
    return row
  } catch (error) { await db.query('ROLLBACK'); throw error }
}

async function base(db) {
  for (const role of ['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api']) {
    await db.query(`DO $r$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $r$`)
  }
  await db.query(`CREATE SCHEMA IF NOT EXISTS private`)
  await db.query(`GRANT USAGE ON SCHEMA public, private TO anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api`)
  await db.query(`CREATE SCHEMA IF NOT EXISTS supabase_migrations`)
  await db.query(`CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[])`)
  await db.query(fs.readFileSync(path.join(LIVE_DIR, 'tables.sql'), 'utf8'))
  // Bảng production mà rollback p3 đọc.
  await db.query(`CREATE TABLE public.auto_campaigns (id bigint PRIMARY KEY, action_id text, account_id bigint, is_delete boolean DEFAULT false)`)
  await db.query(`INSERT INTO public.auto_status (id, code, name, status_key, component_type) VALUES
    (20, 'campaign_detail_success', 'thành công', 'success', 'campaign_detail'), (21, 'campaign_detail_failed', 'thất bại', 'failed', 'campaign_detail'),
    (23, 'campaign_detail_not_found', 'không tồn tại', 'not_found', 'campaign_detail'), (22, 'campaign_detail_error', 'lỗi', 'error', 'campaign_detail')`)
  await db.query(`INSERT INTO public.aka_crm_status (type, name, stt_by_type) VALUES ('content_type', 'fb_comment', 3), ('content_type', 'zalo_message', 6)`)
  // Thân hàm production: nạp đè (không kiểm thân lúc tạo, như production đã có đủ đối tượng), giữ quyền như production cho phép so trước / sau.
  await db.query(`SET check_function_bodies = off`)
  for (const key of Object.keys(V.LIVE)) {
    await db.query(fs.readFileSync(path.join(LIVE_DIR, V.LIVE[key].file), 'utf8'))
    await db.query(`REVOKE ALL ON FUNCTION ${V.LIVE[key].sig} FROM PUBLIC`)
    await db.query(`GRANT EXECUTE ON FUNCTION ${V.LIVE[key].sig} TO aka_agent_desktop, service_role`)
  }
  // Hàm production mà thân web_scan cũ của drafts gọi (để thân vá còn gọi được nếu cần).
  await db.query(`CREATE OR REPLACE FUNCTION public.aka_agent_web_scan_org_enabled(p bigint) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT false $f$`)
}

const RUN = 990001
const ACCOUNT = 99101
const CAMPAIGN = 99201
async function seedRun(db, lease, { expired = false, completed = false } = {}) {
  await db.query(`DELETE FROM public.auto_engine_target_runs WHERE id = $1`, [RUN])
  await db.query(`DELETE FROM public.auto_engine_leases WHERE account_id = $1`, [ACCOUNT])
  await db.query(`INSERT INTO public.auto_engine_target_runs (id, campaign_id, account_id, lease_token, runner_id, runtime_target, completed_at)
    VALUES ($1, $2, $3, $4, 'desktop:tt', 'desktop', $5)`, [RUN, CAMPAIGN, ACCOUNT, lease, completed ? new Date() : null])
  await db.query(`INSERT INTO public.auto_engine_leases (account_id, lease_token, runner_id, runtime_target, campaign_id, expires_at)
    VALUES ($1, $2, 'desktop:tt', 'desktop', $3, now() + $4::interval)`, [ACCOUNT, lease, CAMPAIGN, expired ? '-1 minute' : '3 minutes'])
}
const LEASE = '11111111-2222-4333-8444-555555555555'
const OTHER = '99999999-2222-4333-8444-555555555555'

async function main() {
  const cluster = startCluster({ port: PORT, label: 'aka-tiktok-v758-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  try {
    await base(db)
    const liveAcl = {}
    for (const [key, item] of Object.entries(V.LIVE)) liveAcl[key] = await aclOf(db, item.sig)

    await check('DB thử nạp đúng thân hàm production đã đọc (md5 = bộ sinh)', async () => {
      for (const [key, item] of Object.entries(V.LIVE)) assert.equal(await md5Of(db, item.sig), V.LIVE_MD5[key], key)
    })
    await check('đoạn vá có trong thân mới và chỉ đổi đúng chỗ', async () => {
      const { live, next } = V.texts
      assert.match(next.claim, /'tiktok' THEN\n    IF v_runtime <> 'desktop' THEN RETURN jsonb_build_object\('status', 'runtime_not_owner'\)/)
      assert.match(next.claim, /aka_agent_tiktok_org_enabled\(coalesce\(c\.organization_id, a\.organization_id\)\)/)
      assert.match(next.claim, /v_code LIKE 'tiktok\\_%'/)
      assert.match(next.finish, /'web_find_data_yellowpages', 'tiktok_comment_seeding'\)/)
      assert.match(next.closeRun, /IN \('web', 'tiktok'\)\) THEN/)
      assert.match(next.packages, /WHEN 'tiktok' THEN p\.product_id IN \(3,10,13,16,17,18\)/)
      assert.match(next.drafts, /flatform_type = 'tiktok' AND public\.aka_agent_tiktok_org_enabled\(p_organization_id\)/)
      for (const key of Object.keys(live)) {
        const a = live[key].split('\n')
        const b = next[key].split('\n')
        const removed = a.filter(line => !b.includes(line))
        assert.ok(removed.length <= 2, `${key}: bỏ ${removed.length} dòng cũ`)
      }
    })
    await check('p2 / p3 từ chối khi chưa có phần trước', async () => {
      await rejects(db, V.sql.p2, /chưa apply p1/)
      await rejects(db, V.sql.p3, /chưa apply p2/)
    })
    await check('apply p1 → p3; chạy lại từng phần bị từ chối; thân vá = md5 bộ sinh; quyền / chủ sở hữu giữ nguyên', async () => {
      await db.query(V.sql.p1)
      await db.query(V.sql.p2)
      await db.query(V.sql.p3)
      await rejects(db, V.sql.p1, /đã có bảng TikTok/)
      await rejects(db, V.sql.p2, /p2 đã chạy/)
      await rejects(db, V.sql.p3, /đã có dữ liệu TikTok/)
      for (const [key, item] of Object.entries(V.LIVE)) {
        assert.equal(await md5Of(db, item.sig), V.NEXT_MD5[key], key)
        assert.equal(await aclOf(db, item.sig), liveAcl[key], `quyền ${key}`)
      }
    })
    await check('sổ migration chặn chạy lại khi đã ghi tên', async () => {
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', $1)`, [V.NAMES.p1])
      await rejects(db, V.sql.p1, /đã có trong sổ migration/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations`)
    })
    await check('bảng sổ video: RLS bật, không vai trò app nào đọc / ghi thẳng', async () => {
      const rls = (await db.query(`SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('auto_tiktok_commented_videos', 'auto_tiktok_seen_accounts') ORDER BY 1`)).rows
      assert.deepEqual(rls.map(r => r.relrowsecurity), [true, true])
      for (const role of ['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api']) {
        const r = await one(db, `SELECT has_table_privilege($1, 'private.auto_tiktok_commented_videos', 'SELECT') AS s, has_table_privilege($1, 'private.auto_tiktok_commented_videos', 'INSERT') AS i`, [role])
        assert.deepEqual([r.s, r.i], [false, false], role)
      }
    })
    await check('quyền gọi hàm: Desktop / service_role gọi được sổ video; anon / authenticated / chat_api không gọi được hàm nào', async () => {
      const sigs = ['public.aka_agent_tiktok_org_enabled(bigint)', 'public.aka_agent_tiktok_commented_v1(bigint,uuid,text[])',
        'public.aka_agent_tiktok_comment_mark_v1(bigint,uuid,text,text)', 'public.aka_agent_tiktok_retention_v1()',
        'public.aka_agent_tiktok_seen_accounts_v1(bigint,uuid,text[])', 'public.aka_agent_tiktok_seen_account_mark_v1(bigint,uuid,text)']
      for (const role of ['anon', 'authenticated', 'aka_agent_chat_api']) {
        for (const sig of sigs) assert.equal((await one(db, `SELECT has_function_privilege($1, $2, 'EXECUTE') AS x`, [role, sig])).x, false, `${role} ${sig}`)
      }
      for (const role of ['aka_agent_desktop', 'service_role']) {
        assert.equal((await one(db, `SELECT has_function_privilege($1, $2, 'EXECUTE') AS x`, [role, sigs[1]])).x, true)
        assert.equal((await one(db, `SELECT has_function_privilege($1, $2, 'EXECUTE') AS x`, [role, sigs[2]])).x, true)
        assert.equal((await one(db, `SELECT has_function_privilege($1, $2, 'EXECUTE') AS x`, [role, sigs[3]])).x, false)
        assert.equal((await one(db, `SELECT has_function_privilege($1, $2, 'EXECUTE') AS x`, [role, sigs[4]])).x, true)
        assert.equal((await one(db, `SELECT has_function_privilege($1, $2, 'EXECUTE') AS x`, [role, sigs[5]])).x, true)
      }
    })
    await check('công tắc tiktok.campaigns: tổ chức 1 bật, tổ chức khác tắt; mode all; JSON hỏng / thiếu = tắt', async () => {
      const on = async org => (await one(db, `SELECT public.aka_agent_tiktok_org_enabled($1) AS x`, [org])).x
      assert.equal(await on(1), true)
      assert.equal(await on(2), false)
      assert.equal(await on(null), false)
      await db.query(`UPDATE public.auto_system_settings SET value = '{"mode":"all"}' WHERE key = 'tiktok.campaigns'`)
      assert.equal(await on(2), true)
      await db.query(`UPDATE public.auto_system_settings SET value = '{"organizationIds":["2"]}' WHERE key = 'tiktok.campaigns'`)
      assert.equal(await on(2), true)
      assert.equal(await on(1), false)
      await db.query(`UPDATE public.auto_system_settings SET value = 'không phải json' WHERE key = 'tiktok.campaigns'`)
      assert.equal(await on(1), false)
      await db.query(`UPDATE public.auto_system_settings SET value = '{"organizationIds":[1]}', is_active = false WHERE key = 'tiktok.campaigns'`)
      assert.equal(await on(1), false)
      await db.query(`UPDATE public.auto_system_settings SET is_active = true WHERE key = 'tiktok.campaigns'`)
      assert.equal(await on(1), true)
    })
    await check('sổ video: ghi trước cú bấm, đọc lại theo chiến dịch + tài khoản; ghi trùng không đổi; mã sai bị bỏ', async () => {
      await seedRun(db, LEASE)
      const mark = (id, url = null, lease = LEASE) => asRole(db, 'aka_agent_desktop',
        `SELECT public.aka_agent_tiktok_comment_mark_v1($1, $2, $3, $4) AS r`, [RUN, lease, id, url]).then(r => r.r)
      const read = (ids, lease = LEASE) => asRole(db, 'aka_agent_desktop',
        `SELECT public.aka_agent_tiktok_commented_v1($1, $2, $3) AS r`, [RUN, lease, ids]).then(r => r.r)
      assert.deepEqual(await read(['7597401259993222420']), { ok: true, commented: [] })
      assert.deepEqual(await mark('7597401259993222420', 'https://www.tiktok.com/@a/video/7597401259993222420'), { ok: true, inserted: true })
      assert.deepEqual(await mark('7597401259993222420'), { ok: true, inserted: false })
      assert.deepEqual(await mark('abc'), { ok: false, reason: 'invalid_video' })
      assert.deepEqual(await read(['7597401259993222420', '7708368281052335381', 'xyz', null]), { ok: true, commented: ['7597401259993222420'] })
      const row = await one(db, `SELECT campaign_id, account_id, target_run_id, video_url FROM private.auto_tiktok_commented_videos`)
      assert.deepEqual([Number(row.campaign_id), Number(row.account_id), Number(row.target_run_id)], [CAMPAIGN, ACCOUNT, RUN])
      assert.match(row.video_url, /^https:/)
      const many = Array.from({ length: 501 }, (_, i) => String(10000000000 + i))
      assert.deepEqual(await read(many), { ok: false, reason: 'too_many_ids' })
    })
    await check('sổ video: lease sai / hết hạn / lượt đã đóng thì từ chối, không ghi', async () => {
      const mark = lease => asRole(db, 'aka_agent_desktop', `SELECT public.aka_agent_tiktok_comment_mark_v1($1, $2, $3, NULL) AS r`,
        [RUN, lease, '7708368281052335381']).then(r => r.r)
      assert.deepEqual(await mark(OTHER), { ok: false, reason: 'ownership_lost' })
      await seedRun(db, LEASE, { expired: true })
      assert.deepEqual(await mark(LEASE), { ok: false, reason: 'ownership_lost' })
      await seedRun(db, LEASE, { completed: true })
      assert.deepEqual(await mark(LEASE), { ok: false, reason: 'run_closed' })
      assert.equal((await one(db, `SELECT count(*)::int AS n FROM private.auto_tiktok_commented_videos WHERE video_id = '7708368281052335381'`)).n, 0)
    })
    await check('sổ tài khoản đã xét: ghi / đọc theo chiến dịch + tài khoản, quá 90 ngày coi như chưa xét, ghi lại làm mới mốc; lease sai từ chối', async () => {
      await seedRun(db, LEASE)
      const mark = (name, lease = LEASE) => asRole(db, 'aka_agent_desktop',
        `SELECT public.aka_agent_tiktok_seen_account_mark_v1($1, $2, $3) AS r`, [RUN, lease, name]).then(r => r.r)
      const read = (names, lease = LEASE) => asRole(db, 'aka_agent_desktop',
        `SELECT public.aka_agent_tiktok_seen_accounts_v1($1, $2, $3) AS r`, [RUN, lease, names]).then(r => r.r)
      assert.deepEqual(await read(['quan.an7', 'b_b']), { ok: true, seen: [] })
      assert.deepEqual(await mark('quan.an7'), { ok: true })
      assert.deepEqual(await mark('quan.an7'), { ok: true })
      assert.deepEqual(await mark('Hoa Hồng'), { ok: false, reason: 'invalid_username' })
      assert.deepEqual(await read(['quan.an7', 'b_b', 'KHÔNG HỢP LỆ', null]), { ok: true, seen: ['quan.an7'] })
      await db.query(`UPDATE private.auto_tiktok_seen_accounts SET seen_at = now() - interval '91 days' WHERE username = 'quan.an7'`)
      assert.deepEqual(await read(['quan.an7']), { ok: true, seen: [] })
      assert.deepEqual(await mark('quan.an7'), { ok: true })
      assert.deepEqual(await read(['quan.an7']), { ok: true, seen: ['quan.an7'] })
      const row = await one(db, `SELECT campaign_id, account_id, seen_at > now() - interval '1 minute' AS fresh FROM private.auto_tiktok_seen_accounts WHERE username = 'quan.an7'`)
      assert.deepEqual([Number(row.campaign_id), Number(row.account_id), row.fresh], [CAMPAIGN, ACCOUNT, true])
      const many = Array.from({ length: 201 }, (_, i) => `u${i}x`)
      assert.deepEqual(await read(many), { ok: false, reason: 'too_many_ids' })
      assert.deepEqual(await mark('b_b', OTHER), { ok: false, reason: 'ownership_lost' })
      assert.deepEqual(await read(['b_b'], OTHER), { ok: false, reason: 'ownership_lost' })
      await db.query(`DELETE FROM private.auto_tiktok_seen_accounts`)
    })
    await check('dọn sổ tài khoản đã xét quá 90 ngày, giữ sổ video', async () => {
      await db.query(`INSERT INTO private.auto_tiktok_seen_accounts (campaign_id, account_id, username, seen_at) VALUES
        (1, 1, 'cu', now() - interval '91 days'), (1, 1, 'moi', now() - interval '10 days')`)
      const r = await one(db, `SELECT public.aka_agent_tiktok_retention_v1() AS r`)
      assert.deepEqual(r.r, { seenAccounts: 1 })
      assert.equal((await one(db, `SELECT count(*)::int AS n FROM private.auto_tiktok_seen_accounts`)).n, 1)
      assert.ok((await one(db, `SELECT count(*)::int AS n FROM private.auto_tiktok_commented_videos`)).n >= 1)
    })
    await check('dữ liệu p3: loại chiến dịch tắt sẵn, mã thao tác delivery, block md5, mã lỗi + chính sách đủ, loại mẫu nội dung số kế tiếp', async () => {
      const act = await one(db, `SELECT * FROM public.auto_campaign_actions WHERE id = $1`, [V.ACTION_ID])
      assert.equal(act.is_active, false)
      assert.equal(act.flatform_type, 'tiktok')
      assert.deepEqual(act.limit_check_action_codes, [V.ACTION_CODES.comment])
      assert.equal(act.allow_multiple_accounts, true)
      const codes = (await db.query(`SELECT code, flatform_type, operation_class FROM public.auto_account_actions ORDER BY code`)).rows
      assert.deepEqual(codes.map(c => [c.code, c.flatform_type, c.operation_class]), [['tiktok_comment', 'tiktok', 'delivery'], ['tiktok_like', 'tiktok', 'delivery']])
      for (const block of V.BLOCKS) assert.equal((await one(db, `SELECT md5(code) AS m FROM public.auto_blocks WHERE name = $1`, [block.name])).m, block.md5)
      const errs = (await db.query(`SELECT error_code, public_code, error_class FROM public.auto_error ORDER BY public_code`)).rows
      assert.deepEqual(errs.map(e => e.public_code), V.ERRORS.map(e => e.public).sort())
      const pol = (await db.query(`SELECT p.error_code, s.code AS status, p.detail_mode, p.lock_action_codes, p.lock_minutes, p.login_effect, p.run_effect
        FROM public.auto_outcome_policies p LEFT JOIN public.auto_status s ON s.id = p.detail_status_id WHERE p.source = 'v758'`)).rows
      assert.equal(pol.length, V.ERRORS.length)
      const by = Object.fromEntries(pol.map(p => [p.error_code, p]))
      assert.equal(by.err_tiktok_target_not_found.status, 'campaign_detail_not_found')
      assert.equal(by.err_tiktok_comment_unknown.status, 'campaign_detail_failed')
      assert.equal(by.err_tiktok_challenge.login_effect, 'checkpoint')
      assert.equal(by.err_tiktok_logged_out.login_effect, 'logged_out')
      assert.deepEqual([by.err_tiktok_comment_rate_limited.lock_action_codes, by.err_tiktok_comment_rate_limited.lock_minutes], [['tiktok_comment'], 1440])
      assert.equal(by.err_tiktok_page_error.lock_minutes, 60)
      const ct = await one(db, `SELECT stt_by_type FROM public.aka_crm_status WHERE type = 'content_type' AND name = 'tiktok_comment'`)
      assert.equal(ct.stt_by_type, 7)
      const settings = (await db.query(`SELECT key FROM public.auto_system_settings WHERE key LIKE 'tiktok.%' ORDER BY key`)).rows.map(r => r.key)
      assert.deepEqual(settings, ['tiktok.campaigns', 'tiktok.comment_max_chars', 'tiktok.max_comments'])
      assert.equal((await one(db, `SELECT count(*)::int AS n FROM public.auto_elements WHERE category = 'tiktok'`)).n, V.ELEMENTS.length)
    })
    await check('gỡ p3 bị chặn khi còn chiến dịch TikTok', async () => {
      await db.query(`INSERT INTO public.auto_campaigns (id, action_id, account_id) VALUES (1, $1, 1)`, [V.ACTION_ID])
      await rejects(db, fs.readFileSync(path.join(__dirname, '../../migrations', `${V.NAMES.r3}.sql`), 'utf8'), /còn chiến dịch TikTok/)
      await db.query(`DELETE FROM public.auto_campaigns`)
    })
    await check('gỡ p2 bị chặn khi chưa gỡ p3; gỡ p1 bị chặn khi chưa gỡ p2', async () => {
      await rejects(db, V.sql.r2, /gỡ p3 trước/)
      await rejects(db, V.sql.r1, /gỡ p2 trước/)
    })
    await check('gỡ p3 → p2 → p1: thân hàm về đúng md5 production, quyền giữ nguyên, không còn đối tượng TikTok', async () => {
      await db.query(`INSERT INTO public.auto_account_action_status (account_id, action_code, is_disable, disabled_error_code) VALUES (1, 'tiktok_comment', true, 'err_tiktok_comment_rate_limited')`)
      await db.query(V.sql.r3)
      await db.query(V.sql.r2)
      await db.query(V.sql.r1)
      for (const [key, item] of Object.entries(V.LIVE)) {
        assert.equal(await md5Of(db, item.sig), V.LIVE_MD5[key], key)
        assert.equal(await aclOf(db, item.sig), liveAcl[key], `quyền ${key}`)
      }
      const left = await one(db, `SELECT
        (SELECT count(*) FROM pg_proc WHERE proname LIKE 'aka_agent_tiktok%')::int AS fns,
        (SELECT count(*) FROM pg_class WHERE relname LIKE 'auto_tiktok%')::int AS tables,
        (SELECT count(*) FROM public.auto_error WHERE error_code LIKE 'err_tiktok%')::int AS errs,
        (SELECT count(*) FROM public.auto_account_action_status)::int AS locks,
        (SELECT count(*) FROM public.aka_crm_status WHERE name = 'tiktok_comment')::int AS ct`)
      assert.deepEqual(left, { fns: 0, tables: 0, errs: 0, locks: 0, ct: 0 })
    })
    await check('apply lại p1 → p3 sau khi gỡ', async () => {
      await db.query(V.sql.p1)
      await db.query(V.sql.p2)
      await db.query(V.sql.p3)
      for (const [key, item] of Object.entries(V.LIVE)) assert.equal(await md5Of(db, item.sig), V.NEXT_MD5[key], key)
    })
    await check('file migration trong repo = bộ sinh', async () => {
      for (const [key, name] of Object.entries(V.NAMES)) {
        assert.equal(fs.readFileSync(path.join(__dirname, '../../migrations', `${name}.sql`), 'utf8'), V.sql[key], name)
      }
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
  console.log(`\n${passed} đạt, ${failed} hỏng`)
  if (failed) process.exit(1)
}
main().catch(error => { console.error(error); process.exit(1) })
