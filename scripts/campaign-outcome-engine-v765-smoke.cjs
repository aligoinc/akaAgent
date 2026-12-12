#!/usr/bin/env node
// V765: Zalo trả 114 "Tham số không hợp lệ" lúc gửi thì nói đúng nguyên nhân và dừng chiến dịch khi cả danh sách sai (docs/ZALO_114_CAUSE_V765.md).
//   Phần A: bản sao danh mục engine production (scripts/fixtures/engine-v2-facebook/engine-catalog-20261211.json + V759 + V764 + thân V762, hoặc
//           V765_CATALOG=<tệp của export-engine-catalog.cjs> đọc mới) chạy nguyên tệp migration / bản gỡ: kiểm trước khi chạy, so mọi mã × thao tác × nơi
//           chạy × pha, lint không thêm dòng, chạy lại bị chặn, gỡ trả đúng, gỡ rồi apply lại được.
//   Phần B: lõi engine thật (packages/campaign-engine) trên PostgreSQL 17 + Zalo giả: mỗi Zalo chỉ nhận đúng UID / mã nhóm của chính nó (UID và mã nhóm gắn
//           với Zalo đăng nhập), sai thì trả 114. Dựng lại các ca thật trước V765, sau V765 và sau khi gỡ.
// Không mạng, không dữ liệu khách. Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v765-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
const V765 = require('./build-v765-sql.cjs')
const V764 = require('./build-v764-sql.cjs')
const V762 = require('./build-v762-sql.cjs')
const V759 = require('./build-v759-sql.cjs')
const V727 = require('./build-v727-sql.cjs')
const V725 = require('./build-v725-sql.cjs')
const V698 = require('./build-v698-sql.cjs')
const V687 = require('./build-v687-sql.cjs')
const V677 = require('./build-v677-sql.cjs')
const V601 = require('./build-v601-sql.cjs')
const V581 = require('./build-v581-sql.cjs')
const chain = [499, 501, 503, 504, 505, 506, 507, 508, 509, 512, 515, 517, 527, 532].reduce((m, n) => ({ ...m, [n]: require(`./build-v${n}-sql.cjs`) }), {})

const PORT = Number(process.env.V765_TEST_PORT || 55765)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const FRESH = process.env.V765_CATALOG
const CATALOG = JSON.parse(FRESH ? fs.readFileSync(FRESH, 'utf8') : read('scripts/fixtures/engine-v2-facebook/engine-catalog-20261211.json'))
const SUPPORT = read('scripts/fixtures/zalo-114-cause/support-20261212.sql')
const { Z114, PERSON, OLD_NICK, OTHER_ACCOUNT, SELF, GROUP, PEOPLE, CODES, GROUP_OTHER_LOG } = V765
// Câu anh duyệt 12/12/2026, chép nguyên văn (không lấy từ bộ sinh) để bộ sinh đổi câu thì bài kiểm hỏng.
const TEXT = {
  person: 'Đây là một người, không phải nhóm Zalo (DAT05)',
  personStop: n => `Dừng sau ${n} data lỗi/thất bại liên tiếp (ngưỡng 4): Danh sách của chiến dịch là người, không phải nhóm Zalo (DAT05). Hãy chọn lại danh sách nhóm rồi bấm Tiếp tục.`,
  group: 'Nhóm này nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không gửi được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này (DAT04)',
  nick: 'Danh sách này quét lúc tài khoản đăng nhập Zalo khác nên Zalo hiện tại không gửi được (DAT06)',
  nickStop: n => `Dừng sau ${n} data lỗi/thất bại liên tiếp (ngưỡng 4): Danh sách này quét lúc tài khoản đăng nhập Zalo khác nên Zalo hiện tại không gửi được (DAT06). Hãy đăng nhập lại đúng Zalo đã quét danh sách, hoặc quét lại danh sách, rồi bấm Tiếp tục.`,
  self: 'Không gửi cho chính tài khoản đang gửi (DAT03)',
  old: 'Tham số không hợp lệ (Z114)'
}
TEXT.groupStop = n => `Dừng sau ${n} data lỗi/thất bại liên tiếp (ngưỡng 4): ${TEXT.group}`
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

const rolesSql = `DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$;
  REVOKE ALL ON FUNCTION ${V759.SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V759.SIG} TO service_role;
  REVOKE ALL ON FUNCTION ${V765.REPORT_SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V765.REPORT_SIG} TO service_role;
  GRANT EXECUTE ON FUNCTION ${V765.REPORT_SIG} TO aka_agent_chat_api; GRANT EXECUTE ON FUNCTION ${V765.REPORT_SIG} TO aka_agent_desktop`
const releaseSql = `${V765.RELEASE_OLD.trimEnd()}; REVOKE ALL ON FUNCTION ${V765.RELEASE_SIG} FROM PUBLIC`

// ---- Phần A ---------------------------------------------------------------------------------------------------------------------------
async function catalogPart() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v765-catalog-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    assert.equal(read(`migrations/${V765.NAME}.sql`), V765.migration, 'file migration = bản sinh')
    assert.equal(read(`migrations/${V765.ROLLBACK_NAME}.sql`), V765.rollback, 'file gỡ = bản sinh')
    await makeReplicaBuilder(CATALOG)(db)
    await db.query('SET check_function_bodies = off')
    await db.query('CREATE TABLE IF NOT EXISTS public.auto_system_statuses (code text PRIMARY KEY, report_group text)')
    await db.query(read('scripts/fixtures/engine-v2-media-network/policy-lint-view-20261130.sql'))
    await db.query(rolesSql)
    if (!FRESH) { await db.query(V759.migration); await db.query(V764.migration); await db.query(V762.REPORT.newDef) }
    await db.query(SUPPORT)
    await db.query(releaseSql)
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const body = async sig => md5(await val(`SELECT pg_get_functiondef('${sig}'::regprocedure)`))
    assert.equal(await body(V765.REPORT_SIG), V765.REPORT_OLD_MD5); assert.equal(await body(V765.RELEASE_SIG), V765.RELEASE_OLD_MD5)
    pass(`bản sao ${FRESH ? 'đọc mới từ production' : 'đọc 11/12/2026 + V759 + V764 + V762'}: report_v1 (${V765.REPORT_OLD_MD5}) và hàm trả data DAT04 (${V765.RELEASE_OLD_MD5}) đúng thân production`)

    const dump = async () => md5(JSON.stringify([
      (await db.query(`SELECT to_jsonb(e) - 'updated_at' r FROM public.auto_error e WHERE error_code NOT IN ('${PERSON}', '${OLD_NICK}') ORDER BY id`)).rows,
      (await db.query(`SELECT to_jsonb(p) - 'revision' - 'updated_at' - 'updated_by' r FROM public.auto_outcome_policies p WHERE source IS DISTINCT FROM '${V765.SOURCE}' ORDER BY id`)).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_outcome_signal_rules p ORDER BY id')).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_status p ORDER BY id')).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_system_settings p ORDER BY id')).rows]))
    const all0 = await dump()
    const refuse = async (setup, pattern) => {
      await db.query(`BEGIN; ${setup}`)
      await assert.rejects(db.query(V765.migration), pattern)
      await db.query('ROLLBACK')
    }
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V765.NAME}')`)
    await assert.rejects(db.query(V765.migration), /V765 đã có trong sổ migration/)
    await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    await db.query(V765.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.equal(await body(V765.REPORT_SIG), V765.REPORT_OLD_MD5, 'apply rồi ROLLBACK không đổi thân hàm')
    await refuse('DROP INDEX public.idx_zalo_groups_account_group_id', /thiếu chỉ mục/)
    await refuse('DROP FUNCTION private.aka_agent_uid_guard_norm(text)', /thiếu hàm của V679/)
    await refuse(`UPDATE public.auto_error SET public_code = 'DAT05' WHERE error_code = '${SELF}'`, /Đã có mã hoặc chính sách của V765/)
    await refuse(`GRANT EXECUTE ON FUNCTION ${V765.REPORT_SIG} TO PUBLIC`, /Chủ \/ quyền \/ cấu hình của public.aka_agent_engine_report_v1/)
    await refuse(`GRANT EXECUTE ON FUNCTION ${V765.RELEASE_SIG} TO PUBLIC`, /Chủ \/ quyền \/ cấu hình của private.aka_agent_uid_account_release/)
    assert.equal(await dump(), all0, 'các lần từ chối / ROLLBACK không đổi dữ liệu')
    pass('kiểm trước khi chạy: đã có trong sổ / thiếu chỉ mục / thiếu hàm / mã DAT05 đã dùng / quyền hàm khác thì từ chối, không đổi gì')

    const matrix = async () => new Map((await db.query(`SELECT e.error_code || '|' || a.code || '|' || rt.t || '|' || ph.p AS k,
        md5((public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' - 'policy_ids')::text) AS h
        FROM public.auto_error e CROSS JOIN public.auto_account_actions a CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t)
       CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p) WHERE e.is_active AND NOT e.is_delete`)).rows.map(r => [r.k, r.h]))
    const matrix0 = await matrix()
    const lint = async () => (await db.query('SELECT issue, subject FROM public.aka_agent_engine_policy_lint ORDER BY 1, 2')).rows
    const lint0 = await lint()
    const t0 = Date.now()
    await db.query(V765.migration)
    const applyMs = Date.now() - t0
    const checkApplied = async () => {
      assert.equal(await body(V765.REPORT_SIG), V765.REPORT_NEW_MD5); assert.equal(await body(V765.RELEASE_SIG), V765.RELEASE_NEW_MD5)
      assert.equal(await dump(), all0, 'mã, chính sách khác, luật, trạng thái, thiết lập giữ nguyên')
      assert.deepEqual(await lint(), lint0, 'lint không đổi')
    }
    await checkApplied()
    const matrix1 = await matrix()
    const diff = [...matrix0].filter(([k, h]) => matrix1.get(k) !== h).map(([k]) => k)
    assert.equal(diff.length, 9, diff.join(', '))
    assert.ok(diff.every(k => k.startsWith(`${OTHER_ACCOUNT}|${GROUP}|`)), diff.join(', '))
    const actions = Number(await val('SELECT count(*) FROM public.auto_account_actions'))
    assert.equal(matrix1.size - matrix0.size, 2 * actions * 9, 'chỉ thêm hai mã mới')
    for (const role of ['anon', 'authenticated', 'service_role', 'aka_agent_chat_api', 'aka_agent_desktop']) {
      assert.equal(await val(`SELECT has_function_privilege('${role}', '${V765.HELPER_SIG}', 'EXECUTE')`), false, role)
    }
    // Thao tác không phát hai mã mới: dòng chung của mã, không cộng chuỗi, không dừng.
    for (const [code, action] of [[PERSON, 'zalo_message_friend'], [OLD_NICK, GROUP], [OLD_NICK, 'zalo_tag_contact']]) {
      const p = await val('SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, NULL, $3, $4)', [code, action, 'fly', 'after_send'])
      assert.deepEqual([p.target_streak_effect, p.streak_threshold ?? null, p.campaign_effect, p.quota_effect], ['ignore', null, 'none', 'no_count'], `${code} × ${action}`)
    }
    const old = (await db.query(`SELECT error_code, public_code, zalo_error_codes, noti_campaign, noti_running_process FROM public.auto_error WHERE error_code = ANY($1) ORDER BY public_code`, [[PERSON, OLD_NICK]])).rows
    assert.deepEqual(old.map(r => [r.public_code, r.zalo_error_codes, r.noti_campaign, r.noti_running_process]), [['DAT05', [], null, null], ['DAT06', [], null, null]], 'bộ chạy cũ không khớp được hai mã mới')
    await assert.rejects(db.query(V765.migration), /Đã có mã hoặc chính sách của V765/)
    await db.query('ROLLBACK')
    pass(`apply thật (${applyMs} ms): so ${matrix0.size} tổ hợp mã × thao tác × nơi chạy × pha, chỉ DAT04 × nhắn nhóm đổi, thêm DAT05 / DAT06; lint (${lint0.length} dòng) không thêm; hàm tra không ai gọi được từ ngoài; chạy lại bị chặn`)

    await db.query(V765.rollback)
    assert.equal(await body(V765.REPORT_SIG), V765.REPORT_OLD_MD5); assert.equal(await body(V765.RELEASE_SIG), V765.RELEASE_OLD_MD5)
    assert.equal(await dump(), all0, 'gỡ trả mọi dữ liệu như trước')
    assert.deepEqual(await matrix(), matrix0, 'gỡ trả mọi chính sách như trước')
    assert.equal(await val(`SELECT to_regprocedure('${V765.HELPER_SIG}') IS NULL`), true)
    await assert.rejects(db.query(V765.rollback), /không phải bản V765/)
    await db.query('ROLLBACK')
    await db.query(V765.migration)
    await checkApplied()
    assert.deepEqual(await matrix(), matrix1, 'apply lại ra đúng chính sách lần đầu')
    pass('bản gỡ trả đúng hai thân hàm, chính sách và mã; gỡ lần hai bị từ chối; apply lại sau khi gỡ được')
  } finally { await db.end().catch(() => {}); stop() }
}

// ---- Phần B ---------------------------------------------------------------------------------------------------------------------------
async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-v765-'))
  const tsc = require.resolve('typescript/bin/tsc', { paths: [ROOT] })
  const r = spawnSync(process.execPath, [tsc, '-p', path.join(ROOT, 'packages/campaign-engine/tsconfig.json'), '--outDir', out], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('tsc: ' + (r.stdout || r.stderr))
  fs.writeFileSync(path.join(out, 'package.json'), '{"type":"module"}')
  return import(pathToFileURL(path.join(out, 'index.js')).href)
}

const HEARTBEAT_MS = 61000
const testClock = () => ({
  now: () => Date.now(),
  sleep: (ms, signal) => new Promise(resolve => {
    if (signal?.aborted) return resolve(false)
    if (ms === HEARTBEAT_MS) return signal?.addEventListener('abort', () => resolve(false), { once: true })
    setImmediate(() => resolve(!signal?.aborted))
  })
})

async function enginePart(E) {
  const { connect, stop } = startCluster({ port: PORT + 1, label: 'aka-v765-engine-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    // Chuỗi như bài kiểm V764, thêm V764 + V762 (thân hàm như production đọc 12/12/2026).
    await buildFixture(db, [])
    await db.query(V495)
    await db.query(chain[499].migration)
    await db.query(read('migrations/migration_v500_zalo_error_policies.sql'))
    await db.query('CREATE TABLE public.org_staff (id bigint PRIMARY KEY, organization_id bigint, max_running_zalo_web_accounts integer)')
    for (const n of [501, 503, 504, 505, 506, 507, 508, 509, 512, 515]) await db.query(chain[n].migration)
    await db.query(`CREATE SCHEMA cron;
      CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text NOT NULL, command text NOT NULL, active boolean NOT NULL DEFAULT true);
      CREATE FUNCTION cron.schedule(job_name text, schedule text, command text) RETURNS bigint LANGUAGE sql AS $$
        INSERT INTO cron.job (jobname, schedule, command) VALUES (job_name, schedule, command)
        ON CONFLICT (jobname) DO UPDATE SET schedule = EXCLUDED.schedule, command = EXCLUDED.command RETURNING jobid $$;
      CREATE FUNCTION cron.unschedule(job_id bigint) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobid = job_id RETURNING true $$;`)
    for (const n of [517, 527, 532]) await db.query(chain[n].migration)
    await db.query(V581.migration)
    await db.query(V601.migration)
    await db.query(V677.migration)
    const V679_TEXT = 'Người nhận nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không gửi được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này'
    await db.query(`UPDATE public.auto_outcome_policies SET target_effect = 'hold', log_template = '${V679_TEXT}', campaign_note_template = '${V679_TEXT}'
      WHERE error_code = '${OTHER_ACCOUNT}' AND action_code IS NULL`)
    await db.query('SET check_function_bodies = off')
    await db.query(V687.REPORT_NEW_DEF)
    await db.query(V687.NEW)
    const cut = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to))
    await db.query(cut(V698.migration, 'INSERT INTO public.auto_error', 'CREATE OR REPLACE FUNCTION'))
    await db.query(V698.NEW); await db.query(V698.REPORT_NEW_DEF)
    await db.query(V725.POLICY_SQL)
    await db.query(V727.POLICY_SQL)
    await db.query(cut(V759.migration, 'INSERT INTO public.auto_error', 'CREATE OR REPLACE FUNCTION'))
    await db.query(V759.NEW); await db.query(V759.HELPER)
    await db.query('ALTER TABLE public.auto_outcome_policies ADD COLUMN IF NOT EXISTS streak_after_delivery text')
    await db.query(V764.POLICY_SQL); await db.query(V764.ERROR_SQL)
    await db.query(V762.REPORT.newDef); await db.query(V762.WAIT.newDef)
    await db.query(SUPPORT)
    await db.query(releaseSql)
    // Nguyên văn production (pg_get_triggerdef).
    await db.query(`CREATE TRIGGER trg_aka_agent_uid_account_release AFTER UPDATE OF account_id ON public.auto_campaigns FOR EACH ROW
      WHEN ((old.account_id IS DISTINCT FROM new.account_id)) EXECUTE FUNCTION private.aka_agent_uid_account_release()`)
    const rows = async (sql, args = []) => (await db.query(sql, args)).rows
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const rpc = async (sql, args) => (await db.query(sql, args)).rows[0].r
    const fnMd5 = async sig => md5(await val(`SELECT pg_get_functiondef('${sig}'::regprocedure)`))
    assert.equal(await fnMd5(V765.REPORT_SIG), V765.REPORT_OLD_MD5); assert.equal(await fnMd5(V765.RELEASE_SIG), V765.RELEASE_OLD_MD5)

    const data = {
      claimTarget: ctx => rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      claimBatch: ctx => rpc('SELECT public.aka_agent_engine_claim_batch_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      markSending: (id, tok, action, step) => rpc('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4) AS r', [id, tok, action, step]),
      report: (id, tok, outcomes, final) => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, false) AS r', [id, tok, JSON.stringify(outcomes), final]),
      reportBatch: (tok, items, size, stopped) => rpc('SELECT public.aka_agent_engine_report_batch_v1($1, $2::jsonb, $3, $4) AS r', [tok, JSON.stringify(items), size, stopped]),
      heartbeat: (acc, tok) => rpc('SELECT public.aka_agent_engine_heartbeat_v1($1, $2) AS r', [acc, tok]),
      release: (acc, tok) => rpc('SELECT public.aka_agent_engine_release_v1($1, $2) AS r', [acc, tok])
    }
    const STAFF = 9765, STAFF2 = 9766, ORG = 765, OTHER_STAFF = 9767, OTHER_ORG = 766
    for (const [org, staff] of [[ORG, STAFF], [ORG, STAFF2], [OTHER_ORG, OTHER_STAFF]]) {
      await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [org])
      await db.query('INSERT INTO public.org_staff(id, organization_id) VALUES ($1, $2)', [staff, org])
    }
    let nextId = 765000
    // ---- Thế giới Zalo giả: mỗi nick nhìn mỗi người / nhóm bằng một mã riêng ------------------------------------------------------------------
    /** UID của người thứ i nhìn từ nick n; mã nhóm thứ i nhìn từ nick n; UID của chính nick n. Đều 18–19 chữ số như Zalo. */
    const person = (n, i) => `7${String(n).padStart(5, '0')}1${String(i).padStart(12, '0')}`
    const group = (n, i) => `5${String(n).padStart(5, '0')}2${String(i).padStart(12, '0')}`
    const self = n => `6${String(n).padStart(5, '0')}3000000000000`
    let nextNick = 0
    const nick = new Map()
    const login = async (account, n, { fly = false } = {}) => {
      nick.set(account, n)
      if (fly) {
        const za = await val(`INSERT INTO public.chat_zalo_account(zalo_id) VALUES ($1) ON CONFLICT (zalo_id) DO UPDATE SET zalo_id = EXCLUDED.zalo_id RETURNING id`, [self(n)])
        await db.query(`INSERT INTO public.chat_zalo_account_organization(chat_zalo_account_id, organization_id, auto_account_id) VALUES ($1, $2, $3)
          ON CONFLICT (auto_account_id) DO UPDATE SET chat_zalo_account_id = EXCLUDED.chat_zalo_account_id`, [za, ORG, account])
      } else {
        const za = await val(`INSERT INTO public.zalo_accounts(zalo_uid) VALUES ($1) ON CONFLICT (zalo_uid) DO UPDATE SET zalo_uid = EXCLUDED.zalo_uid RETURNING id`, [self(n)])
        await db.query('UPDATE public.auto_accounts SET zalo_account_id = $2 WHERE id = $1', [account, za])
      }
    }
    const makeAccount = async ({ staff = STAFF, org = ORG, n = ++nextNick, fly = false } = {}) => {
      const account = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, $4)`, [account, staff, org, fly])
      await login(account, n, { fly })
      return account
    }
    /** Quét: ghi danh bạ / danh sách nhóm của tài khoản bằng nick đang đăng nhập, trả mã theo nick đó. */
    const scan = async (account, kind, from, to) => {
      const n = nick.get(account), uids = []
      for (let i = from; i <= to; i++) {
        const uid = kind === 'group' ? group(n, i) : person(n, i)
        await db.query(kind === 'group' ? 'INSERT INTO public.zalo_groups(account_id, zalo_group_id) VALUES ($1, $2)' : 'INSERT INTO public.zalo_users(account_id, zalo_uid) VALUES ($1, $2)', [account, uid])
        uids.push(uid)
      }
      return uids
    }
    const makeCampaign = async (account, actionId, uids, { extra = {}, phones = false } = {}) => {
      const campaign = ++nextId, ids = []
      const staff = Number(await val('SELECT staff_id FROM public.auto_accounts WHERE id = $1', [account])), org = Number(await val('SELECT organization_id FROM public.auto_accounts WHERE id = $1', [account]))
      const extraSettings = { enableMessage: true, ...extra }
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content,
        extra_settings, images) OVERRIDING SYSTEM VALUE VALUES ($1, 'Chiến dịch', $2, $3, 'chờ xử lý', now() - interval '1 minute', false,
        $4, $5, 'Chào bạn', $6::jsonb, '[]'::jsonb)`, [campaign, actionId, account, staff, org, JSON.stringify(extraSettings)])
      for (const [i, uid] of uids.entries()) {
        const id = ++nextId
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, ${phones ? 'phone' : 'uid'}, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, $3, $4, 'chờ xử lý', false)`, [id, campaign, `Data ${i + 1}`, uid])
        ids.push(id)
      }
      return { campaign, actionId, ids, staff, extra: extraSettings }
    }
    const delivered = new Map()
    /** Chạy một lượt bằng lõi thật. b.core: cổng có ownZaloUid / uidBelongsToOtherAccount như bản app mới (mặc định: bản cũ chưa có). b.phoneUid: SĐT → UID. */
    const run = async (c, b = {}) => {
      const account = Number(await val('SELECT account_id FROM public.auto_campaigns WHERE id = $1', [c.campaign]))
      const n = nick.get(account), calls = [], lines = []
      const valid = uid => {
        const id = String(uid)
        return (id.startsWith(`7${String(n).padStart(5, '0')}1`) || id.startsWith(`5${String(n).padStart(5, '0')}2`)) && !(b.broken?.(id))
      }
      const invalid = op => E.zaloPortErrorFrom(Object.assign(new Error('Tham số không hợp lệ'), { code: 114 }), { operation: op, answered: true })
      const send = (kind, uid) => {
        calls.push(`${kind}:${uid}`)
        if (!valid(uid)) throw invalid('send')
        if (kind === 'text') delivered.set(`${c.campaign}:${uid}`, (delivered.get(`${c.campaign}:${uid}`) ?? 0) + 1)
      }
      const port = {
        findUser: async (_ctx, phone) => E.normalizeZaloFoundUser({ userId: b.phoneUid(phone), display_name: 'Lan', zalo_name: 'Lan', ...(b.noGlobalId ? {} : { globalId: `g-${phone}` }) }),
        phoneSearchLimitScope: async () => null, saveFoundUser: async () => {},
        getUserProfile: async (_ctx, uid) => (valid(uid) || uid === self(n) || b.profile?.(uid) ? E.normalizeZaloFoundUser({ userId: uid, display_name: 'Lan', zalo_name: 'Lan', globalId: `g-${uid}` }) : null),
        saveResolvedProfile: async () => {}, isOptedOut: async () => false, prepareOptOutLink: async () => ({ id: 'x', isOptedOut: false }),
        takeContentIndex: async () => 0, businessNow: async () => new Date(),
        sendText: async (_ctx, uid) => { send('text', uid); return { response: { msgId: 'mt' }, msgId: 'mt' } },
        prepareMedia: async () => [], sendMedia: async () => { throw new Error('không có tệp') },
        sendFriendRequest: async (_ctx, uid) => { send('friend', uid); return {} },
        friendStatus: async () => null, friendRequestStatus: async () => null, rewriteMessage: async (_ctx, content) => content,
        applyLabel: async () => ({ kind: 'applied', labelText: null }), mirrorLabel: async () => {}, changeAlias: async () => '', applyAkaBizTags: async () => 1,
        forwardMessage: async (_ctx, input) => {
          calls.push(`forward:${input.threadIds.length}`)
          return { response: { ok: true }, results: input.threadIds.map(id => (valid(id) ? { threadId: id, ok: true } : { threadId: id, ok: false, errorCode: '114', errorMessage: 'Tham số không hợp lệ' })) }
        },
        ...(b.core ? {
          ownZaloUid: async () => self(n),
          uidBelongsToOtherAccount: async (_ctx, uid) => Number(await val(`SELECT count(*) FROM public.zalo_users z WHERE z.zalo_uid = $1 AND z.account_id = $2`, [uid, account])) === 0
            && Number(await val('SELECT count(*) FROM public.zalo_users z WHERE z.zalo_uid = $1', [uid])) > 0
        } : {})
      }
      const core = { id: c.campaign, actionId: c.actionId, accountId: account, content: 'Chào bạn', extraSettings: c.extra, images: [], dataTargetSourceMode: null }
      const type = E.zaloCampaignType(c.actionId)
      const batch = type.buildBatch?.(core, port, { sleepBetweenBatchesSeconds: 0, readTimeoutMs: 5000, mediaTimeoutMs: 5000, sendTimeoutMs: 5000 })
      await E.runUnit({ data, journal: new E.MemoryJournal(), clock: testClock(), events: { progress: l => lines.push(l.text), trace: () => {} } }, {
        runnerId: `${b.runtime ?? 'desktop'}:v765`, runtimeTarget: b.runtime ?? 'desktop', staffId: c.staff, accountId: account, campaignId: c.campaign, actionId: c.actionId,
        campaignName: 'Chiến dịch', accountName: 'Zalo', campaignNote: null, targetLabel: type.targetLabel,
        actionName: code => type.actionNames[code] ?? code, ...type.claimPlan(core), ...(batch ? { batch } : {}),
        buildSteps: () => type.buildSteps(core, port, { account: { id: account, name: 'Zalo' } }),
        validateCampaign: () => type.validate?.(core, { zaloWeb: false }) ?? [],
        onNoTarget: async info => rpc('SELECT public.aka_agent_engine_finish_campaign_v2($1, $2, NULL) AS r', [account, info.leaseToken]),
        pacing: { fullSeconds: 0 }, stepTimeoutMs: 5000, heartbeatMs: HEARTBEAT_MS, retry: { callTimeoutMs: 5000, backoffMs: [5, 10] }
      }, new AbortController().signal)
      const camp = (await rows('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [c.campaign]))[0]
      return {
        calls, lines, status: camp.status, note: camp.note,
        st: (await rows('SELECT status FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [c.campaign])).map(x => x.status),
        notes: (await rows('SELECT note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [c.campaign])).map(x => x.note),
        details: (await rows('SELECT action_code, status, error_code, counts_toward_limit, log, policy_snapshot FROM public.auto_campaign_details WHERE campaign_id = $1 ORDER BY id', [c.campaign])),
        used: Number(await val('SELECT coalesce(sum(count_action_in_day), 0) FROM public.auto_account_action_status WHERE account_id = $1', [account])),
        streak: Number(await val('SELECT coalesce((SELECT count_consecutive_bad_targets FROM public.auto_campaign_error_state WHERE campaign_id = $1), 0)', [c.campaign])),
        accountStatus: await val('SELECT status FROM public.auto_accounts WHERE id = $1', [account])
      }
    }
    const resume = c => db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL WHERE id = $1`, [c.campaign])
    const D = 'hoàn thành', W = 'chờ xử lý', H = 'tạm dừng'
    const times = (n, x) => Array(n).fill(x)
    const fails = (r, code, log, n, label) => {
      const bad = r.details.filter(d => d.error_code !== null)
      assert.deepEqual(bad.map(d => [d.status, d.error_code, d.log, d.counts_toward_limit]), times(n, ['thất bại', code, log, false]), `${label}: ${r.lines.join('\n')}`)
    }
    const show = (label, r) => console.log(`     ${label}: chiến dịch "${r.status}"${r.note ? `, ghi chú "${r.note}"` : ''}; tiến trình: ${r.lines.filter(l => /⚠️|⏸|❌/.test(l)).slice(-2).join(' | ')}`)

    // ---- Các ca thật ---------------------------------------------------------------------------------------------------------------------
    /** Đổi loại chiến dịch trên Web mà giữ danh sách người cũ (ca 573 lượt và ca 104 lượt). */
    const personCase = async (n = 8, opts = {}) => {
      const owner = await makeAccount({ staff: opts.ownerStaff ?? STAFF }), sender = await makeAccount()
      const people = await scan(owner, 'person', 1, n)
      if (opts.deletedOwner) await db.query('UPDATE public.auto_accounts SET is_delete = true WHERE id = $1', [owner])
      return { sender, people, c: await makeCampaign(sender, GROUP, people, opts) }
    }
    /** Đổi tài khoản mà giữ danh sách nhóm cũ (ca 27 lượt). */
    const groupCase = async (n = 8, opts = {}) => {
      const owner = await makeAccount({ staff: opts.ownerStaff ?? STAFF }), sender = await makeAccount(), third = await makeAccount()
      return { owner, sender, third, c: await makeCampaign(sender, GROUP, await scan(owner, 'group', 1, n), opts) }
    }
    /** Tài khoản đăng nhập sang Zalo khác sau khi quét danh sách (ca 222 lượt). */
    const nickCase = async (n = 8, opts = {}) => {
      const account = await makeAccount({ fly: opts.fly })
      const first = nick.get(account)
      const c = await makeCampaign(account, opts.action ?? 'zalo_message_group_member', await scan(account, 'person', 1, n), opts)
      await login(account, ++nextNick, { fly: opts.fly })
      return { account, first, c }
    }
    const before = async label => {
      const p = await run((await personCase()).c), g = await run((await groupCase()).c), k = await run((await nickCase()).c)
      for (const [name, r] of [['người', p], ['nhóm khác', g], ['đổi Zalo', k]]) {
        assert.deepEqual([r.status, r.note, r.st, r.streak], [D, null, times(8, D), 0], `${label} ${name}: ${r.lines.join('\n')}`)
        fails(r, Z114, TEXT.old, 8, `${label} ${name}`)
      }
      show(label, p)
    }
    await before('trước V765')
    pass('trước V765 (dựng lại ba ca thật): danh sách sai thì cả 8 data hỏng và bị đóng, không dừng, chiến dịch "hoàn thành", câu "Tham số không hợp lệ (Z114)"')

    await db.query(V765.migration)
    assert.equal(await fnMd5(V765.REPORT_SIG), V765.REPORT_NEW_MD5); assert.equal(await fnMd5(V765.RELEASE_SIG), V765.RELEASE_NEW_MD5)
    pass('apply nguyên tệp migration trên DB có đủ chuỗi engine')

    // 1. Nhắn nhóm bằng danh sách người.
    const p1 = await personCase(8)
    const r1 = await run(p1.c)
    assert.deepEqual([r1.status, r1.note, r1.st, r1.used, r1.streak, r1.accountStatus], [H, TEXT.personStop(4), [...times(4, D), ...times(4, W)], 0, 4, W], r1.lines.join('\n'))
    fails(r1, PERSON, TEXT.person, 4, 'người')
    assert.deepEqual(r1.notes.slice(0, 4), times(4, TEXT.person))
    assert.equal(r1.details[0].policy_snapshot.v2.matchedBy, 'v765_114_cause')
    assert.ok(r1.lines.includes(`❌ Nhắn tin vào nhóm "Data 1": ${TEXT.person}`) || r1.lines.some(l => l.startsWith('❌') && l.endsWith(`"Data 1": ${TEXT.person}`)), r1.lines.join('\n'))
    show('nhắn nhóm bằng danh sách người', r1)
    for (const opts of [{ deletedOwner: true }, { ownerStaff: STAFF2 }]) {
      const r = await run((await personCase(5, opts)).c)
      assert.deepEqual([r.status, r.note], [H, TEXT.personStop(4)], `${JSON.stringify(opts)}: ${r.lines.join('\n')}`)
    }
    // Danh bạ của chính tài khoản gửi (đổi loại "bạn bè" → "nhóm", không đổi tài khoản), UID có đuôi _0 hoặc dính khoảng trắng.
    const own = await makeAccount(), friends = await scan(own, 'person', 1, 5)
    await db.query(`UPDATE public.zalo_users SET zalo_uid = zalo_uid || '_0' WHERE account_id = $1 AND zalo_uid = $2`, [own, friends[1]])
    const r1b = await run(await makeCampaign(own, GROUP, [friends[0], friends[1], `${friends[2]}​`, `${friends[3]}_0`, friends[4]]), { broken: () => true })
    assert.deepEqual([r1b.status, r1b.note, r1b.st], [H, TEXT.personStop(4), [...times(4, D), W]], r1b.lines.join('\n'))
    pass(`nhắn nhóm bằng danh sách người (của tài khoản khác, tài khoản đã xoá, nhân viên khác, chính mình): dừng sau 4 data, data sau còn nguyên, không tính lượt; ghi chú "${r1.note}"`)
    // Khách bấm Tiếp tục mà chưa sửa: thêm 1 data là dừng; chọn lại danh sách nhóm đúng thì chạy hết, bộ đếm về 0.
    await resume(p1.c)
    const r1c = await run(p1.c)
    assert.deepEqual([r1c.status, r1c.note, r1c.st], [H, TEXT.personStop(5), [...times(5, D), ...times(3, W)]])
    const groupsOk = await scan(p1.sender, 'group', 1, 3)
    for (const [i, uid] of groupsOk.entries()) await db.query('UPDATE public.auto_campaign_input_data SET uid = $2 WHERE id = $1', [p1.c.ids[5 + i], uid])
    await resume(p1.c)
    const r1d = await run(p1.c)
    assert.deepEqual([r1d.status, r1d.st, r1d.streak, r1d.used], [D, times(8, D), 0, 3], r1d.lines.join('\n'))
    pass('bấm Tiếp tục mà chưa sửa thì thêm 1 data là dừng lại; chọn lại đúng nhóm rồi Tiếp tục thì chạy hết, bộ đếm về 0')

    // 2. Danh sách nhóm của tài khoản khác: giữ data; đổi đúng tài khoản thì tự về hàng đợi.
    const g1 = await groupCase(8)
    const r2 = await run(g1.c)
    assert.deepEqual([r2.status, r2.note, r2.st, r2.used], [H, TEXT.groupStop(4), [...times(4, H), ...times(4, W)], 0], r2.lines.join('\n'))
    fails(r2, OTHER_ACCOUNT, TEXT.group, 4, 'nhóm khác')
    show('nhắn nhóm bằng danh sách nhóm của tài khoản khác', r2)
    const held = () => rows('SELECT status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [g1.c.campaign]).then(x => x.map(y => y.status))
    await db.query('UPDATE public.auto_campaigns SET account_id = $2 WHERE id = $1', [g1.c.campaign, g1.third])
    assert.deepEqual(await held(), [...times(4, H), ...times(4, W)], 'đổi sang tài khoản cũng không có nhóm: vẫn giữ')
    await db.query('UPDATE public.auto_campaigns SET account_id = $2 WHERE id = $1', [g1.c.campaign, g1.owner])
    assert.deepEqual(await held(), times(8, W), 'đổi về tài khoản đã quét: data giữ tự về hàng đợi')
    await resume(g1.c)
    const r2b = await run(g1.c)
    assert.deepEqual([r2b.status, r2b.st, r2b.calls.length], [D, times(8, D), 8], r2b.lines.join('\n'))
    pass(`danh sách nhóm của tài khoản khác: dừng sau 4 data, data được giữ; đổi về đúng tài khoản thì cả 8 nhóm gửi được; ghi chú "${r2.note}"`)
    const r2d = await run((await groupCase(5, { ownerStaff: STAFF2 })).c)
    assert.deepEqual([r2d.status, r2d.note, r2d.st], [H, TEXT.groupStop(4), [...times(4, H), W]], 'nhóm của nhân viên khác cùng tổ chức')
    // V679 cho danh sách người không đổi.
    const pOwner = await makeAccount(), pSender = await makeAccount()
    const pc = await makeCampaign(pSender, 'zalo_message_group_member', await scan(pOwner, 'person', 1, 5))
    const r2c = await run(pc, { core: true })
    assert.deepEqual([r2c.status, r2c.st], [H, [...times(4, H), W]], r2c.lines.join('\n'))
    assert.ok(r2c.details.every(d => d.error_code === OTHER_ACCOUNT && d.log.startsWith('Người nhận nằm trong danh sách')), 'câu của nhắn người giữ nguyên')
    await db.query('UPDATE public.auto_campaigns SET account_id = $2 WHERE id = $1', [pc.campaign, pOwner])
    assert.deepEqual((await rows('SELECT status FROM public.auto_campaign_input_data WHERE campaign_id = $1', [pc.campaign])).map(x => x.status), times(5, W))
    pass('nhắn thành viên nhóm bằng UID của tài khoản khác (DAT04 của lõi) và việc tự trả data khi đổi tài khoản: như trước')

    // 3. Tài khoản đăng nhập sang Zalo khác sau khi quét.
    for (const opts of [{}, { fly: true }, { action: 'zalo_message_remarketing_customer' }, { action: 'zalo_message_friend' }, { extra: { enableMessage: false, enableAddFriend: true } }]) {
      const k = await nickCase(8, opts)
      for (const b of [{ core: true, runtime: opts.fly ? 'fly' : 'desktop' }]) {
        const r = await run(k.c, b)
        assert.deepEqual([r.status, r.note, r.st, r.used, r.streak], [H, TEXT.nickStop(4), times(8, W), 0, 4], `${JSON.stringify(opts)}: ${r.lines.join('\n')}`)
        fails(r, OLD_NICK, TEXT.nick, 4, JSON.stringify(opts))
        assert.equal(r.calls.length, 4, 'mỗi data chỉ gọi Zalo một lần, không thử tiếp bước sau')
        if (!Object.keys(opts).length) show('tài khoản đã đăng nhập Zalo khác', r)
      }
      // Đăng nhập lại đúng Zalo rồi Tiếp tục: gửi đủ, không ai nhận hai lần.
      await login(k.account, k.first, { fly: opts.fly })
      await resume(k.c)
      const again = await run(k.c, { core: true, runtime: opts.fly ? 'fly' : 'desktop' })
      assert.deepEqual([again.status, again.st, again.streak, again.used], [D, times(8, D), 0, 8], `${JSON.stringify(opts)}: ${again.lines.join('\n')}`)
    }
    assert.ok([...delivered.values()].every(n => n === 1), 'không người nhận nào có hai tin của cùng chiến dịch')
    pass('tài khoản đăng nhập sang Zalo khác (Desktop, Fly; thành viên nhóm, khách cũ, bạn bè, chỉ kết bạn): dừng sau 4 data, cả 8 data còn nguyên; đăng nhập lại đúng Zalo rồi Tiếp tục thì gửi đủ, không gửi trùng')
    // Còn ít hơn 4 data: lượt sau thử lại rồi cũng dừng, không chạy vòng mãi.
    const few = await nickCase(2)
    const f1 = await run(few.c), f2 = await run(few.c)
    assert.deepEqual([f1.status, f1.st, f1.streak, f2.status, f2.note, f2.st], [W, [W, W], 2, H, TEXT.nickStop(4), [W, W]], [...f1.lines, ...f2.lines].join('\n'))
    // Danh sách lẫn người cũ và người quét bằng Zalo hiện tại: người mới vẫn nhận tin, người cũ ở lại hàng đợi rồi dừng.
    const mix = await nickCase(3)
    const fresh = await scan(mix.account, 'person', 50, 52)
    for (const uid of fresh) await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, uid, status, is_delete) OVERRIDING SYSTEM VALUE VALUES ($1, $2, 'Mới', $3, 'chờ xử lý', false)`, [++nextId, mix.c.campaign, uid])
    let m = await run(mix.c), rounds = 1
    while (m.status === W && rounds < 6) { m = await run(mix.c); rounds++ }
    assert.deepEqual([m.status, m.note, m.st], [H, TEXT.nickStop(4), [...times(3, W), ...times(3, D)]], m.lines.join('\n'))
    assert.ok(fresh.every(uid => delivered.get(`${mix.c.campaign}:${uid}`) === 1))
    pass(`còn 2 data cũng dừng ở lượt thứ hai; danh sách lẫn cũ và mới: người mới nhận đúng một tin, người cũ ở lại hàng đợi, dừng sau ${rounds} lượt`)

    // 4. Người nhận là chính mình.
    const selfAcc = await makeAccount(), list = await scan(selfAcc, 'person', 1, 5)
    list.splice(2, 0, self(nick.get(selfAcc)))
    await db.query('INSERT INTO public.zalo_users(account_id, zalo_uid) VALUES ($1, $2)', [selfAcc, list[2]])
    const r4 = await run(await makeCampaign(selfAcc, 'zalo_message_group_member', list))
    assert.deepEqual([r4.status, r4.note, r4.st, r4.streak, r4.used], [D, null, times(6, D), 0, 5], r4.lines.join('\n'))
    fails(r4, SELF, TEXT.self, 1, 'chính mình')
    for (const fly of [false, true]) {
      const phoneAcc = await makeAccount({ fly }), n = nick.get(phoneAcc)
      const r = await run(await makeCampaign(phoneAcc, 'zalo_message_phone', ['0912000001', '0912000002', '0912000003'], { phones: true }),
        { core: true, runtime: fly ? 'fly' : 'desktop', phoneUid: phone => (phone === '0912000002' ? self(n) : person(n, Number(phone.slice(-2)))) })
      assert.deepEqual([r.status, r.st], [D, times(3, D)], r.lines.join('\n'))
      fails(r, SELF, TEXT.self, 1, `SĐT của mình (fly ${fly})`)
    }
    pass('người nhận là chính tài khoản đang gửi (theo UID ở bản app cũ, theo SĐT, tài khoản Desktop và Fly): ghi "Không gửi cho chính tài khoản đang gửi (DAT03)", chạy tiếp, chiến dịch hoàn thành')

    // 5. Không rõ nguyên nhân: giữ Z114, không dừng.
    const keep = async (label, c, b, n) => {
      const r = await run(c, b)
      assert.deepEqual([r.status, r.note, r.streak], [D, null, 0], `${label}: ${r.lines.join('\n')}`)
      fails(r, Z114, TEXT.old, n, label)
      assert.notEqual(r.details.find(d => d.error_code === Z114).policy_snapshot.v2.matchedBy, 'v765_114_cause')
    }
    const a5 = await makeAccount()
    await keep('mã nhóm không có ở đâu', await makeCampaign(a5, GROUP, [1, 2, 3, 4, 5, 6].map(i => group(99999, i))), {}, 6)
    const ownGroups = await scan(a5, 'group', 1, 5)
    await db.query('INSERT INTO public.zalo_users(account_id, zalo_uid) SELECT $1, unnest($2::text[])', [a5, ownGroups])
    await keep('nhóm của chính mình (mã cũng nằm trong danh bạ người)', await makeCampaign(a5, GROUP, ownGroups), { broken: () => true }, 5)
    const foreign = await makeAccount({ staff: OTHER_STAFF, org: OTHER_ORG })
    await keep('danh sách của tổ chức khác', await makeCampaign(a5, GROUP, [...await scan(foreign, 'person', 1, 3), ...await scan(foreign, 'group', 1, 3)]), {}, 6)
    await keep('UID không có trong danh bạ', await makeCampaign(a5, 'zalo_message_group_member', [1, 2, 3, 4, 5].map(i => person(88888, i))), {}, 5)
    const mine = await scan(a5, 'person', 1, 5)
    await keep('UID trong danh bạ mà Zalo vẫn trả hồ sơ', await makeCampaign(a5, 'zalo_message_group_member', mine), { broken: () => true, profile: () => true }, 5)
    await keep('nhắn theo SĐT: UID vừa tra ra', await makeCampaign(a5, 'zalo_message_phone', ['0912000001', '0912000002', '0912000003', '0912000004', '0912000005'], { phones: true }),
      { broken: () => true, noGlobalId: true, phoneUid: phone => mine[Number(phone.slice(-1)) - 1] }, 5)
    pass('không rõ nguyên nhân (mã không có ở đâu, nhóm của chính mình, danh sách của tổ chức khác, Zalo vẫn trả hồ sơ, nhắn theo SĐT): giữ "Tham số không hợp lệ (Z114)", không dừng như trước')

    // 6. Lẫn nhóm đúng và người: người bị bỏ qua, nhóm đúng vẫn nhận tin, không dừng oan.
    const a6 = await makeAccount(), mixedGroups = await scan(a6, 'group', 1, 3), mixedPeople = await scan(p1.sender, 'person', 200, 206)
    const r6 = await run(await makeCampaign(a6, GROUP, [...mixedPeople.slice(0, 3), mixedGroups[0], ...mixedPeople.slice(3, 6), mixedGroups[1], mixedPeople[6], mixedGroups[2]]))
    assert.deepEqual([r6.status, r6.st, r6.streak, r6.used], [D, times(10, D), 0, 3], r6.lines.join('\n'))
    fails(r6, PERSON, TEXT.person, 7, 'lẫn')
    pass('danh sách lẫn 3 nhóm đúng và 7 người, không quá 3 người liền nhau: cả 3 nhóm nhận tin, chiến dịch hoàn thành')

    // 7. Gửi dạng chia sẻ.
    const share = { extra: { zaloMessageSendMode: 'share' } }
    const s1 = await run((await personCase(5, share)).c)
    assert.deepEqual([s1.status, s1.note, s1.st], [H, `Cả 5 nhóm đều gửi không thành công: ${TEXT.person}. Chiến dịch đã tạm dừng.`, times(5, D)], s1.lines.join('\n'))
    const s2 = await run((await groupCase(5, share)).c)
    assert.deepEqual([s2.status, s2.note, s2.st], [H, `Cả 5 nhóm đều gửi không thành công: ${TEXT.group}. Chiến dịch đã tạm dừng.`, times(5, H)], s2.lines.join('\n'))
    const k7 = await nickCase(5, { action: 'zalo_message_friend', ...share })
    const s3 = await run(k7.c)
    assert.deepEqual([s3.status, s3.note, s3.st], [H, `Cả 5 bạn bè đều gửi không thành công: ${TEXT.nick}. Chiến dịch đã tạm dừng.`, times(5, W)], s3.lines.join('\n'))
    const s4 = await run(await makeCampaign(a6, GROUP, [mixedGroups[0], ...mixedPeople.slice(0, 5)], share))
    assert.deepEqual([s4.status, s4.note, s4.st, s4.streak], [D, null, times(6, D), 0], s4.lines.join('\n'))
    fails(s4, PERSON, TEXT.person, 5, 'chia sẻ lẫn')
    show('chia sẻ cả lô là người', s1)
    pass('gửi dạng chia sẻ: cả lô sai thì tạm dừng với đúng lý do (DAT05 / DAT04 / DAT06), data đi đâu như gửi thường; lô có nhóm đúng thì không dừng')

    // 8. Giao một phần (album đã tới rồi chữ bị 114): người nhận đúng, không đổi mã, data đóng (không gửi lại).
    const direct = async (c, outcome, { final = true, dry = false } = {}) => {
      const account = Number(await val('SELECT account_id FROM public.auto_campaigns WHERE id = $1', [c.campaign]))
      const claim = await data.claimTarget({ staffId: c.staff, accountId: account, campaignId: c.campaign, runnerId: 'desktop:v765', runtimeTarget: 'desktop', leaseToken: null, actions: [{ code: outcome.actionCode }], requireAny: [outcome.actionCode] })
      assert.equal(claim.status, 'claimed', JSON.stringify(claim))
      const runId = claim.target?.targetRunId ?? claim.targetRunId
      const item = { resultKey: `v765-direct:${runId}:${outcome.actionCode}`, stepKey: outcome.actionCode, ok: false, phase: 'after_send', signal: { kind: 'zalo_code', code: '114', message: 'Tham số không hợp lệ' }, ...outcome }
      const call = async d => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, $5) AS r', [runId, claim.leaseToken, JSON.stringify([item]), final, d])
      const preview = dry ? await call(true) : null
      const res = await call(false), replay = await call(false)
      return { preview, res, replay, input: (await rows('SELECT status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id LIMIT 1', [c.campaign]))[0] }
    }
    const part = await nickCase(2)
    const d8 = await direct(part.c, { actionCode: 'zalo_message_stranger', evidence: { partialDelivery: true, partialStage: 'content_after_media', mediaKind: 'image' } })
    assert.deepEqual([d8.res.outcomes[0].errorCode, d8.input.status], [Z114, D], JSON.stringify(d8.res))
    // Gọi thử (dry run) và gọi lại cùng kết quả: cùng mã. Kết quả không kèm người nhận (bản app cũ): lấy UID của data.
    const d8b = await direct((await personCase(2)).c, { actionCode: GROUP }, { dry: true })
    assert.deepEqual([d8b.preview.outcomes[0].errorCode, d8b.res.outcomes[0].errorCode, d8b.replay.outcomes[0].errorCode, d8b.replay.replay], [PERSON, PERSON, PERSON, true])
    assert.equal(d8b.input.note, TEXT.person)
    pass('giao một phần thì giữ Z114 và không gửi lại; gọi thử, gọi lại cùng kết quả, kết quả không kèm người nhận (bản app cũ) đều ra đúng mã')

    // 9. Mã mới bị tắt: về Z114 như cũ, không lỗi.
    await db.query(`UPDATE public.auto_error SET is_active = false WHERE error_code = '${PERSON}'`)
    const r9 = await run((await personCase(5)).c)
    assert.deepEqual([r9.status, r9.st], [D, times(5, D)]); fails(r9, Z114, TEXT.old, 5, 'mã tắt')
    await db.query(`UPDATE public.auto_error SET is_active = true WHERE error_code = '${PERSON}'`)
    pass('tắt mã DAT05 trong danh mục thì về đúng "Tham số không hợp lệ (Z114)" như cũ')

    // ---- Gỡ --------------------------------------------------------------------------------------------------------------------------------
    await db.query(V765.rollback)
    assert.equal(await fnMd5(V765.REPORT_SIG), V765.REPORT_OLD_MD5); assert.equal(await fnMd5(V765.RELEASE_SIG), V765.RELEASE_OLD_MD5)
    await before('sau khi gỡ')
    pass('sau khi gỡ: về đúng hành vi trước V765')
  } finally { await db.end().catch(() => {}); stop() }
}

async function main() {
  const E = await loadEngine()
  await catalogPart()
  await enginePart(E)
  console.log(`OK V765: ${checks} nhóm kiểm`)
}
main().catch(error => { console.error(error); process.exit(1) })
