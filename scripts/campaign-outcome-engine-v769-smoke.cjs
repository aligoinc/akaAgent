#!/usr/bin/env node
// V769: HTTP 5xx lúc tải tệp lên Zalo, khi chưa có yêu cầu gửi tin nào, xử lý như lỗi mạng (NET01): data về hàng đợi, không đóng "không rõ đã gửi".
//   Phần A: bản sao danh mục engine production (scripts/fixtures/engine-v2-facebook/engine-catalog-20261211.json + V759 + thân report_v1 của fixture, hoặc
//           V769_CATALOG=<tệp của export-engine-catalog.cjs> đọc mới) chạy nguyên tệp migration / bản gỡ: kiểm trước khi chạy, không đổi dòng dữ liệu
//           nào, chạy lại bị chặn, gỡ trả đúng, gỡ rồi apply lại được.
//   Phần B: lõi engine thật (packages/campaign-engine) + cổng Zalo giả trên PostgreSQL 17 có đủ chuỗi V495 → V759 + thân report_v1 của fixture: cùng
//           kịch bản trước V769, sau V769 (tín hiệu của lõi cũ lẫn lõi mới) và sau khi gỡ; bảng so mọi tổ hợp tín hiệu, chỉ đúng nhóm nêu trên đổi.
// Không mạng, không dữ liệu khách. Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v769-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
const V769 = require('./build-v769-sql.cjs')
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

const PORT = Number(process.env.V769_TEST_PORT || 55767)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const FRESH = process.env.V769_CATALOG
const CATALOG = JSON.parse(FRESH ? fs.readFileSync(FRESH, 'utf8') : read('scripts/fixtures/engine-v2-facebook/engine-catalog-20261211.json'))
const { CODE, OLD_CODE } = V769
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

const roles = `DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$;
  REVOKE ALL ON FUNCTION ${V759.SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V759.SIG} TO service_role;
  REVOKE ALL ON FUNCTION ${V769.REPORT_SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V769.REPORT_SIG} TO service_role;
  GRANT EXECUTE ON FUNCTION ${V769.REPORT_SIG} TO aka_agent_chat_api; GRANT EXECUTE ON FUNCTION ${V769.REPORT_SIG} TO aka_agent_desktop`

// ---- Phần A ---------------------------------------------------------------------------------------------------------------------------
async function catalogPart() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v769-catalog-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    assert.equal(read(`migrations/${V769.NAME}.sql`), V769.migration, 'file migration = bản sinh')
    assert.equal(read(`migrations/${V769.ROLLBACK_NAME}.sql`), V769.rollback, 'file gỡ = bản sinh')
    await makeReplicaBuilder(CATALOG)(db)
    await db.query('SET check_function_bodies = off')
    await db.query('CREATE TABLE IF NOT EXISTS public.auto_system_statuses (code text PRIMARY KEY, report_group text)')
    await db.query(read('scripts/fixtures/engine-v2-media-network/policy-lint-view-20261130.sql'))
    await db.query(roles)
    if (!FRESH) { await db.query(V759.migration); await db.query(V769.CAUSE_STUB); await db.query(V769.REPORT_OLD_DEF) }
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const body = async () => md5(await val(`SELECT pg_get_functiondef('${V769.REPORT_SIG}'::regprocedure)`))
    assert.equal(await body(), V769.REPORT_OLD_MD5)
    pass(`bản sao ${FRESH ? 'đọc mới từ production' : 'đọc 11/12/2026 + V759 + fixture 12/12/2026'}: report_v1 đúng thân production (md5 ${V769.REPORT_OLD_MD5})`)

    const dump = async () => {
      const tables = []
      for (const t of ['auto_error', 'auto_outcome_policies', 'auto_outcome_signal_rules', 'auto_status', 'auto_system_settings']) {
        tables.push((await db.query(`SELECT to_jsonb(x) r FROM public.${t} x ORDER BY id`)).rows)
      }
      return md5(JSON.stringify(tables))
    }
    const all0 = await dump()
    const refuse = async (setup, pattern) => {
      await db.query(`BEGIN; ${setup}`)
      await assert.rejects(db.query(V769.migration), pattern)
      await db.query('ROLLBACK')
    }
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V769.NAME}')`)
    await assert.rejects(db.query(V769.migration), /V769 đã có trong sổ migration/)
    await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    await db.query(V769.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.equal(await body(), V769.REPORT_OLD_MD5, 'apply rồi ROLLBACK không đổi thân hàm')
    await refuse(`GRANT EXECUTE ON FUNCTION ${V769.REPORT_SIG} TO PUBLIC`, /Chủ \/ quyền \/ cấu hình của public.aka_agent_engine_report_v1/)
    await refuse(`UPDATE public.auto_outcome_policies SET lock_minutes = 10 WHERE error_code = '${CODE}' AND action_code = 'zalo_message_group'`, /chính sách NET01 × zalo_message_group .* khác bản đã đọc/)
    assert.equal(await dump(), all0)
    pass('kiểm trước khi chạy: đã có trong sổ / quyền hàm khác / chính sách NET01 khác bản đã đọc thì từ chối, không đổi gì')

    const t0 = Date.now()
    await db.query(V769.migration)
    const ms = Date.now() - t0
    assert.equal(await body(), V769.REPORT_NEW_MD5)
    assert.equal(await dump(), all0, 'không đổi dòng dữ liệu nào')
    await assert.rejects(db.query(V769.migration), /khác bản V765, dừng/)
    await db.query('ROLLBACK')
    await db.query(V769.rollback)
    assert.equal(await body(), V769.REPORT_OLD_MD5)
    await assert.rejects(db.query(V769.rollback), /không phải bản V769/)
    await db.query('ROLLBACK')
    await db.query(V769.migration)
    assert.equal(await body(), V769.REPORT_NEW_MD5)
    assert.equal(await dump(), all0)
    pass(`apply thật (${ms} ms): chỉ đổi thân report_v1, không đổi dòng dữ liệu nào; chạy lại bị chặn; gỡ trả đúng thân cũ, gỡ lần hai bị từ chối; apply lại được`)
  } finally { await db.end().catch(() => {}); stop() }
}

// ---- Phần B ---------------------------------------------------------------------------------------------------------------------------
async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-v769-'))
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
  const { connect, stop } = startCluster({ port: PORT + 1, label: 'aka-v769-engine-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    // Chuỗi như bài kiểm V759, thêm V759, rồi thân report_v1 đang chạy trên production (fixture).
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
    await db.query(V759.NEW); await db.query(V759.HELPER)
    await db.query('ALTER TABLE public.auto_outcome_policies ADD COLUMN IF NOT EXISTS streak_after_delivery text')
    await db.query(V769.CAUSE_STUB)
    await db.query(V769.REPORT_OLD_DEF)
    assert.deepEqual([await fnMd5(V759.SIG), await fnMd5(V769.REPORT_SIG)], [V759.NEW_MD5, V769.REPORT_OLD_MD5])

    const data = {
      claimTarget: ctx => rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      markSending: (id, tok, action, step) => rpc('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4) AS r', [id, tok, action, step]),
      report: (id, tok, outcomes, final) => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, false) AS r', [id, tok, JSON.stringify(outcomes), final]),
      heartbeat: (acc, tok) => rpc('SELECT public.aka_agent_engine_heartbeat_v1($1, $2) AS r', [acc, tok]),
      release: (acc, tok) => rpc('SELECT public.aka_agent_engine_release_v1($1, $2) AS r', [acc, tok])
    }
    const STAFF = 9767, ORG = 767
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [ORG])
    await db.query('INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [STAFF])
    let nextId = 767000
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
    /**
     * Lỗi như cổng Desktop khi zca-js nhận HTTP lỗi ("Request failed with status code N", không có mã Zalo): số đo hàng rào gắn vào lỗi.
     * core 'old': lõi trước bản sửa (in_flight, không rõ đã tới); 'new': hàng rào gắn dấu "chưa gửi" cho 5xx lúc tải tệp lên.
     */
    const zaloApiError = message => Object.assign(new Error(message), { name: 'ZcaApiError' })
    const http = (status, stats, core) => Object.assign(E.zaloPortErrorFrom(zaloApiError(`Request failed with status code ${status}`),
      { operation: 'send', answered: true, notSent: core === 'new' && status >= 500 && stats?.zaloRequestStarted === false && stats?.uploads > 0 }), stats ? { media: stats } : {})
    const UPLOAD = { stage: 'upload', zaloRequestStarted: false, uploads: 2, uploadMs: 900, fileDoneWaitMs: null, earlyFileDone: 0,
      listenerClosed: false, elapsedMs: 1500, timeoutMs: 180000 }
    const SEND = { ...UPLOAD, stage: 'send', zaloRequestStarted: true }
    /** b.media(i): { status, stats } của lần gửi tệp thứ i bị HTTP lỗi (null = gửi được); b.text(i): mã HTTP của lần gửi chữ; b.core: 'old' / 'new'. */
    const run = async (c, b = {}) => {
      const calls = [], lines = [], delivered = []
      let nMedia = 0, nText = 0
      const port = {
        findUser: async (_ctx, phone) => E.normalizeZaloFoundUser({ userId: `uid-${phone}`, display_name: 'Lan', zalo_name: 'Lan', globalId: `g-${phone}` }),
        phoneSearchLimitScope: async () => null, saveFoundUser: async () => {}, isOptedOut: async () => false,
        takeContentIndex: async () => 0, businessNow: async () => new Date(),
        sendText: async (_ctx, uid) => {
          calls.push(`text:${uid}`)
          const status = b.text?.(++nText)
          if (status) throw http(status, null, b.core)
          delivered.push(`text:${uid}`)
          return { response: { msgId: 'mt' }, msgId: 'mt' }
        },
        prepareMedia: async (_ctx, items) => items.map(item => ({ name: E.campaignMediaName(item), ref: `/tmp/${E.campaignMediaName(item)}` })),
        sendMedia: async (_ctx, input) => {
          calls.push(`media:${input.threadId}`)
          const bad = b.media?.(++nMedia)
          if (bad) throw http(bad.status ?? 500, bad.stats === undefined ? UPLOAD : bad.stats, b.core)
          delivered.push(`media:${input.threadId}`)
          return { response: { msgId: 'mm' }, msgId: 'mm' }
        },
        sendFriendRequest: async () => ({}), rewriteMessage: async (_ctx, content) => content, friendStatus: async () => null,
        applyLabel: async () => ({ kind: 'applied', labelText: null }), mirrorLabel: async () => {}, changeAlias: async () => '', applyAkaBizTags: async () => 1
      }
      const core = { id: c.campaign, actionId: 'zalo_message_phone', accountId: c.account, content: c.content, extraSettings: c.extra,
        images: c.images, dataTargetSourceMode: null }
      const result = await E.runUnit({ data, journal: new E.MemoryJournal(), clock: testClock(), events: { progress: l => lines.push(l.text), trace: () => {} } }, {
        runnerId: 'desktop:v769', runtimeTarget: 'desktop', staffId: STAFF, accountId: c.account, campaignId: c.campaign,
        campaignName: 'Nhắn SĐT', accountName: 'Zalo', campaignNote: null, targetLabel: E.zaloMessagePhoneTargetLabel,
        actionName: code => E.ZALO_MESSAGE_PHONE_ACTION_NAMES[code] ?? code, ...E.zaloMessagePhoneClaimPlan(core),
        buildSteps: () => E.buildZaloMessagePhoneSteps(core, port, { account: { id: c.account, name: 'Zalo' }, mediaStepTimeoutMs: 600000 }),
        validateCampaign: () => E.validateZaloMessagePhone(core, { zaloWeb: false }),
        onNoTarget: async info => rpc('SELECT public.aka_agent_engine_finish_campaign_v2($1, $2, NULL) AS r', [c.account, info.leaseToken]),
        pacing: { fullSeconds: 0 }, stepTimeoutMs: 5000, heartbeatMs: HEARTBEAT_MS, retry: { callTimeoutMs: 5000, backoffMs: [5, 10] }
      }, new AbortController().signal)
      const camp = (await rows('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [c.campaign]))[0]
      return {
        result, calls, lines, delivered, status: camp.status, note: camp.note,
        inputs: (await rows('SELECT status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [c.campaign])),
        details: (await rows(`SELECT status, error_code, log, counts_toward_limit FROM public.auto_campaign_details
          WHERE campaign_id = $1 AND action_code = 'zalo_message_stranger' ORDER BY id`, [c.campaign])),
        locks: (await rows(`SELECT action_code FROM public.auto_account_action_status WHERE account_id = $1 AND is_disable
          AND date_enable BETWEEN now() + interval '4 minutes' AND now() + interval '6 minutes' AND disabled_error_code = $2 ORDER BY action_code`,
          [c.account, CODE])).map(r => r.action_code),
        used: Number(await val(`SELECT coalesce((SELECT count_action_in_day FROM public.auto_account_action_status WHERE account_id = $1 AND action_code = 'zalo_message_stranger'), 0)`, [c.account])),
        outcomes: await rows(`SELECT error_code, phase, delivery_state FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND error_code IS NOT NULL ORDER BY created_at, result_key`, [c.campaign]),
        streak: Number(await val('SELECT coalesce((SELECT count_consecutive_bad_targets FROM public.auto_campaign_error_state WHERE campaign_id = $1), 0)', [c.campaign]))
      }
    }
    const unlock = c => db.query(`UPDATE public.auto_account_action_status SET is_disable = false, date_enable = now() - interval '1 second' WHERE account_id = $1`, [c.account])
    const st = r => r.inputs.map(x => x.status)
    const show = (label, r) => console.log(`     ${label}: chiến dịch "${r.status}"${r.note ? `, ghi chú "${r.note}"` : ''}; tiến trình: ${r.lines.filter(l => /⚠️|⏸|❌/.test(l)).join(' | ')}`)

    // Câu của NET01 trên DB thử là bản V500; production đã đổi câu ở V659. V769 không đụng câu nào nên chỉ so mã.
    const closed = { error_code: OLD_CODE, phase: 'in_flight', delivery_state: 'unknown' }
    const requeued = { error_code: CODE, phase: 'before_send', delivery_state: 'not_delivered' }
    /** Trước V769: mỗi lần 500 lúc tải tệp lên là một người nhận bị đóng, tính một lượt. */
    const beforeScenario = async label => {
      const r = await run(await make({ n: 3 }), { media: i => i <= 2 ? {} : null, core: 'old' })
      assert.deepEqual([r.status, st(r), r.used, r.delivered], ['hoàn thành', Array(3).fill('hoàn thành'), 3, ['media:uid-0912000003', 'text:uid-0912000003']], `${label}: ${r.lines.join('\n')}`)
      assert.deepEqual(r.outcomes, [closed, closed], label)
      show(label, r)
    }
    await beforeScenario('trước V769')
    pass('trước V769 (dựng lại ca thật): HTTP 500 lúc tải ảnh lên thì người nhận bị đóng UNK01, tính một lượt, không gửi lại dù chưa nhận gì')

    // Bảng so: mọi tổ hợp tín hiệu trên một lượt đang mở, gọi report ở chế độ thử (p_dry_run) trước / sau V769.
    const c0 = await make({ n: 1 })
    const claim = await data.claimTarget({ staffId: STAFF, accountId: c0.account, campaignId: c0.campaign, runnerId: 'desktop:v769', runtimeTarget: 'desktop',
      actions: [{ code: 'zalo_find_phone_user' }, { code: 'zalo_message_stranger' }] })
    assert.equal(claim.status, 'claimed', JSON.stringify(claim))
    const MEDIA = { none: undefined, upload: { ...UPLOAD, sequence: 'media_then_content' }, uploadOne: { ...UPLOAD, uploads: 1, sequence: 'combined' }, uploadPartial: { ...UPLOAD, uploads: 1, sequence: 'content_then_media' },
      noUpload: { ...UPLOAD, uploads: 0 }, uploadsMissing: { stage: 'upload', zaloRequestStarted: false }, send: SEND, startedMissing: { uploads: 2 }, startedText: { uploads: 2, zaloRequestStarted: 'x' }, uploadsText: { uploads: 'hai', zaloRequestStarted: false } }
    const EVIDENCE = { none: {}, unknown: { deliveryState: 'unknown' }, partial: { deliveryState: 'unknown', partialDelivery: true, partialStage: 'media_after_content', mediaKind: 'image' } }
    const SIGNALS = [...['400', '404', '408', '429', '499', '500', '502', '503', '504', '599', '5000', '50'].map(code => ({ kind: 'http_status', code, message: `Request failed with status code ${code}` })),
      { kind: 'http_status', message: 'Request failed' }, { kind: 'zalo_code', code: '500', message: 'x' }, { kind: 'zalo_code', code: '127', message: 'x' }, { kind: 'zalo_code', code: '112', message: 'x' },
      { kind: 'errno', code: 'ECONNRESET', message: 'read ECONNRESET' }, { kind: 'fly_command', code: 'campaign_media_timeout', message: 'x' }, { kind: 'message_like', message: 'Failed to parse response data' }]
    const matrix = async () => {
      const out = {}
      for (const action of ['zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group']) for (const signal of SIGNALS) for (const [m, media] of Object.entries(MEDIA))
        for (const [e, evidence] of Object.entries(EVIDENCE)) for (const phase of ['before_send', 'in_flight', 'after_send']) {
          const r = await rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, true, true) AS r', [claim.targetRunId, claim.leaseToken, JSON.stringify([{
            resultKey: `v769:${action}:${phase}`, actionCode: action, stepKey: 'message', ok: false, phase, signal: { ...signal, ...(media ? { media } : {}) }, evidence }])])
          assert.equal(r.ok, true, JSON.stringify(r))
          const o = r.outcomes[0]
          out[[action, signal.kind, signal.code ?? '-', m, e, phase].join('|')] = [o.errorCode, o.deliveryState, o.countsTowardLimit, o.statusCode, r.target.status, r.target.done, r.next, r.campaign.effect, r.streak?.effect ?? null]
        }
      return out
    }
    const matrix0 = await matrix()
    const inGroup = key => {
      const [, kind, code, m] = key.split('|')
      return kind === 'http_status' && /^5\d\d$/.test(code) && ['upload', 'uploadOne', 'uploadPartial'].includes(m)
    }

    await db.query(V769.REPORT_NEW_DEF)
    assert.equal(await fnMd5(V769.REPORT_SIG), V769.REPORT_NEW_MD5)
    const matrix1 = await matrix()
    const keys = Object.keys(matrix0)
    const changed = keys.filter(k => JSON.stringify(matrix0[k]) !== JSON.stringify(matrix1[k]))
    assert.ok(changed.length > 0 && changed.every(inGroup), changed.filter(k => !inGroup(k)).slice(0, 5).join('\n'))
    for (const k of keys.filter(inGroup)) {
      const [code, delivery, counts, , target] = matrix1[k]
      const partial = k.split('|')[4] === 'partial'
      assert.deepEqual([code, delivery, counts, target], partial ? [CODE, 'partial', true, 'hoàn thành'] : [CODE, 'not_delivered', false, 'chờ xử lý'], k)
    }
    for (const k of keys.filter(x => x.split('|')[3] === 'send')) assert.deepEqual(matrix1[k], matrix0[k], k)
    pass(`bảng so ${keys.length} tổ hợp (thao tác × tín hiệu × số đo × giao một phần × pha): chỉ HTTP 500–599 với uploads ≥ 1 và zaloRequestStarted = false đổi (${changed.length} tổ hợp); đã có yêu cầu gửi tin hoặc không có số đo thì y như trước; đã giao một phần thì data vẫn đóng`)
    await data.report(claim.targetRunId, claim.leaseToken, [], true); await data.release(c0.account, claim.leaseToken)

    for (const core of ['old', 'new']) {
      const label = `sau V769, ${core === 'old' ? 'bản app đang chạy' : 'lõi mới'}`
      // 1. Lỗi một lần: data về hàng đợi, tạm ngưng tài khoản 5 phút; hết khoá thì gửi lại, mỗi người nhận đúng một lần.
      const one = await make({ n: 3 })
      const r1 = await run(one, { media: i => i === 1 ? {} : null, core })
      assert.deepEqual([r1.status, st(r1), r1.delivered, r1.used, r1.details.length, r1.streak], ['chờ xử lý', Array(3).fill('chờ xử lý'), [], 0, 0, 1], `${label} 1: ${r1.lines.join('\n')}`)
      assert.deepEqual(r1.outcomes, [requeued], label)
      assert.ok(r1.locks.includes('zalo_message_stranger') && r1.locks.includes('zalo_find_phone_user'), `khoá: ${r1.locks}`)
      assert.ok(r1.lines.some(l => l.startsWith('⚠️ Nhắn tin người lạ "0912000001": ') && l.endsWith('(NET01)')), r1.lines.join('\n'))
      show(`${label}, lỗi một lần`, r1)
      await unlock(one)
      const r1b = await run(one, { core })
      assert.deepEqual([r1b.status, st(r1b), r1b.streak, r1b.used], ['hoàn thành', Array(3).fill('hoàn thành'), 0, 3])
      const got = r1b.delivered
      assert.deepEqual([got.length, new Set(got).size], [6, 6], 'mỗi người nhận đúng một tin ảnh và một tin chữ')
      // 2. 4 lần liền: tạm dừng với câu của NET01, không ai bị đóng.
      const four = await make({ n: 5 })
      let r2
      for (let i = 0; i < 4; i++) {
        r2 = await run(four, { media: () => ({ status: [500, 502, 503, 500][i] }), core })
        if (i < 3) { assert.equal(r2.status, 'chờ xử lý', `${label} 2, lần ${i + 1}`); await unlock(four) }
      }
      assert.deepEqual([r2.status, st(r2), r2.details.length, r2.used], ['tạm dừng', Array(5).fill('chờ xử lý'), 0, 0], `${label} 2: ${r2.lines.join('\n')}`)
      assert.match(String(r2.note), /^Dừng sau 4 data lỗi\/thất bại liên tiếp \(ngưỡng 4\): .*\(NET01\)/)
      show(`${label}, lỗi 4 lần liền`, r2)
      // 3. Đã có yêu cầu gửi tin, hoặc không có số đo: vẫn "không rõ đã gửi", đóng data, tính lượt, không gửi lại.
      for (const [name, bad] of [['đã có yêu cầu gửi tin', { stats: SEND }], ['không có số đo', { stats: null }]]) {
        const r = await run(await make({ n: 2 }), { media: i => i === 1 ? bad : null, core })
        assert.deepEqual([r.status, st(r), r.used, r.outcomes], ['hoàn thành', ['hoàn thành', 'hoàn thành'], 2, [closed]], `${label} 3, ${name}: ${r.lines.join('\n')}`)
      }
      // 4. HTTP 5xx khi gửi chữ (không tệp): vẫn không rõ đã gửi.
      const rt = await run(await make({ n: 1, images: [] }), { text: () => 500, core })
      assert.deepEqual([st(rt), rt.outcomes], [['hoàn thành'], [closed]], `${label} 4`)
      // 5. Chữ đã tới rồi ảnh bị 500 lúc tải lên (nội dung định dạng + 1 ảnh): người nhận không gửi lại.
      const part = await make({ n: 1, content: '<p>Chào #{FULL_NAME}</p>', extra: { formattedContentEnabled: true }, images: ['/x/a.jpg'] })
      const rp = await run(part, { media: () => ({ stats: { ...UPLOAD, uploads: 1 } }), core })
      assert.deepEqual([st(rp), rp.delivered, rp.outcomes.map(o => [o.error_code, o.delivery_state])], [['hoàn thành'], ['text:uid-0912000001'], [[CODE, 'partial']]], `${label} 5: ${rp.lines.join('\n')}`)
      assert.match(rp.details[0].log, /^Người nhận đã nhận chữ nhưng chưa nhận được ảnh\. /)
      show(`${label}, chữ đã tới rồi ảnh hỏng`, rp)
    }
    pass('sau V769: lỗi một lần thì data về hàng đợi, không tính lượt, tạm ngưng tài khoản 5 phút, hết khoá gửi đủ, không ai nhận hai lần; 4 lần liền mới dừng; giống nhau với bản app đang chạy và lõi mới')
    pass('sau V769: đã có yêu cầu gửi tin, không có số đo, hoặc tin chỉ có chữ thì vẫn "không rõ đã gửi", không gửi lại; chữ đã tới rồi ảnh hỏng thì không gửi lại')

    // Lõi mới trên DB chưa có V769 (thứ tự phát hành nào cũng được): như trên.
    await db.query(V769.REPORT_OLD_DEF)
    const rn = await run(await make({ n: 2 }), { media: i => i === 1 ? {} : null, core: 'new' })
    assert.deepEqual([st(rn), rn.outcomes, rn.used], [['chờ xử lý', 'chờ xử lý'], [requeued], 0], rn.lines.join('\n'))
    pass('lõi mới chạy với DB chưa có V769: cũng về hàng đợi (hai phần không phụ thuộc thứ tự đưa lên)')

    await beforeScenario('sau khi gỡ')
    const matrix2 = await (async () => { const c = await make({ n: 1 }); const k = await data.claimTarget({ staffId: STAFF, accountId: c.account, campaignId: c.campaign, runnerId: 'desktop:v769', runtimeTarget: 'desktop',
      actions: [{ code: 'zalo_find_phone_user' }, { code: 'zalo_message_stranger' }] }); Object.assign(claim, k); return matrix() })()
    assert.deepEqual(matrix2, matrix0)
    pass('sau khi gỡ: về đúng hành vi trước V769 ở mọi tổ hợp')
  } finally { await db.end().catch(() => {}); stop() }
}

async function main() {
  const E = await loadEngine()
  await catalogPart()
  await enginePart(E)
  console.log(`OK V769: ${checks} nhóm kiểm`)
}
main().catch(error => { console.error(error); process.exit(1) })
