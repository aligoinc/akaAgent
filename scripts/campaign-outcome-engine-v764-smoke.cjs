#!/usr/bin/env node
// V764: Zalo từ chối lời mời kết bạn (311 "Yêu cầu kết bạn không thành công") 4 data liền thì tạm dừng chiến dịch; lẻ thì chạy tiếp.
//   Phần A: bản sao danh mục engine production (scripts/fixtures/engine-v2-facebook/engine-catalog-20261211.json + V759, hoặc V764_CATALOG=<tệp của
//           export-engine-catalog.cjs> đọc mới) chạy nguyên tệp migration / bản gỡ: kiểm trước khi chạy, chỉ cặp 311 × kết bạn đổi, lint không thêm
//           dòng, chạy lại bị chặn, gỡ trả đúng, gỡ rồi apply lại được.
//   Phần B: lõi engine thật (packages/campaign-engine) + cổng Zalo giả trên PostgreSQL 17 có đủ chuỗi V495 → V759: cùng kịch bản trước V764, sau
//           V764 và sau khi gỡ.
// Không mạng, không dữ liệu khách. Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v764-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
const V764 = require('./build-v764-sql.cjs')
const V759 = require('./build-v759-sql.cjs')
const V732 = require('./build-v732-sql.cjs')
const V727 = require('./build-v727-sql.cjs')
const V725 = require('./build-v725-sql.cjs')
const V698 = require('./build-v698-sql.cjs')
const V687 = require('./build-v687-sql.cjs')
const V677 = require('./build-v677-sql.cjs')
const V601 = require('./build-v601-sql.cjs')
const V581 = require('./build-v581-sql.cjs')
const chain = [499, 501, 503, 504, 505, 506, 507, 508, 509, 512, 515, 517, 527, 532].reduce((m, n) => ({ ...m, [n]: require(`./build-v${n}-sql.cjs`) }), {})

const V766 = { HELP: 'Hãy sửa ô "Nội dung kết bạn" (nên bỏ các chữ như "chương trình", "thông báo", "tài khoản", "chúc mừng") rồi bấm Tiếp tục.',
  migration: fs.readFileSync(path.join(ROOT, 'migrations/migration_v766_zalo_friend_request_word_hint.sql'), 'utf8'),
  rollback: fs.readFileSync(path.join(ROOT, 'migrations/rollback_v766_zalo_friend_request_word_hint.sql'), 'utf8') }

const PORT = Number(process.env.V764_TEST_PORT || 55764)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const FRESH = process.env.V764_CATALOG
const CATALOG = JSON.parse(FRESH ? fs.readFileSync(FRESH, 'utf8') : read('scripts/fixtures/engine-v2-facebook/engine-catalog-20261211.json'))
const { CODE, ACTION, THRESHOLD, OLD_TITLE, TITLE, HELP } = V764
const LINE = `${TITLE} (Z311)`
const STOP_NOTE = n => `Dừng sau ${n} data lỗi/thất bại liên tiếp (ngưỡng ${THRESHOLD}): ${LINE}. ${HELP}`
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

const rolesSql = `DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$;
  REVOKE ALL ON FUNCTION ${V759.SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V759.SIG} TO service_role;
  REVOKE ALL ON FUNCTION ${V764.REPORT_SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V764.REPORT_SIG} TO service_role;
  GRANT EXECUTE ON FUNCTION ${V764.REPORT_SIG} TO aka_agent_chat_api; GRANT EXECUTE ON FUNCTION ${V764.REPORT_SIG} TO aka_agent_desktop`

// ---- Phần A ---------------------------------------------------------------------------------------------------------------------------
async function catalogPart() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v764-catalog-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    assert.equal(read(`migrations/${V764.NAME}.sql`), V764.migration, 'file migration = bản sinh')
    assert.equal(read(`migrations/${V764.ROLLBACK_NAME}.sql`), V764.rollback, 'file gỡ = bản sinh')
    await makeReplicaBuilder(CATALOG)(db)
    await db.query('SET check_function_bodies = off')
    await db.query('CREATE TABLE IF NOT EXISTS public.auto_system_statuses (code text PRIMARY KEY, report_group text)')
    await db.query(read('scripts/fixtures/engine-v2-media-network/policy-lint-view-20261130.sql'))
    await db.query(rolesSql)
    if (!FRESH) await db.query(V759.migration)
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const body = async () => md5(await val(`SELECT pg_get_functiondef('${V764.REPORT_SIG}'::regprocedure)`))
    assert.equal(await body(), V764.REPORT_OLD_MD5)
    pass(`bản sao ${FRESH ? 'đọc mới từ production' : 'đọc 11/12/2026 + V759'}: report_v1 đúng thân production (md5 ${V764.REPORT_OLD_MD5})`)

    const policy = async (code, action, rt, phase) => (await db.query('SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, NULL, $3, $4) p', [code, action, rt, phase])).rows[0].p
    const expectAll = async ([streak, threshold, effect, log], label) => {
      for (const rt of ['desktop', 'fly', 'server']) for (const phase of ['before_send', 'in_flight', 'after_send']) {
        const p = await policy(CODE, ACTION, rt, phase)
        assert.deepEqual([p.target_streak_effect, p.streak_threshold ?? null, p.campaign_effect, p.log_template, p.quota_effect, p.target_effect, p.detail_mode, p.remaining_steps],
          [streak, threshold, effect, log, 'no_count', 'complete', 'write', 'continue'], `${label}: ${rt} ${phase}`)
      }
    }
    await expectAll(V764.OLD_POLICY, 'trước V764')
    const dump = async ({ others = false } = {}) => md5(JSON.stringify([
      (await db.query(`SELECT to_jsonb(e) - 'updated_at' r FROM public.auto_error e ${others ? `WHERE error_code <> '${CODE}'` : ''} ORDER BY id`)).rows,
      (await db.query(`SELECT to_jsonb(p) - 'revision' - 'updated_at' - 'updated_by' r FROM public.auto_outcome_policies p
        ${others ? `WHERE NOT (error_code = '${CODE}' AND action_code IS NOT DISTINCT FROM '${ACTION}')` : ''} ORDER BY id`)).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_outcome_signal_rules p ORDER BY id')).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_status p ORDER BY id')).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_system_settings p ORDER BY id')).rows]))
    // Bản sao bỏ cột chữ dài (mô tả): đặt như production để kiểm hậu tố và bản gỡ.
    const DESC = '[Q2,Q3] 311: không trừ lượt, không cộng chuỗi lỗi.'
    await db.query(`UPDATE public.auto_outcome_policies SET description = $1 WHERE error_code = $2 AND action_code = $3`, [DESC, CODE, ACTION])
    const all0 = await dump(), others0 = await dump({ others: true })

    // Kiểm trước khi chạy: mỗi ca hỏng dựng trong một giao dịch rồi huỷ.
    const refuse = async (setup, pattern) => {
      await db.query(`BEGIN; ${setup}`)
      await assert.rejects(db.query(V764.migration), pattern)
      await db.query('ROLLBACK')
    }
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V764.NAME}')`)
    await assert.rejects(db.query(V764.migration), /V764 đã có trong sổ migration/)
    await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    await db.query(V764.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.equal(await body(), V764.REPORT_OLD_MD5, 'apply rồi ROLLBACK không đổi thân hàm')
    await refuse(`UPDATE public.auto_outcome_policies SET target_streak_effect = 'increment' WHERE error_code = '${CODE}' AND action_code = '${ACTION}'`, /khác bản V500, không tự đổi/)
    await refuse(`UPDATE public.auto_error SET customer_help = 'x' WHERE error_code = '${CODE}'`, /khác bản đã đọc/)
    await refuse(`GRANT EXECUTE ON FUNCTION ${V764.REPORT_SIG} TO PUBLIC`, /Chủ \/ quyền \/ cấu hình của public.aka_agent_engine_report_v1/)
    assert.equal(await dump(), all0, 'các lần từ chối / ROLLBACK không đổi dữ liệu')
    pass('kiểm trước khi chạy: đã có trong sổ / dòng chính sách khác V500 / câu của mã khác / quyền hàm khác thì từ chối, không đổi gì')

    // So đủ: mọi mã × mọi thao tác × nơi chạy × pha (migration chỉ so phần có mã 311 hoặc thao tác kết bạn).
    const matrix = async () => (await db.query(`SELECT e.error_code || '|' || a.code || '|' || rt.t || '|' || ph.p AS k,
        md5((public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions')::text) AS h
        FROM public.auto_error e CROSS JOIN public.auto_account_actions a CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t)
       CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p) WHERE e.is_active AND NOT e.is_delete ORDER BY 1`)).rows
    const matrix0 = await matrix()
    const lint = async () => (await db.query('SELECT issue, subject FROM public.aka_agent_engine_policy_lint ORDER BY 1, 2')).rows
    const lint0 = await lint()
    const t0 = Date.now()
    await db.query(V764.migration)
    const applyMs = Date.now() - t0
    assert.equal(await body(), V764.REPORT_NEW_MD5)
    await expectAll(V764.NEW_POLICY, 'sau V764')
    assert.equal(await dump({ others: true }), others0, 'mã, chính sách khác, luật, trạng thái, thiết lập giữ nguyên')
    assert.deepEqual(await lint(), lint0, 'lint không đổi')
    const matrix1 = await matrix()
    assert.deepEqual(matrix1.map(r => r.k), matrix0.map(r => r.k))
    const diff = matrix1.filter((r, i) => r.h !== matrix0[i].h).map(r => r.k)
    assert.equal(diff.length, 9, diff.join(', '))
    assert.ok(diff.every(k => k.startsWith(`${CODE}|${ACTION}|`)), diff.join(', '))
    assert.deepEqual((await db.query('SELECT customer_title, customer_help, noti_campaign, noti_running_process, counts_toward_limit, counts_toward_bad_target FROM public.auto_error WHERE error_code = $1', [CODE])).rows[0],
      { customer_title: TITLE, customer_help: HELP, noti_campaign: OLD_TITLE, noti_running_process: OLD_TITLE, counts_toward_limit: true, counts_toward_bad_target: true }, 'cột bộ chạy cũ đọc không đổi')
    assert.equal(await val(`SELECT description FROM public.auto_outcome_policies WHERE error_code = $1 AND action_code = $2`, [CODE, ACTION]), DESC + V764.SUFFIX)
    await assert.rejects(db.query(V764.migration), /khác bản V500/)
    await db.query('ROLLBACK')
    pass(`apply thật (${applyMs} ms): 311 × kết bạn cộng chuỗi, ngưỡng ${THRESHOLD}, đủ ngưỡng thì tạm dừng, vẫn không tính lượt và đóng data, ở mọi nơi chạy / pha; chỉ cặp này đổi (so ${matrix0.length} tổ hợp mã × thao tác × nơi chạy × pha); lint (${lint0.length} dòng) không thêm; chạy lại bị chặn`)

    await db.query(V764.rollback)
    assert.equal(await body(), V764.REPORT_OLD_MD5)
    await expectAll(V764.OLD_POLICY, 'sau khi gỡ')
    assert.equal(await dump(), all0, 'gỡ trả mọi dữ liệu như trước (bỏ số phiên bản / giờ sửa)')
    await assert.rejects(db.query(V764.rollback), /chưa có V764/)
    await db.query('ROLLBACK')
    await db.query(V764.migration)
    assert.equal(await body(), V764.REPORT_NEW_MD5)
    await expectAll(V764.NEW_POLICY, 'apply lại')
    pass('bản gỡ trả đúng thân hàm, chính sách và câu cũ; gỡ lần hai bị từ chối; apply lại sau khi gỡ được')

    // V766: chỉ thêm các chữ nên bỏ vào câu dừng.
    const others766 = async () => val(`SELECT md5(string_agg((CASE WHEN e.error_code = '${CODE}' THEN to_jsonb(e) - 'customer_help' ELSE to_jsonb(e) END - 'updated_at' - 'revision')::text, '|' ORDER BY e.id)) FROM public.auto_error e`)
    const before766 = await dump(), policies766 = await matrix(), rest766 = await others766()
    await db.query(V766.migration)
    assert.equal(await val('SELECT customer_help FROM public.auto_error WHERE error_code = $1', [CODE]), V766.HELP)
    assert.equal(await body(), V764.REPORT_NEW_MD5)
    assert.deepEqual(await matrix(), policies766, 'V766 không đổi chính sách nào')
    assert.equal(await others766(), rest766, 'V766 chỉ đổi một ô')
    await assert.rejects(db.query(V766.migration), /khác bản V764/); await db.query('ROLLBACK')
    await assert.rejects(db.query(V764.rollback)); await db.query('ROLLBACK')
    await db.query(V766.rollback)
    assert.equal(await dump(), before766, 'gỡ V766 trả đúng câu V764')
    await assert.rejects(db.query(V766.rollback), /khác bản V766/); await db.query('ROLLBACK')
    pass('V766: chỉ đổi đúng một câu, không đổi hàm hay chính sách; chạy lại, gỡ lần hai, gỡ V764 khi còn V766 đều bị từ chối; gỡ trả đúng câu V764')
  } finally { await db.end().catch(() => {}); stop() }
}

// ---- Phần B ---------------------------------------------------------------------------------------------------------------------------
async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-v764-'))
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

const V679_TEXT = 'Người nhận nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không gửi được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này'
const V679_DATA = `UPDATE public.auto_outcome_policies SET target_effect = 'hold', log_template = '${V679_TEXT}', campaign_note_template = '${V679_TEXT}'
  WHERE error_code = 'err_engine_zalo_uid_other_account' AND action_code IS NULL`
const guardFunction = `CREATE SCHEMA IF NOT EXISTS private;
  ${V698.GUARD_OLD};
  REVOKE ALL ON FUNCTION ${V698.GUARD_SIG} FROM PUBLIC`

async function enginePart(E) {
  const { connect, stop } = startCluster({ port: PORT + 1, label: 'aka-v764-engine-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    // Chuỗi như bài kiểm V759, thêm V759 (thân hàm như production đọc 12/12/2026).
    await buildFixture(db, [])
    await db.query(V495)
    await db.query(chain[499].migration)
    await db.query(read('migrations/migration_v500_zalo_error_policies.sql'))
    await db.query('CREATE TABLE public.org_staff (id bigint PRIMARY KEY, max_running_zalo_web_accounts integer)')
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
    await db.query(V679_DATA)
    await db.query('SET check_function_bodies = off')
    await db.query(V687.REPORT_NEW_DEF)
    await db.query(V687.NEW)
    await db.query(guardFunction)
    const cut = (from, to) => V698.migration.slice(V698.migration.indexOf(from), V698.migration.indexOf(to))
    await db.query(cut('INSERT INTO public.auto_error', 'CREATE OR REPLACE FUNCTION'))
    await db.query(V698.NEW); await db.query(V698.REPORT_NEW_DEF); await db.query(V698.GUARD_NEW)
    await db.query(V725.POLICY_SQL)
    await db.query(V727.POLICY_SQL)
    await db.query(V732.REPORT_NEW_DEF)
    const rows = async (sql, args = []) => (await db.query(sql, args)).rows
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const rpc = async (sql, args) => (await db.query(sql, args)).rows[0].r
    const fnMd5 = async sig => md5(await val(`SELECT pg_get_functiondef('${sig}'::regprocedure)`))
    await db.query(V759.migration.slice(V759.migration.indexOf('INSERT INTO public.auto_error'), V759.migration.indexOf('CREATE OR REPLACE FUNCTION')))
    await db.query(V759.NEW); await db.query(V759.HELPER); await db.query(V759.REPORT_NEW_DEF)
    assert.equal(await fnMd5(V764.REPORT_SIG), V764.REPORT_OLD_MD5)

    const data = {
      claimTarget: ctx => rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      markSending: (id, tok, action, step) => rpc('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4) AS r', [id, tok, action, step]),
      report: (id, tok, outcomes, final) => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, false) AS r', [id, tok, JSON.stringify(outcomes), final]),
      heartbeat: (acc, tok) => rpc('SELECT public.aka_agent_engine_heartbeat_v1($1, $2) AS r', [acc, tok]),
      release: (acc, tok) => rpc('SELECT public.aka_agent_engine_release_v1($1, $2) AS r', [acc, tok])
    }
    const STAFF = 9764, ORG = 764
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [ORG])
    await db.query('INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [STAFF])
    let nextId = 764000
    const make = async ({ n = 6, extra: more = {} } = {}) => {
      const account = ++nextId, campaign = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, STAFF, ORG])
      const extra = { enableMessage: true, enableAddFriend: true, friendRequestMessage: 'Chào #{FULL_NAME}, bên em có chương trình mới', ...more }
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content,
        extra_settings, images) OVERRIDING SYSTEM VALUE VALUES ($1, 'Nhắn SĐT', 'zalo_message_phone', $2, 'chờ xử lý', now() - interval '1 minute', false,
        $3, $4, 'Chào #{FULL_NAME}', $5::jsonb, '[]'::jsonb)`, [campaign, account, STAFF, ORG, JSON.stringify(extra)])
      for (let i = 1; i <= n; i++) {
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, 'Khách', $3, 'chờ xử lý', false)`, [++nextId, campaign, `09120000${String(i).padStart(2, '0')}`])
      }
      return { account, campaign, extra }
    }
    const zaloError = (code, message) => E.zaloPortErrorFrom(Object.assign(new Error(message), { code }), { operation: 'send', answered: true })
    /** b.friend(i, nội dung) / b.text(i) / b.alias(): mã Zalo trả cho lần gọi thứ i (từ 1) của bước đó; không có = thành công. */
    const run = async (c, b = {}) => {
      const calls = [], lines = []
      let nFriend = 0, nText = 0
      const port = {
        findUser: async (_ctx, phone) => E.normalizeZaloFoundUser({ userId: `uid-${phone}`, display_name: b.name?.(phone) ?? 'Lan', zalo_name: b.name?.(phone) ?? 'Lan', globalId: `g-${phone}` }),
        phoneSearchLimitScope: async () => null, saveFoundUser: async () => {}, isOptedOut: async () => false,
        takeContentIndex: async () => 0, businessNow: async () => new Date(),
        sendText: async (_ctx, uid) => {
          calls.push(`text:${uid}`)
          const code = b.text?.(++nText)
          if (code) throw zaloError(code, 'Zalo từ chối tin')
          return { response: { msgId: 'mt' }, msgId: 'mt' }
        },
        prepareMedia: async () => [], sendMedia: async () => ({ response: { msgId: 'mm' }, msgId: 'mm' }),
        sendFriendRequest: async (_ctx, uid, message) => {
          calls.push(`friend:${uid}`)
          if (b.friend?.(++nFriend, message)) throw zaloError(311, 'Yêu cầu kết bạn không thành công')
          return ''
        },
        rewriteMessage: async (_ctx, content) => content, friendStatus: async () => null,
        applyLabel: async () => ({ kind: 'applied', labelText: null }), mirrorLabel: async () => {},
        changeAlias: async () => { calls.push('alias'); if (b.alias?.()) throw zaloError(112, 'Lỗi không xác định'); return '' },
        applyAkaBizTags: async () => 1
      }
      const core = { id: c.campaign, actionId: 'zalo_message_phone', accountId: c.account, content: 'Chào #{FULL_NAME}', extraSettings: c.extra, images: [], dataTargetSourceMode: null }
      const result = await E.runUnit({ data, journal: new E.MemoryJournal(), clock: testClock(), events: { progress: l => lines.push(l.text), trace: () => {} } }, {
        runnerId: 'desktop:v764', runtimeTarget: 'desktop', staffId: STAFF, accountId: c.account, campaignId: c.campaign,
        campaignName: 'Nhắn SĐT', accountName: 'Zalo', campaignNote: null, targetLabel: E.zaloMessagePhoneTargetLabel,
        actionName: code => E.ZALO_MESSAGE_PHONE_ACTION_NAMES[code] ?? code, ...E.zaloMessagePhoneClaimPlan(core),
        buildSteps: () => E.buildZaloMessagePhoneSteps(core, port, { account: { id: c.account, name: 'Zalo' }, mediaStepTimeoutMs: 600000 }),
        validateCampaign: () => E.validateZaloMessagePhone(core, { zaloWeb: false }),
        onNoTarget: async info => rpc('SELECT public.aka_agent_engine_finish_campaign_v2($1, $2, NULL) AS r', [c.account, info.leaseToken]),
        pacing: { fullSeconds: 0 }, stepTimeoutMs: 5000, heartbeatMs: HEARTBEAT_MS, retry: { callTimeoutMs: 5000, backoffMs: [5, 10] }
      }, new AbortController().signal)
      const camp = (await rows('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [c.campaign]))[0]
      const used = async code => Number(await val(`SELECT coalesce((SELECT count_action_in_day FROM public.auto_account_action_status WHERE account_id = $1 AND action_code = $2), 0)`, [c.account, code]))
      return {
        result, calls, lines, status: camp.status, note: camp.note,
        inputs: await rows('SELECT status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [c.campaign]),
        friends: await rows(`SELECT status, error_code, log, counts_toward_limit FROM public.auto_campaign_details WHERE campaign_id = $1 AND action_code = $2 ORDER BY id`, [c.campaign, ACTION]),
        usedFriend: await used(ACTION), usedText: await used('zalo_message_stranger'),
        streak: Number(await val('SELECT coalesce((SELECT count_consecutive_bad_targets FROM public.auto_campaign_error_state WHERE campaign_id = $1), 0)', [c.campaign]))
      }
    }
    /** Khách bấm Tiếp tục (kèm sửa "Nội dung kết bạn" nếu có): như RPC đổi trạng thái, không đụng bộ đếm data lỗi. */
    const resume = async (c, message) => {
      if (message !== undefined) {
        c.extra = { ...c.extra, friendRequestMessage: message }
        await db.query('UPDATE public.auto_campaigns SET extra_settings = $2::jsonb WHERE id = $1', [c.campaign, JSON.stringify(c.extra)])
      }
      await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL WHERE id = $1`, [c.campaign])
    }
    const st = r => r.inputs.map(x => x.status)
    const n = (r, kind) => r.calls.filter(x => x.startsWith(`${kind}:`)).length
    const done = (a, b = 0) => [...Array(a).fill('hoàn thành'), ...Array(b).fill('chờ xử lý')]
    const show = (label, r) => console.log(`     ${label}: chiến dịch "${r.status}"${r.note ? `, ghi chú "${r.note}"` : ''}; tiến trình: ${r.lines.filter(l => /⚠️|⏸|❌/.test(l)).join(' | ')}`)
    const always = () => true

    // ---- Trước V764: dựng lại ca thật ----------------------------------------------------------------------------------------------------
    const beforeScenario = async label => {
      const r = await run(await make({ n: 6 }), { friend: always })
      assert.deepEqual([r.status, r.note, st(r), n(r, 'friend'), r.streak], ['hoàn thành', null, done(6), 6, 0], `${label}: ${r.lines.join('\n')}`)
      assert.deepEqual(r.friends.map(d => [d.status, d.error_code, d.log, d.counts_toward_limit]), Array(6).fill(['thất bại', CODE, `${OLD_TITLE} (Z311)`, false]))
      show(label, r)
    }
    await beforeScenario('trước V764')
    pass('trước V764 (dựng lại ca thật): nội dung bị Zalo từ chối thì cả 6 lời mời hỏng, không dừng, chiến dịch "hoàn thành", không ghi chú')

    // Áp V764 như migration: dữ liệu + thân report_v1 (bảng sổ, lint view… không có trên DB thử nên không chạy cả tệp; phần A đã chạy cả tệp).
    // Cột của V558 (production có, để trống ở dòng 311); chuỗi dựng DB thử không có V558.
    await db.query('ALTER TABLE public.auto_outcome_policies ADD COLUMN IF NOT EXISTS streak_after_delivery text')
    const changed = async sql => (await db.query(sql)).rowCount
    assert.equal(await changed(V764.POLICY_SQL), 1); assert.equal(await changed(V764.ERROR_SQL), 1)
    await db.query(V764.REPORT_NEW_DEF)
    assert.equal(await fnMd5(V764.REPORT_SIG), V764.REPORT_NEW_MD5)

    // 1. Hỏng liên tục dù tin nhắn vẫn gửi được: dừng sau đúng 4 data, 2 data sau còn nguyên.
    const c1 = await make({ n: 8 })
    const r1 = await run(c1, { friend: always })
    assert.deepEqual([r1.status, r1.note, st(r1)], ['tạm dừng', STOP_NOTE(4), done(4, 4)], r1.lines.join('\n'))
    assert.deepEqual([n(r1, 'text'), n(r1, 'friend'), r1.usedText, r1.usedFriend, r1.streak], [4, 4, 4, 0, 4], 'tin nhắn gửi được vẫn tính lượt, lời mời hỏng không tính')
    assert.deepEqual(r1.friends.map(d => [d.status, d.error_code, d.log, d.counts_toward_limit]), Array(4).fill(['thất bại', CODE, LINE, false]))
    assert.deepEqual(r1.inputs.slice(0, 4).map(x => x.note), Array(4).fill(LINE))
    assert.ok(r1.lines.includes(`❌ Kết bạn "0912000001": ${LINE}`) && r1.lines.includes(`⚠️ ${STOP_NOTE(4)}`) && r1.lines.some(l => l.startsWith('⏸')), r1.lines.join('\n'))
    show('sau V764, hỏng liên tục', r1)
    pass(`sau V764, hỏng liên tục (tin nhắn vẫn gửi được): dừng sau đúng 4 data liền, 4 data sau còn nguyên, lời mời hỏng không tính lượt; ghi chú "${r1.note}"`)

    // 2. Khách bấm Tiếp tục mà chưa sửa: thêm 1 data là dừng lại. Sửa nội dung rồi Tiếp tục: chạy hết, bộ đếm về 0, không ai nhận tin hai lần.
    await resume(c1)
    const r2 = await run(c1, { friend: always })
    assert.deepEqual([r2.status, r2.note, n(r2, 'friend'), st(r2)], ['tạm dừng', STOP_NOTE(5), 1, done(5, 3)], r2.lines.join('\n'))
    await resume(c1, 'Chào #{FULL_NAME}, em kết bạn nhé')
    const r2b = await run(c1, { friend: (_i, message) => message.includes('chương trình') })
    assert.deepEqual([r2b.status, st(r2b), r2b.streak, n(r2b, 'friend'), r2b.usedFriend], ['hoàn thành', done(8), 0, 3, 3], r2b.lines.join('\n'))
    const texts = [...r1.calls, ...r2.calls, ...r2b.calls].filter(x => x.startsWith('text:'))
    assert.deepEqual([texts.length, new Set(texts).size], [8, 8], 'mỗi người nhận đúng một tin')
    pass('sau V764: bấm Tiếp tục mà chưa sửa nội dung thì thêm 1 data là dừng lại; sửa nội dung rồi Tiếp tục thì chạy hết, bộ đếm về 0, không ai nhận tin hai lần')

    // 3. Lỗi lẻ do tên người nhận chèn vào nội dung: chiến dịch chạy tiếp và hoàn thành.
    const r3 = await run(await make({ n: 6, extra: { friendRequestMessage: 'Chào #{FULL_NAME}' } }),
      { name: phone => phone === '0912000003' ? 'Tài khoản bị khóa' : 'Lan', friend: (_i, message) => message.includes('Tài khoản bị khóa') })
    assert.deepEqual([r3.status, r3.note, st(r3), n(r3, 'friend'), r3.streak, r3.usedFriend], ['hoàn thành', null, done(6), 6, 0, 5], r3.lines.join('\n'))
    assert.deepEqual(r3.friends.map(d => d.status), ['thành công', 'thành công', 'thất bại', 'thành công', 'thành công', 'thành công'])
    assert.equal(r3.friends[2].log, LINE)
    show('sau V764, một người tên "Tài khoản bị khóa"', r3)
    const r3b = await run(await make({ n: 8 }), { friend: i => i % 4 !== 0 })
    assert.deepEqual([r3b.status, st(r3b), n(r3b, 'friend')], ['hoàn thành', done(8), 8], '3 lần liền rồi gửi được: không dừng')
    pass('sau V764: 311 lẻ (tên người nhận bị lọc) hoặc 3 lần liền rồi gửi được thì không dừng, chiến dịch hoàn thành')

    // 4. Người nhận chặn tin người lạ (122) + lời mời hỏng; chỉ kết bạn, không nhắn tin: cũng dừng sau 4.
    const r4 = await run(await make({ n: 6 }), { text: () => 122, friend: always })
    assert.deepEqual([r4.status, r4.note, st(r4)], ['tạm dừng', STOP_NOTE(4), done(4, 2)], r4.lines.join('\n'))
    const r4b = await run(await make({ n: 6, extra: { enableMessage: false } }), { friend: always })
    assert.deepEqual([r4b.status, r4b.note, st(r4b), n(r4b, 'text')], ['tạm dừng', STOP_NOTE(4), done(4, 2), 0], r4b.lines.join('\n'))
    // 5. Tin nhắn hết lượt ngày, "tiếp tục khi chạm giới hạn" (ca nặng nhất: trước đây chạy hỏng hết danh sách): dừng sau 4 data.
    const c5 = await make({ n: 12, extra: { actionLimits: { continueWhenActionLimitReached: true, sleepBetweenActions: 0,
      byActionCode: { zalo_message_stranger: { dailyLimit: 2, rateLimitCount: 100, rateLimitMinutes: 65 }, zalo_add_friend: { dailyLimit: 100, rateLimitCount: 100, rateLimitMinutes: 65 } } } } })
    const r5 = await run(c5, { friend: always })
    assert.deepEqual([r5.status, r5.note, st(r5), n(r5, 'text'), n(r5, 'friend')], ['tạm dừng', STOP_NOTE(4), done(4, 8), 2, 4], r5.lines.join('\n'))
    pass('sau V764: người nhận chặn tin người lạ, chiến dịch chỉ kết bạn, hoặc tin nhắn đã hết lượt ngày mà vẫn chạy tiếp: đều dừng sau 4 data, người sau còn nguyên')

    // 6. Bước sau của cùng data (đổi tên gợi nhớ) cũng lỗi: câu dừng vẫn nói đúng nguyên nhân.
    const r6 = await run(await make({ n: 6, extra: { enableZaloAlias: true, zaloAliasTemplate: 'KH #{FULL_NAME}' } }), { friend: always, alias: always })
    assert.ok(r6.calls.includes('alias'), 'bước đổi tên có chạy')
    assert.deepEqual([r6.status, r6.note, st(r6)], ['tạm dừng', STOP_NOTE(4), done(4, 2)], r6.lines.join('\n'))
    pass('sau V764: bước đổi tên gợi nhớ của cùng data cũng lỗi thì câu dừng vẫn là câu của lỗi kết bạn')

    // V766: câu dừng có các chữ nên bỏ, cách chạy như V764.
    await db.query(V766.migration)
    const r7 = await run(await make({ n: 6 }), { friend: always })
    assert.deepEqual([r7.status, r7.note, st(r7)], ['tạm dừng', STOP_NOTE(4).replace(HELP, V766.HELP), done(4, 2)], r7.lines.join('\n'))
    assert.ok(r7.note.length <= 300 && r7.lines.includes(`⚠️ ${r7.note}`) && r7.lines.includes(`❌ Kết bạn "0912000001": ${LINE}`), r7.lines.join('\n'))
    await db.query(V766.rollback)
    pass(`sau V766: câu dừng là "${r7.note}"`)

    // ---- Gỡ ------------------------------------------------------------------------------------------------------------------------------
    assert.equal(await changed(V764.POLICY_ROLLBACK_SQL), 1); assert.equal(await changed(V764.ERROR_ROLLBACK_SQL), 1)
    await db.query(V764.REPORT_OLD_DEF)
    assert.equal(await fnMd5(V764.REPORT_SIG), V764.REPORT_OLD_MD5)
    await beforeScenario('sau khi gỡ')
    pass('sau khi gỡ: về đúng hành vi trước V764')
  } finally { await db.end().catch(() => {}); stop() }
}

async function main() {
  const E = await loadEngine()
  await catalogPart()
  await enginePart(E)
  console.log(`OK V764: ${checks} nhóm kiểm`)
}
main().catch(error => { console.error(error); process.exit(1) })
