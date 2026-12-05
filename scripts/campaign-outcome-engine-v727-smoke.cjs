#!/usr/bin/env node
// V727: câu cho khách của Z112. Mỗi lần Zalo trả 112 khi nhắn người lạ / bạn bè (chưa dừng chiến dịch) ghi "Zalo báo lỗi không xác định, chưa
// rõ nguyên nhân (Z112)"; đủ 4 data liền thì câu dừng vẫn là "Nội dung quá dài (Z112). Rút ngắn nội dung tin nhắn…" như sau V725.
//   Phần A: bản sao danh mục engine production (engine-catalog-20261126.json + chuỗi V659 → V698 → V725, hoặc V727_CATALOG=<tệp của
//           export-engine-catalog.cjs> đọc sau khi apply V725) chạy nguyên tệp migration / bản gỡ.
//   Phần B: lõi engine thật + cổng Zalo giả trên PostgreSQL 17 có đủ chuỗi V495 → V725: cùng kịch bản trước V727, sau V727, sau khi gỡ.
// Không mạng, không dữ liệu khách. Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v727-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
const V727 = require('./build-v727-sql.cjs')
const V725 = require('./build-v725-sql.cjs')
const V698 = require('./build-v698-sql.cjs')
const V687 = require('./build-v687-sql.cjs')
const V677 = require('./build-v677-sql.cjs')
const V659 = require('./build-v659-sql.cjs')
const V601 = require('./build-v601-sql.cjs')
const V581 = require('./build-v581-sql.cjs')
const chain = [499, 501, 503, 504, 505, 506, 507, 508, 509, 512, 515, 517, 527, 532].reduce((m, n) => ({ ...m, [n]: require(`./build-v${n}-sql.cjs`) }), {})

const PORT = Number(process.env.V727_TEST_PORT || 55727)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const FRESH = process.env.V727_CATALOG
const CATALOG = JSON.parse(FRESH ? fs.readFileSync(FRESH, 'utf8') : read('scripts/fixtures/engine-v2-facebook/engine-catalog-20261126.json'))
const { CODE, ACTIONS, TEXT, TITLE } = V727
const LINE = `${TEXT} (Z112)`
const NOTE = `${V727.BASE_NOTE} (Z112)`
const HELP = 'Rút ngắn nội dung tin nhắn rồi chạy tiếp chiến dịch. Gửi kèm đúng 1 ảnh thì chữ thành chú thích ảnh, Zalo chỉ nhận khoảng 2.000 ký tự.'
const STREAK_NOTE = `Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): ${TITLE} (Z112). ${HELP}`
const PARTIAL = 'Người nhận đã nhận ảnh nhưng chưa nhận được chữ.'
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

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
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v727-catalog-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    assert.equal(read(`migrations/${V727.NAME}.sql`), V727.migration, 'file migration = bản sinh')
    assert.equal(read(`migrations/${V727.ROLLBACK_NAME}.sql`), V727.rollback, 'file gỡ = bản sinh')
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
      await db.query(`INSERT INTO public.auto_system_settings (id, key, value) OVERRIDING SYSTEM VALUE SELECT 990727, 'engine.error_watch', '{"knownCodes":["err_network_offline","err_media_file_missing"]}'
        WHERE NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch')`)
      await db.query(V687.migration)
      await db.query(guardFunction)
      await db.query(V698.migration)
      await db.query(read(`migrations/${V725.NAME}.sql`))
    }
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const body = async () => md5(await val(`SELECT pg_get_functiondef('${V727.REPORT_SIG}'::regprocedure)`))
    assert.equal(await body(), V727.REPORT_OLD_MD5)
    pass(`bản sao ${FRESH ? 'đọc mới từ production' : '26/11 + V659 → V698 → V725'}: report_v1 đúng thân sau V725 (md5 ${V727.REPORT_OLD_MD5})`)

    const policy = async (action, rt, phase) => (await db.query('SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, NULL, $3, $4) p', [CODE, action, rt, phase])).rows[0].p
    const expectAll = async (log, label) => {
      for (const action of ACTIONS) for (const rt of ['desktop', 'fly', 'server']) for (const phase of ['before_send', 'in_flight', 'after_send']) {
        const p = await policy(action, rt, phase)
        assert.deepEqual([p.log_template, p.campaign_note_template, p.target_streak_effect, p.streak_threshold, p.target_effect, p.detail_mode, p.campaign_effect],
          [log, V727.BASE_NOTE, 'increment', 4, 'complete', 'write', 'pause'], `${label}: ${action} ${rt} ${phase}`)
      }
    }
    await expectAll(TITLE, 'trước V727')
    pass(`trước V727 (sau V725): câu từng lần của Z112 là "${TITLE}"`)

    const DESC = (await db.query(`SELECT description FROM public.auto_outcome_policies WHERE error_code = $1 AND action_code = ANY ($2) ORDER BY id`, [CODE, ACTIONS])).rows.map(r => r.description)
    const dump = async ({ others = false } = {}) => md5(JSON.stringify([
      (await db.query(`SELECT to_jsonb(e) - 'updated_at' r FROM public.auto_error e ORDER BY id`)).rows,
      (await db.query(`SELECT to_jsonb(p) - 'revision' - 'updated_at' - 'updated_by' r FROM public.auto_outcome_policies p
        ${others ? `WHERE NOT (error_code = '${CODE}' AND action_code = ANY ($1))` : ''} ORDER BY id`, others ? [ACTIONS] : [])).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_outcome_signal_rules p ORDER BY id')).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_status p ORDER BY id')).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_system_settings p ORDER BY id')).rows]))
    const all0 = await dump(), others0 = await dump({ others: true })

    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V727.NAME}')`)
    await assert.rejects(db.query(V727.migration), /V727 đã có trong sổ migration/)
    await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    await db.query(V727.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.equal(await body(), V727.REPORT_OLD_MD5, 'apply rồi ROLLBACK không đổi thân hàm')
    assert.equal(await dump(), all0, 'apply rồi ROLLBACK không đổi dữ liệu')
    await db.query(`UPDATE public.auto_outcome_policies SET log_template = 'x' WHERE error_code = '${CODE}' AND action_code = 'zalo_message_friend'`)
    await assert.rejects(db.query(V727.migration), /khác bản V725, không tự đổi/)
    await db.query('ROLLBACK')
    await db.query(`UPDATE public.auto_outcome_policies SET log_template = NULL WHERE error_code = '${CODE}' AND action_code = 'zalo_message_friend'`)
    await db.query(`UPDATE public.auto_error SET customer_title = 'Lỗi khác' WHERE error_code = '${CODE}'`)
    await assert.rejects(db.query(V727.migration), /khác bản V509 \(Z112/)
    await db.query('ROLLBACK')
    await db.query(`UPDATE public.auto_error SET customer_title = $1 WHERE error_code = '${CODE}'`, [TITLE])
    await db.query(`GRANT EXECUTE ON FUNCTION ${V727.REPORT_SIG} TO PUBLIC`)
    await assert.rejects(db.query(V727.migration), /Chủ \/ quyền \/ cấu hình của public.aka_agent_engine_report_v1/)
    await db.query('ROLLBACK')
    await db.query(`REVOKE EXECUTE ON FUNCTION ${V727.REPORT_SIG} FROM PUBLIC`)
    assert.equal(await dump(), all0)
    pass('kiểm trước khi chạy: đã có trong sổ / dòng chính sách khác V725 / tên mã khác / quyền hàm khác thì từ chối, không đổi gì')

    const t0 = Date.now()
    await db.query(V727.migration)
    const applyMs = Date.now() - t0
    assert.equal(await body(), V727.REPORT_NEW_MD5)
    await expectAll(TEXT, 'sau V727')
    assert.equal(await dump({ others: true }), others0, 'mã, chính sách khác, luật, trạng thái, thiết lập giữ nguyên')
    assert.deepEqual((await db.query(`SELECT description FROM public.auto_outcome_policies WHERE error_code = $1 AND action_code = ANY ($2) ORDER BY id`,
      [CODE, ACTIONS])).rows.map(r => r.description), DESC.map(d => (d === null ? null : d + V727.SUFFIX)), 'mô tả nối hậu tố [V727]')
    await assert.rejects(db.query(V727.migration), /khác bản V725|khác bản sau V725/)
    await db.query('ROLLBACK')
    pass(`apply thật (${applyMs} ms): câu từng lần của Z112 × nhắn người lạ / bạn bè là "${TEXT}" ở mọi nơi chạy / pha, chính sách khác của 2 cặp giữ nguyên; chạy lại bị chặn`)

    await db.query(V727.rollback)
    assert.equal(await body(), V727.REPORT_OLD_MD5)
    await expectAll(TITLE, 'sau khi gỡ')
    assert.equal(await dump(), all0, 'gỡ trả mọi dữ liệu như trước (bỏ số phiên bản / giờ sửa)')
    await assert.rejects(db.query(V727.rollback), /chưa có V727/)
    await db.query('ROLLBACK')
    await db.query(V727.migration)
    assert.equal(await body(), V727.REPORT_NEW_MD5)
    pass('bản gỡ trả đúng thân hàm và câu cũ, gỡ lần hai bị từ chối, apply lại được')
  } finally { await db.end().catch(() => {}); stop() }
}

// ---- Phần B ---------------------------------------------------------------------------------------------------------------------------
async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-v727-'))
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
  const { connect, stop } = startCluster({ port: PORT + 1, label: 'aka-v727-engine-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    // Chuỗi như bài kiểm V725 (thân hàm như production sau V725).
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
    await db.query(V725.POLICY_SQL); await db.query(V725.REPORT_NEW_DEF)
    const rows = async (sql, args = []) => (await db.query(sql, args)).rows
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const rpc = async (sql, args) => (await db.query(sql, args)).rows[0].r
    const body = async () => md5(await val(`SELECT pg_get_functiondef('${V727.REPORT_SIG}'::regprocedure)`))
    assert.equal(await body(), V727.REPORT_OLD_MD5)

    const data = {
      claimTarget: ctx => rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      markSending: (id, tok, action, step) => rpc('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4) AS r', [id, tok, action, step]),
      report: (id, tok, outcomes, final) => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, false) AS r', [id, tok, JSON.stringify(outcomes), final]),
      heartbeat: (acc, tok) => rpc('SELECT public.aka_agent_engine_heartbeat_v1($1, $2) AS r', [acc, tok]),
      release: (acc, tok) => rpc('SELECT public.aka_agent_engine_release_v1($1, $2) AS r', [acc, tok])
    }
    const STAFF = 9727, ORG = 727
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [ORG])
    await db.query('INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [STAFF])
    let nextId = 996000
    const phonesOf = n => Array.from({ length: n }, (_, i) => `09120000${String(i + 1).padStart(2, '0')}`)
    const make = async ({ images = [], n = 2 } = {}) => {
      const account = ++nextId, campaign = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, STAFF, ORG])
      const extra = { enableMessage: true }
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
    const run = async (c, b = {}) => {
      const calls = [], lines = []
      let nText = 0, nMedia = 0
      const port = {
        findUser: async (_ctx, phone) => E.normalizeZaloFoundUser({ userId: `uid-${phone}`, display_name: 'Lan', zalo_name: 'Lan', globalId: `g-${phone}` }),
        phoneSearchLimitScope: async () => null, saveFoundUser: async () => {}, isOptedOut: async () => false,
        takeContentIndex: async () => 0, businessNow: async () => new Date(),
        sendText: async (_ctx, uid) => {
          calls.push(`text:${uid}`)
          if (b.text?.(++nText)) throw z112()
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
        runnerId: 'desktop:v727', runtimeTarget: 'desktop', staffId: STAFF, accountId: c.account, campaignId: c.campaign,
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
        details: (await rows(`SELECT status, error_code, log FROM public.auto_campaign_details
          WHERE campaign_id = $1 AND action_code = 'zalo_message_stranger' ORDER BY id`, [c.campaign]))
      }
    }
    const st = r => r.inputs.map(x => x.status)
    const show = (label, r) => console.log(`     ${label}: chiến dịch "${r.status}"${r.note ? `, ghi chú "${r.note}"` : ''}; tiến trình: ${r.lines.filter(l => /⚠️|⏸|❌/.test(l)).join(' | ')}`)
    const scenarios = async label => {
      // 112 lẻ: bỏ qua data đó, chiến dịch chạy tiếp và hoàn thành.
      const lone = await run(await make({ n: 3 }), { text: i => i === 1 })
      // 112 liên tục: dừng sau 4 data liền.
      const streak = await run(await make({ n: 5 }), { text: () => true })
      // 1 ảnh kèm chữ (chữ thành chú thích) liên tục.
      const combined = await run(await make({ images: [{ name: 'a.jpg', localPath: '/x/a.jpg' }], n: 5 }), { media: () => true })
      // Album đã tới rồi chữ bị 112: dừng ngay.
      const partial = await run(await make({ images: ['/x/a.jpg', '/x/b.jpg'], n: 3 }), { text: () => true })
      for (const [name, r] of [['112 lẻ', lone], ['112 liên tục', streak], ['album rồi chữ', partial]]) show(`${label}, ${name}`, r)
      return { lone, streak, combined, partial }
    }
    const check = (s, line) => {
      assert.deepEqual([s.lone.status, st(s.lone)], ['hoàn thành', Array(3).fill('hoàn thành')])
      assert.deepEqual([s.lone.details[0].status, s.lone.details[0].error_code, s.lone.details[0].log], ['thất bại', CODE, line])
      assert.equal(s.lone.inputs[0].note, line)
      assert.ok(s.lone.lines.includes(`❌ Nhắn tin người lạ "0912000001": ${line}`) && !s.lone.lines.some(l => l.startsWith('⏸')), s.lone.lines.join('\n'))
      assert.deepEqual([s.streak.status, s.streak.note, st(s.streak)], ['tạm dừng', STREAK_NOTE, [...Array(4).fill('hoàn thành'), 'chờ xử lý']])
      assert.deepEqual(s.streak.details.map(d => d.log), Array(4).fill(line))
      assert.ok(s.streak.lines.includes(`⚠️ ${STREAK_NOTE}`) && s.streak.lines.some(l => l.startsWith('⏸')), s.streak.lines.join('\n'))
      assert.deepEqual([s.combined.status, s.combined.note], ['tạm dừng', STREAK_NOTE])
      assert.deepEqual([s.partial.status, s.partial.note, st(s.partial)], ['tạm dừng', NOTE, ['hoàn thành', 'chờ xử lý', 'chờ xử lý']])
      assert.equal(s.partial.details[0].log, `${PARTIAL} ${line}`)
    }

    // ---- Trước V727 (bản đang chạy sau V725) ---------------------------------------------------------------------------------------------
    check(await scenarios('trước V727'), `${TITLE} (Z112)`)
    pass(`trước V727: mỗi lần 112 ghi "${TITLE} (Z112)"; 4 data liền dừng với "${STREAK_NOTE}"`)

    // Áp V727 như migration: dữ liệu + thân report_v1 (bảng sổ, lint view… không có trên DB thử nên không chạy cả tệp; phần A đã chạy cả tệp).
    await db.query(V727.POLICY_SQL)
    await db.query(V727.REPORT_NEW_DEF)
    assert.equal(await body(), V727.REPORT_NEW_MD5)
    check(await scenarios('sau V727'), LINE)
    pass(`sau V727: mỗi lần 112 (tiến trình, lịch sử, ghi chú data) ghi "${LINE}"; 4 data liền vẫn dừng với "${STREAK_NOTE}"; album rồi chữ vẫn dừng ngay với "${NOTE}"`)

    await db.query(V727.POLICY_ROLLBACK_SQL)
    await db.query(V727.REPORT_OLD_DEF)
    assert.equal(await body(), V727.REPORT_OLD_MD5)
    check(await scenarios('sau khi gỡ'), `${TITLE} (Z112)`)
    pass('sau khi gỡ: về đúng câu sau V725')
  } finally { await db.end().catch(() => {}); stop() }
}

async function main() {
  const E = await loadEngine()
  await catalogPart()
  await enginePart(E)
  console.log(`OK V727: ${checks} nhóm kiểm`)
}
main().catch(error => { console.error(error); process.exit(1) })
