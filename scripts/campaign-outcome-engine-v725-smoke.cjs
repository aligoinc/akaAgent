#!/usr/bin/env node
// V725: Zalo 112 khi nhắn người lạ / bạn bè không dừng chiến dịch ở lần đầu: bỏ qua data đó (ghi "thất bại", không tính lượt, không thử lại),
// 4 data liền mới dừng; album đã tới rồi chữ bị từ chối vẫn dừng ngay như V509.
//   Phần A: bản sao danh mục engine production (scripts/fixtures/engine-v2-facebook/engine-catalog-20261126.json + chuỗi V659 → V698, hoặc
//           V725_CATALOG=<tệp của export-engine-catalog.cjs> đọc mới) chạy nguyên tệp migration / bản gỡ: kiểm trước khi chạy, chính sách sau
//           khi chạy ở mọi nơi chạy / pha, mã / chính sách / luật khác giữ nguyên, gỡ trả đúng, chạy lại bị chặn.
//   Phần B: lõi engine thật (packages/campaign-engine) + cổng Zalo giả trên PostgreSQL 17 có đủ chuỗi V495 → V698: cùng kịch bản trước V725
//           (bản đang chạy), sau V725 và sau khi gỡ.
// Không mạng, không dữ liệu khách. Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v725-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
const V725 = require('./build-v725-sql.cjs')
const V698 = require('./build-v698-sql.cjs')
const V687 = require('./build-v687-sql.cjs')
const V677 = require('./build-v677-sql.cjs')
const V659 = require('./build-v659-sql.cjs')
const V601 = require('./build-v601-sql.cjs')
const V581 = require('./build-v581-sql.cjs')
const chain = [499, 501, 503, 504, 505, 506, 507, 508, 509, 512, 515, 517, 527, 532].reduce((m, n) => ({ ...m, [n]: require(`./build-v${n}-sql.cjs`) }), {})

const PORT = Number(process.env.V725_TEST_PORT || 55725)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const FRESH = process.env.V725_CATALOG
const CATALOG = JSON.parse(FRESH ? fs.readFileSync(FRESH, 'utf8') : read('scripts/fixtures/engine-v2-facebook/engine-catalog-20261126.json'))
const { CODE, ACTIONS } = V725
const NOTE = 'Nội dung quá dài, vui lòng rút ngắn nội dung chiến dịch (gửi kèm 1 ảnh thì chữ dưới 2.000 ký tự) (Z112)'
const HELP = 'Rút ngắn nội dung tin nhắn rồi chạy tiếp chiến dịch. Gửi kèm đúng 1 ảnh thì chữ thành chú thích ảnh, Zalo chỉ nhận khoảng 2.000 ký tự.'
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

// Như bài kiểm V698: câu DAT04 của V679 và hàm chặn lúc lưu (không chạy cả V679 vì cần bảng nghiệp vụ).
const V679_TEXT = 'Người nhận nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không gửi được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này'
const V679_DATA = `UPDATE public.auto_outcome_policies SET target_effect = 'hold', log_template = '${V679_TEXT}', campaign_note_template = '${V679_TEXT}'
  WHERE error_code = 'err_engine_zalo_uid_other_account' AND action_code IS NULL`
const guardFunction = `CREATE SCHEMA IF NOT EXISTS private;
  ${V698.GUARD_OLD};
  REVOKE ALL ON FUNCTION ${V698.GUARD_SIG} FROM PUBLIC`
const roles = `DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$;
  REVOKE ALL ON FUNCTION ${V687.SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V687.SIG} TO service_role;
  REVOKE ALL ON FUNCTION ${V687.REPORT_SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V687.REPORT_SIG} TO service_role;
  GRANT EXECUTE ON FUNCTION ${V687.REPORT_SIG} TO aka_agent_chat_api; GRANT EXECUTE ON FUNCTION ${V687.REPORT_SIG} TO aka_agent_desktop`

// ---- Phần A ---------------------------------------------------------------------------------------------------------------------------
async function catalogPart() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v725-catalog-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    assert.equal(read(`migrations/${V725.NAME}.sql`), V725.migration, 'file migration = bản sinh')
    assert.equal(read(`migrations/${V725.ROLLBACK_NAME}.sql`), V725.rollback, 'file gỡ = bản sinh')
    await makeReplicaBuilder(CATALOG)(db)
    await db.query('SET check_function_bodies = off')
    if (!FRESH) {
      await db.query(read(`migrations/${V659.NAME}.sql`))
      await db.query(V687.REPORT_OLD_DEF)
    }
    await db.query('CREATE TABLE IF NOT EXISTS public.auto_system_statuses (code text PRIMARY KEY, report_group text)')
    await db.query(read('scripts/fixtures/engine-v2-media-network/policy-lint-view-20261130.sql'))
    await db.query(roles)
    if (!FRESH) {
      await db.query(V677.migration)
      await db.query(V679_DATA)
      await db.query(`INSERT INTO public.auto_system_settings (id, key, value) OVERRIDING SYSTEM VALUE SELECT 990725, 'engine.error_watch', '{"knownCodes":["err_network_offline","err_media_file_missing"]}'
        WHERE NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch')`)
      await db.query(V687.migration)
      await db.query(guardFunction)
      await db.query(V698.migration)
    }
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const body = async () => md5(await val(`SELECT pg_get_functiondef('${V725.REPORT_SIG}'::regprocedure)`))
    assert.equal(await body(), V725.REPORT_OLD_MD5)
    pass(`bản sao ${FRESH ? 'đọc mới từ production' : '26/11 + V659 → V698'}: report_v1 đúng thân production (md5 ${V725.REPORT_OLD_MD5})`)

    const policy = async (code, action, rt, phase) => (await db.query('SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, NULL, $3, $4) p', [code, action, rt, phase])).rows[0].p
    const pick = p => [p.target_streak_effect, p.streak_threshold ?? null, p.run_effect, p.campaign_effect, p.target_effect, p.quota_effect, p.remaining_steps,
      p.detail_mode, p.error_class]
    const expectAll = async (want, label) => {
      for (const action of ACTIONS) for (const rt of ['desktop', 'fly', 'server']) for (const phase of ['before_send', 'in_flight', 'after_send']) {
        assert.deepEqual(pick(await policy(CODE, action, rt, phase)), want, `${label}: ${action} ${rt} ${phase}`)
      }
    }
    const OLD = ['ignore', null, 'stop_campaign', 'pause', 'requeue', 'no_count', 'skip', 'suppress', 'content_config']
    const NEW = ['increment', 4, 'continue', 'pause', 'complete', 'no_count', 'skip', 'write', 'content_config']
    await expectAll(OLD, 'trước V725')
    // Mã nhóm content_config nào đang có ngưỡng: chỗ sửa report_v1 (giao một phần) chỉ đổi hành vi của các cặp này.
    const thresholdContent = async () => (await db.query(`SELECT DISTINCT e.error_code || '×' || a.code AS k
      FROM public.auto_error e CROSS JOIN public.auto_account_actions a CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t)
      CROSS JOIN LATERAL (SELECT public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, 'after_send') p) x
      WHERE e.is_active AND NOT e.is_delete AND x.p->>'error_class' = 'content_config' AND (x.p->>'streak_threshold') IS NOT NULL ORDER BY 1`)).rows.map(r => r.k)
    assert.deepEqual(await thresholdContent(), [], 'trước V725 không mã content_config nào có ngưỡng')
    pass('trước V725: Z112 × nhắn người lạ / bạn bè dừng chiến dịch ngay (không cộng chuỗi) ở mọi nơi chạy / pha; không mã content_config nào có ngưỡng')

    const dump = async ({ others = false } = {}) => md5(JSON.stringify([
      (await db.query(`SELECT to_jsonb(e) - 'updated_at' r FROM public.auto_error e ORDER BY id`)).rows,
      (await db.query(`SELECT to_jsonb(p) - 'revision' - 'updated_at' - 'updated_by' r FROM public.auto_outcome_policies p
        ${others ? `WHERE NOT (error_code = '${CODE}' AND action_code = ANY ($1))` : ''} ORDER BY id`, others ? [ACTIONS] : [])).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_outcome_signal_rules p ORDER BY id')).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_status p ORDER BY id')).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_system_settings p ORDER BY id')).rows]))
    // Bản sao không có cột mô tả (export bỏ cột chữ dài): đặt mô tả như production để kiểm hậu tố [V725] và bản gỡ trả đúng.
    const DESC = 'Chép từ err_zalo_message_too_long (V509).'
    await db.query(`UPDATE public.auto_outcome_policies SET description = $1 WHERE error_code = '${CODE}' AND action_code = ANY ($2)`, [DESC, ACTIONS])
    const all0 = await dump(), others0 = await dump({ others: true })

    // Kiểm trước khi chạy.
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V725.NAME}')`)
    await assert.rejects(db.query(V725.migration), /V725 đã có trong sổ migration/)
    await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    await db.query(V725.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.equal(await body(), V725.REPORT_OLD_MD5, 'apply rồi ROLLBACK không đổi thân hàm')
    assert.equal(await dump(), all0, 'apply rồi ROLLBACK không đổi dữ liệu')
    await db.query(`UPDATE public.auto_outcome_policies SET streak_threshold = 3 WHERE error_code = '${CODE}' AND action_code = 'zalo_message_friend'`)
    await assert.rejects(db.query(V725.migration), /khác bản V509, không tự đổi/)
    await db.query('ROLLBACK')
    await db.query(`UPDATE public.auto_outcome_policies SET streak_threshold = NULL WHERE error_code = '${CODE}' AND action_code = 'zalo_message_friend'`)
    await db.query(`UPDATE public.auto_error SET customer_help = NULL WHERE error_code = '${CODE}'`)
    await assert.rejects(db.query(V725.migration), /khác bản V509 \(nhóm content_config, Z112, có câu bước tiếp theo\)/)
    await db.query('ROLLBACK')
    await db.query(`UPDATE public.auto_error SET customer_help = $1 WHERE error_code = '${CODE}'`, [HELP])
    await db.query(`GRANT EXECUTE ON FUNCTION ${V725.REPORT_SIG} TO PUBLIC`)
    await assert.rejects(db.query(V725.migration), /Chủ \/ quyền \/ cấu hình của public.aka_agent_engine_report_v1/)
    await db.query('ROLLBACK')
    await db.query(`REVOKE EXECUTE ON FUNCTION ${V725.REPORT_SIG} FROM PUBLIC`)
    assert.equal(await dump(), all0)
    pass('kiểm trước khi chạy: đã có trong sổ / dòng chính sách khác V509 / mã thiếu câu bước tiếp theo / quyền hàm khác thì từ chối, không đổi gì')

    // Chạy thật.
    const t0 = Date.now()
    await db.query(V725.migration)
    const applyMs = Date.now() - t0
    assert.equal(await body(), V725.REPORT_NEW_MD5)
    await expectAll(NEW, 'sau V725')
    assert.equal(await dump({ others: true }), others0, 'mã, chính sách khác, luật, trạng thái, thiết lập giữ nguyên')
    assert.deepEqual(await thresholdContent(), ACTIONS.map(a => `${CODE}×${a}`).sort())
    const base = await policy(CODE, null, 'desktop', 'after_send')
    assert.deepEqual([base.target_streak_effect, base.run_effect, base.campaign_effect], ['increment', 'end_unit', 'pause'], 'dòng theo mã không đổi')
    assert.deepEqual((await db.query(`SELECT description FROM public.auto_outcome_policies WHERE error_code = $1 AND action_code = ANY ($2) ORDER BY id`,
      [CODE, ACTIONS])).rows.map(r => r.description), [DESC + V725.SUFFIX, DESC + V725.SUFFIX], 'mô tả nối hậu tố [V725]')
    const failedId = Number(await val(`SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1`))
    for (const a of ACTIONS) for (const rt of ['desktop', 'fly', 'server']) {
      assert.equal(Number((await policy(CODE, a, rt, 'after_send')).detail_status_id), failedId, `${a} ${rt}: dòng lịch sử "thất bại"`)
    }
    await assert.rejects(db.query(V725.migration), /khác bản V509|khác bản đã đọc/)
    await db.query('ROLLBACK')
    pass(`apply thật (${applyMs} ms): Z112 × nhắn người lạ / bạn bè bỏ qua data (hoàn thành, ghi "thất bại", không tính lượt), cộng chuỗi, ngưỡng 4, lượt chạy tiếp, mọi nơi chạy / pha; chỉ 2 cặp này đổi; chạy lại bị chặn`)

    // Gỡ.
    await db.query(V725.rollback)
    assert.equal(await body(), V725.REPORT_OLD_MD5)
    await expectAll(OLD, 'sau khi gỡ')
    assert.equal(await dump(), all0, 'gỡ trả mọi dữ liệu như trước (bỏ số phiên bản / giờ sửa)')
    await assert.rejects(db.query(V725.rollback), /chưa có V725/)
    await db.query('ROLLBACK')
    await db.query(V725.migration)
    assert.equal(await body(), V725.REPORT_NEW_MD5)
    await expectAll(NEW, 'apply lại')
    pass('bản gỡ trả đúng thân hàm và chính sách V509, gỡ lần hai bị từ chối, apply lại được')
  } finally { await db.end().catch(() => {}); stop() }
}

// ---- Phần B ---------------------------------------------------------------------------------------------------------------------------
async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-v725-'))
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
  const { connect, stop } = startCluster({ port: PORT + 1, label: 'aka-v725-engine-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    // Chuỗi như bài kiểm V698 (thân hàm như production sau V698).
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
    const rows = async (sql, args = []) => (await db.query(sql, args)).rows
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const rpc = async (sql, args) => (await db.query(sql, args)).rows[0].r
    const body = async () => md5(await val(`SELECT pg_get_functiondef('${V725.REPORT_SIG}'::regprocedure)`))
    assert.equal(await body(), V725.REPORT_OLD_MD5)

    const data = {
      claimTarget: ctx => rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      markSending: (id, tok, action, step) => rpc('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4) AS r', [id, tok, action, step]),
      report: (id, tok, outcomes, final) => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, false) AS r', [id, tok, JSON.stringify(outcomes), final]),
      heartbeat: (acc, tok) => rpc('SELECT public.aka_agent_engine_heartbeat_v1($1, $2) AS r', [acc, tok]),
      release: (acc, tok) => rpc('SELECT public.aka_agent_engine_release_v1($1, $2) AS r', [acc, tok])
    }
    const STAFF = 9725, ORG = 725
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [ORG])
    await db.query('INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [STAFF])
    let nextId = 997000
    const phonesOf = n => Array.from({ length: n }, (_, i) => `09120000${String(i + 1).padStart(2, '0')}`)
    const make = async ({ images = [], n = 2, extra: more = {} } = {}) => {
      const account = ++nextId, campaign = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, STAFF, ORG])
      const extra = { enableMessage: true, ...more }
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content,
        extra_settings, images) OVERRIDING SYSTEM VALUE VALUES ($1, 'Nhắn SĐT', 'zalo_message_phone', $2, 'chờ xử lý', now() - interval '1 minute', false,
        $3, $4, 'Chào #{FULL_NAME}', $5::jsonb, $6::jsonb)`, [campaign, account, STAFF, ORG, JSON.stringify(extra), JSON.stringify(images)])
      for (const phone of phonesOf(n)) {
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, 'Khách', $3, 'chờ xử lý', false)`, [++nextId, campaign, phone])
      }
      return { account, campaign, images, extra }
    }
    const z112 = () => E.zaloPortErrorFrom(Object.assign(new Error('Lỗi không xác định'), { code: 112 }), { operation: 'send', answered: true })
    // b.text(i) / b.media(i): true thì lần gọi thứ i (từ 1) của bước đó bị Zalo trả 112 "Lỗi không xác định".
    const run = async (c, b = {}) => {
      const calls = [], lines = []
      let nText = 0, nMedia = 0
      const port = {
        findUser: async (_ctx, phone) => {
          calls.push(`find:${phone}`)
          return E.normalizeZaloFoundUser({ userId: `uid-${phone}`, display_name: 'Lan', zalo_name: 'Lan', globalId: `g-${phone}` })
        },
        phoneSearchLimitScope: async () => null, saveFoundUser: async () => {}, isOptedOut: async () => false,
        takeContentIndex: async () => 0, businessNow: async () => new Date(),
        sendText: async (_ctx, uid) => {
          calls.push(`text:${uid}`)
          if (b.text?.(++nText, uid)) throw z112()
          return { response: { msgId: 'mt' }, msgId: 'mt' }
        },
        prepareMedia: async (_ctx, items) => items.map(item => ({ name: E.campaignMediaName(item), ref: `/tmp/${E.campaignMediaName(item)}` })),
        sendMedia: async (_ctx, input) => {
          calls.push(`media:${input.stepKey}`)
          if (b.media?.(++nMedia)) throw z112()
          return { response: { msgId: 'mm' }, msgId: 'mm' }
        },
        sendFriendRequest: async () => ({}), rewriteMessage: async (_ctx, content) => content, friendStatus: async () => null,
        applyLabel: async () => ({ kind: 'applied', labelText: null }), mirrorLabel: async () => {}, changeAlias: async () => '', applyAkaBizTags: async () => 1
      }
      const core = { id: c.campaign, actionId: 'zalo_message_phone', accountId: c.account, content: 'Chào #{FULL_NAME}', extraSettings: c.extra,
        images: c.images, dataTargetSourceMode: null }
      const result = await E.runUnit({ data, journal: new E.MemoryJournal(), clock: testClock(), events: { progress: l => lines.push(l.text), trace: () => {} } }, {
        runnerId: 'desktop:v725', runtimeTarget: 'desktop', staffId: STAFF, accountId: c.account, campaignId: c.campaign,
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
        details: (await rows(`SELECT status, error_code, counts_toward_limit, log FROM public.auto_campaign_details
          WHERE campaign_id = $1 AND action_code = 'zalo_message_stranger' ORDER BY id`, [c.campaign])),
        used: Number(await val(`SELECT coalesce((SELECT count_action_in_day FROM public.auto_account_action_status WHERE account_id = $1
          AND action_code = 'zalo_message_stranger'), 0)`, [c.account])),
        streak: Number(await val('SELECT coalesce((SELECT count_consecutive_bad_targets FROM public.auto_campaign_error_state WHERE campaign_id = $1), 0)', [c.campaign]))
      }
    }
    const st = r => r.inputs.map(x => x.status)
    const texts = r => r.calls.filter(x => x.startsWith('text:')).length
    const show = (label, r) => console.log(`     ${label}: chiến dịch "${r.status}"${r.note ? `, ghi chú "${r.note}"` : ''}; tiến trình: ${r.lines.filter(l => /⚠️|⏸|❌/.test(l)).join(' | ')}`)

    // ---- B0. Bản đang chạy (V509): một lần 112 lẻ dừng cả chiến dịch (như 04/12/2026) -------------------------------------------------------
    const b0 = await run(await make({ n: 5 }), { text: i => i === 1 })
    assert.deepEqual([b0.status, b0.note, texts(b0)], ['tạm dừng', NOTE, 1])
    assert.deepEqual(st(b0), Array(5).fill('chờ xử lý'))
    pass('bản đang chạy: một lần Zalo trả 112 khi nhắn người lạ là tạm dừng cả chiến dịch ngay (dựng lại ca 04/12/2026)')
    show('trước V725', b0)

    // Áp V725 như migration: dữ liệu + thân report_v1 (bảng sổ, lint view… không có trên DB thử nên không chạy cả tệp; phần A đã chạy cả tệp).
    await db.query(V725.POLICY_SQL)
    await db.query(V725.REPORT_NEW_DEF)
    assert.equal(await body(), V725.REPORT_NEW_MD5)

    // ---- B1. 112 lẻ (Zalo trả hàng loạt trong ~40 giây): không dừng, bỏ qua data đó, chạy tiếp người sau ------------------------------------
    const b1 = await run(await make({ n: 5 }), { text: i => i === 1 })
    assert.deepEqual([b1.status, texts(b1), b1.streak], ['hoàn thành', 5, 0], 'gửi tiếp 4 người sau, chiến dịch hoàn thành')
    assert.deepEqual(st(b1), Array(5).fill('hoàn thành'), 'data bị 112 đóng luôn, không thử lại')
    assert.equal(b1.inputs[0].note, 'Nội dung quá dài (Z112)')
    assert.deepEqual(b1.details.map(d => d.status), ['thất bại', ...Array(4).fill('thành công')])
    assert.deepEqual([b1.details[0].error_code, b1.details[0].counts_toward_limit, b1.details[0].log], [CODE, false, 'Nội dung quá dài (Z112)'])
    assert.equal(b1.used, 4, 'chỉ tính lượt 4 tin đã gửi')
    assert.ok(b1.lines.some(l => l.includes('Nội dung quá dài (Z112)')) && !b1.lines.some(l => l.startsWith('⏸')), b1.lines.join('\n'))
    show('sau V725, 112 lẻ', b1)
    pass('sau V725, 112 lẻ: chiến dịch chạy tiếp và hoàn thành; data bị 112 đóng luôn (lịch sử "thất bại", không tính lượt, không thử lại)')

    // ---- B2. 112 liên tục (chữ dài thật): 4 data liền thì dừng, câu dừng có lời dặn rút ngắn -------------------------------------------------
    const b2 = await run(await make({ n: 6 }), { text: () => true })
    const STREAK_NOTE = `Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Nội dung quá dài (Z112). ${HELP}`
    assert.deepEqual([b2.status, texts(b2), b2.streak], ['tạm dừng', 4, 4])
    assert.equal(b2.note, STREAK_NOTE)
    assert.deepEqual(st(b2), [...Array(4).fill('hoàn thành'), 'chờ xử lý', 'chờ xử lý'], '4 data đã thử bị bỏ qua, 2 data sau còn nguyên')
    assert.deepEqual([b2.details.map(d => d.status), b2.used], [Array(4).fill('thất bại'), 0])
    assert.ok(b2.lines.some(l => l.startsWith('⏸')), b2.lines.join('\n'))
    show('sau V725, 112 liên tục', b2)
    pass(`sau V725, 112 liên tục: dừng sau đúng 4 data liền (4 data đó bỏ qua, 2 data sau còn nguyên), không tính lượt; ghi chú "${b2.note}"`)

    // 112 xen kẽ với gửi được: chuỗi về 0 mỗi lần gửi được nên không dừng.
    const b3 = await run(await make({ n: 8 }), { text: i => i % 2 === 1 })
    assert.deepEqual([b3.status, texts(b3), st(b3)], ['hoàn thành', 8, Array(8).fill('hoàn thành')])
    assert.deepEqual(b3.details.map(d => d.status), Array(4).fill(['thất bại', 'thành công']).flat())
    pass('sau V725: 112 xen kẽ với gửi được không dừng, chiến dịch hoàn thành')

    // ---- B5. 1 ảnh kèm chữ (chữ thành chú thích) bị 112: như chỉ chữ ------------------------------------------------------------------------
    const b5 = await run(await make({ images: [{ name: 'a.jpg', localPath: '/x/a.jpg' }], n: 5 }), { media: () => true })
    assert.deepEqual([b5.status, b5.note, b5.calls.filter(x => x.startsWith('media:')).length, b5.used], ['tạm dừng', STREAK_NOTE, 4, 0])
    assert.deepEqual(st(b5), [...Array(4).fill('hoàn thành'), 'chờ xử lý'])
    const b5b = await run(await make({ images: [{ name: 'a.jpg', localPath: '/x/a.jpg' }], n: 3 }), { media: i => i === 2 })
    assert.deepEqual([b5b.status, st(b5b)], ['hoàn thành', Array(3).fill('hoàn thành')])
    pass('sau V725, 1 ảnh kèm chữ bị 112: lẻ thì bỏ qua data đó và chạy tiếp, liên tục thì dừng sau 4 data liền')

    // ---- B6. Album rồi chữ, chữ bị 112 (ảnh đã tới): vẫn dừng ngay như V509 -----------------------------------------------------------------
    const b6 = await run(await make({ images: ['/x/a.jpg', '/x/b.jpg'], n: 3 }), { text: () => true })
    assert.deepEqual(b6.calls.filter(x => !x.startsWith('find:')), ['media:send_media', 'text:uid-0912000001'], 'dừng ngay ở data đầu')
    assert.deepEqual([b6.status, b6.note, st(b6)], ['tạm dừng', NOTE, ['hoàn thành', 'chờ xử lý', 'chờ xử lý']])
    assert.equal(b6.details.length, 1)
    assert.deepEqual([b6.details[0].status, b6.details[0].error_code, b6.details[0].counts_toward_limit], ['thất bại', CODE, true])
    assert.equal(b6.details[0].log, 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ. Nội dung quá dài (Z112)', 'câu giao một phần của V647')
    assert.equal(b6.streak, 0, 'giao một phần không cộng chuỗi')
    show('sau V725, album rồi chữ bị 112', b6)
    pass('sau V725, album đã tới rồi chữ bị 112: vẫn dừng chiến dịch ngay ở data đầu như V509 (ghi "thất bại", tính lượt, data hoàn thành)')

    // ---- B8. Một data lỗi thật giữa danh sách (người khác gửi được, riêng người này luôn 112), giới hạn 3 tin / 65 phút -----------------------
    // Lượt chạy kết thúc khi chạm giới hạn giờ; lượt sau chạy sau khi lùi giờ kết quả 70 phút (như đã qua khung giờ). Data bị 112 đóng ngay lần
    // đầu nên các lượt sau không thử lại. Đếm số lần thử / tra SĐT người lỗi và người khác có bị gửi lại không.
    const BAD_PHONE = '0912000001', BAD = `uid-${BAD_PHONE}`
    const c8 = await make({ n: 8, extra: { actionLimits: { rateLimitCount: 3, rateLimitMinutes: 65, dailyLimit: 1000, sleepBetweenActions: 0 } } })
    const units = [], sentTo = []
    let last8
    for (let u = 0; u < 15; u++) {
      last8 = await run(c8, { text: (_i, uid) => uid === BAD })
      const texts8 = last8.calls.filter(x => x.startsWith('text:'))
      sentTo.push(...texts8.filter(x => x !== `text:${BAD}`))
      units.push({ bad: texts8.filter(x => x === `text:${BAD}`).length, others: texts8.length - texts8.filter(x => x === `text:${BAD}`).length,
        badLookups: last8.calls.filter(x => x === `find:${BAD_PHONE}`).length, status: last8.status, streak: last8.streak })
      if (last8.status === 'tạm dừng' || last8.status === 'hoàn thành') break
      await db.query(`UPDATE public.auto_campaign_details SET created_at = created_at - interval '70 minutes' WHERE campaign_id = $1`, [c8.campaign])
    }
    console.log('     B8 từng lượt:', units.map((x, i) => `lượt ${i + 1}: thử người lỗi ${x.bad} lần, gửi người khác ${x.others}, chuỗi ${x.streak}, ${x.status}`).join(' | '))
    assert.deepEqual([units.reduce((n, x) => n + x.bad, 0), units.reduce((n, x) => n + x.badLookups, 0)], [1, 1], 'người lỗi chỉ thử và tra SĐT đúng 1 lần')
    assert.deepEqual([new Set(sentTo).size, sentTo.length], [7, 7], '7 người khác nhận đúng 1 tin')
    assert.deepEqual([last8.status, st(last8)], ['hoàn thành', Array(8).fill('hoàn thành')])
    pass(`sau V725, 1 data lỗi thật giữa 8 data (giới hạn 3 tin / 65 phút): người lỗi chỉ thử 1 lần rồi bỏ qua, ${units.length} lượt chạy, 7 người khác nhận đúng 1 tin, chiến dịch hoàn thành`)

    // ---- B7. Gỡ: về hành vi V509 --------------------------------------------------------------------------------------------------------------
    await db.query(V725.POLICY_ROLLBACK_SQL)
    await db.query(V725.REPORT_OLD_DEF)
    assert.equal(await body(), V725.REPORT_OLD_MD5)
    const b7 = await run(await make({ n: 5 }), { text: i => i === 1 })
    assert.deepEqual([b7.status, b7.note, texts(b7)], ['tạm dừng', NOTE, 1])
    const b7b = await run(await make({ images: ['/x/a.jpg', '/x/b.jpg'], n: 3 }), { text: () => true })
    assert.deepEqual([b7b.status, b7b.note, st(b7b)], ['tạm dừng', NOTE, ['hoàn thành', 'chờ xử lý', 'chờ xử lý']])
    pass('sau khi gỡ: một lần 112 lại dừng ngay như V509; album rồi chữ bị 112 như trước')
  } finally { await db.end().catch(() => {}); stop() }
}

async function main() {
  const E = await loadEngine()
  await catalogPart()
  await enginePart(E)
  console.log(`OK V725: ${checks} nhóm kiểm`)
}
main().catch(error => { console.error(error); process.exit(1) })
