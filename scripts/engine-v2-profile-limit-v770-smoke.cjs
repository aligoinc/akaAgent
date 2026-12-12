#!/usr/bin/env node
// V770: chiến dịch Zalo theo UID bật loại trừ gửi mà Zalo giới hạn đọc hồ sơ người nhận (221).
//   Phần A: bản sao danh mục engine production (engine-catalog-20261211.json + V759 + V762, hoặc V770_CATALOG=<tệp của export-engine-catalog.cjs> đọc mới)
//           chạy nguyên tệp migration / bản gỡ: kiểm trước khi chạy, phân loại mọi mẫu tín hiệu × thao tác × pha, chính sách, lint, chạy lại bị chặn, gỡ, apply lại.
//   Phần B: lõi engine thật (packages/campaign-engine) + cổng Zalo giả trên PostgreSQL 17 có chuỗi V495 → V762: trước V770, sau V770, sau khi gỡ.
// Phần so khớp loại trừ (private.aka_agent_send_exclusion_match) kiểm ở scripts/send-exclusion-v770-smoke.cjs.
// Không mạng, không dữ liệu khách. Chạy: CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-profile-limit-v770-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { ROOT, MIGRATION: V495, buildFixture, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { makeReplicaBuilder } = require('./engine-v2-facebook/catalog-replica.cjs')
const V770 = require('./build-v770-sql.cjs')
const V762 = require('./build-v762-sql.cjs')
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

const PORT = Number(process.env.V770_TEST_PORT || 55770)
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const FRESH = process.env.V770_CATALOG
const CATALOG = JSON.parse(FRESH ? fs.readFileSync(FRESH, 'utf8') : read('scripts/fixtures/engine-v2-facebook/engine-catalog-20261211.json'))
const { CODE, OLD_CODE, NET01, NET02, TITLE, LOG, THRESHOLD, REST_MINUTES, RETRY_MINUTES, LIMIT_TEXT, SAMPLES, ACTIONS } = V770
const REPORT_SIG = 'public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'
const EXC06_TEXT = 'Chưa đọc được hồ sơ Zalo của người nhận nên chưa kiểm tra được điều kiện loại trừ gửi (EXC06)'
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

// ---- Phần A ---------------------------------------------------------------------------------------------------------------------------
async function catalogPart() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v770-catalog-', timeoutMs: 600_000 })
  const db = await connect()
  try {
    assert.equal(read(`migrations/${V770.NAME}.sql`), V770.migration, 'file migration = bản sinh')
    assert.equal(read(`migrations/${V770.ROLLBACK_NAME}.sql`), V770.rollback, 'file gỡ = bản sinh')
    await makeReplicaBuilder(CATALOG)(db)
    await db.query('SET check_function_bodies = off')
    await db.query('CREATE TABLE IF NOT EXISTS public.auto_system_statuses (code text PRIMARY KEY, report_group text)')
    await db.query(read('scripts/fixtures/engine-v2-media-network/policy-lint-view-20261130.sql'))
    await db.query(`DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$;
      REVOKE ALL ON FUNCTION ${V759.SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${V759.SIG} TO service_role;
      REVOKE ALL ON FUNCTION ${REPORT_SIG} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${REPORT_SIG} TO service_role;
      GRANT EXECUTE ON FUNCTION ${REPORT_SIG} TO aka_agent_chat_api; GRANT EXECUTE ON FUNCTION ${REPORT_SIG} TO aka_agent_desktop`)
    if (!FRESH) { await db.query(V759.migration); await db.query(V762.WAIT.newDef) }
    // Thân so khớp loại trừ như production (V676): bảng thật không có trong bản sao, chỉ cần để kiểm md5 / quyền và thay thân.
    await db.query(`CREATE SCHEMA IF NOT EXISTS private; CREATE TABLE IF NOT EXISTS public.auto_campaigns (id bigint PRIMARY KEY);
      CREATE TABLE public.auto_account_contacts (created_at timestamptz); CREATE TABLE public.zalo_accounts (created_at timestamptz); CREATE TABLE public.chat_zalo_account (created_at timestamptz);
      ${V770.MATCH_OLD}; REVOKE ALL ON FUNCTION ${V770.MATCH_SIG} FROM PUBLIC`)
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const body = async sig => md5(await val(`SELECT pg_get_functiondef('${sig}'::regprocedure)`))
    const bodies = async () => [await body(V770.MATCH_SIG), await body(V770.SIG)]
    const BEFORE = [V770.MATCH_OLD_MD5, V770.OLD_MD5], AFTER = [V770.MATCH_NEW_MD5, V770.NEW_MD5]
    assert.deepEqual(await bodies(), BEFORE)
    const dump = async () => md5(JSON.stringify([
      (await db.query(`SELECT to_jsonb(e) - 'updated_at' r FROM public.auto_error e WHERE error_code <> '${CODE}' ORDER BY id`)).rows,
      (await db.query(`SELECT to_jsonb(p) - 'updated_at' r FROM public.auto_outcome_policies p WHERE source IS DISTINCT FROM '${V770.SOURCE}' ORDER BY id`)).rows,
      (await db.query('SELECT to_jsonb(p) r FROM public.auto_outcome_signal_rules p ORDER BY id')).rows]))
    const base = await dump()
    const refuse = async (setup, pattern) => {
      await db.query(`BEGIN; ${setup}`)
      await assert.rejects(db.query(V770.migration), pattern)
      await db.query('ROLLBACK')
    }
    // Production hôm nay có V762 trong thân report_v1; thân cũ hơn thì đủ ngưỡng sẽ dừng chiến dịch nên migration phải từ chối.
    if (!FRESH) {
      await assert.rejects(db.query(V770.migration), /chưa có cơ chế nghỉ khi đủ ngưỡng của V762/); await db.query('ROLLBACK')
      await db.query(V762.REPORT.newDef)
    }
    await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('1', '${V770.NAME}')`)
    await assert.rejects(db.query(V770.migration), /V770 đã có trong sổ migration/); await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '1'`)
    await refuse(`GRANT EXECUTE ON FUNCTION ${V770.MATCH_SIG} TO PUBLIC`, /Chủ \/ quyền \/ cấu hình của private.aka_agent_send_exclusion_match/)
    await refuse(`GRANT EXECUTE ON FUNCTION ${V770.SIG} TO PUBLIC`, /Chủ \/ quyền \/ cấu hình của public.aka_agent_engine_classify_signal/)
    await refuse(`UPDATE public.auto_error SET is_active = false WHERE error_code = '${OLD_CODE}'`, /Thiếu mã EXC06/)
    await refuse('ALTER TABLE public.zalo_accounts DROP COLUMN created_at', /Thiếu cột created_at/)
    await db.query(V770.migration.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.deepEqual([await bodies(), await dump()], [BEFORE, base], 'các lần từ chối / ROLLBACK không đổi gì')
    pass(`bản sao ${FRESH ? 'đọc mới từ production' : 'đọc 11/12/2026 + V759 + V762'}: thân cũ đúng md5 production; thiếu V762 / đã có trong sổ / quyền hàm khác / thiếu mã thì từ chối, không đổi gì`)

    // Mọi tín hiệu mẫu + mọi câu đang có luật, ở mọi thao tác Zalo và ba pha: chỉ tín hiệu đọc hồ sơ được đổi mã.
    const rules = (await db.query(`SELECT DISTINCT signal_kind, pattern AS match_code FROM public.auto_outcome_signal_rules WHERE pattern <> '*' AND signal_kind <> 'message_like'`)).rows
    const signals = [...SAMPLES.map(s => s[0]),
      ...rules.map(r => ({ kind: r.signal_kind, code: r.match_code, message: 'x' })), ...rules.map(r => ({ kind: r.signal_kind, code: r.match_code, message: LIMIT_TEXT })),
      { kind: 'zalo_code', code: '221', message: LIMIT_TEXT }, { kind: 'transport', code: 'x', message: 'fetch failed' }, { kind: 'engine', code: 'la', message: LIMIT_TEXT }]
    const actions = (await db.query(`SELECT code FROM public.auto_account_actions WHERE code LIKE 'zalo\\_%' ORDER BY 1`)).rows.map(r => r.code)
    const grid = async () => (await db.query(`SELECT s.i, a.a, ph.p, (SELECT array[c.error_code, c.is_catch_all::text] FROM public.aka_agent_engine_classify_signal('zalo', a.a, ph.p, s.s) c) r
        FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY s(s, i) CROSS JOIN unnest($2::text[]) a(a) CROSS JOIN unnest(ARRAY['before_send','in_flight','after_send']) ph(p) ORDER BY 1, 2, 3`,
      [JSON.stringify(signals), actions])).rows
    const before = await grid()
    const lint = async () => (await db.query('SELECT issue, subject FROM public.aka_agent_engine_policy_lint ORDER BY 1, 2')).rows
    const lint0 = await lint()
    const matrix = async () => (await db.query(`SELECT e.error_code || '|' || a.code || '|' || rt.t || '|' || ph.p k,
        md5((public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions')::text) h
        FROM public.auto_error e CROSS JOIN public.auto_account_actions a CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t)
       CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p) WHERE e.is_active AND NOT e.is_delete AND e.error_code <> '${CODE}' ORDER BY 1`)).rows
    const matrix0 = await matrix()
    const t0 = Date.now()
    await db.query(V770.migration)
    const applyMs = Date.now() - t0
    assert.deepEqual([await bodies(), await dump(), await lint()], [AFTER, base, lint0], 'mã, chính sách, luật khác và lint giữ nguyên')
    assert.deepEqual(await matrix(), matrix0, 'chính sách đã gộp của mọi mã khác giữ nguyên')
    const after = await grid()
    let changed = 0
    after.forEach((a, k) => {
      const b = before[k], i = Number(a.i) - 1
      const want = i < SAMPLES.length ? SAMPLES[i][1] : null
      const isProfile = signals[i].kind === 'engine' && signals[i].code === V770.SIGNAL
      if (isProfile && [CODE, NET01, NET02].includes(want ?? (String(signals[i].message).includes(LIMIT_TEXT) ? CODE : ''))) {
        assert.deepEqual(a.r, [want ?? CODE, 'false'], JSON.stringify([a, signals[i]])); if (a.r[0] !== b.r?.[0]) changed++
      } else assert.deepEqual(a.r, b.r, `giữ nguyên: ${a.a} ${a.p} ${JSON.stringify(signals[i])}`)
    })
    assert.ok(changed > 0)
    for (const [signal, want] of SAMPLES) {
      for (const action of ACTIONS) assert.equal((await db.query(`SELECT error_code c FROM public.aka_agent_engine_classify_signal('zalo', $1, 'before_send', $2::jsonb)`, [action, JSON.stringify(signal)])).rows[0].c, want)
    }
    pass(`apply thật (${applyMs} ms): ${after.length} tổ hợp tín hiệu × thao tác × pha, ${changed} tổ hợp đổi, đều là lúc đọc hồ sơ để loại trừ (221 → Z221 mới, lỗi mạng → NET01, proxy → NET02); còn lại y nguyên; ${matrix0.length} tổ hợp mã khác × thao tác × nơi chạy × pha giữ nguyên chính sách, lint không thêm`)
    await assert.rejects(db.query(V770.migration), /khác bản đã đọc|Đã có mã/); await db.query('ROLLBACK')
    await db.query(V770.rollback)
    assert.deepEqual([await bodies(), await dump(), await lint()], [BEFORE, base, lint0])
    assert.deepEqual(await grid(), before, 'sau khi gỡ phân loại như trước')
    assert.equal(await val(`SELECT count(*)::int FROM public.auto_outcome_policies WHERE error_code = $1`, [CODE]), 0)
    await assert.rejects(db.query(V770.rollback), /không phải bản V770/); await db.query('ROLLBACK')
    await db.query(V770.migration)
    assert.deepEqual([await bodies(), await grid()], [AFTER, after])
    pass('chạy lại bị chặn; bản gỡ trả đúng thân, dữ liệu, phân loại; gỡ lần hai bị từ chối; apply lại sau khi gỡ được')
  } finally { await db.end().catch(() => {}); stop() }
}

// ---- Phần B ---------------------------------------------------------------------------------------------------------------------------
async function loadEngine() {
  const cache = path.join(ROOT, 'node_modules', '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const out = fs.mkdtempSync(path.join(cache, 'aka-engine-v770-'))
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
const GROUP = 'zalo_message_group_member', FRIEND = 'zalo_message_friend'
const UID = n => `70000000000000${String(n).padStart(4, '0')}`

async function enginePart(E) {
  const { connect, stop } = startCluster({ port: PORT + 1, label: 'aka-v770-engine-', timeoutMs: 600_000 })
  const db = await connect()
  try {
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
    await db.query(V581.migration); await db.query(V601.migration); await db.query(V677.migration)
    // Dữ liệu và thân hàm như production 12/12/2026: V659 (câu NET01), V679 (DAT04 giữ data), V687 → V762.
    await db.query(`UPDATE public.auto_error SET customer_title = 'Kết nối mạng bị gián đoạn', customer_help = NULL WHERE error_code = '${NET01}'`)
    await db.query(`UPDATE public.auto_outcome_policies SET log_template = 'Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới {until}' WHERE error_code = '${NET01}' AND action_code LIKE 'zalo%'`)
    await db.query(`UPDATE public.auto_outcome_policies SET target_effect = 'hold', log_template = '${V679_TEXT}', campaign_note_template = '${V679_TEXT}'
      WHERE error_code = 'err_engine_zalo_uid_other_account' AND action_code IS NULL`)
    await db.query('SET check_function_bodies = off')
    await db.query(V687.REPORT_NEW_DEF); await db.query(V687.NEW)
    await db.query(`CREATE SCHEMA IF NOT EXISTS private; ${V698.GUARD_OLD}; REVOKE ALL ON FUNCTION ${V698.GUARD_SIG} FROM PUBLIC`)
    const cut = (m, from, to) => m.slice(m.indexOf(from), m.indexOf(to))
    await db.query(cut(V698.migration, 'INSERT INTO public.auto_error', 'CREATE OR REPLACE FUNCTION'))
    await db.query(V698.NEW); await db.query(V698.REPORT_NEW_DEF); await db.query(V698.GUARD_NEW)
    await db.query(V725.POLICY_SQL); await db.query(V727.POLICY_SQL); await db.query(V732.REPORT_NEW_DEF)
    await db.query(cut(V759.migration, 'INSERT INTO public.auto_error', 'CREATE OR REPLACE FUNCTION'))
    await db.query(V759.NEW); await db.query(V759.HELPER); await db.query(V759.REPORT_NEW_DEF)
    await db.query('ALTER TABLE public.auto_outcome_policies ADD COLUMN IF NOT EXISTS streak_after_delivery text')
    // Thân báo kết quả: bản đọc mới từ production (có V765) khi có V770_CATALOG, không thì V762 (bản mới nhất có trong repo).
    const live = name => FRESH ? CATALOG.functions.find(f => f.name === name).def : null
    await db.query(live('aka_agent_engine_report_v1') ?? V762.REPORT.newDef)
    await db.query(live('aka_agent_engine_wait_note') ?? V762.WAIT.newDef)
    const rows = async (sql, args = []) => (await db.query(sql, args)).rows
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const rpc = async (sql, args) => (await db.query(sql, args)).rows[0].r
    const fnMd5 = async sig => md5(await val(`SELECT pg_get_functiondef('${sig}'::regprocedure)`))
    assert.equal(await fnMd5(V770.SIG), V770.OLD_MD5)
    const reportMd5 = await fnMd5(REPORT_SIG)
    console.log(`     report_v1 dùng để kiểm: md5 ${reportMd5}`)

    const data = {
      claimTarget: ctx => rpc('SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r', [JSON.stringify(ctx)]),
      markSending: (id, tok, action, step) => rpc('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4) AS r', [id, tok, action, step]),
      report: (id, tok, outcomes, final) => rpc('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, $4, false) AS r', [id, tok, JSON.stringify(outcomes), final]),
      heartbeat: (acc, tok) => rpc('SELECT public.aka_agent_engine_heartbeat_v1($1, $2) AS r', [acc, tok]),
      release: (acc, tok) => rpc('SELECT public.aka_agent_engine_release_v1($1, $2) AS r', [acc, tok])
    }
    const STAFF = 9770, ORG = 770
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', true) ON CONFLICT (id) DO NOTHING`, [ORG])
    await db.query('INSERT INTO public.org_staff(id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [STAFF])
    let nextId = 770000
    const make = async ({ n = 6, action = GROUP, extra: more = {}, exclusion = true, account: useAccount } = {}) => {
      const account = useAccount ?? ++nextId, campaign = ++nextId
      if (!useAccount) {
        await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
          OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, STAFF, ORG])
      }
      const extra = { enableMessage: true, ...(exclusion ? { zaloSendExclusionsByAccountId: { [account]: { groupId: null, blocklistIds: [], dataGroupIds: [8914] } } } : {}), ...more }
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content, extra_settings, images)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'Thử', $2, $3, 'chờ xử lý', now() - interval '1 minute', false, $4, $5, 'Chào #{FULL_NAME}', $6::jsonb, '[]'::jsonb)`,
        [campaign, action, account, STAFF, ORG, JSON.stringify(extra)])
      for (let i = 1; i <= n; i++) {
        await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, uid, status, is_delete) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, $3, $4, 'chờ xử lý', false)`, [++nextId, campaign, `Khách ${i}`, UID(i)])
      }
      return { account, campaign, action, extra }
    }
    const zerr = (code, message) => E.zaloPortErrorFrom(Object.assign(new Error(message), code ? { code } : {}), { operation: 'read', answered: Boolean(code) })
    /** b.profile(i): lỗi của lần đọc hồ sơ thứ i (từ 1), null = đọc được; b.match(uid): người thuộc nhóm loại trừ; b.ownGroup: nhóm quét bằng chính tài khoản gửi (V770 so thẳng UID). */
    const run = async (c, b = {}) => {
      const calls = [], lines = []
      let nProfile = 0
      const port = {
        phoneSearchLimitScope: async () => null, saveFoundUser: async () => {}, saveResolvedProfile: async () => {}, findUser: async () => null,
        getUserProfile: async (_ctx, uid) => {
          calls.push(`profile:${uid}`)
          const error = b.profile?.(++nProfile)
          if (error === 'none') return null
          if (error) throw error
          return E.normalizeZaloFoundUser({ userId: uid, display_name: 'Lan', zalo_name: 'Lan', globalId: `g-${uid}` })
        },
        isOptedOut: async () => false,
        prepareOptOutLink: async () => ({ id: '0b5d2f8e-1c2a-4d3b-8e4f-5a6b7c8d9e0f', isOptedOut: false }),
        uidBelongsToOtherAccount: async (_ctx, uid) => Boolean(b.other?.(uid)),
        sendExclusionSnapshot: async () => ({ catalog: { fields: [], operators: [], fieldOperators: [] }, group: null, blocklistUids: [], remote: { groupName: '', blocks: [] } }),
        sendExclusionRemote: async (_ctx, { uid, globalId }) => {
          if (b.match?.(uid) && (globalId || b.ownGroup)) return { match: { kind: 'data_group', id: 8914, name: 'LOẠI TRỪ', note: 'Thuộc nhóm data loại trừ “LOẠI TRỪ”.' }, blocks: [] }
          return { match: null, blocks: [], unknown: globalId || b.ownGroup ? null : 'Chưa xác định được khách để kiểm tra loại trừ.' }
        },
        sendExclusionFacts: async () => ({ akabiz_contact: null, campaign_delivery: null }), labelMembership: async () => null, friendRequestStatus: async () => null,
        takeContentIndex: async () => 0, businessNow: async () => new Date(),
        sendText: async (_ctx, uid) => { calls.push(`text:${uid}`); return { response: { msgId: 'm' }, msgId: 'm' } },
        prepareMedia: async () => [], sendMedia: async () => ({}), sendFriendRequest: async (_ctx, uid) => { calls.push(`friend:${uid}`); return {} },
        rewriteMessage: async (_ctx, x) => x, friendStatus: async () => null, applyLabel: async () => ({ kind: 'applied', labelText: null }), mirrorLabel: async () => {},
        changeAlias: async () => '', applyAkaBizTags: async () => 1, trace: () => {}
      }
      const core = { id: c.campaign, actionId: c.action, accountId: c.account, content: 'Chào #{FULL_NAME}', extraSettings: c.extra, images: [], dataTargetSourceMode: null }
      const type = E.zaloCampaignType(c.action)
      const result = await E.runUnit({ data, journal: new E.MemoryJournal(), clock: testClock(), events: { progress: l => lines.push(l.text), trace: () => {} } }, {
        runnerId: 'desktop:v770', runtimeTarget: 'desktop', staffId: STAFF, accountId: c.account, campaignId: c.campaign, actionId: c.action,
        campaignName: 'Thử', accountName: 'Zalo', campaignNote: null, targetLabel: type.targetLabel,
        actionName: code => type.actionNames[code] ?? code, ...type.claimPlan(core),
        buildSteps: () => type.buildSteps(core, port, { account: { id: c.account, name: 'Zalo' } }),
        validateCampaign: () => type.validate?.(core, { zaloWeb: false }) ?? [],
        onNoTarget: async info => rpc('SELECT public.aka_agent_engine_finish_campaign_v2($1, $2, NULL) AS r', [c.account, info.leaseToken]),
        pacing: { fullSeconds: 0 }, stepTimeoutMs: 5000, heartbeatMs: HEARTBEAT_MS, retry: { callTimeoutMs: 5000, backoffMs: [5, 10] }
      }, new AbortController().signal)
      const camp = (await rows('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [c.campaign]))[0]
      return {
        result, calls, lines, status: camp.status, note: camp.note,
        inputs: await rows('SELECT status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id', [c.campaign]),
        details: await rows('SELECT status, error_code, log, counts_toward_limit FROM public.auto_campaign_details WHERE campaign_id = $1 ORDER BY id', [c.campaign]),
        locks: await rows(`SELECT action_code, disabled_error_code e, round(extract(epoch FROM date_enable - clock_timestamp()) / 60.0)::int m FROM public.auto_account_action_status
          WHERE account_id = $1 AND is_disable ORDER BY 1`, [c.account]),
        used: Number(await val(`SELECT coalesce(sum(count_action_in_day), 0) FROM public.auto_account_action_status WHERE account_id = $1`, [c.account])),
        streak: Number(await val('SELECT coalesce((SELECT count_consecutive_bad_targets FROM public.auto_campaign_error_state WHERE campaign_id = $1), 0)', [c.campaign]))
      }
    }
    /** Hết giờ nghỉ: như job mở khoá tới giờ. */
    const elapse = account => db.query(`UPDATE public.auto_account_action_status SET date_enable = now() - interval '1 second' WHERE account_id = $1 AND is_disable`, [account])
    const st = r => r.inputs.map(x => x.status)
    const n = (r, kind) => r.calls.filter(x => x.startsWith(`${kind}:`)).length
    const done = (a, b = 0) => [...Array(a).fill('hoàn thành'), ...Array(b).fill('chờ xử lý')]
    const show = (label, r) => console.log(`     ${label}: chiến dịch "${r.status}"${r.note ? `, ghi chú "${r.note}"` : ''}\n       ${r.lines.filter(l => /⚠️|⏸|❌|⏳/.test(l)).join('\n       ')}`)
    const limit = () => zerr(221, LIMIT_TEXT)
    const always = () => limit()

    // ---- Trước V770: dựng lại ca của khách ----------------------------------------------------------------------------------------------
    const beforeScenario = async label => {
      const r = await run(await make({ n: 8 }), { profile: always })
      assert.deepEqual([r.status, st(r), n(r, 'text'), n(r, 'profile')], ['tạm dừng', [...Array(4).fill('tạm dừng'), ...Array(4).fill('chờ xử lý')], 0, 4], r.lines.join('\n'))
      assert.match(r.note, /^Dừng sau 4 data lỗi\/thất bại liên tiếp \(ngưỡng 4\): Chưa đọc được hồ sơ Zalo/)
      assert.equal(r.inputs[0].note, EXC06_TEXT)
      show(label, r)
    }
    await beforeScenario('trước V770')
    pass('trước V770 (dựng lại ca của khách): Zalo giới hạn thì 4 người bị giữ "tạm dừng", chiến dịch dừng với câu EXC06')

    // Áp V770 như migration: dữ liệu + hai thân hàm (bảng sổ, view lint không có trên DB thử; phần A đã chạy cả tệp).
    await db.query(cut(V770.migration, 'INSERT INTO public.auto_error', V770.MATCH_NEW))
    await db.query(V770.NEW)
    assert.equal(await fnMd5(V770.SIG), V770.NEW_MD5)
    const LINE = `${LOG} (Z221)`
    const WAIT = /^⏳ Zalo đang giới hạn tài khoản nên chưa kiểm tra được danh sách loại trừ, chạy tiếp lúc .*\(Z221\)$/

    // 1. Zalo giới hạn kéo dài: 2 lần đầu nghỉ 5 phút, lần 3 trở đi nghỉ 60 phút; không ai bị giữ, không dừng, không tính lượt.
    const c1 = await make({ n: 4 })
    const minutes = []
    for (let i = 1; i <= 5; i++) {
      const r = await run(c1, { profile: always })
      assert.deepEqual([r.status, st(r), n(r, 'profile'), n(r, 'text'), r.streak, r.used], ['chờ xử lý', done(0, 4), 1, 0, i, 0], `lần ${i}\n${r.lines.join('\n')}`)
      assert.deepEqual([r.details, r.locks.map(l => [l.action_code, l.e])], [[], [['zalo_message_stranger', CODE]]])
      assert.ok(r.lines.some(l => l === `⚠️ Nhắn tin người lạ "Khách 1": ${LINE}`), r.lines.join('\n'))
      assert.ok(!r.lines.some(l => l.startsWith('⏸')) && !r.lines.join('\n').includes('EXC06'), r.lines.join('\n'))
      minutes.push(r.locks[0].m)
      // Lượt kế trong lúc nghỉ: không gọi Zalo, ghi chú chiến dịch nói giờ chạy tiếp.
      const w = await run(c1, { profile: always })
      assert.deepEqual([w.calls, w.status], [[], 'chờ xử lý'])
      assert.match(w.note, WAIT)
      if (i === 1) { show('lần 1', r); show('lượt kế trong lúc nghỉ', w) }
      if (i === 3) { show('lần 3', r); show('lượt kế trong lúc nghỉ', w) }
      await elapse(c1.account)
    }
    assert.deepEqual(minutes, [RETRY_MINUTES, RETRY_MINUTES, REST_MINUTES, REST_MINUTES, REST_MINUTES])
    pass(`Zalo giới hạn kéo dài: ${THRESHOLD - 1} lần đầu nghỉ ${RETRY_MINUTES} phút, từ lần ${THRESHOLD} nghỉ ${REST_MINUTES} phút; mỗi lần chỉ gọi Zalo một lần, người nhận ở lại hàng đợi, không tính lượt, không dừng chiến dịch, không còn câu EXC06`)
    const r1b = await run(c1)
    assert.deepEqual([r1b.status, st(r1b), n(r1b, 'text'), r1b.streak, r1b.note], ['hoàn thành', done(4), 4, 0, null], r1b.lines.join('\n'))
    const all1 = r1b.calls.filter(x => x.startsWith('text:'))
    assert.equal(new Set(all1).size, 4)
    pass('Zalo hết giới hạn: tự chạy tiếp, gửi đủ 4 người, không ai bị mất hay nhận hai lần, bộ đếm về 0')

    // 2. Lẻ tẻ: hỏng 1–2 lần rồi đọc được thì không nghỉ 60 phút, bộ đếm về 0 nên lần sau lại tính từ đầu.
    const c2 = await make({ n: 4 })
    const rest = []
    const script = [1, 0, 1, 1, 0, 1, 0] // 1 = Zalo giới hạn, 0 = đọc được
    let k = 0
    for (let guard = 0; guard < 12; guard++) {
      const r = await run(c2, { profile: () => (script[k++] ? limit() : null) })
      if (r.status === 'hoàn thành') { assert.deepEqual(st(r), done(4)); break }
      rest.push(r.locks[0].m); await elapse(c2.account)
    }
    assert.deepEqual(rest, Array(4).fill(RETRY_MINUTES))
    pass('lẻ tẻ (1–2 lần rồi đọc lại được): chỉ nghỉ 5 phút mỗi lần, không bị nghỉ 60 phút, gửi đủ 4 người')

    // 3. Vừa nhắn tin vừa kết bạn, và chiến dịch khác của cùng tài khoản: cùng chờ, không gọi Zalo liên tục.
    const c3 = await make({ n: 3, extra: { enableAddFriend: true, friendRequestMessage: 'Kết bạn nhé',
      actionLimits: { continueWhenActionLimitReached: true, sleepBetweenActions: 0 } } })
    const r3 = await run(c3, { profile: always })
    const r3w = await run(c3, { profile: always })
    assert.deepEqual([n(r3, 'profile'), n(r3, 'friend'), r3w.calls, st(r3w), r3w.status], [1, 0, [], done(0, 3), 'chờ xử lý'], r3w.lines.join('\n'))
    const other = await run(await make({ n: 2, account: c3.account, exclusion: false }), {})
    assert.deepEqual([other.calls, other.status], [[], 'chờ xử lý']); assert.match(other.note, WAIT)
    const friends = await run(await make({ n: 2, account: c3.account, action: FRIEND, exclusion: false }), {})
    assert.deepEqual([n(friends, 'text'), friends.status], [2, 'hoàn thành'], friends.lines.join('\n'))
    const onlyAdd = await run(await make({ n: 2, extra: { enableMessage: false, enableAddFriend: true, friendRequestMessage: 'Kết bạn nhé' } }), { profile: always })
    assert.deepEqual([onlyAdd.status, n(onlyAdd, 'friend')], ['hoàn thành', 2], 'chỉ kết bạn không kiểm loại trừ: như cũ')
    pass('chiến dịch vừa nhắn tin vừa kết bạn và chiến dịch nhắn người lạ khác của cùng tài khoản cùng chờ, không gọi Zalo; nhắn bạn bè và chiến dịch chỉ kết bạn vẫn chạy')

    // 4. Nhắn tin bạn bè bật loại trừ: khoá đúng thao tác nhắn bạn bè.
    const r4 = await run(await make({ n: 3, action: FRIEND }), { profile: always })
    assert.deepEqual([r4.status, st(r4), r4.locks.map(l => [l.action_code, l.e, l.m])], ['chờ xử lý', done(0, 3), [[FRIEND, CODE, RETRY_MINUTES]]], r4.lines.join('\n'))
    assert.ok(r4.lines.includes(`⚠️ Nhắn tin bạn bè "Khách 1": ${LINE}`), r4.lines.join('\n'))
    pass('nhắn tin bạn bè bật loại trừ: cùng cách xử lý, chỉ nghỉ thao tác nhắn bạn bè')

    // 5. Lỗi mạng lúc đọc hồ sơ: NET01 như mọi bước khác; hết phiên: Z600; Zalo không trả hồ sơ: EXC06 như cũ (4 liền thì dừng, giữ data).
    const r5 = await run(await make({ n: 3 }), { profile: () => zerr(null, 'fetch failed') })
    assert.deepEqual([r5.status, st(r5), r5.locks[0].e], ['chờ xử lý', done(0, 3), NET01], r5.lines.join('\n'))
    assert.ok(r5.lines.some(l => l.includes('(NET01)')))
    const r5b = await run(await make({ n: 2 }), { profile: () => zerr(600, 'zpw_sek bị thiếu hoặc không đúng') })
    assert.deepEqual([st(r5b), r5b.status], [done(0, 2), 'chờ xử lý']); assert.ok(r5b.lines.some(l => l.includes('(Z600)')), r5b.lines.join('\n'))
    const r5c = await run(await make({ n: 6 }), { profile: () => 'none' })
    assert.deepEqual([r5c.status, st(r5c)], ['tạm dừng', [...Array(4).fill('tạm dừng'), ...Array(2).fill('chờ xử lý')]])
    assert.equal(r5c.inputs[0].note, EXC06_TEXT)
    const r5d = await run(await make({ n: 5 }), { profile: i => i === 2 ? 'none' : null })
    assert.deepEqual([r5d.status, st(r5d)], ['hoàn thành', ['hoàn thành', 'tạm dừng', 'hoàn thành', 'hoàn thành', 'hoàn thành']])
    pass('lỗi mạng → NET01, hết phiên → Z600 (người nhận về hàng đợi); Zalo không trả hồ sơ → EXC06 như cũ: 4 liền thì dừng, lẻ một người thì chỉ giữ người đó')

    // 6. Không cần hồ sơ: chiến dịch không bật loại trừ, hoặc nhóm loại trừ quét bằng chính tài khoản gửi (phần so khớp V770): gửi tiếp dù đang bị giới hạn.
    const r6 = await run(await make({ n: 3, exclusion: false }), { profile: always })
    assert.deepEqual([r6.status, n(r6, 'text')], ['hoàn thành', 3])
    const r6b = await run(await make({ n: 5 }), { profile: always, ownGroup: true, match: uid => uid === UID(2) })
    assert.deepEqual([r6b.status, n(r6b, 'text'), st(r6b)], ['hoàn thành', 4, ['hoàn thành', 'tạm dừng', 'hoàn thành', 'hoàn thành', 'hoàn thành']], r6b.lines.join('\n'))
    assert.ok(!r6b.calls.includes(`text:${UID(2)}`), 'người trong nhóm loại trừ không nhận tin')
    pass('không bật loại trừ, hoặc nhóm loại trừ quét bằng chính tài khoản gửi: gửi bình thường dù Zalo đang giới hạn; người trong nhóm vẫn bị chặn')

    // 7. Lượt đang chạy xen kẽ: một số người gửi được rồi mới bị giới hạn.
    const c7 = await make({ n: 5 })
    const r7 = await run(c7, { profile: i => i > 2 ? limit() : null })
    assert.deepEqual([r7.status, st(r7), r7.locks[0].m], ['chờ xử lý', done(2, 3), RETRY_MINUTES], r7.lines.join('\n'))
    await elapse(c7.account)
    const r7b = await run(c7)
    assert.deepEqual([r7b.status, st(r7b), new Set([...r7.calls, ...r7b.calls].filter(x => x.startsWith('text:'))).size], ['hoàn thành', done(5), 5])
    pass('bị giới hạn giữa chừng: người đã gửi giữ kết quả, người còn lại chờ rồi gửi nốt, không trùng')

    // ---- Gỡ ----------------------------------------------------------------------------------------------------------------------------
    await db.query(V770.OLD)
    await db.query(cut(V770.rollback, 'DELETE FROM public.auto_outcome_policies', 'DO $postmatch$'))
    assert.equal(await fnMd5(V770.SIG), V770.OLD_MD5)
    await beforeScenario('sau khi gỡ')
    pass('sau khi gỡ: về đúng hành vi trước V770')
  } finally { await db.end().catch(() => {}); stop() }
}

async function main() {
  const E = await loadEngine()
  await catalogPart()
  await enginePart(E)
  console.log(`OK V770: ${checks} nhóm kiểm`)
}
main().catch(error => { console.error(error); process.exit(1) })
