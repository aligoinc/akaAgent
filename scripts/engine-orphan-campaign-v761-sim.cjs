#!/usr/bin/env node
// V761: kiểm thêm ngoài bài chính (scripts/engine-orphan-campaign-v761-smoke.cjs). PostgreSQL 17 cục bộ dùng một lần, không chạm DB thật.
//   A. Trigger thật của public.auto_campaigns chạy khi đổi trạng thái (nguyên văn production 12/12/2026): nhân viên đã hết quyền ứng dụng,
//      thông báo cho khách, yêu cầu "đang dừng" của quyền ứng dụng, mốc tạm dừng / hoàn thành, nguồn Nhóm data.
//   B. Giả lập dài bằng hàm engine thật: nhiều tài khoản, engine và bộ cũ xen kẽ, làn riêng, mất mạng ngắn / dài, mở lại app, nơi chạy cũ quay
//      lại, đăng nhập lại, khách tạm dừng / chạy tiếp / xoá, job dọn chạy mỗi phút ảo. Thời gian trôi bằng cách lùi mọi mốc trong DB.
//      Bất biến: job không trả chiến dịch của bộ cũ hay chiến dịch đang có nơi chạy giữ; không data nào gửi hai lần; hết chuyện thì không chiến
//      dịch engine nào nằm lại "đang chạy"; sau đó chạy nốt được hết data.
// Chạy: LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/engine-orphan-campaign-v761-sim.cjs [--seed N] [--seeds K] [--steps 400] [--accounts 24] [--old]
//   --old: chạy với thân trước V761 (phải thấy chiến dịch kẹt).  V761_MUTANT=evidence|lease|open_run|age: thân làm hỏng, phải có vi phạm.
'use strict'
process.env.SCENARIO_FACEBOOK_MIGRATIONS = '1'
process.env.SCENARIO_TARGET_CHECK = '1'
process.env.SCENARIO_ORPHAN_RUNS = '1'
process.env.SCENARIO_PARALLEL_RUN = '1'
process.env.SCENARIO_ACCOUNT_HOLD = '1'
const assert = require('node:assert/strict')
const { startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { bootstrap } = require('./engine-v2-scenarios/bootstrap.cjs')
const V = require('./build-v761-sql.cjs')
const TRG = require('./fixtures/engine-orphan-campaign-v761/campaign-status-triggers-20261212.json')

const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? Number(process.argv[i + 1]) : def }
const SEED = arg('--seed', 1)
const SEEDS = arg('--seeds', 1)
const STEPS = arg('--steps', 400)
const ACCOUNTS = arg('--accounts', 24)
const USE_OLD = process.argv.includes('--old')
const PORT = Number(process.env.V761_TEST_PORT || 55763)
const ORG = 763
const PHONE = [{ code: 'zalo_find_phone_user' }, { code: 'zalo_message_stranger' }]
const JOIN = [{ code: 'zalo_join_group_link' }]
const LIMITS = { actionLimits: { dailyLimit: 1000, rateLimitCount: 1000, rateLimitMinutes: 65, sleepBetweenActions: 30 } }
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }

const LEASE = 'AND NOT EXISTS (SELECT 1 FROM public.auto_engine_leases l WHERE l.campaign_id = c.id)'
const OPEN = 'AND NOT EXISTS (SELECT 1 FROM public.auto_engine_target_runs tr WHERE tr.campaign_id = c.id AND tr.completed_at IS NULL)'
const MUTANTS = {
  evidence: t => t.replace('    CONTINUE WHEN v_engine IS NOT TRUE;\n', ''),
  lease: t => t.split(LEASE).join(''),
  open_run: t => t.split(OPEN).join(''),
  age: t => t.replace('       AND c.updated_at < v_now - v_stale\n', '')
}
const MUTANT = process.env.V761_MUTANT || ''
if (MUTANT && (!MUTANTS[MUTANT] || MUTANTS[MUTANT](V.NEW) === V.NEW)) throw new Error(`V761_MUTANT không hợp lệ: ${MUTANT}`)

let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

async function main() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v761-sim-', timeoutMs: 3_000_000 })
  const db = await connect()
  const warnings = []
  db.on('notice', m => { if (m.severity === 'WARNING') warnings.push(m.message) })
  const one = async (sql, a = []) => (await db.query(sql, a)).rows[0]
  const val = async (sql, a = []) => Object.values((await db.query(sql, a)).rows[0] || {})[0]
  const md5 = () => val(`SELECT md5(pg_get_functiondef(to_regprocedure($1)))`, [V.SIG])
  let failed = false
  try {
    await bootstrap(db, [])
    assert.equal(await md5(), V.OLD_MD5, 'close_stale_v1 của DB thử = production')
    await db.query(`DROP FUNCTION IF EXISTS public.aka_agent_staff_runtime_scope(bigint,text)`)
    await db.query(`CREATE FUNCTION public.aka_agent_staff_runtime_scope(p_staff_id bigint, p_lock text) RETURNS TABLE(id bigint, organization_id bigint, is_active boolean)
      LANGUAGE sql AS $f$ SELECT s.id, s.organization_id, s.is_active FROM public.org_staff s WHERE s.id = p_staff_id $f$`)
    await db.query(V.LIVE.functions['public.aka_agent_touch_campaign_last_run_at()'].definition)
    await db.query(`DROP TRIGGER IF EXISTS trg_aka_agent_touch_campaign_last_run_at ON public.auto_campaign_details`)
    for (const sql of V.LIVE.touchTrigger) await db.query(sql)
    await db.query(V.LIVE.functions['public.aka_agent_check_daily_maintenance_barrier(bigint,text,date)'].definition)

    // ---- Trigger thật của bảng chiến dịch --------------------------------------------------------------------------------------------
    // Phụ thuộc chỉ đọc của chúng (quyền ứng dụng, thiết lập thông báo) là bản thay điều khiển được bằng biến phiên.
    await db.query(`DROP FUNCTION IF EXISTS public.aka_agent_app_access_separate(bigint) CASCADE;
      DROP FUNCTION IF EXISTS public.aka_agent_app_access_staff_allowed(bigint,text) CASCADE;
      DROP FUNCTION IF EXISTS public.aka_agent_app_access_account_allowed(bigint,text) CASCADE`)
    await db.query(`CREATE FUNCTION public.aka_agent_app_access_separate(p_org bigint) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT coalesce(current_setting('t.separate', true), '') = '1' $f$;
      CREATE FUNCTION public.aka_agent_app_access_staff_allowed(p_staff bigint, p_app text) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT coalesce(current_setting('t.denied', true), '') <> '1' $f$;
      CREATE FUNCTION public.aka_agent_app_access_account_allowed(p_account bigint, p_app text) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT coalesce(current_setting('t.denied', true), '') <> '1' $f$;
      CREATE OR REPLACE FUNCTION private.aka_agent_notification_enabled() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
      CREATE OR REPLACE FUNCTION private.aka_agent_notification_setting(p_key text, p_default text) RETURNS text LANGUAGE sql AS $f$ SELECT p_default $f$;
      CREATE OR REPLACE FUNCTION private.aka_agent_notification_staff_org(p_staff bigint, p_org bigint) RETURNS bigint LANGUAGE sql AS $f$ SELECT p_org $f$;
      CREATE OR REPLACE FUNCTION private.aka_agent_notification_change_source() RETURNS text LANGUAGE sql AS $f$ SELECT 'server'::text $f$;
      CREATE TABLE IF NOT EXISTS private.app_access_requests (request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id bigint, actor_staff_id bigint, target_type text, target_id bigint,
        payload jsonb, result jsonb, status text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now())`)
    await db.query(`DROP TABLE IF EXISTS public.auto_notifications CASCADE; DROP TABLE IF EXISTS public.auto_notification_subscriptions CASCADE;
      CREATE TABLE public.auto_notification_subscriptions (id bigserial, staff_id bigint, event_type text, scope text, is_enabled boolean, filters jsonb DEFAULT '{}'::jsonb, cooldown_minutes integer);
      CREATE TABLE public.auto_notifications (id bigserial PRIMARY KEY, organization_id bigint, staff_id bigint, event_type text, severity text, campaign_id bigint, account_id bigint, entity_key text,
        occurred_at timestamptz, deliver_after timestamptz, dedupe_key text UNIQUE, payload jsonb, content_status text DEFAULT 'pending', updated_at timestamptz DEFAULT now())`)
    await db.query(`CREATE TABLE IF NOT EXISTS public.auto_campaign_data_group_sources (id bigserial PRIMARY KEY, campaign_id bigint, status text, stopped_at timestamptz, stop_reason text, updated_at timestamptz DEFAULT now())`)
    await db.query(`ALTER TABLE public.auto_campaigns ADD COLUMN IF NOT EXISTS last_paused_at timestamptz`)
    await db.query(`SET check_function_bodies = off`)
    for (const f of Object.values(TRG.functions)) await db.query(f.definition)
    await db.query(`RESET check_function_bodies`)
    for (const def of TRG.triggers) {
      const name = /CREATE TRIGGER (\S+)/.exec(def)[1]
      await db.query(`DROP TRIGGER IF EXISTS ${name} ON public.auto_campaigns`)
      await db.query(def)
    }
    for (const f of Object.entries(TRG.functions)) assert.ok(f[1].md5, f[0])
    assert.equal(await val(`SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'public.auto_campaigns'::regclass AND NOT tgisinternal AND tgname = ANY ($1)`,
      [TRG.triggers.map(d => /CREATE TRIGGER (\S+)/.exec(d)[1])]), TRG.triggers.length)

    if (!USE_OLD) { await db.query(V.migration); assert.equal(await md5(), V.NEW_MD5) }
    if (MUTANT) await db.query(MUTANTS[MUTANT](V.NEW))

    // ---- Dữ liệu dùng chung ------------------------------------------------------------------------------------------------------------
    let nextId = 7630000
    let staffSeq = 76300
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org V761 sim', true)`, [ORG])
    const account = async () => {
      const staff = ++staffSeq
      await db.query(`INSERT INTO public.org_staff(id, organization_id, is_active) VALUES ($1, $2, true)`, [staff, ORG])
      const id = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server, is_zalo_show_web)
        OVERRIDING SYSTEM VALUE VALUES ($1, 'TK sim', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false, false)`, [id, staff, ORG])
      return { id, staff }
    }
    const campaign = async (acc, { action = 'zalo_message_phone', rows = 3, tick = false } = {}) => {
      const id = ++nextId
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, schedule_type, is_delete, staff_id, organization_id, extra_settings, continue_next_day)
        OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, 'chờ xử lý', now() - interval '1 minute', 'daily', false, $5, $6, $7::jsonb, true)`, [id, `CD ${id}`, action, acc.id, acc.staff, ORG, JSON.stringify(LIMITS)])
      if (tick) await db.query(`UPDATE public.auto_campaigns SET parallel_run_enabled = true WHERE id = $1`, [id])
      await db.query(`INSERT INTO public.auto_campaign_input_data(campaign_id, name, phone, uid, status, is_delete)
        SELECT $1::bigint, 'Data ' || g, '09' || right(($1::bigint * 100 + g)::text, 8), 'uid' || $1 || '_' || g, 'chờ xử lý', false FROM generate_series(1, $2::int) g`, [id, rows])
      return id
    }
    const claim = async (acc, campaignId, { actions = PHONE, leaseToken } = {}) => (await one(`SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r`,
      [JSON.stringify({ staffId: acc.staff, accountId: acc.id, campaignId, runnerId: `sim-${acc.staff}`, runtimeTarget: 'desktop', actions, ...(leaseToken ? { leaseToken } : {}) })])).r
    const markSending = (run, code) => val(`SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4)`, [run.targetRunId, run.leaseToken, code, code])
    const reportRun = (run, code) => val(`SELECT public.aka_agent_engine_report_v1($1, $2, $3, true, false)`, [run.targetRunId, run.leaseToken,
      JSON.stringify([{ resultKey: `v2:${run.targetRunId}:${code}`, actionCode: code, stepKey: code, ok: true, phase: 'after_send', statusCode: 'campaign_detail_success', data: {} }])])
    /** Claim không ra data (hết data, chưa tới giờ…) vẫn có thể giữ chỗ: như nơi chạy thật, hết data thì kết thúc chiến dịch, rồi nhả chỗ. */
    const letGo = async (acc, campId, r, held) => {
      const token = r.leaseToken || held
      if (!token || r.status === 'ownership_lost' || r.status === 'busy') return
      if (r.status === 'no_target') await val(`SELECT public.aka_agent_engine_finish_campaign_v2($1, $2, NULL)`, [campId, token])
      await val(`SELECT public.aka_agent_engine_release_v1($1, $2)`, [acc.id, token])
    }
    const closeStale = () => val(`SELECT public.aka_agent_engine_close_stale_v1(200)`)
    const statusOf = id => val(`SELECT status FROM public.auto_campaigns WHERE id = $1`, [id])
    const doneRun = (acc, id, startedAgo, doneAgo) => db.query(`INSERT INTO public.auto_engine_target_runs (input_data_id, campaign_id, account_id, staff_id, organization_id, lease_token, runner_id,
        runtime_target, started_at, completed_at, close_reason)
      VALUES ((SELECT max(d.id) FROM public.auto_campaign_input_data d WHERE d.campaign_id = $1), $1, $2, $3, $4, gen_random_uuid(), 'sim', 'desktop', now() - $5::interval, now() - $6::interval, 'reported')`,
    [id, acc.id, acc.staff, ORG, startedAgo, doneAgo])
    const orphan = async acc => {
      const id = await campaign(acc)
      await doneRun(acc, id, '3 hours 30 seconds', '2 hours 59 minutes')
      await db.query(`UPDATE public.auto_campaigns SET status = 'đang chạy', updated_at = now() - interval '3 hours' WHERE id = $1`, [id])
      return id
    }
    const set = (key, value) => db.query(`SELECT set_config($1, $2, false)`, [key, value])

    // ---- A. Trigger thật ---------------------------------------------------------------------------------------------------------------
    if (!USE_OLD && !MUTANT) {
      // 1. Tổ chức tách quyền, nhân viên / tài khoản đã hết quyền: trigger chặn claim vẫn cho "đang chạy" → "chờ xử lý".
      const acc = await account(); const a = await orphan(acc)
      const req = await val(`INSERT INTO private.app_access_requests(organization_id, actor_staff_id, target_type, target_id, payload, result, status)
        VALUES ($1, 1, 'account', $2, '{}', '{"status":"stopping","access":{"stopping":true}}', 'stopping') RETURNING request_id`, [ORG, acc.id])
      await set('t.separate', '1'); await set('t.denied', '1')
      const before = await one(`SELECT completed_at, last_paused_at, last_run_at, schedule, note FROM public.auto_campaigns WHERE id = $1`, [a])
      const r = await closeStale()
      await set('t.separate', ''); await set('t.denied', '')
      assert.equal(r.recoveredCampaigns, 1)
      assert.equal(warnings.length, 0, warnings.join('; '))
      assert.equal(await statusOf(a), 'chờ xử lý')
      assert.deepEqual(await one(`SELECT completed_at, last_paused_at, last_run_at, schedule, note FROM public.auto_campaigns WHERE id = $1`, [a]), before, 'mốc hoàn thành / tạm dừng / lịch / ghi chú không đổi')
      const done = await one(`SELECT status, result FROM private.app_access_requests WHERE request_id = $1`, [req])
      assert.equal(done.status, 'completed', 'yêu cầu "đang dừng" của quyền ứng dụng chờ chiến dịch này nay hoàn tất')
      assert.equal(done.result.access.stopping, false)
      pass('trigger thật: hết quyền ứng dụng vẫn trả được; yêu cầu "đang dừng" hoàn tất; mốc tạm dừng / hoàn thành, lịch, ghi chú không đổi')

      // 2. Thông báo: cài mặc định (hoàn thành, tạm dừng) không báo gì; chỉ khách tự chọn "chờ xử lý" mới nhận, như mọi lần nhả chỗ bình thường.
      const acc2 = await account(); const b = await orphan(acc2)
      const acc3 = await account(); const c = await orphan(acc3)
      const acc4 = await account(); const d = await campaign(acc4)
      await db.query(`INSERT INTO public.auto_notification_subscriptions(staff_id, event_type, scope, is_enabled, filters) VALUES
        ($1, 'campaign.status_changed', 'own', true, '{}'), ($2, 'campaign.status_changed', 'own', true, '{"toStatuses":["chờ xử lý"]}'), ($3, 'campaign.status_changed', 'own', true, '{"toStatuses":["chờ xử lý"]}')`,
      [acc2.staff, acc3.staff, acc4.staff])
      assert.equal((await closeStale()).recoveredCampaigns, 2)
      const cd = await claim(acc4, d)
      assert.equal(cd.status, 'claimed', JSON.stringify(cd))
      assert.equal((await markSending(cd, 'zalo_message_stranger')).ok, true); await reportRun(cd, 'zalo_message_stranger')
      assert.equal((await val(`SELECT public.aka_agent_engine_release_v1($1, $2)`, [acc4.id, cd.leaseToken])).ok, true)
      const n = (await db.query(`SELECT campaign_id::bigint AS id, payload->>'toStatus' AS s FROM public.auto_notifications ORDER BY id`)).rows
      assert.equal(n.filter(x => Number(x.id) === b).length, 0, 'cài mặc định: không báo')
      assert.deepEqual(n.filter(x => Number(x.id) === c).map(x => x.s), ['chờ xử lý'])
      assert.deepEqual(n.filter(x => Number(x.id) === d).map(x => x.s), ['chờ xử lý'], 'nhả chỗ bình thường cũng báo đúng như vậy')
      pass('trigger thật: khách cài thông báo mặc định không nhận gì thêm; khách tự chọn "chờ xử lý" nhận một thông báo như khi nhả chỗ bình thường')

      // 3. Nguồn Nhóm data của chiến dịch không bị dừng.
      const acc5 = await account(); const e = await orphan(acc5)
      await db.query(`UPDATE public.auto_campaigns SET data_target_source_mode = 'data_group', updated_at = now() - interval '3 hours' WHERE id = $1`, [e])
      await db.query(`INSERT INTO public.auto_campaign_data_group_sources(campaign_id, status) VALUES ($1, 'active')`, [e])
      assert.equal((await closeStale()).recoveredCampaigns, 1)
      assert.equal(await val(`SELECT status FROM public.auto_campaign_data_group_sources WHERE campaign_id = $1`, [e]), 'active')
      pass('trigger thật: nguồn Nhóm data vẫn nhận data')
      await db.query(`DELETE FROM public.auto_notification_subscriptions`)
    }

    // ---- B. Giả lập dài ----------------------------------------------------------------------------------------------------------------
    // Các cột mốc thời gian của dữ liệu chạy (không gồm lịch chạy: lịch giữ ở hôm nay để khỏi đụng phần dời lịch đầu ngày).
    const SHIFT = ['auto_engine_leases', 'auto_engine_target_runs', 'auto_engine_outcomes', 'auto_engine_target_events', 'auto_campaigns', 'auto_accounts', 'auto_campaign_details',
      'auto_campaign_input_data', 'auto_account_action_status', 'auto_campaign_error_state']
    const cols = (await db.query(`SELECT table_name AS t, array_agg(column_name::text) AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY ($1)
      AND data_type = 'timestamp with time zone' AND column_name NOT IN ('schedule', 'original_schedule', 'schedule_end_date') GROUP BY 1`, [SHIFT])).rows
    const advance = async seconds => {
      await db.query('BEGIN')
      await db.query(`SET LOCAL session_replication_role = replica`)
      for (const { t, c } of cols) await db.query(`UPDATE public.${t} SET ${c.map(x => `${x} = ${x} - make_interval(secs => ${seconds})`).join(', ')}`)
      await db.query('COMMIT')
    }
    // Trigger chặn claim thật chạy suốt phần này, có quyền đầy đủ.
    for (let s = 0; s < SEEDS; s++) {
      const r = await simulate(SEED + s)
      console.log(`hạt ${SEED + s}: ${JSON.stringify(r.stats)}`)
      for (const v of r.violations.slice(0, 10)) console.log('  VI PHẠM', v)
      if (USE_OLD) {
        if (r.stats.stuckEngine === 0) { failed = true; console.log('  thân cũ mà không có chiến dịch kẹt: giả lập chưa đủ') }
        if (r.violations.some(v => !v.startsWith('kẹt'))) failed = true
      } else if (r.violations.length) failed = true
      else pass(`giả lập hạt ${SEED + s}: ${r.stats.claims} lượt, ${r.stats.sends} tin, ${r.stats.offline} lần mất mạng, ${r.stats.recovered} chiến dịch được trả; không vi phạm`)
    }

    async function simulate(seed) {
      const rand = rng(seed)
      const pick = xs => xs[Math.floor(rand() * xs.length)]
      const chance = p => rand() < p
      const between = (a, b) => a + rand() * (b - a)
      for (const { t } of [{ t: 'auto_engine_leases' }, { t: 'auto_engine_target_events' }, { t: 'auto_engine_outcomes' }, { t: 'auto_engine_target_runs' }]) await db.query(`DELETE FROM public.${t}`)
      await db.query(`UPDATE public.auto_campaigns SET is_delete = true, status = 'tạm dừng' WHERE organization_id = $1`, [ORG])
      const st = { claims: 0, sends: 0, offline: 0, ghosts: 0, quiet: 0, lostReply: 0, releaseRefused: 0, relogins: 0, legacyRuns: 0, legacyDead: 0, userPause: 0, recovered: 0, closedTargets: 0, orphanTargets: 0, stuckEngine: 0, finished: 0, lastClaims: {} }
      const violations = []
      const sent = new Map() // data → số tin đã đi
      const trail = new Map()
      const note = (c, text) => { if (process.env.V761_DEBUG) { if (!trail.has(c)) trail.set(c, []); trail.get(c).push(`${Math.round(now)}s ${text}`) } }
      const setter = new Map() // chiến dịch → bên đặt "đang chạy" sau cùng: engine | legacy
      const W = []
      let now = 0
      let lastEvent = Number(await val(`SELECT coalesce(max(id), 0) FROM public.auto_engine_target_events`))
      for (let i = 0; i < ACCOUNTS; i++) {
        const acc = await account()
        const camps = []
        for (let k = 0; k < 3; k++) camps.push({ id: await campaign(acc, { rows: Math.ceil((8 + rand() * 10) * Math.max(1, STEPS / 120)) }), lane: 'main', actions: PHONE, code: 'zalo_message_stranger' })
        if (i % 3 === 0) for (let k = 0; k < 2; k++) camps.push({ id: await campaign(acc, { action: 'zalo_join_group_link', tick: true, rows: 6 }), lane: 'side', actions: JOIN, code: 'zalo_join_group_link' })
        // runner: nơi chạy còn sống của tài khoản. ghost: nơi chạy cũ mất mạng, có thể quay lại với lease cũ.
        W.push({ acc, camps, kind: i % 4 === 3 ? 'legacy' : 'engine', units: {}, offlineUntil: 0, offlineKind: '', ghost: null, legacy: null })
      }
      const campOf = new Map(W.flatMap(w => w.camps.map(c => [c.id, { w, c }])))

      const job = async () => {
        // Chụp "ai đang giữ thật" ngay trước khi job chạy.
        const held = new Set()
        for (const w of W) {
          if (w.legacy && !w.legacy.dead) held.add(w.legacy.camp)
          if (w.offlineUntil <= now) for (const u of Object.values(w.units)) if (u) held.add(u.camp.id)
        }
        const r = await closeStale()
        st.recovered += r.recoveredCampaigns || 0; st.closedTargets += r.closedTargets; st.orphanTargets += r.orphanTargets || 0
        const ev = (await db.query(`SELECT id::bigint, campaign_id::bigint AS c FROM public.auto_engine_target_events WHERE id > $1 AND data->>'via' = 'orphan_campaign' ORDER BY id`, [lastEvent])).rows
        for (const e of ev) {
          lastEvent = Number(e.id)
          const c = Number(e.c)
          if (setter.get(c) !== 'engine' && process.env.V761_DEBUG) {
            console.log('   ', c, (trail.get(c) || []).slice(-12).join(' | '))
            console.log('   ', JSON.stringify((await db.query(`SELECT id, now() - started_at AS s, now() - completed_at AS d, close_reason AS r, slot_at IS NOT NULL AS slot FROM public.auto_engine_target_runs WHERE campaign_id = $1 ORDER BY started_at DESC LIMIT 5`, [c])).rows))
            console.log('   ', JSON.stringify(await one(`SELECT data FROM public.auto_engine_target_events WHERE id = $1`, [e.id])))
          }
          if (setter.get(c) !== 'engine') violations.push(`t=${Math.round(now)}s: trả chiến dịch ${c} ${setter.get(c) === 'legacy' ? 'do bộ cũ đặt "đang chạy"' : 'mà sổ không thấy engine giữ'}`)
          if (held.has(c)) violations.push(`t=${Math.round(now)}s: trả chiến dịch ${c} đang có nơi chạy giữ`)
          setter.delete(c)
        }
      }
      const send = async (w, u) => {
        const m = await markSending(u.run, u.camp.code)
        if (m.ok !== true) return false
        const d = Number(u.run.target.id)
        sent.set(d, (sent.get(d) || 0) + 1); st.sends++
        if (sent.get(d) > 1) violations.push(`t=${Math.round(now)}s: data ${d} (chiến dịch ${u.camp.id}) gửi ${sent.get(d)} lần`)
        u.sent = true
        return true
      }
      const goOffline = (w, seconds, kind) => { w.offlineUntil = now + seconds; w.offlineKind = kind; st.offline++ }
      const relogin = async w => {
        st.relogins++
        for (const c of w.camps) note(c.id, 'đăng nhập lại')
        await db.query(`SELECT public.reset_desktop_running_statuses_no_retry($1, false, true)`, [w.acc.staff])
        w.units = {}; w.ghost = null; w.legacy = null
        for (const c of w.camps) if ((await statusOf(c.id)) !== 'đang chạy') setter.delete(c.id)
      }
      const stepEngine = async w => {
        for (const lane of ['main', 'side']) {
          const u = w.units[lane]
          if (!u) {
            if (!chance(0.7)) continue
            const ready = []
            for (const c of w.camps.filter(x => x.lane === lane)) if ((await statusOf(c.id)) === 'chờ xử lý') ready.push(c)
            if (!ready.length) continue
            const c = pick(ready)
            const r = await claim(w.acc, c.id, { actions: c.actions })
            if (r.status === 'claimed') { st.claims++; note(c.id, `engine nhận ${r.targetRunId}`); setter.set(c.id, 'engine'); w.units[lane] = { camp: c, run: r, sent: false } }
            else await letGo(w.acc, c.id, r)
            continue
          }
          // Mất mạng có thể rơi vào bất cứ chỗ nào dưới đây.
          const hb = await val(`SELECT public.aka_agent_engine_heartbeat_v1($1, $2)`, [w.acc.id, u.run.leaseToken])
          if (hb.ok !== true) { w.units[lane] = null; continue }
          // Giữ chỗ mà im lặng lâu, chỉ gia hạn: nghỉ dài giữa hai data (không lượt mở) hoặc một data chạy lâu (còn lượt mở).
          if (u.quietUntil > now) { st.quiet++; continue }
          if (u.run) {
            if (!u.sent && !u.slow && chance(0.05)) { u.slow = true; u.quietUntil = now + between(700, 5400); continue }
            if (!u.sent && chance(0.8)) { if (!(await send(w, u))) { w.units[lane] = null; continue } if (chance(0.04)) { goOffline(w, between(5, 2400), pick(['ghost', 'restart', 'restart'])); return } }
            if (u.sent) {
              if (!u.reported) {
                const rep = await reportRun(u.run, u.camp.code)
                if (rep.ok !== true) { w.units[lane] = null; continue }
                u.reported = true
                if (chance(0.06)) { u.quietUntil = now + between(700, 5400); continue }
              }
              if (chance(0.06)) { goOffline(w, between(5, 2400), pick(['ghost', 'restart', 'restart'])); return } // 74447: đã báo, chưa nhả
              if (chance(0.25)) {
                // DB từ chối nhả khi còn lượt mở (lượt mất câu trả lời): chiến dịch vẫn "đang chạy" do engine đặt, thêm một đường thành mồ côi.
                const rel = await val(`SELECT public.aka_agent_engine_release_v1($1, $2)`, [w.acc.id, u.run.leaseToken])
                if (rel.ok === true) setter.delete(u.camp.id)
                else { st.releaseRefused++; note(u.camp.id, `xin nhả bị từ chối: ${rel.reason || rel.status || ''}`) }
                w.units[lane] = null; continue
              }
              // DB đã giao data nhưng nơi chạy không nhận được câu trả lời: gọi lại cùng chỗ giữ, lượt vừa rồi thành lượt mồ côi (V576 B).
              if (chance(0.06)) { const lost = await claim(w.acc, u.camp.id, { actions: u.camp.actions, leaseToken: u.run.leaseToken }); if (lost.status === 'claimed') { st.lostReply++; note(u.camp.id, `mất câu trả lời ${lost.targetRunId}`) } }
              const next = await claim(w.acc, u.camp.id, { actions: u.camp.actions, leaseToken: u.run.leaseToken })
              if (next.status === 'claimed') {
                st.claims++; note(u.camp.id, `engine nhận ${next.targetRunId}`); setter.set(u.camp.id, 'engine'); u.run = next; u.sent = false; u.slow = false; u.reported = false
                if (chance(0.03)) { goOffline(w, between(5, 2400), pick(['ghost', 'restart', 'restart'])); return } // 69406: mất mạng giữa lượt
              } else {
                await letGo(w.acc, u.camp.id, next, u.run.leaseToken)
                if ((await statusOf(u.camp.id)) !== 'đang chạy') setter.delete(u.camp.id)
                w.units[lane] = null
              }
            }
          }
        }
      }
      const stepLegacy = async w => {
        const L = w.legacy
        // App bộ cũ tắt ngang: nằm "đang chạy" tới khi khách mở lại app (đăng nhập lại gỡ), job không được đụng.
        if (L && L.dead) { if (chance(0.02)) { await relogin(w); w.kind = pick(['engine', 'engine', 'legacy']) } return }
        if (!L) {
          if (!chance(0.5)) return
          if ((await val(`SELECT status FROM public.auto_accounts WHERE id = $1`, [w.acc.id])) !== 'chờ xử lý') return
          const ready = []
          for (const c of w.camps.filter(x => x.lane === 'main')) if ((await statusOf(c.id)) === 'chờ xử lý') ready.push(c)
          if (!ready.length) return
          const c = pick(ready)
          // Hai câu ghi nguyên văn của aka_agent_claim_campaign_runtime_checked, cùng giao dịch.
          await db.query('BEGIN')
          await db.query(`UPDATE public.auto_campaigns SET status = 'đang chạy', note = NULL, updated_at = now() WHERE id = $1`, [c.id])
          await db.query(`UPDATE public.auto_accounts SET status = 'đang chạy', updated_at = now() WHERE id = $1`, [w.acc.id])
          await db.query('COMMIT')
          st.legacyRuns++; note(c.id, 'bộ cũ nhận'); setter.set(c.id, 'legacy')
          w.legacy = { camp: c.id, until: now + between(60, 5400), nextWrite: now + between(60, 1800), dead: false }
          return
        }
        if (now >= L.nextWrite) {
          // Bộ cũ ghi một dòng lịch sử giữa lượt: trigger last_run_at ghi updated_at của chiến dịch.
          await db.query(`INSERT INTO public.auto_campaign_details (campaign_id, account_id, action_name, action_code, status, log)
            VALUES ($1, $2, 'Nhắn tin', 'zalo_message_stranger', 'thành công', 'bộ cũ')`, [L.camp, w.acc.id])
          L.nextWrite = now + between(60, 1800); note(L.camp, 'bộ cũ ghi lịch sử')
        }
        if (chance(0.004)) { L.dead = true; st.legacyDead++; return }
        if (now >= L.until) {
          await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', updated_at = now() WHERE id = $1 AND status = 'đang chạy'`, [L.camp])
          await db.query(`UPDATE public.auto_accounts SET status = 'chờ xử lý', updated_at = now() WHERE id = $1`, [w.acc.id])
          setter.delete(L.camp); w.legacy = null
        }
      }

      let jobAt = 60
      for (let step = 0; step < STEPS; step++) {
        const dt = Math.round(between(5, 75))
        await advance(dt); now += dt
        while (now >= jobAt) { await job(); jobAt += 60 }
        if (step % 40 === 39) await db.query(`VACUUM ${cols.map(x => `public.${x.t}`).join(', ')}`)
        for (const w of W) {
          if (w.offlineUntil > now) {
            // Trong lúc máy cũ mất mạng, khách mở app ở máy / lần khác: nơi chạy mới, không biết lease cũ. Máy cũ thành "bóng ma".
            if (w.offlineKind === 'restart' && chance(0.05)) { w.ghost = { units: w.units, at: w.offlineUntil }; w.units = {}; w.offlineUntil = 0; st.ghosts++ }
            else continue
          } else if (w.offlineKind) {
            if (w.offlineKind === 'restart') { if (chance(0.4)) await relogin(w); else w.units = {} } // mở lại app: có / không chạy được bước đăng nhập lại
            w.offlineKind = ''
            if (chance(0.15) && !w.legacy) w.kind = w.kind === 'engine' ? 'legacy' : 'engine' // đổi bản app / đổi bộ chạy
          }
          if (w.ghost && now >= w.ghost.at) {
            // Máy cũ có mạng lại: gửi nốt tin đang dở bằng lease cũ.
            for (const u of Object.values(w.ghost.units)) {
              if (!u || !u.run) continue
              const hb = await val(`SELECT public.aka_agent_engine_heartbeat_v1($1, $2)`, [w.acc.id, u.run.leaseToken])
              if (!u.sent) await send(w, u)
              if (u.sent) await reportRun(u.run, u.camp.code)
              if (hb.ok === true) {
                await val(`SELECT public.aka_agent_engine_release_v1($1, $2)`, [w.acc.id, u.run.leaseToken])
                if ((await statusOf(u.camp.id)) !== 'đang chạy') setter.delete(u.camp.id)
              }
            }
            w.ghost = null
          }
          if (w.kind === 'engine' && !w.legacy) await stepEngine(w)
          else {
            if (Object.values(w.units).some(Boolean)) await stepEngine(w)
            else await stepLegacy(w)
          }
          // Khách: tạm dừng, chạy tiếp, xoá.
          if (chance(0.006)) {
            const c = pick(w.camps)
            const s = await statusOf(c.id)
            if (s === 'tạm dừng') note(c.id, 'khách chạy tiếp')
            if (s === 'tạm dừng') await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL, updated_at = now() WHERE id = $1`, [c.id])
            else { st.userPause++; note(c.id, `khách tạm dừng (${s})`); await db.query(`UPDATE public.auto_campaigns SET status = 'tạm dừng', updated_at = now() WHERE id = $1`, [c.id]); setter.delete(c.id) }
          }
          if (chance(0.0004)) { const c = pick(w.camps); await db.query(`UPDATE public.auto_campaigns SET is_delete = true, updated_at = now() WHERE id = $1`, [c.id]) }
        }
      }

      // Mọi nơi chạy engine biến mất cùng lúc; bộ cũ giữ nguyên. Sau 40 phút ảo job phải dọn xong.
      for (const w of W) { w.units = {}; w.ghost = null; w.offlineUntil = 0; w.offlineKind = '' }
      for (let i = 0; i < 10; i++) { await advance(240); now += 240; await job() }
      for (const w of W) {
        for (const c of w.camps) {
          const row = await one(`SELECT status, is_delete FROM public.auto_campaigns WHERE id = $1`, [c.id])
          if (row.status === 'đang chạy' && !row.is_delete && setter.get(c.id) === 'engine') { st.stuckEngine++; violations.push(`kẹt: chiến dịch engine ${c.id} vẫn "đang chạy" sau 40 phút không ai giữ`) }
        }
        const open = await val(`SELECT count(*)::int FROM public.auto_engine_target_runs WHERE account_id = $1 AND completed_at IS NULL`, [w.acc.id])
        if (open) violations.push(`kẹt: tài khoản ${w.acc.id} còn ${open} lượt engine mở sau 40 phút`)
        const runningRows = await val(`SELECT count(*)::int FROM public.auto_campaign_input_data d JOIN public.auto_campaigns c ON c.id = d.campaign_id WHERE c.account_id = $1 AND d.status = 'đang chạy'`, [w.acc.id])
        if (runningRows) violations.push(`kẹt: tài khoản ${w.acc.id} còn ${runningRows} data "đang chạy"`)
        if (w.kind === 'engine' && !w.legacy) {
          await db.query(`UPDATE public.auto_campaigns SET schedule = schedule - interval '1 day' WHERE account_id = $1`, [w.acc.id])
          const b = await one(`SELECT ready, running_campaign_count::int AS n FROM public.aka_agent_check_daily_maintenance_barrier($1, 'desktop', timezone('Asia/Ho_Chi_Minh', clock_timestamp())::date)`, [w.acc.staff])
          if (!b.ready) violations.push(`kẹt: qua 00:00 cổng bảo trì của nhân viên ${w.acc.staff} đóng vì ${b.n} chiến dịch`)
          await db.query(`UPDATE public.auto_campaigns SET schedule = now() - interval '1 minute' WHERE account_id = $1`, [w.acc.id])
        }
      }
      // Chạy nốt: mọi chiến dịch "chờ xử lý" của tài khoản engine phải nhận được lượt tới hết data.
      if (!USE_OLD) {
        for (const w of W) {
          if (w.legacy) continue
          for (const c of w.camps) {
            let guard = 0
            let token
            while ((await one(`SELECT status, is_delete FROM public.auto_campaigns WHERE id = $1`, [c.id])).is_delete === false && guard++ < 40) {
              const s = await statusOf(c.id)
              if (s === 'tạm dừng' || s === 'hoàn thành') break
              const r = await claim(w.acc, c.id, { actions: c.actions, leaseToken: token })
              if (r.status !== 'claimed') {
                if (r.status !== 'no_target' && r.status !== 'no_pending' && r.status !== 'empty') {
                  const left = await val(`SELECT count(*)::int FROM public.auto_campaign_input_data WHERE campaign_id = $1 AND status = 'chờ xử lý' AND NOT is_delete`, [c.id])
                  if (left && process.env.V761_DEBUG) {
                    console.log('   ', JSON.stringify(r), JSON.stringify(await one(`SELECT (SELECT jsonb_build_object('st', a.status, 'tok', a.runtime_operation_claim_token) FROM public.auto_accounts a WHERE a.id = $1) AS acc,
                      (SELECT jsonb_agg(jsonb_build_object('lane', l.lane, 'c', l.campaign_id, 'exp', l.expires_at - now())) FROM public.auto_engine_leases l WHERE l.account_id = $1) AS leases,
                      (SELECT jsonb_agg(jsonb_build_object('id', c.id, 'st', c.status, 'del', c.is_delete, 'note', c.note)) FROM public.auto_campaigns c WHERE c.account_id = $1) AS camps,
                      (SELECT jsonb_agg(jsonb_build_object('id', t.id, 'c', t.campaign_id, 'age', now() - t.started_at)) FROM public.auto_engine_target_runs t WHERE t.account_id = $1 AND t.completed_at IS NULL) AS open`, [w.acc.id])))
                  }
                  if (left) violations.push(`chạy nốt: chiến dịch ${c.id} còn ${left} data mà claim trả ${r.status}`)
                }
                st.lastClaims[r.status] = (st.lastClaims[r.status] || 0) + 1
                await letGo(w.acc, c.id, r, token); token = undefined
                break
              }
              token = r.leaseToken
              const u = { camp: c, run: r, sent: false }
              if (!(await send(w, u))) { violations.push(`chạy nốt: chiến dịch ${c.id} không ghi được dấu gửi`); break }
              await reportRun(r, c.code); st.finished++
            }
            // Ra khỏi vòng kiểu gì cũng nhả chỗ, như nơi chạy thật.
            if (token) await val(`SELECT public.aka_agent_engine_release_v1($1, $2)`, [w.acc.id, token])
          }
        }
      }
      void campOf
      return { stats: st, violations }
    }

    console.log(failed ? '\nCÓ VI PHẠM' : `\n${checks} nhóm đạt`)
  } finally {
    await db.end()
    stop()
  }
  if (failed) process.exitCode = 1
}

main().catch(error => { console.error(error); process.exit(1) })
