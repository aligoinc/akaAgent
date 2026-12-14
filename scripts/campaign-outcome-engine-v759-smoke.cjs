#!/usr/bin/env node
// V759: Zalo trả 112 cho yêu cầu tải ảnh / video / tệp lên (chưa có yêu cầu gửi tin nào) thì thử lại như lỗi mạng (mã nội bộ
// err_engine_zalo_upload_rejected, Z112), không còn xếp "Nội dung quá dài" (11/12/2026 16:03–16:17 VN: 135 chiến dịch bị dừng).
//   Phần A: bản sao danh mục engine production đọc 11/12/2026 (scripts/fixtures/engine-v2-facebook/engine-catalog-20261211.json, hoặc
//           V759_CATALOG=<tệp của export-engine-catalog.cjs> đọc mới) chạy nguyên tệp migration / bản gỡ: kiểm trước khi chạy, phân loại mẫu,
//           chính sách của mã mới = NET01 (trừ câu), mã / chính sách / luật khác giữ nguyên, gỡ trả đúng, chạy lại bị chặn, gỡ rồi apply lại được.
//   Phần B: lõi engine thật (packages/campaign-engine) + cổng Zalo giả trên PostgreSQL 17 có đủ chuỗi V495 → V732 (thân hàm như production):
//           cùng kịch bản trước V759 (dựng lại ca 11/12), sau V759 và sau khi gỡ.
// Không mạng, không dữ liệu khách. Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v759-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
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

const PORT = Number(process.env.V759_TEST_PORT || 55759)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const FRESH = process.env.V759_CATALOG
const CATALOG = JSON.parse(FRESH ? fs.readFileSync(FRESH, 'utf8') : read('scripts/fixtures/engine-v2-facebook/engine-catalog-20261211.json'))
const { CODE, CODE_SEND, NET01, ACTIONS, TITLE, TITLE_SEND, HELP, LOG } = V759
const STOP_NOTE = `Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): ${TITLE} (Z112). ${HELP}`
const STOP_NOTE_SEND = `Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): ${TITLE_SEND} (Z112). ${HELP}`
const OLD_STOP_NOTE = `Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): ${V727.TITLE} (Z112). Rút ngắn nội dung tin nhắn rồi chạy tiếp chiến dịch. Gửi kèm đúng 1 ảnh thì chữ thành chú thích ảnh, Zalo chỉ nhận khoảng 2.000 ký tự.`
const OLD_LINE = `${V727.TEXT} (Z112)`
const UPLOAD_MEDIA = { sequence: 'media_then_content', stage: 'wait_file_done', zaloRequestStarted: false, uploads: 3 }
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

const roles = `DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$;
  REVOKE ALL ON FUNCTION ${V759.SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V759.SIG} TO service_role;
  REVOKE ALL ON FUNCTION ${V759.REPORT_SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V759.REPORT_SIG} TO service_role;
  GRANT EXECUTE ON FUNCTION ${V759.REPORT_SIG} TO aka_agent_chat_api; GRANT EXECUTE ON FUNCTION ${V759.REPORT_SIG} TO aka_agent_desktop`

// ---- Phần A ---------------------------------------------------------------------------------------------------------------------------
async function catalogPart() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v759-catalog-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    assert.equal(read(`migrations/${V759.NAME}.sql`), V759.migration, 'file migration = bản sinh')
    assert.equal(read(`migrations/${V759.ROLLBACK_NAME}.sql`), V759.rollback, 'file gỡ = bản sinh')
    await makeReplicaBuilder(CATALOG)(db)
    await db.query('SET check_function_bodies = off')
    await db.query('CREATE TABLE IF NOT EXISTS public.auto_system_statuses (code text PRIMARY KEY, report_group text)')
    await db.query(read('scripts/fixtures/engine-v2-media-network/policy-lint-view-20261130.sql'))
    await db.query(roles)
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const fnMd5 = async sig => md5(await val(`SELECT pg_get_functiondef('${sig}'::regprocedure)`))
    assert.deepEqual([await fnMd5(V759.SIG), await fnMd5(V759.REPORT_SIG)], [V759.OLD_MD5, V759.REPORT_OLD_MD5])
    pass(`bản sao ${FRESH ? 'đọc mới' : 'đọc 11/12/2026'}: phân loại (md5 ${V759.OLD_MD5}) và report_v1 (md5 ${V759.REPORT_OLD_MD5}) đúng thân production`)

    const classify = async (action, phase, signal) => val(`SELECT error_code FROM public.aka_agent_engine_classify_signal('zalo', $1, $2, $3::jsonb)`,
      [action, phase, JSON.stringify(signal)])
    const before = {}
    for (const [i, [action, phase, signal]] of V759.SAMPLES.entries()) before[i] = await classify(action, phase, signal)
    for (const [i, [action, , signal, expected]] of V759.SAMPLES.entries()) {
      if (expected !== CODE) assert.equal(before[i], expected, `mẫu ${i} trước V759`)
      else assert.equal(before[i], V759.OLD_CODES[action], `mẫu ${i} trước V759 là mã 112 cũ`)
      void signal
    }
    await db.query(`CREATE TABLE v759_cls_before AS
      SELECT r.code, a.code AS action, ph.p AS phase,
             (SELECT cs.error_code FROM public.aka_agent_engine_classify_signal('zalo', a.code, ph.p,
               jsonb_build_object('kind', 'zalo_code', 'code', r.code, 'message', 'x', 'media', $1::jsonb)) cs) AS error_code
        FROM (SELECT DISTINCT pattern AS code FROM public.auto_outcome_signal_rules WHERE signal_kind = 'zalo_code' AND pattern <> '*') r
       CROSS JOIN (SELECT code FROM public.auto_account_actions WHERE code LIKE 'zalo\\_%') a
       CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)`, [JSON.stringify(UPLOAD_MEDIA)])
    const clsCount = Number(await val('SELECT count(*) FROM v759_cls_before'))
    assert.ok(clsCount > 1000, `bảng so phân loại quá ít dòng: ${clsCount}`)
    pass('trước V759: 112 ở bước tải tệp lên ra "Nội dung quá dài" (người lạ / bạn bè) hoặc Z112 nhóm, như ca 11/12')

    const dump = async (where = '') => md5(JSON.stringify([
      (await db.query(`SELECT to_jsonb(e) - 'updated_at' r FROM public.auto_error e ${where ? `WHERE error_code NOT IN ('${CODE}', '${CODE_SEND}')` : ''} ORDER BY id`)).rows,
      (await db.query(`SELECT to_jsonb(p) - 'revision' - 'updated_at' - 'updated_by' r FROM public.auto_outcome_policies p
        ${where ? `WHERE error_code NOT IN ('${CODE}', '${CODE_SEND}')` : ''} ORDER BY id`)).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_outcome_signal_rules p ORDER BY id')).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_status p ORDER BY id')).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_system_settings p ORDER BY id')).rows]))
    const all0 = await dump(), others0 = await dump('others')

    // Kiểm trước khi chạy.
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V759.NAME}')`)
    await assert.rejects(db.query(V759.migration), /V759 đã có trong sổ migration/)
    await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    await db.query(V759.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.deepEqual([await fnMd5(V759.SIG), await fnMd5(V759.REPORT_SIG)], [V759.OLD_MD5, V759.REPORT_OLD_MD5], 'apply rồi ROLLBACK không đổi thân hàm')
    assert.equal(await dump(), all0, 'apply rồi ROLLBACK không đổi dữ liệu')
    // Mỗi ca hỏng dựng trong một giao dịch: migration lỗi thì cả giao dịch huỷ, ROLLBACK trả nguyên dữ liệu.
    await db.query(`BEGIN; UPDATE public.auto_outcome_policies SET lock_minutes = 10 WHERE error_code = '${NET01}' AND action_code = 'zalo_message_friend'`)
    await assert.rejects(db.query(V759.migration), /Chính sách NET01 của zalo_message_friend khác bản đã đọc/)
    await db.query('ROLLBACK')
    await db.query(`BEGIN; GRANT EXECUTE ON FUNCTION ${V759.SIG} TO PUBLIC`)
    await assert.rejects(db.query(V759.migration), /Chủ \/ quyền \/ cấu hình của public.aka_agent_engine_classify_signal/)
    await db.query('ROLLBACK')
    await db.query(`BEGIN; UPDATE public.auto_error SET public_code = 'Z199' WHERE error_code = 'err_zalo_112_message_group'`)
    await assert.rejects(db.query(V759.migration), /Hai mã Z112 hiện có khác bản đã đọc/)
    await db.query('ROLLBACK')
    assert.equal(await dump(), all0)
    pass('kiểm trước khi chạy: đã có trong sổ / chính sách NET01 khác bản đã đọc / quyền hàm khác / mã Z112 khác thì từ chối, không đổi gì')

    // Chạy thật.
    const t0 = Date.now()
    await db.query(V759.migration)
    const applyMs = Date.now() - t0
    assert.deepEqual([await fnMd5(V759.SIG), await fnMd5(V759.REPORT_SIG)], [V759.NEW_MD5, V759.REPORT_NEW_MD5])
    for (const [i, [action, phase, signal, expected]] of V759.SAMPLES.entries()) {
      assert.equal(await classify(action, phase, signal), expected, `mẫu ${i}: ${action} ${phase} ${JSON.stringify(signal.media ?? null)}`)
    }
    // Mọi tín hiệu khác (mã Zalo có luật, kể cả 112 ở thao tác không phải nhắn tin) với số đo tải lên ra đúng như trước V759.
    assert.equal(await val(`SELECT count(*) FROM v759_cls_before b
      WHERE NOT (b.code = '112' AND b.action = ANY ($1))
        AND (SELECT cs.error_code FROM public.aka_agent_engine_classify_signal('zalo', b.action, b.phase,
              jsonb_build_object('kind', 'zalo_code', 'code', b.code, 'message', 'x', 'media', $2::jsonb)) cs) IS DISTINCT FROM b.error_code`,
      [ACTIONS, JSON.stringify(UPLOAD_MEDIA)]), '0', 'phân loại của tín hiệu khác đổi')
    const policy = async (code, action, rt, phase) => (await db.query('SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, NULL, $3, $4) p', [code, action, rt, phase])).rows[0].p
    const strip = p => { const o = { ...p }; for (const k of ['revisions', 'policy_ids', 'log_template', 'campaign_note_template']) delete o[k]; return o }
    const zaloActions = (await db.query(`SELECT code FROM public.auto_account_actions WHERE code LIKE 'zalo\\_%' ORDER BY code`)).rows.map(r => r.code)
    for (const action of zaloActions) for (const rt of ['desktop', 'fly', 'server']) for (const phase of ['before_send', 'in_flight', 'after_send']) {
      assert.deepEqual(strip(await policy(CODE, action, rt, phase)), strip(await policy(NET01, action, rt, phase)), `${action} ${rt} ${phase}`)
    }
    for (const action of ACTIONS) {
      const p = await policy(CODE, action, 'server', 'after_send')
      assert.deepEqual([p.log_template, p.target_effect, p.lock_minutes, p.streak_threshold, p.target_streak_effect, p.campaign_effect, p.quota_effect],
        [LOG, 'requeue', 5, 4, 'increment', 'pause', 'no_count'], action)
    }
    for (const [code, title] of [[CODE, TITLE], [CODE_SEND, TITLE_SEND]]) {
      const err = (await db.query(`SELECT public_code, error_class, customer_title, customer_help, zalo_error_codes, is_active FROM public.auto_error WHERE error_code = $1`, [code])).rows[0]
      assert.deepEqual([err.public_code, err.error_class, err.customer_title, err.customer_help, err.zalo_error_codes, err.is_active],
        ['Z112', 'transient', title, HELP, [], true], code)
      for (const rt of ['desktop', 'fly', 'server']) for (const phase of ['before_send', 'in_flight', 'after_send']) {
        assert.deepEqual(strip(await policy(code, 'zalo_message_stranger', rt, phase)), strip(await policy(NET01, 'zalo_message_stranger', rt, phase)), `${code} ${rt} ${phase}`)
      }
    }
    assert.equal(await dump('others'), others0, 'mã, chính sách khác, luật, trạng thái, thiết lập giữ nguyên')
    for (const [i, [content, extra, images, record, expected]] of V759.HELPER_SAMPLES.entries()) {
      assert.equal(await val('SELECT private.aka_agent_engine_zalo_112_short_kind($1, $2::jsonb, $3::jsonb, $4)',
        [content, JSON.stringify(extra), JSON.stringify(images), record]), expected, `hàm đo chữ ngắn, mẫu ${i + 1}`)
    }
    for (const role of ['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api']) {
      if (await val('SELECT count(*) FROM pg_roles WHERE rolname = $1', [role]) === '0') continue
      assert.equal(await val(`SELECT has_function_privilege($1, '${V759.HELPER_SIG}', 'EXECUTE')`, [role]), false, `${role} gọi được hàm đo`)
    }
    await assert.rejects(db.query(V759.migration), /V759|khác bản đã đọc|Đã có mã/)
    await db.query('ROLLBACK')
    pass(`apply thật (${applyMs} ms): 112 ở bước tải tệp lên ra ${CODE}; chính sách = NET01 ở mọi thao tác Zalo / nơi chạy / pha, câu "${LOG}"; ${clsCount} cặp (mã Zalo, thao tác, pha) khác giữ phân loại; mọi thứ khác giữ nguyên; chạy lại bị chặn`)

    // Gỡ, rồi apply lại.
    await db.query(V759.rollback)
    assert.deepEqual([await fnMd5(V759.SIG), await fnMd5(V759.REPORT_SIG)], [V759.OLD_MD5, V759.REPORT_OLD_MD5])
    for (const [i, [action, phase, signal]] of V759.SAMPLES.entries()) assert.equal(await classify(action, phase, signal), before[i], `mẫu ${i} sau khi gỡ`)
    assert.equal(await dump('others'), others0, 'gỡ trả mọi dữ liệu khác như trước')
    assert.equal(await val(`SELECT count(*) FROM public.auto_outcome_policies WHERE error_code IN ($1, $2)`, [CODE, CODE_SEND]), '0')
    assert.equal(await val(`SELECT bool_and(is_delete) FROM public.auto_error WHERE error_code IN ($1, $2)`, [CODE, CODE_SEND]), true)
    assert.equal(await val(`SELECT to_regprocedure('${V759.HELPER_SIG}') IS NULL`), true, 'gỡ xoá hàm đo chữ ngắn')
    await assert.rejects(db.query(V759.rollback), /không phải bản V759/)
    await db.query('ROLLBACK')
    await db.query(V759.migration)
    assert.deepEqual([await fnMd5(V759.SIG), await fnMd5(V759.REPORT_SIG)], [V759.NEW_MD5, V759.REPORT_NEW_MD5])
    assert.equal(await val(`SELECT bool_and(is_active AND NOT is_delete) FROM public.auto_error WHERE error_code IN ($1, $2)`, [CODE, CODE_SEND]), true)
    pass('bản gỡ trả đúng thân hàm và phân loại cũ, gỡ lần hai bị từ chối, apply lại sau khi gỡ được')
  } finally { await db.end().catch(() => {}); stop() }
}

// ---- Phần B ---------------------------------------------------------------------------------------------------------------------------
async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-v759-'))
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
  const { connect, stop } = startCluster({ port: PORT + 1, label: 'aka-v759-engine-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    // Chuỗi như bài kiểm V727, thêm V727 + V732 (thân hàm như production 11/12/2026).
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
    assert.deepEqual([await fnMd5(V759.SIG), await fnMd5(V759.REPORT_SIG)], [V759.OLD_MD5, V759.REPORT_OLD_MD5])

    const data = {
      claimTarget: ctx => rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      markSending: (id, tok, action, step) => rpc('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4) AS r', [id, tok, action, step]),
      report: (id, tok, outcomes, final) => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, false) AS r', [id, tok, JSON.stringify(outcomes), final]),
      heartbeat: (acc, tok) => rpc('SELECT public.aka_agent_engine_heartbeat_v1($1, $2) AS r', [acc, tok]),
      release: (acc, tok) => rpc('SELECT public.aka_agent_engine_release_v1($1, $2) AS r', [acc, tok])
    }
    const STAFF = 9759, ORG = 759
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [ORG])
    await db.query('INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [STAFF])
    let nextId = 759000
    const phonesOf = n => Array.from({ length: n }, (_, i) => `09120000${String(i + 1).padStart(2, '0')}`)
    const make = async ({ images = ['/x/a.jpg', '/x/b.jpg'], n = 2, content = 'Chào #{FULL_NAME}', extra: more = {} } = {}) => {
      const account = ++nextId, campaign = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, STAFF, ORG])
      const extra = { enableMessage: true, ...more }
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content,
        extra_settings, images) OVERRIDING SYSTEM VALUE VALUES ($1, 'Nhắn SĐT', 'zalo_message_phone', $2, 'chờ xử lý', now() - interval '1 minute', false,
        $3, $4, $7, $5::jsonb, $6::jsonb)`, [campaign, account, STAFF, ORG, JSON.stringify(extra), JSON.stringify(images), content])
      for (const phone of phonesOf(n)) {
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, 'Khách', $3, 'chờ xử lý', false)`, [++nextId, campaign, phone])
      }
      return { account, campaign, images, extra, content }
    }
    /** Lỗi như cổng Desktop khi Zalo trả 112 cho yêu cầu tải lên: số đo hàng rào gắn vào lỗi (desktopZaloPort.sendMedia). */
    const z112 = stats => Object.assign(E.zaloPortErrorFrom(Object.assign(new Error('Lỗi không xác định'), { code: 112 }), { operation: 'send', answered: true }),
      stats ? { media: stats } : {})
    const UPLOAD = { stage: 'wait_file_done', zaloRequestStarted: false, uploads: 2, uploadMs: 900, fileDoneWaitMs: null, earlyFileDone: 0,
      listenerClosed: false, elapsedMs: 1500, timeoutMs: 90000 }
    const SEND = { ...UPLOAD, stage: 'send', zaloRequestStarted: true }
    /** b.media(i): số đo của lần gửi tệp thứ i bị Zalo trả 112 (null = gửi được). */
    const run = async (c, b = {}) => {
      const calls = [], lines = []
      let nMedia = 0
      const port = {
        findUser: async (_ctx, phone) => E.normalizeZaloFoundUser({ userId: `uid-${phone}`, display_name: 'Lan', zalo_name: 'Lan', globalId: `g-${phone}` }),
        phoneSearchLimitScope: async () => null, saveFoundUser: async () => {}, isOptedOut: async () => false,
        takeContentIndex: async () => 0, businessNow: async () => new Date(),
        sendText: async (_ctx, uid) => {
          calls.push(`text:${uid}`)
          if (b.text?.()) throw z112(null)
          return { response: { msgId: 'mt' }, msgId: 'mt' }
        },
        prepareMedia: async (_ctx, items) => items.map(item => ({ name: E.campaignMediaName(item), ref: `/tmp/${E.campaignMediaName(item)}` })),
        sendMedia: async (_ctx, input) => {
          calls.push(`media:${input.threadId}`)
          const stats = b.media?.(++nMedia)
          if (stats) throw z112(stats)
          return { response: { msgId: 'mm' }, msgId: 'mm' }
        },
        sendFriendRequest: async () => ({}), rewriteMessage: async (_ctx, content) => content, friendStatus: async () => null,
        applyLabel: async () => ({ kind: 'applied', labelText: null }), mirrorLabel: async () => {}, changeAlias: async () => '', applyAkaBizTags: async () => 1
      }
      const core = { id: c.campaign, actionId: 'zalo_message_phone', accountId: c.account, content: c.content, extraSettings: c.extra,
        images: c.images, dataTargetSourceMode: null }
      const result = await E.runUnit({ data, journal: new E.MemoryJournal(), clock: testClock(), events: { progress: l => lines.push(l.text), trace: () => {} } }, {
        runnerId: 'desktop:v759', runtimeTarget: 'desktop', staffId: STAFF, accountId: c.account, campaignId: c.campaign,
        campaignName: 'Nhắn SĐT', accountName: 'Zalo', campaignNote: null, targetLabel: E.zaloMessagePhoneTargetLabel,
        actionName: code => E.ZALO_MESSAGE_PHONE_ACTION_NAMES[code] ?? code, ...E.zaloMessagePhoneClaimPlan(core),
        buildSteps: () => E.buildZaloMessagePhoneSteps(core, port, { account: { id: c.account, name: 'Zalo' }, mediaStepTimeoutMs: 600000 }),
        validateCampaign: () => E.validateZaloMessagePhone(core, { zaloWeb: false }),
        onNoTarget: async info => rpc('SELECT public.aka_agent_engine_finish_campaign_v2($1, $2, NULL) AS r', [c.account, info.leaseToken]),
        pacing: { fullSeconds: 0 }, stepTimeoutMs: 5000, heartbeatMs: HEARTBEAT_MS, retry: { callTimeoutMs: 5000, backoffMs: [5, 10] }
      }, new AbortController().signal)
      const camp = (await rows('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [c.campaign]))[0]
      return {
        result, calls, lines, status: camp.status, note: camp.note,
        inputs: (await rows('SELECT status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [c.campaign])),
        details: (await rows(`SELECT status, error_code, log, counts_toward_limit FROM public.auto_campaign_details
          WHERE campaign_id = $1 AND action_code = 'zalo_message_stranger' ORDER BY id`, [c.campaign])),
        locks: (await rows(`SELECT action_code FROM public.auto_account_action_status WHERE account_id = $1 AND is_disable
          AND date_enable BETWEEN now() + interval '4 minutes' AND now() + interval '6 minutes' AND disabled_error_code = $2 ORDER BY action_code`,
          [c.account, CODE])).map(r => r.action_code),
        streak: Number(await val('SELECT coalesce((SELECT count_consecutive_bad_targets FROM public.auto_campaign_error_state WHERE campaign_id = $1), 0)', [c.campaign]))
      }
    }
    const unlock = c => db.query(`UPDATE public.auto_account_action_status SET is_disable = false, date_enable = now() - interval '1 second' WHERE account_id = $1`, [c.account])
    const st = r => r.inputs.map(x => x.status)
    const show = (label, r) => console.log(`     ${label}: chiến dịch "${r.status}"${r.note ? `, ghi chú "${r.note}"` : ''}; tiến trình: ${r.lines.filter(l => /⚠️|⏸|❌/.test(l)).join(' | ')}`)

    // ---- Trước V759: dựng lại ca 11/12 ------------------------------------------------------------------------------------------------
    const beforeScenario = async label => {
      const c = await make({ n: 5 })
      const r = await run(c, { media: () => UPLOAD })
      assert.deepEqual([r.status, r.note, st(r)], ['tạm dừng', OLD_STOP_NOTE, [...Array(4).fill('hoàn thành'), 'chờ xử lý']], `${label}: ${r.lines.join('\n')}`)
      assert.deepEqual(r.details.map(d => [d.status, d.error_code, d.log]), Array(4).fill(['thất bại', 'err_engine_zalo_112_message_too_long', OLD_LINE]))
      show(label, r)
    }
    await beforeScenario('trước V759')
    const FORMATTED = { content: '<p>Chào #{FULL_NAME}, bên em có ưu đãi</p>', extra: { formattedContentEnabled: true }, images: ['/x/a.jpg'] }
    const PARTIAL_STATS = { ...UPLOAD, uploads: 1 }
    const partialBefore = await make({ n: 5, ...FORMATTED })
    const rp0 = await run(partialBefore, { media: () => PARTIAL_STATS })
    assert.deepEqual([rp0.status, rp0.details.map(d => d.error_code)], ['tạm dừng', ['err_engine_zalo_112_message_too_long']], rp0.lines.join('\n'))
    assert.match(String(rp0.note), /Nội dung quá dài/)
    show('trước V759, chữ đã tới rồi ảnh bị 112', rp0)
    pass('trước V759 (dựng lại ca 11/12): Zalo trả 112 ở bước tải ảnh lên 4 lần liền thì 4 người nhận bị đóng "thất bại" dù chưa nhận gì, chiến dịch dừng với câu "Nội dung quá dài"')

    // Áp V759 như migration: dữ liệu + hai thân hàm (bảng sổ, lint view… không có trên DB thử nên không chạy cả tệp; phần A đã chạy cả tệp).
    const cut759 = (from, to) => V759.migration.slice(V759.migration.indexOf(from), V759.migration.indexOf(to))
    const apply759 = async () => {
      await db.query(cut759('INSERT INTO public.auto_error', 'CREATE OR REPLACE FUNCTION'))
      await db.query(V759.NEW); await db.query(V759.HELPER); await db.query(V759.REPORT_NEW_DEF)
    }
    await apply759()
    assert.deepEqual([await fnMd5(V759.SIG), await fnMd5(V759.REPORT_SIG)], [V759.NEW_MD5, V759.REPORT_NEW_MD5])

    // ---- Sau V759 ---------------------------------------------------------------------------------------------------------------------
    const afterScenarios = async label => {
      // 1. Một lần lỗi rồi Zalo hết lỗi: data về hàng đợi, tạm ngưng tài khoản 5 phút; hết khoá thì gửi lại được, không mất ai.
      const one = await make({ n: 3 })
      const r1 = await run(one, { media: i => i === 1 ? UPLOAD : null })
      assert.deepEqual([r1.status, st(r1)], ['chờ xử lý', ['chờ xử lý', 'chờ xử lý', 'chờ xử lý']], `${label} 1: ${r1.lines.join('\n')}`)
      assert.match(String(r1.inputs[0].note), /^Zalo báo lỗi khi tải ảnh, video hoặc tệp lên; thử lại lúc \d\d:\d\d \d\d\/\d\d \(Z112\)$/)
      assert.ok(r1.lines.some(l => /^⚠️ Nhắn tin người lạ "0912000001": Zalo báo lỗi khi tải ảnh, video hoặc tệp lên; thử lại lúc .*\(Z112\)$/.test(l)), r1.lines.join('\n'))
      assert.deepEqual([r1.details.length, r1.streak], [0, 1], 'không ghi lịch sử "thất bại", cộng chuỗi 1')
      assert.ok(r1.locks.includes('zalo_message_stranger') && r1.locks.includes('zalo_find_phone_user'), `khoá: ${r1.locks}`)
      // Lượt kế trong lúc còn khoá: không gửi gì, ghi chú chiến dịch nói chờ tới lúc nào.
      const wait = await run(one, { media: () => null })
      assert.match(String(wait.note), /^⏳ Zalo báo lỗi khi tải ảnh, video hoặc tệp lên, chạy tiếp lúc .*\(Z112\)$/)
      assert.deepEqual([wait.status, wait.calls.length], ['chờ xử lý', 0], 'còn khoá 5 phút: chưa chạy lại')
      await unlock(one)
      const r1b = await run(one, { media: () => null })
      assert.deepEqual([r1b.status, st(r1b), r1b.streak], ['hoàn thành', Array(3).fill('hoàn thành'), 0])
      assert.equal(r1b.calls.filter(x => x.startsWith('media:')).length, 3, 'mỗi người nhận gửi đúng một lần')
      assert.deepEqual(r1b.details.map(d => [d.status, d.counts_toward_limit]), Array(3).fill(['thành công', true]))
      show(`${label}, lỗi một lần`, r1); show(`${label}, lượt kế lúc còn khoá`, wait)
      // 2. Lỗi 4 lần liền (mỗi lần cách nhau hết khoá): tạm dừng với câu đã duyệt, không ai bị đóng.
      const four = await make({ n: 5 })
      let r2
      for (let i = 0; i < 4; i++) {
        r2 = await run(four, { media: () => UPLOAD })
        if (i < 3) { assert.equal(r2.status, 'chờ xử lý', `${label} 2, lần ${i + 1}`); await unlock(four) }
      }
      assert.deepEqual([r2.status, r2.note, st(r2)], ['tạm dừng', STOP_NOTE, Array(5).fill('chờ xử lý')], `${label} 2: ${r2.lines.join('\n')}`)
      assert.equal(r2.details.length, 0)
      assert.ok(r2.lines.includes(`⚠️ ${STOP_NOTE}`) && r2.lines.some(l => l.startsWith('⏸')), r2.lines.join('\n'))
      show(`${label}, lỗi 4 lần liền`, r2)
      // 3. 112 sau khi đã có yêu cầu gửi, chữ ngắn: Zalo đã trả lỗi nên người nhận chưa nhận gì; như lỗi tạm thời, câu "khi gửi tin" (anh chốt
      //    11/12/2026 "Áp luật chữ ngắn"). Chữ dài: như trước.
      const sent = await make({ n: 5 })
      let r3
      for (let i = 0; i < 4; i++) {
        r3 = await run(sent, { media: () => SEND })
        if (i === 0) {
          assert.deepEqual([r3.status, st(r3), r3.details.length], ['chờ xử lý', Array(5).fill('chờ xử lý'), 0], `${label} 3: ${r3.lines.join('\n')}`)
          assert.ok(r3.lines.some(l => /^⚠️ Nhắn tin người lạ "0912000001": Zalo báo lỗi khi gửi tin; thử lại lúc .*\(Z112\)$/.test(l)), r3.lines.join('\n'))
          assert.ok(Number(await val(`SELECT count(*) FROM public.auto_account_action_status WHERE account_id = $1 AND is_disable AND disabled_error_code = $2
            AND date_enable BETWEEN now() + interval '4 minutes' AND now() + interval '6 minutes'`, [sent.account, CODE_SEND])) > 0, 'tạm ngưng tài khoản 5 phút')
        }
        if (i < 3) await unlock(sent)
      }
      assert.deepEqual([r3.status, r3.note, st(r3)], ['tạm dừng', STOP_NOTE_SEND, Array(5).fill('chờ xử lý')], `${label} 3: ${r3.lines.join('\n')}`)
      assert.equal(await val(`SELECT count(*) FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND error_code = $2`, [sent.campaign, CODE_SEND]), '4')
      show(`${label}, đã gửi yêu cầu gửi tin, chữ ngắn`, r3)
      const sentLong = await make({ n: 5, content: 'a'.repeat(V759.SHORT_TEXT_MAX + 1) })
      const r3l = await run(sentLong, { media: () => SEND })
      assert.deepEqual([r3l.status, r3l.note], ['tạm dừng', OLD_STOP_NOTE], `${label} 3, chữ dài: ${r3l.lines.join('\n')}`)
      assert.deepEqual(r3l.details.map(d => d.error_code), Array(4).fill('err_engine_zalo_112_message_too_long'))
      // 4. Bản app không gửi số đo hàng rào (Zalo trình duyệt, Desktop cũ), chữ ngắn: như lỗi lúc tải tệp lên (phần bổ sung).
      const nostats = await make({ n: 5 })
      let r4
      for (let i = 0; i < 4; i++) {
        r4 = await run(nostats, { media: () => ({}) })
        if (i < 3) { assert.deepEqual([r4.status, st(r4)], ['chờ xử lý', Array(5).fill('chờ xử lý')], `${label} 4, lần ${i + 1}: ${r4.lines.join('\n')}`); await unlock(nostats) }
      }
      assert.deepEqual([r4.status, r4.note, st(r4), r4.details.length], ['tạm dừng', STOP_NOTE, Array(5).fill('chờ xử lý'), 0], `${label} 4: ${r4.lines.join('\n')}`)
      assert.equal(await val(`SELECT count(*) FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND error_code = $2`, [nostats.campaign, CODE]), '4')
      // Mẫu chữ dài nhất trên mốc chữ ngắn hoặc chiến dịch AI viết lại: như trước.
      for (const [name, opts] of [['chữ dài', { content: `${'Ngắn|'.repeat(3)}${'a'.repeat(V759.SHORT_TEXT_MAX + 1)}` }],
        ['AI viết lại', { extra: { rewriteContentEachRun: true } }]]) {
        const c4 = await make({ n: 5, ...opts })
        const r = await run(c4, { media: () => ({}) })
        assert.deepEqual([r.status, r.note], ['tạm dừng', OLD_STOP_NOTE], `${label} 4, ${name}: ${r.lines.join('\n')}`)
        assert.deepEqual(r.details.map(d => d.error_code), Array(4).fill('err_engine_zalo_112_message_too_long'), `${label} 4, ${name}`)
      }
      // 5. Tin chỉ có chữ, chữ ngắn: như lỗi tạm thời, câu "khi gửi tin"; 4 lần liền dừng với câu dừng của mã đó. Chữ dài: như cũ.
      const textOnly = await make({ n: 5, images: [] })
      let rt
      for (let i = 0; i < 4; i++) {
        rt = await run(textOnly, { text: () => true })
        if (i === 0) {
          assert.deepEqual([rt.status, st(rt), rt.details.length], ['chờ xử lý', Array(5).fill('chờ xử lý'), 0], `${label} 5: ${rt.lines.join('\n')}`)
          assert.ok(rt.lines.some(l => /^⚠️ Nhắn tin người lạ "0912000001": Zalo báo lỗi khi gửi tin; thử lại lúc .*\(Z112\)$/.test(l)), rt.lines.join('\n'))
          assert.ok(Number(await val(`SELECT count(*) FROM public.auto_account_action_status WHERE account_id = $1 AND is_disable AND disabled_error_code = $2
            AND date_enable BETWEEN now() + interval '4 minutes' AND now() + interval '6 minutes'`, [textOnly.account, CODE_SEND])) > 0, 'tạm ngưng tài khoản 5 phút')
        }
        if (i < 3) await unlock(textOnly)
      }
      assert.deepEqual([rt.status, rt.note, st(rt)], ['tạm dừng', STOP_NOTE_SEND, Array(5).fill('chờ xử lý')], `${label} 5: ${rt.lines.join('\n')}`)
      assert.equal(await val(`SELECT count(*) FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND error_code = $2`, [textOnly.campaign, CODE_SEND]), '4')
      show(`${label}, chỉ có chữ, chữ ngắn`, rt)
      const textLong = await make({ n: 5, images: [], content: 'a'.repeat(V759.SHORT_TEXT_MAX + 1) })
      const rtl = await run(textLong, { text: () => true })
      assert.deepEqual([rtl.status, rtl.note], ['tạm dừng', OLD_STOP_NOTE], `${label} 5, chữ dài: ${rtl.lines.join('\n')}`)
      // 6. Giao một phần, chữ đã tới rồi ảnh bị 112: như lỗi tải tệp; người nhận không gửi lại; 4 lần liền mới dừng, câu dừng mới.
      const partialMedia = await make({ n: 5, ...FORMATTED })
      let rp
      for (let i = 0; i < 4; i++) {
        rp = await run(partialMedia, { media: () => PARTIAL_STATS })
        assert.deepEqual(rp.details.map(d => [d.status, d.error_code, d.log]).at(-1),
          ['thất bại', CODE, `Người nhận đã nhận chữ nhưng chưa nhận được ảnh. ${TITLE} (Z112)`], `${label} 6, lần ${i + 1}: ${rp.lines.join('\n')}`)
        assert.equal(rp.inputs[i].status, 'hoàn thành', 'người nhận đã nhận chữ: không gửi lại')
        if (i < 3) { assert.equal(rp.status, 'chờ xử lý', `${label} 6, lần ${i + 1}: còn chạy`); await unlock(partialMedia) }
      }
      assert.deepEqual([rp.status, rp.note], ['tạm dừng', STOP_NOTE], `${label} 6: ${rp.lines.join('\n')}`)
      assert.equal(rp.calls.filter(x => x.startsWith('text:')).length, 1, 'mỗi lượt chỉ gửi chữ cho người nhận mới, không gửi lại chữ')
      show(`${label}, chữ đã tới rồi ảnh bị 112`, rp)
      // 7. Giao một phần, ảnh đã tới rồi chữ ngắn bị 112: lỗi khi gửi tin; người nhận không gửi lại (đã nhận ảnh); 4 lần liền mới dừng (trước
      //    đây dừng ngay với "Nội dung quá dài"). Chữ dài: như cũ, dừng ngay.
      const partText = await make({ n: 5 })
      let rq
      for (let i = 0; i < 4; i++) {
        rq = await run(partText, { text: () => true })
        assert.deepEqual(rq.details.map(d => [d.status, d.error_code, d.log]).at(-1),
          ['thất bại', CODE_SEND, `Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ${TITLE_SEND} (Z112)`], `${label} 7, lần ${i + 1}: ${rq.lines.join('\n')}`)
        assert.equal(rq.inputs[i].status, 'hoàn thành', 'người nhận đã nhận ảnh: không gửi lại')
        if (i < 3) { assert.equal(rq.status, 'chờ xử lý', `${label} 7, lần ${i + 1}: còn chạy`); await unlock(partText) }
      }
      assert.deepEqual([rq.status, rq.note], ['tạm dừng', STOP_NOTE_SEND], `${label} 7: ${rq.lines.join('\n')}`)
      assert.equal(await val(`SELECT count(*) FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND error_code = $2 AND delivery_state = 'partial'`,
        [partText.campaign, CODE_SEND]), '4')
      show(`${label}, ảnh đã tới rồi chữ ngắn bị 112`, rq)
      // Nội dung định dạng kèm 1 ảnh gửi chữ trước: chữ (lời gọi đầu) bị 112 thì là lỗi khi gửi tin, không phải lúc tải ảnh.
      const textFirst = await make({ n: 1, ...FORMATTED })
      const rtf = await run(textFirst, { text: () => true })
      assert.deepEqual([rtf.status, st(rtf), rtf.calls], ['chờ xử lý', ['chờ xử lý'], ['text:uid-0912000001']], `${label} 7, chữ trước: ${rtf.lines.join('\n')}`)
      assert.equal(await val(`SELECT error_code FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND error_code IS NOT NULL`, [textFirst.campaign]), CODE_SEND)
      const part = await make({ n: 1, content: 'a'.repeat(V759.SHORT_TEXT_MAX + 1) })
      const r5 = await run(part, { text: () => true })
      assert.deepEqual(r5.details.map(d => d.error_code), ['err_engine_zalo_112_message_too_long'], `${label} giao một phần, chữ dài: ${r5.lines.join('\n')}`)
      assert.equal(await val(`SELECT delivery_state FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND error_code IS NOT NULL`, [part.campaign]), 'partial')
      assert.equal(r5.status, 'tạm dừng', 'chữ dài: dừng ngay như cũ')
      show(`${label}, không có số đo, chữ ngắn`, r4)
    }
    await afterScenarios('sau V759')
    pass(`sau V759: lỗi một lần thì data về hàng đợi, tạm ngưng tài khoản 5 phút ("${LOG.replace('{until}', '…')} (Z112)"), hết khoá gửi lại đủ, không trùng; 4 lần liền thì dừng với "${STOP_NOTE}", không ai bị đóng`)
    pass(`sau V759, bản không gửi số đo: chữ ngắn thì như lỗi lúc tải tệp lên (4 lần liền dừng với câu mới, không ai bị đóng); mẫu chữ trên ${V759.SHORT_TEXT_MAX} ký tự hoặc AI viết lại thì như cũ`)
    pass(`sau V759: tin chỉ có chữ, chữ ngắn thì "${TITLE_SEND}; thử lại lúc …", 4 lần liền dừng với "${STOP_NOTE_SEND}" (chữ dài như cũ); chữ đã tới rồi ảnh bị 112 thì người nhận không gửi lại, câu "Người nhận đã nhận chữ nhưng chưa nhận được ảnh. ${TITLE} (Z112)", 4 lần liền mới dừng`)
    pass(`sau V759, luật chữ ngắn cho hai trường hợp còn lại: đã gửi yêu cầu gửi tin mà bị 112 thì "${TITLE_SEND}; thử lại lúc …", người nhận gửi lại; ảnh đã tới rồi chữ bị 112 thì "Người nhận đã nhận ảnh nhưng chưa nhận được chữ. ${TITLE_SEND} (Z112)", không gửi lại; cả hai 4 lần liền mới dừng với "${STOP_NOTE_SEND}"; chữ dài như cũ`)

    // ---- Gỡ -------------------------------------------------------------------------------------------------------------------------
    const cutRb = (from, to) => V759.rollback.slice(V759.rollback.indexOf(from), V759.rollback.indexOf(to))
    await db.query(V759.OLD); await db.query(V759.REPORT_OLD_DEF); await db.query(`DROP FUNCTION ${V759.HELPER_SIG}`)
    await db.query(cutRb('DELETE FROM public.auto_outcome_policies', '\nDO $post$'))
    assert.deepEqual([await fnMd5(V759.SIG), await fnMd5(V759.REPORT_SIG)], [V759.OLD_MD5, V759.REPORT_OLD_MD5])
    await beforeScenario('sau khi gỡ')
    pass('sau khi gỡ: về đúng hành vi trước V759')
  } finally { await db.end().catch(() => {}); stop() }
}

async function main() {
  const E = await loadEngine()
  await catalogPart()
  await enginePart(E)
  console.log(`OK V759: ${checks} nhóm kiểm`)
}
main().catch(error => { console.error(error); process.exit(1) })
