#!/usr/bin/env node
// V761 engine v2: chiến dịch "đang chạy" không còn ai giữ được job dọn mỗi phút trả về "chờ xử lý" (docs/ENGINE_V2_ORPHAN_CAMPAIGN_V761.md).
// PostgreSQL 17 cục bộ dùng một lần (không chạm DB thật, không mạng).
//   1. File migration / bản gỡ = bản sinh.
//   2. DB thử như production: bootstrap bộ kịch bản + V670 + V681, trigger ghi last_run_at và hàm cổng bảo trì đầu ngày nguyên văn production
//      12/12/2026; close_stale_v1 đúng md5 production.
//   3. Trên thân đang chạy: dựng lại hai ca thật (74447 và 69406) bằng claim / báo kết quả thật, chiến dịch kẹt mãi và cổng bảo trì đóng.
//   4. Trên V761: hai ca đó về "chờ xử lý", cổng mở, chiến dịch đang giữ tài khoản và lease của nó không đổi, chiến dịch nhận lượt lại được.
//      Kèm đường claim bị từ chối quyền ứng dụng xoá lease, lượt theo lịch nhiều giờ, làn riêng của "Chạy cùng lúc".
//   5. Không đụng: bộ chạy cũ (có / không token, từng chạy engine trước đó, newsfeed nhiều giờ, ca 25317), tạm dừng, đã xoá, còn lease kể cả
//      hết hạn, còn lượt mở, còn data đang chạy, mới ghi dưới 10 phút, SMS / gọi tự động.
//   6. Chạy đồng thời: claim chưa commit, claim commit giữa lúc job tìm và lúc khoá, job chạy chồng nhau, trigger ném lỗi ở một chiến dịch.
//   7. Câu tìm lượt mồ côi: cùng tập với câu cũ trên dữ liệu ngẫu nhiên, không đọc trọn bảng lượt.
//   8. So ngẫu nhiên: mọi kết quả khác của job (lượt đóng, data, lease, tài khoản, chiến dịch không mồ côi) giống hệt thân cũ.
//   9. Câu dò scripts/engine-v2-stuck-accounts.cjs nhóm (E). Chạy lại bị chặn, bản gỡ trả đúng thân cũ, apply lại được.
// Chạy: LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/engine-orphan-campaign-v761-smoke.cjs [--seed N]
// V761_MUTANT=<tên> chạy với thân cố tình làm hỏng một điều kiện (bài kiểm phải hỏng): evidence, lease, open_run, token, data, age, recheck, isolate.
'use strict'
process.env.SCENARIO_FACEBOOK_MIGRATIONS = '1'
process.env.SCENARIO_TARGET_CHECK = '1'
process.env.SCENARIO_ORPHAN_RUNS = '1'
process.env.SCENARIO_PARALLEL_RUN = '1'
process.env.SCENARIO_ACCOUNT_HOLD = '1'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT, startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { bootstrap } = require('./engine-v2-scenarios/bootstrap.cjs')
const V = require('./build-v761-sql.cjs')
const { buildSql: stuckScanSql } = require('./engine-v2-stuck-accounts.cjs')

const PORT = Number(process.env.V761_TEST_PORT || 55761)
const seedArg = process.argv.indexOf('--seed')
const SEED = seedArg > 0 ? Number(process.argv[seedArg + 1]) : 761
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }
/** Số ngẫu nhiên theo hạt giống (mulberry32). */
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }

const ORG = 761
const PHONE_ACTIONS = [{ code: 'zalo_find_phone_user' }, { code: 'zalo_message_stranger' }]
const JOIN_ACTIONS = [{ code: 'zalo_join_group_link' }]
const OLD_KEYS = ['closedTargets', 'finalizedTargets', 'orphanTargets', 'releasedLeases']

/** Bỏ một điều kiện của thân mới để kiểm chính bài kiểm. */
const MUTANTS = {
  evidence: t => t.replace('    CONTINUE WHEN v_engine IS NOT TRUE;\n', ''),
  lease: t => t.split('AND NOT EXISTS (SELECT 1 FROM public.auto_engine_leases l WHERE l.campaign_id = c.id)').join(''),
  open_run: t => t.split('AND NOT EXISTS (SELECT 1 FROM public.auto_engine_target_runs tr WHERE tr.campaign_id = c.id AND tr.completed_at IS NULL)').join(''),
  token: t => t.split('AND c.runtime_claim_token IS NULL AND c.runtime_unit_token IS NULL').join(''),
  data: t => t.replace("i.campaign_id = c.id AND i.status = 'đang chạy'", "i.campaign_id = c.id AND i.status = 'không có'"),
  age: t => t.replace('       AND c.updated_at < v_now - v_stale\n', ''),
  recheck: t => t.replace(' AND c.updated_at = v_camp.updated_at', ''),
  isolate: t => t.replace(/EXCEPTION WHEN OTHERS THEN\n\s+RAISE WARNING[^\n]+\n/, '')
}
const MUTANT = process.env.V761_MUTANT || ''
if (MUTANT && (!MUTANTS[MUTANT] || MUTANTS[MUTANT](V.NEW) === V.NEW)) throw new Error(`V761_MUTANT không hợp lệ: ${MUTANT}`)
const NEW_DEF = MUTANT ? MUTANTS[MUTANT](V.NEW) : V.NEW

async function main() {
  const { connect, stop } = startCluster({ port: PORT, label: 'aka-v761-', timeoutMs: 900_000 })
  const db = await connect()
  const warnings = []
  db.on('notice', msg => { if (msg.severity === 'WARNING') warnings.push(msg.message) })
  const one = async (sql, args = [], conn = db) => (await conn.query(sql, args)).rows[0]
  const val = async (sql, args = [], conn = db) => Object.values((await conn.query(sql, args)).rows[0] || {})[0]
  const fnMd5 = () => val(`SELECT md5(pg_get_functiondef(to_regprocedure($1)))`, [V.SIG])
  try {
    // ---- 1. File = bản sinh ----------------------------------------------------------------------------------------------------
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', `${V.NAME}.sql`), 'utf8'), V.migration, 'migration = bản sinh')
    assert.equal(fs.readFileSync(path.join(ROOT, 'migrations', `${V.ROLLBACK_NAME}.sql`), 'utf8'), V.rollback, 'bản gỡ = bản sinh')
    assert.doesNotMatch(V.migration, /CREATE TABLE|CREATE INDEX|INSERT INTO public\.auto_system_settings|GRANT |REVOKE /, 'chỉ thay thân hàm')
    pass('migration và bản gỡ đúng bản sinh; chỉ thay thân một hàm')

    // ---- 2. DB thử như production ------------------------------------------------------------------------------------------------
    const notes = []
    await bootstrap(db, notes)
    assert.equal(await fnMd5(), V.OLD_MD5, 'close_stale_v1 của DB thử = production 12/12/2026')
    // Bộ dựng có bản thay của hàm phạm vi nhân viên với ít cột hơn production; cổng bảo trì đọc thêm is_active.
    await db.query(`DROP FUNCTION IF EXISTS public.aka_agent_staff_runtime_scope(bigint,text)`)
    await db.query(`CREATE FUNCTION public.aka_agent_staff_runtime_scope(p_staff_id bigint, p_lock text) RETURNS TABLE(id bigint, organization_id bigint, is_active boolean)
      LANGUAGE sql AS $f$ SELECT s.id, s.organization_id, s.is_active FROM public.org_staff s WHERE s.id = p_staff_id $f$`)
    await db.query(V.LIVE.functions['public.aka_agent_touch_campaign_last_run_at()'].definition)
    await db.query(`DROP TRIGGER IF EXISTS trg_aka_agent_touch_campaign_last_run_at ON public.auto_campaign_details`)
    for (const sql of V.LIVE.touchTrigger) await db.query(sql)
    await db.query(V.LIVE.functions['public.aka_agent_check_daily_maintenance_barrier(bigint,text,date)'].definition)
    // Dấu hiệu "bộ cũ nhận chiến dịch luôn ghi updated_at" đọc từ thân production: đổi câu này thì phần nhận biết của V761 phải xem lại.
    assert.match(V.LIVE.functions['public.aka_agent_claim_campaign_runtime_checked(bigint,bigint,bigint,text)'].definition,
      /UPDATE public\.auto_campaigns\s+SET status = 'đang chạy', note = NULL, updated_at = now\(\)\s+WHERE id = p_campaign_id/, 'bộ cũ nhận chiến dịch ghi updated_at')
    pass('DB thử có close_stale_v1, trigger last_run_at, cổng bảo trì đúng thân production 12/12/2026')

    // ---- Dữ liệu chung -------------------------------------------------------------------------------------------------------------
    let nextId = 7610000
    let staffSeq = 76100
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org V761', true)`, [ORG])
    const account = async ({ server = false, facebook = false } = {}) => {
      const staff = ++staffSeq
      await db.query(`INSERT INTO public.org_staff(id, organization_id, is_active) VALUES ($1, $2, true)`, [staff, ORG])
      const id = ++nextId
      await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id,
          is_zalo_server, is_zalo_show_web) OVERRIDING SYSTEM VALUE
        VALUES ($1, 'TK V761', $2, 'đã đăng nhập', 'chờ xử lý', true, false, $3, $4, $5, false)`, [id, facebook ? 'facebook' : 'zalo', staff, ORG, server && !facebook])
      return { id, staff, runtime: server ? 'server' : 'desktop' }
    }
    const campaign = async (acc, { action = 'zalo_message_phone', rows = 3, tick = false, extra = {} } = {}) => {
      const id = ++nextId
      await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, schedule_type, is_delete, staff_id, organization_id,
          extra_settings, continue_next_day) OVERRIDING SYSTEM VALUE
        VALUES ($1, $2, $3, $4, 'chờ xử lý', now() - interval '1 minute', 'daily', false, $5, $6, $7::jsonb, true)`,
      [id, `CD ${id}`, action, acc.id, acc.staff, ORG, JSON.stringify(extra)])
      if (tick) await db.query(`UPDATE public.auto_campaigns SET parallel_run_enabled = true WHERE id = $1`, [id])
      for (let i = 0; i < rows; i++) {
        await db.query(`INSERT INTO public.auto_campaign_input_data(campaign_id, name, phone, uid, status, is_delete) VALUES ($1, $2, $3, $4, 'chờ xử lý', false)`,
          [id, `Data ${i}`, `09${String(id).slice(-6)}${i}`, `uid${id}${i}`])
      }
      return id
    }
    const claim = async (acc, campaignId, { actions = PHONE_ACTIONS, conn = db, ...extra } = {}) => (await one(`SELECT public.aka_agent_engine_claim_target_v1($1::jsonb) AS r`,
      [JSON.stringify({ staffId: acc.staff, accountId: acc.id, campaignId, runnerId: `v761-${acc.staff}`, runtimeTarget: 'desktop', actions, ...extra })], conn)).r
    const mark = (c, code) => val(`SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4)`, [c.targetRunId, c.leaseToken, code, code])
    /** Nơi chạy báo kết quả thật: dòng lịch sử do report_v1 ghi, trigger last_run_at ghi updated_at của chiến dịch. */
    const report = async (c, code = 'zalo_message_stranger') => {
      assert.equal((await mark(c, code)).ok, true)
      const r = await val(`SELECT public.aka_agent_engine_report_v1($1, $2, $3, true, false)`, [c.targetRunId, c.leaseToken,
        JSON.stringify([{ resultKey: `v2:${c.targetRunId}:${code}`, actionCode: code, stepKey: code, ok: true, phase: 'after_send', statusCode: 'campaign_detail_success', data: {} }])])
      assert.equal(r.ok, true, JSON.stringify(r))
      return r
    }
    const closeStale = (conn = db, limit = 200) => val(`SELECT public.aka_agent_engine_close_stale_v1($1)`, [limit], conn)
    const camp = id => one(`SELECT status, note, schedule, updated_at, is_delete, runtime_claim_token AS token FROM public.auto_campaigns WHERE id = $1`, [id])
    const status = async id => (await camp(id)).status
    const leases = accId => db.query(`SELECT lane, campaign_id::bigint, lease_token, expires_at FROM public.auto_engine_leases WHERE account_id = $1 ORDER BY lane`, [accId]).then(r => r.rows)
    const dataOf = id => db.query(`SELECT id, status, note FROM public.auto_campaign_input_data WHERE campaign_id = $1 ORDER BY id`, [id]).then(r => r.rows)
    const events = id => db.query(`SELECT kind, message, data FROM public.auto_engine_target_events WHERE campaign_id = $1 AND data->>'via' = 'orphan_campaign' ORDER BY id`, [id]).then(r => r.rows)
    /** Cho mọi mốc thời gian của các tài khoản / chiến dịch này lùi về quá khứ một khoảng (thay cho việc ngồi chờ). */
    const pass_time = async (interval, accIds, campIds) => {
      await db.query(`UPDATE public.auto_engine_leases SET acquired_at = acquired_at - $2::interval, heartbeat_at = heartbeat_at - $2::interval,
        expires_at = expires_at - $2::interval WHERE account_id = ANY ($1)`, [accIds, interval])
      await db.query(`UPDATE public.auto_engine_target_runs SET started_at = started_at - $2::interval, completed_at = completed_at - $2::interval WHERE campaign_id = ANY ($1)`, [campIds, interval])
      await db.query(`UPDATE public.auto_campaigns SET updated_at = updated_at - $2::interval, last_run_at = last_run_at - $2::interval WHERE id = ANY ($1)`, [campIds, interval])
      await db.query(`UPDATE public.auto_accounts SET updated_at = updated_at - $2::interval WHERE id = ANY ($1)`, [accIds, interval])
    }
    const barrier = async acc => {
      await db.query(`SELECT 1`)
      return one(`SELECT ready, running_campaign_count::int AS n FROM public.aka_agent_check_daily_maintenance_barrier($1, $2, timezone('Asia/Ho_Chi_Minh', clock_timestamp())::date)`, [acc.staff, acc.runtime])
    }
    /** Qua 00:00: lịch của chiến dịch đang chạy còn là hôm qua. */
    const overnight = id => db.query(`UPDATE public.auto_campaigns SET schedule = schedule - interval '1 day' WHERE id = $1`, [id])

    /**
     * 74447: A chạy xong một data (kết quả đã ghi), máy mất mạng trước khi nhả chỗ. Lease hết hạn 180 giây; 6 phút sau B cùng tài khoản nhận
     * lượt và ghi đè dòng lease của A.
     */
    const case74447 = async () => {
      const acc = await account()
      const a = await campaign(acc); const b = await campaign(acc)
      const ca = await claim(acc, a)
      assert.equal(ca.status, 'claimed', JSON.stringify(ca))
      await report(ca)
      await pass_time('6 minutes', [acc.id], [a, b])
      const cb = await claim(acc, b)
      assert.equal(cb.status, 'claimed', 'B nhận lượt khi lease của A đã hết hạn')
      const l = await leases(acc.id)
      assert.equal(l.length, 1); assert.equal(Number(l[0].campaign_id), b, 'dòng lease của A đã bị B ghi đè')
      return { acc, a, b, ca, cb }
    }
    /** 69406: như trên nhưng mất mạng giữa lượt: lượt của A còn mở, data đang chạy, tới lúc job đóng lượt. */
    const case69406 = async () => {
      const acc = await account()
      const a = await campaign(acc); const b = await campaign(acc)
      const ca = await claim(acc, a)
      assert.equal(ca.status, 'claimed')
      await pass_time('4 minutes', [acc.id], [a, b])
      const cb = await claim(acc, b)
      assert.equal(cb.status, 'claimed')
      return { acc, a, b, ca, cb }
    }
    /** B tiếp tục chạy (lease của B được gia hạn) trong lúc thời gian của A trôi thêm. */
    const later = async (w, interval) => {
      await pass_time(interval, [], [w.a])
      await db.query(`UPDATE public.auto_engine_leases SET heartbeat_at = now(), expires_at = now() + interval '180 seconds' WHERE account_id = $1`, [w.acc.id])
    }

    // ---- 3. Trên thân đang chạy: hai ca thật ---------------------------------------------------------------------------------------
    const bug = {}
    {
      const w = bug.x = await case74447()
      await later(w, '3 hours')
      for (let i = 0; i < 3; i++) {
        const r = await closeStale()
        assert.deepEqual(Object.keys(r).sort(), OLD_KEYS)
      }
      assert.equal(await status(w.a), 'đang chạy', 'thân cũ: A kẹt "đang chạy"')
      await overnight(w.a)
      assert.deepEqual(await barrier(w.acc), { ready: false, n: 1 }, 'thân cũ: qua 00:00 cổng bảo trì của nhân viên đóng vì A')
    }
    {
      const w = bug.y = await case69406()
      await later(w, '20 minutes')
      const r = await closeStale()
      assert.ok(r.closedTargets >= 1, 'job đóng lượt dở của A')
      assert.equal((await dataOf(w.a))[0].status, 'chờ xử lý', 'data chưa gửi về hàng đợi (SYS01)')
      assert.equal(await status(w.a), 'đang chạy', 'thân cũ: lượt đã đóng mà A vẫn "đang chạy"')
      await later(w, '1 hour')
      await closeStale()
      assert.equal(await status(w.a), 'đang chạy')
      await overnight(w.a)
      assert.equal((await barrier(w.acc)).ready, false)
    }
    {
      // Claim bị trigger phân quyền từ chối giữa lượt: lease bị xoá, chiến dịch nằm lại "đang chạy".
      await db.query(`CREATE FUNCTION public.v761_deny() RETURNS trigger LANGUAGE plpgsql AS $f$
        BEGIN IF current_setting('test.deny', true) = '1' AND NEW.status = 'đang chạy' THEN RAISE EXCEPTION 'app_access_package_required'; END IF; RETURN NEW; END $f$`)
      await db.query(`CREATE TRIGGER v761_deny BEFORE UPDATE ON public.auto_campaign_input_data FOR EACH ROW EXECUTE FUNCTION public.v761_deny()`)
      const acc = await account()
      const a = await campaign(acc)
      const c1 = await claim(acc, a)
      await report(c1)
      await db.query(`SELECT set_config('test.deny', '1', false)`)
      const c2 = await claim(acc, a, { leaseToken: c1.leaseToken })
      await db.query(`SELECT set_config('test.deny', '', false)`)
      assert.equal(c2.status, 'app_access_denied', JSON.stringify(c2))
      assert.equal((await leases(acc.id)).length, 0, 'lease đã bị xoá')
      await pass_time('3 hours', [acc.id], [a])
      await closeStale()
      assert.equal(await status(a), 'đang chạy', 'thân cũ: chiến dịch bị từ chối quyền cũng kẹt')
      bug.z = { acc, a }
    }
    pass('thân đang chạy: tái hiện 74447 (đã báo kết quả), 69406 (mất mạng giữa lượt), claim bị từ chối quyền: kẹt "đang chạy", cổng bảo trì đóng')

    // ---- 5 (dựng trước khi apply). Các chiến dịch KHÔNG được đụng ------------------------------------------------------------------
    const keep = {}
    const setCamp = (id, sets, args = []) => db.query(`UPDATE public.auto_campaigns SET ${sets} WHERE id = $1`, [id, ...args])
    /** Lượt engine đã chốt của một chiến dịch, bắt đầu / kết thúc cách đây. */
    const doneRun = (acc, id, startedAgo, doneAgo, { slot = false, reason = 'reported' } = {}) => db.query(`INSERT INTO public.auto_engine_target_runs (input_data_id, campaign_id,
        account_id, staff_id, organization_id, lease_token, runner_id, runtime_target, started_at, completed_at, close_reason, slot_at)
      VALUES (CASE WHEN NOT $8 THEN (SELECT max(d.id) FROM public.auto_campaign_input_data d WHERE d.campaign_id = $1) END, $1, $2, $3, $4, gen_random_uuid(), 'v761',
        'desktop', now() - $5::interval, now() - $6::interval, $7, CASE WHEN $8 THEN now() - $5::interval END)`,
    [id, acc.id, acc.staff, ORG, startedAgo, doneAgo, reason, slot])
    /** Chiến dịch engine mồ côi dựng thẳng: lần ghi cuối nằm trong một lượt đã chốt, không lease. */
    const orphan = async (acc, { ago = '3 hours', action = 'zalo_message_phone', rows = 2 } = {}) => {
      const id = await campaign(acc, { action, rows })
      await doneRun(acc, id, `${ago} 30 seconds`, `${ago} -10 seconds`)
      await setCamp(id, `status = 'đang chạy', updated_at = now() - $2::interval`, [ago])
      return id
    }
    {
      // Bộ cũ: nhận chiến dịch như aka_agent_claim_campaign_runtime_checked (không ghi token), updated_at là lúc nhận.
      const legacyRun = async (ago, opts = {}) => {
        const acc = await account(opts.account)
        const id = await campaign(acc, { action: opts.action || 'zalo_message_phone', extra: opts.extra })
        await setCamp(id, `status = 'đang chạy', note = NULL, updated_at = now() - $2::interval`, [ago])
        return { acc, id }
      }
      keep.legacyNoToken = (await legacyRun('5 hours')).id
      keep.legacy25317 = (await legacyRun('65 days', { account: { facebook: true }, action: 'facebook_newsfeed_interaction' })).id
      {
        // Từng chạy engine, rồi khách hạ bản / tài khoản "chạy ngẫu nhiên": bộ cũ nhận sau lượt engine cuối.
        const { acc, id } = await legacyRun('3 hours')
        await doneRun(acc, id, '3 hours 20 minutes', '3 hours 1 minute')
        await doneRun(acc, id, '1 day', '23 hours')
        keep.legacyAfterEngine = id
        // Cùng tài khoản đang có engine chạy chiến dịch khác (không lẫn lượt của chiến dịch khác).
        const other = await campaign(acc)
        await doneRun(acc, other, '2 hours 50 minutes', '2 hours 49 minutes')
        keep.legacyOther = id
      }
      {
        // Bộ cũ newsfeed nhiều giờ, hôm qua chạy engine theo lịch.
        const { acc, id } = await legacyRun('4 hours', { account: { facebook: true }, action: 'facebook_newsfeed_interaction' })
        await doneRun(acc, id, '9 hours', '5 hours', { slot: true })
        keep.legacyNewsfeed = id
      }
      {
        const { acc, id } = await legacyRun('5 hours')
        await doneRun(acc, id, '5 hours 1 minute', '4 hours 59 minutes')
        await setCamp(id, `runtime_claim_token = gen_random_uuid(), runtime_claim_target = 'desktop', runtime_claimed_at = now() - interval '5 hours', updated_at = now() - interval '5 hours'`)
        keep.legacyToken = id
      }
      {
        const { acc, id } = await legacyRun('5 hours')
        await doneRun(acc, id, '5 hours 1 minute', '4 hours 59 minutes')
        await setCamp(id, `runtime_unit_token = gen_random_uuid(), updated_at = now() - interval '5 hours'`)
        keep.legacyUnit = id
      }
    }
    for (const [k, sets] of [['paused', `status = 'tạm dừng'`], ['deleted', 'is_delete = true'], ['done', `status = 'hoàn thành'`], ['fresh', `updated_at = now() - interval '9 minutes'`]]) {
      const acc = await account()
      const id = await orphan(acc)
      if (k === 'fresh') await db.query(`UPDATE public.auto_engine_target_runs SET started_at = now() - interval '9 minutes 30 seconds', completed_at = now() - interval '8 minutes' WHERE campaign_id = $1`, [id])
      await setCamp(id, `${sets}${k === 'fresh' ? '' : `, updated_at = now() - interval '3 hours'`}`)
      keep[k] = id
    }
    {
      const acc = await account(); const id = await orphan(acc)
      await db.query(`INSERT INTO public.auto_engine_target_runs (input_data_id, campaign_id, account_id, staff_id, organization_id, lease_token, runner_id, runtime_target, started_at)
        SELECT min(d.id), $1::bigint, $2::bigint, $3::bigint, $4::bigint, gen_random_uuid(), 'v761', 'desktop', now() - interval '5 minutes' FROM public.auto_campaign_input_data d WHERE d.campaign_id = $1`, [id, acc.id, acc.staff, ORG])
      keep.openRun = id
    }
    {
      const acc = await account(); const id = await orphan(acc)
      await db.query(`UPDATE public.auto_campaign_input_data SET status = 'đang chạy' WHERE id = (SELECT min(id) FROM public.auto_campaign_input_data WHERE campaign_id = $1)`, [id])
      keep.runningData = id
    }
    const addLease = (acc, id, expires, lane = 'main') => db.query(`INSERT INTO public.auto_engine_leases(account_id, lane, lease_token, runner_id, runtime_target, campaign_id, acquired_at, heartbeat_at, expires_at)
      VALUES ($1, $2, gen_random_uuid(), 'v761', 'desktop', $3, now() - interval '3 hours', now() - interval '1 minute', now() + $4::interval)`, [acc.id, lane, id, expires])
    { const acc = await account(); keep.leased = await orphan(acc); await addLease(acc, keep.leased, '2 minutes') }
    // Lease hết hạn 5 phút: vòng dọn lease của job chưa tới hạn (10 phút), nơi chạy còn có thể quay lại.
    { const acc = await account(); keep.leaseExpired = await orphan(acc); await addLease(acc, keep.leaseExpired, '-5 minutes') }
    // "Chạy cùng lúc": lease ở làn riêng cũng là đang giữ.
    { const acc = await account(); keep.laneLease = await orphan(acc, { action: 'zalo_join_group_link' }); await addLease(acc, keep.laneLease, '2 minutes', 'zalo_join_group_link') }
    for (const action of ['sms_send', 'voice_call']) { const acc = await account(); keep[action] = await orphan(acc, { action }) }
    const keepBefore = {}
    for (const [k, id] of Object.entries(keep)) keepBefore[k] = JSON.stringify(await one(`SELECT to_jsonb(c) AS c FROM public.auto_campaigns c WHERE id = $1`, [id]))

    // Trước khi apply: câu dò nhóm (E) phải thấy ba ca kẹt (thử trên thân cũ, đúng lúc còn kẹt).
    await db.query(`CREATE TABLE IF NOT EXISTS public.auto_staff_device_presence (instance_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        staff_id bigint NOT NULL, organization_id bigint NOT NULL, device_fingerprint_hash text NOT NULL DEFAULT 'v761', device_label text,
        device_platform text, app_version text, started_at timestamptz NOT NULL, last_seen_at timestamptz NOT NULL, ended_at timestamptz,
        runtime_state jsonb, runtime_state_at timestamptz)`)
    await db.query(`CREATE TABLE IF NOT EXISTS public.auto_campaign_logs (id bigserial PRIMARY KEY, campaign_id bigint NOT NULL, log text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`)
    await db.query(`ALTER TABLE public.org_organization_product ADD COLUMN IF NOT EXISTS is_zalo_server boolean NOT NULL DEFAULT false`)
    const scan = async () => (await db.query(stuckScanSql({ graceMinutes: 3, opMinutes: 30 }))).rows[0].report
    {
      const r = await scan()
      const by = new Map(r.orphanCampaigns.map(c => [Number(c.id), c]))
      for (const w of [bug.x, bug.y, bug.z]) assert.equal(by.get(w.a)?.state, 'engine', `nhóm (E) thấy ${w.a}`)
      assert.equal(by.get(bug.x.a).blocksMaintenance, true, 'nhóm (E): qua 00:00 thì báo đang đóng cổng bảo trì')
      assert.equal(by.get(bug.z.a).blocksMaintenance, false)
      for (const k of ['legacyNoToken', 'legacy25317', 'legacyAfterEngine', 'legacyNewsfeed']) assert.equal(by.get(keep[k])?.state, 'legacy_or_unknown', `nhóm (E): ${k} là bộ cũ / chưa rõ`)
      for (const k of ['legacyToken', 'legacyUnit', 'paused', 'deleted', 'done', 'fresh', 'openRun', 'leased', 'leaseExpired', 'laneLease', 'sms_send', 'voice_call']) {
        assert.equal(by.has(keep[k]), false, `nhóm (E) không liệt kê ${k}`)
      }
      assert.equal(by.get(keep.runningData)?.runningData, 1, 'nhóm (E): còn data đang chạy thì ghi số')
    }
    pass('câu dò engine-v2-stuck-accounts.cjs nhóm (E): thấy ba ca kẹt, tách bộ cũ, báo ca đang đóng cổng bảo trì')

    // ---- 4. Apply V761 -------------------------------------------------------------------------------------------------------------
    await db.query(V.migration)
    assert.equal(await fnMd5(), V.NEW_MD5)
    if (MUTANT) await db.query(NEW_DEF)
    const bBefore = {}
    for (const k of ['x', 'y']) bBefore[k] = { lease: await leases(bug[k].acc.id), camp: await camp(bug[k].b), data: await dataOf(bug[k].b) }
    const aData = { x: await dataOf(bug.x.a), y: await dataOf(bug.y.a) }
    {
      const r = await closeStale()
      assert.deepEqual(Object.keys(r).sort(), [...OLD_KEYS, 'recoveredCampaigns'].sort())
      assert.equal(r.recoveredCampaigns, 3, JSON.stringify(r))
      for (const w of [bug.x, bug.y, bug.z]) {
        assert.equal(await status(w.a), 'chờ xử lý', 'V761: A về "chờ xử lý"')
        const e = await events(w.a)
        assert.equal(e.length, 1); assert.equal(e[0].kind, 'note'); assert.equal(Number(e[0].data.accountId), w.acc.id)
      }
      for (const k of ['x', 'y']) {
        assert.deepEqual(await dataOf(bug[k].a), aData[k], 'data của A không đổi')
        assert.deepEqual({ lease: await leases(bug[k].acc.id), camp: await camp(bug[k].b), data: await dataOf(bug[k].b) }, bBefore[k], 'B, lease và data của B không đổi')
        assert.equal((await one(`SELECT status FROM public.auto_accounts WHERE id = $1`, [bug[k].acc.id])).status, 'đang chạy', 'tài khoản vẫn do B giữ')
        assert.deepEqual(await barrier(bug[k].acc), { ready: true, n: 0 }, 'cổng bảo trì mở lại')
      }
      assert.equal((await closeStale()).recoveredCampaigns, 0, 'lần sau không còn gì để trả')
    }
    pass('V761: ba ca về "chờ xử lý", cổng bảo trì mở; B, lease của B, data của A và B, trạng thái tài khoản không đổi')

    {
      // A chạy lại được sau khi B nhả; data đã gửi không gửi lại.
      const w = bug.x
      await db.query(`UPDATE public.auto_campaigns SET schedule = now() - interval '1 minute' WHERE id = $1`, [w.a])
      await report(w.cb)
      assert.equal((await val(`SELECT public.aka_agent_engine_release_v1($1, $2)`, [w.acc.id, w.cb.leaseToken])).ok, true)
      const c = await claim(w.acc, w.a)
      assert.equal(c.status, 'claimed', JSON.stringify(c))
      assert.notEqual(Number(c.target.id), Number(w.ca.target.id), 'không nhận lại data đã gửi')
      await report(c)
      const sent = await val(`SELECT count(*)::int FROM public.auto_campaign_details WHERE input_data_id = $1`, [w.ca.target.id])
      assert.equal(sent, 1, 'data đã gửi có đúng một dòng lịch sử')
    }
    {
      // Nơi chạy cũ của A quay lại sau khi A đã được trả: lease cũ không dùng được nữa, không ghi được kết quả của lượt đã đóng.
      const w = bug.y
      const hb = await val(`SELECT public.aka_agent_engine_heartbeat_v1($1, $2)`, [w.acc.id, w.ca.leaseToken])
      assert.notEqual(hb.ok, true, 'lease cũ của A không gia hạn được')
      const m = await mark(w.ca, 'zalo_message_stranger')
      assert.notEqual(m.ok, true, 'lượt đã đóng không ghi dấu gửi được')
    }
    pass('V761: A nhận lượt lại được, không nhận lại data đã gửi; nơi chạy cũ quay lại không gia hạn, không ghi dấu được')

    // ---- 5. Không đụng ---------------------------------------------------------------------------------------------------------------
    {
      for (let i = 0; i < 2; i++) await closeStale()
      for (const [k, id] of Object.entries(keep)) {
        assert.equal(JSON.stringify(await one(`SELECT to_jsonb(c) AS c FROM public.auto_campaigns c WHERE id = $1`, [id])), keepBefore[k], `${k}: dòng chiến dịch không đổi`)
        assert.equal((await events(id)).length, 0, `${k}: không ghi sự kiện`)
      }
    }
    pass(`V761 không đụng ${Object.keys(keep).length} loại: bộ cũ (có / không token, từng chạy engine, newsfeed nhiều giờ, ca 25317), tạm dừng, đã xoá, hoàn thành, mới ghi 9 phút, còn lượt mở, còn data chạy, còn lease (kể cả hết hạn, làn riêng), SMS / gọi`)

    {
      // Ranh giới thời gian: 10 phút theo engine.stale_target_minutes; đổi thiết lập thì theo.
      const acc = await account(); const id = await orphan(acc, { ago: '11 minutes' })
      const acc2 = await account(); const id2 = await orphan(acc2, { ago: '11 minutes' })
      await db.query(`INSERT INTO public.auto_system_settings(key, value, is_active) VALUES ('engine.stale_target_minutes', '30', true) ON CONFLICT (key) DO UPDATE SET value = '30'`)
      await closeStale()
      assert.equal(await status(id), 'đang chạy', 'đặt 30 phút: chưa trả')
      await db.query(`UPDATE public.auto_system_settings SET value = '10' WHERE key = 'engine.stale_target_minutes'`)
      await db.query(`UPDATE public.auto_campaigns SET status = 'tạm dừng' WHERE id = $1`, [id2])
      await closeStale()
      assert.equal(await status(id), 'chờ xử lý', '10 phút: trả')
      assert.equal(await status(id2), 'tạm dừng', 'khách tạm dừng trước đó: giữ')
    }
    {
      // Lượt theo lịch (newsfeed) chạy 4 giờ, ghi lịch sử giữa lượt, kết thúc lúc job đóng lượt.
      const acc = await account({ facebook: true }); const id = await campaign(acc, { action: 'facebook_newsfeed_interaction', rows: 0 })
      await doneRun(acc, id, '5 hours', '50 minutes', { slot: true, reason: 'stale' })
      await setCamp(id, `status = 'đang chạy', updated_at = now() - interval '61 minutes'`)
      // Lượt data đóng muộn: lần ghi cuối là lúc nhận, job đóng 14 phút sau.
      const acc2 = await account(); const id2 = await campaign(acc2)
      await doneRun(acc2, id2, '40 minutes', '26 minutes', { reason: 'stale' })
      await setCamp(id2, `status = 'đang chạy', updated_at = now() - interval '40 minutes'`)
      await closeStale()
      assert.equal(await status(id), 'chờ xử lý', 'newsfeed 4 giờ: trả')
      assert.equal(await status(id2), 'chờ xử lý', 'lượt data đóng muộn: trả')
    }
    {
      // "Chạy cùng lúc": A ở làn riêng mất mạng, chiến dịch khác ghi đè đúng làn đó; làn chính vẫn chạy.
      const acc = await account()
      const m = await campaign(acc); const j1 = await campaign(acc, { action: 'zalo_join_group_link', tick: true }); const j2 = await campaign(acc, { action: 'zalo_join_group_link', tick: true })
      const c1 = await claim(acc, j1, { actions: JOIN_ACTIONS })
      assert.equal(c1.status, 'claimed', JSON.stringify(c1))
      const cm = await claim(acc, m)
      assert.equal(cm.status, 'claimed', JSON.stringify(cm))
      await report(c1, 'zalo_join_group_link')
      await pass_time('6 minutes', [acc.id], [j1])
      await db.query(`UPDATE public.auto_engine_leases SET expires_at = now() + interval '180 seconds' WHERE account_id = $1 AND lane = 'main'`, [acc.id])
      const c2 = await claim(acc, j2, { actions: JOIN_ACTIONS })
      assert.equal(c2.status, 'claimed', JSON.stringify(c2))
      await pass_time('30 minutes', [], [j1])
      const before = await leases(acc.id)
      assert.deepEqual(before.map(l => Number(l.campaign_id)).sort(), [m, j2].sort())
      await closeStale()
      assert.equal(await status(j1), 'chờ xử lý', 'chiến dịch mồ côi ở làn riêng: trả')
      assert.equal(await status(m), 'đang chạy'); assert.equal(await status(j2), 'đang chạy')
      assert.deepEqual(await leases(acc.id), before, 'hai làn đang chạy không đổi')
    }
    pass('V761: ngưỡng theo engine.stale_target_minutes, lượt theo lịch 4 giờ, lượt data đóng muộn, làn riêng của "Chạy cùng lúc"')

    // ---- 6. Chạy đồng thời ---------------------------------------------------------------------------------------------------------
    const db2 = await connect()
    const db3 = await connect()
    const waitLock = async pid => {
      for (let i = 0; i < 100; i++) {
        if ((await val(`SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1`, [pid], db3)) === 'Lock') return
        await new Promise(r => setTimeout(r, 20))
      }
      throw new Error('không thấy phiên chờ khoá')
    }
    try {
      // a) A đang được nhận lại (claim chưa commit) lúc job chạy: job không chờ, không đụng.
      {
        const acc = await account(); const a = await orphan(acc)
        await db2.query('BEGIN')
        const c = await claim(acc, a, { conn: db2 })
        assert.equal(c.status, 'claimed', JSON.stringify(c))
        const t0 = Date.now()
        const r = await closeStale()
        assert.ok(Date.now() - t0 < 2000, 'job không chờ khoá của claim')
        assert.equal(r.recoveredCampaigns, 0)
        await db2.query('COMMIT')
        await closeStale()
        assert.equal(await status(a), 'đang chạy', 'claim vừa commit: A đang chạy thật')
        assert.equal((await events(a)).length, 0)
      }
      // b) Claim commit đúng giữa lúc job đã tìm thấy A và lúc job khoá A: dựng bằng một chiến dịch mồ côi đứng trước làm job ngủ ở trigger.
      await db.query(`CREATE FUNCTION public.v761_pause() RETURNS trigger LANGUAGE plpgsql AS $f$
        BEGIN
          IF current_setting('test.pause', true) = NEW.id::text AND NEW.status = 'chờ xử lý' THEN PERFORM pg_sleep(1.2); END IF;
          IF current_setting('test.boom', true) = NEW.id::text AND NEW.status = 'chờ xử lý' THEN RAISE EXCEPTION 'v761 trigger hỏng'; END IF;
          RETURN NEW;
        END $f$`)
      await db.query(`CREATE TRIGGER v761_pause BEFORE UPDATE ON public.auto_campaigns FOR EACH ROW EXECUTE FUNCTION public.v761_pause()`)
      for (const how of ['claim', 'pause', 'legacy']) {
        const accF = await account(); const first = await orphan(accF, { ago: '20 minutes' })
        const acc = await account(); const a = await orphan(acc, { ago: '2 hours' })
        await db2.query(`SELECT set_config('test.pause', $1, false)`, [String(first)])
        const job = closeStale(db2)
        await new Promise(r => setTimeout(r, 500))
        if (how === 'claim') assert.equal((await claim(acc, a)).status, 'claimed')
        if (how === 'pause') await setCamp(a, `status = 'tạm dừng', updated_at = now()`)
        if (how === 'legacy') await setCamp(a, `status = 'đang chạy', updated_at = now()`)
        const mid = JSON.stringify(await one(`SELECT to_jsonb(c) AS c FROM public.auto_campaigns c WHERE id = $1`, [a]))
        const r = await job
        await db2.query(`SELECT set_config('test.pause', '', false)`)
        assert.equal(r.recoveredCampaigns, 1, `${how}: chỉ trả chiến dịch đầu`)
        assert.equal(await status(first), 'chờ xử lý')
        assert.equal(JSON.stringify(await one(`SELECT to_jsonb(c) AS c FROM public.auto_campaigns c WHERE id = $1`, [a])), mid, `${how}: chen giữa lúc tìm và lúc khoá thì không đụng`)
        if (how !== 'claim') await setCamp(a, `status = 'tạm dừng'`)
      }
      // c) Job giữ khoá A trước, claim A tới sau: claim chờ rồi nhận được, không lỗi, không khoá chéo.
      {
        const acc = await account(); const a = await orphan(acc)
        await db2.query(`SELECT set_config('test.pause', $1, false)`, [String(a)])
        const job = closeStale(db2)
        await new Promise(r => setTimeout(r, 400))
        const pid = await val('SELECT pg_backend_pid()')
        const pending = claim(acc, a)
        await waitLock(pid)
        const [r, c] = await Promise.all([job, pending])
        await db2.query(`SELECT set_config('test.pause', '', false)`)
        assert.equal(r.recoveredCampaigns, 1)
        assert.equal(c.status, 'claimed', JSON.stringify(c))
        assert.equal(await status(a), 'đang chạy', 'claim sau job: A đang chạy')
      }
      // d) Trigger ném lỗi ở một chiến dịch: các chiến dịch khác và phần dọn khác của job vẫn được lưu.
      {
        const acc1 = await account(); const bad = await orphan(acc1, { ago: '30 minutes' })
        const acc2 = await account(); const good = await orphan(acc2, { ago: '2 hours' })
        const w = await case69406()
        await later(w, '20 minutes')
        await db.query(`SELECT set_config('test.boom', $1, false)`, [String(bad)])
        warnings.length = 0
        const r = await closeStale()
        await db.query(`SELECT set_config('test.boom', '', false)`)
        assert.equal(await status(bad), 'đang chạy')
        assert.equal((await events(bad)).length, 0)
        assert.equal(await status(good), 'chờ xử lý')
        assert.equal(await status(w.a), 'chờ xử lý', 'lượt dở đóng và chiến dịch trả ngay trong cùng lần chạy')
        assert.ok(r.closedTargets >= 1); assert.equal(r.recoveredCampaigns, 2)
        assert.ok(warnings.some(m => m.includes(String(bad)) && m.includes('v761 trigger hỏng')), 'có cảnh báo trong log')
        await closeStale()
        assert.equal(await status(bad), 'chờ xử lý', 'lần chạy sau trả được')
      }
      // e) Hai job chạy chồng nhau: mỗi chiến dịch trả đúng một lần.
      {
        const ids = []
        for (let i = 0; i < 12; i++) ids.push(await orphan(await account(), { ago: `${20 + i} minutes` }))
        const [r1, r2] = await Promise.all([closeStale(db), closeStale(db2)])
        assert.equal(r1.recoveredCampaigns + r2.recoveredCampaigns, 12)
        for (const id of ids) { assert.equal(await status(id), 'chờ xử lý'); assert.equal((await events(id)).length, 1) }
      }
      // f) Nhiều claim thật tranh với job liên tục: không khoá chéo, chiến dịch có lease luôn "đang chạy".
      {
        const ws = []
        for (let i = 0; i < 20; i++) { const acc = await account(); ws.push({ acc, a: await orphan(acc) }) }
        let stopJobs = false
        const jobs = [db2, db3].map(async conn => { while (!stopJobs) await closeStale(conn) })
        const results = []
        for (const w of ws) results.push((await claim(w.acc, w.a)).status)
        stopJobs = true
        await Promise.all(jobs)
        assert.deepEqual([...new Set(results)], ['claimed'])
        for (const w of ws) {
          assert.equal((await leases(w.acc.id)).length, 1)
          assert.equal(await status(w.a), 'đang chạy', 'đã nhận lượt thì job không trả ngược')
        }
      }
    } finally { await db2.end(); await db3.end() }
    pass('chạy đồng thời: claim chưa commit, claim / tạm dừng / bộ cũ chen giữa lúc tìm và lúc khoá, claim tới sau job, trigger hỏng, hai job chồng nhau, 20 claim tranh với 2 job: không đụng nhầm, không khoá chéo')

    // ---- 7. Câu tìm lượt mồ côi: cùng tập, không đọc trọn bảng -----------------------------------------------------------------------
    {
      const rand = rng(SEED)
      await db.query('BEGIN')
      try {
        await db.query(`SET LOCAL session_replication_role = replica`)
        const acc = await account(); const cp = await campaign(acc, { rows: 0 })
        // 40.000 lượt đã chốt rải 30 ngày của tài khoản khác, rồi các lượt mở + lượt cùng lease quanh các ranh giới 3 giây / 15 phút.
        await db.query(`INSERT INTO public.auto_engine_target_runs (input_data_id, campaign_id, account_id, staff_id, organization_id, lease_token, runner_id, runtime_target, started_at, completed_at, close_reason)
          SELECT 1000000 + g, 900000 + g % 500, 900000 + g % 300, 1, $1, gen_random_uuid(), 'bulk', 'desktop', now() - g * interval '64 seconds', now() - g * interval '64 seconds' + interval '20 seconds', 'reported'
          FROM generate_series(1, 40000) g`, [ORG])
        const reasons = ['reported', 'reported', 'stale', 'orphan']
        for (let i = 0; i < 120; i++) {
          const token = await val('SELECT gen_random_uuid()')
          const accId = 950000 + Math.floor(rand() * 8)
          const age = 60 + Math.floor(rand() * 3000)
          await db.query(`INSERT INTO public.auto_engine_target_runs (input_data_id, campaign_id, account_id, staff_id, organization_id, lease_token, runner_id, runtime_target, started_at, marks)
            VALUES ($1, $2, $3, 1, $4, $5, 'x', 'desktop', now() - make_interval(secs => $6), $7::jsonb)`,
          [800000 + i, cp, accId, ORG, token, age, rand() < 0.2 ? '[{"state":"pending"}]' : '[]'])
          for (let k = 0; k < Math.floor(rand() * 4); k++) {
            const delta = [0, 1, 2.9, 3, 3.1, 30, 899, 900, 901, 1500][Math.floor(rand() * 10)]
            const done = rand() < 0.8
            await db.query(`INSERT INTO public.auto_engine_target_runs (input_data_id, campaign_id, account_id, staff_id, organization_id, lease_token, runner_id, runtime_target, started_at, completed_at, close_reason)
              VALUES ($1, $2, $3, 1, $4, $5, 'x', 'desktop', now() - make_interval(secs => $6), CASE WHEN $7 THEN now() END, CASE WHEN $7 THEN $8 END)`,
            [810000 + i * 10 + k, cp, rand() < 0.9 ? accId : 960000, ORG, rand() < 0.9 ? token : await val('SELECT gen_random_uuid()'), age - delta, done, reasons[Math.floor(rand() * 4)]])
          }
        }
        await db.query(`RESET session_replication_role`)
        await db.query('ANALYZE public.auto_engine_target_runs')
        const q = part => `SELECT tr.id FROM public.auto_engine_target_runs tr
         WHERE tr.completed_at IS NULL AND tr.input_data_id IS NOT NULL AND tr.started_at < now() - interval '120 seconds'
           AND tr.marks = '[]'::jsonb
           AND NOT EXISTS (SELECT 1 FROM public.auto_engine_outcomes eo WHERE eo.target_run_id = tr.id)
        ${part} ORDER BY tr.id`
        const oldIds = (await db.query(q(V.ORPHAN_FROM))).rows.map(r => Number(r.id))
        const newIds = (await db.query(q(V.ORPHAN_TO))).rows.map(r => Number(r.id))
        assert.ok(oldIds.length >= 10, `đủ ca khớp (${oldIds.length})`)
        assert.deepEqual(newIds, oldIds, 'hai cách viết ra cùng tập lượt mồ côi')
        // Ít lượt mở như production: câu mới không quét trọn bảng lượt.
        await db.query(`DELETE FROM public.auto_engine_target_runs WHERE completed_at IS NULL AND input_data_id NOT IN (SELECT min(input_data_id) FROM public.auto_engine_target_runs WHERE completed_at IS NULL)`)
        await db.query('ANALYZE public.auto_engine_target_runs')
        const plan = JSON.stringify((await db.query(`EXPLAIN (FORMAT JSON) ${q(V.ORPHAN_TO)}`)).rows[0]['QUERY PLAN'])
        assert.doesNotMatch(plan, /"Node Type":"Seq Scan"[^{}]*"Relation Name":"auto_engine_target_runs"/, 'câu mới không Seq Scan bảng lượt')
      } finally { await db.query('ROLLBACK') }
    }
    pass(`câu tìm lượt mồ côi: cùng tập với câu cũ trên dữ liệu ngẫu nhiên (hạt ${SEED}), không quét trọn bảng lượt`)

    // ---- 8. So ngẫu nhiên thân cũ / thân mới trên cùng dữ liệu ----------------------------------------------------------------------
    {
      const rand = rng(SEED + 1)
      const pick = xs => xs[Math.floor(rand() * xs.length)]
      const ids = []
      await db.query('BEGIN')
      for (let i = 0; i < 300; i++) {
        const acc = await account({ server: rand() < 0.4, facebook: rand() < 0.2 })
        const id = await campaign(acc, { rows: 2 })
        const ago = pick([2, 9, 11, 45, 200])
        const state = { status: pick(['đang chạy', 'đang chạy', 'đang chạy', 'tạm dừng', 'chờ xử lý']), lease: pick([null, null, null, null, 120, -300, -900]), open: pick([0, 0, 1, 15]),
          evidence: pick(['in', 'in', 'before', 'none']), token: rand() < 0.15, deleted: rand() < 0.1, data: rand() < 0.15 }
        if (state.evidence === 'in') await doneRun(acc, id, `${ago} minutes 20 seconds`, `${ago} minutes -5 seconds`, { slot: rand() < 0.2 })
        if (state.evidence === 'before') await doneRun(acc, id, `${ago} minutes 90 seconds`, `${ago} minutes 30 seconds`)
        if (state.open) {
          await db.query(`INSERT INTO public.auto_engine_target_runs (input_data_id, campaign_id, account_id, staff_id, organization_id, lease_token, runner_id, runtime_target, started_at)
            SELECT min(id), $1, $2, $3, $4, gen_random_uuid(), 'v761', 'desktop', now() - make_interval(mins => $5) FROM public.auto_campaign_input_data WHERE campaign_id = $1`, [id, acc.id, acc.staff, ORG, state.open])
          await db.query(`UPDATE public.auto_campaign_input_data SET status = 'đang chạy' WHERE id = (SELECT min(id) FROM public.auto_campaign_input_data WHERE campaign_id = $1)`, [id])
        } else if (state.data) await db.query(`UPDATE public.auto_campaign_input_data SET status = 'đang chạy' WHERE id = (SELECT max(id) FROM public.auto_campaign_input_data WHERE campaign_id = $1)`, [id])
        if (state.lease !== null) await addLease(acc, id, `${state.lease} seconds`)
        if (state.token) await setCamp(id, `runtime_claim_token = gen_random_uuid()`)
        await setCamp(id, `status = $2, is_delete = $3, updated_at = now() - make_interval(mins => $4)`, [state.status, state.deleted, ago])
        await db.query(`UPDATE public.auto_accounts SET status = $2 WHERE id = $1`, [acc.id, pick(['đang chạy', 'chờ xử lý'])])
        ids.push({ id, acc: acc.id, state, ago })
      }
      const snapshot = async () => ({
        camps: (await db.query(`SELECT id, status, note, schedule, updated_at FROM public.auto_campaigns WHERE id = ANY ($1) ORDER BY id`, [ids.map(x => x.id)])).rows,
        accs: (await db.query(`SELECT id, status FROM public.auto_accounts WHERE id = ANY ($1) ORDER BY id`, [ids.map(x => x.acc)])).rows,
        leases: (await db.query(`SELECT account_id, lane, lease_token, campaign_id FROM public.auto_engine_leases WHERE account_id = ANY ($1) ORDER BY 1, 2`, [ids.map(x => x.acc)])).rows,
        runs: (await db.query(`SELECT id, completed_at IS NULL AS open, close_reason, final_target_status FROM public.auto_engine_target_runs WHERE campaign_id = ANY ($1) ORDER BY id`, [ids.map(x => x.id)])).rows,
        data: (await db.query(`SELECT id, status, note FROM public.auto_campaign_input_data WHERE campaign_id = ANY ($1) ORDER BY id`, [ids.map(x => x.id)])).rows
      })
      const runWith = async def => {
        await db.query('SAVEPOINT s')
        await db.query(def)
        const r = await closeStale()
        const s = await snapshot()
        await db.query('ROLLBACK TO SAVEPOINT s')
        return { r, s }
      }
      const before = await runWith(V.OLD)
      const after = await runWith(NEW_DEF)
      await db.query('ROLLBACK')
      for (const k of OLD_KEYS) assert.equal(after.r[k], before.r[k], `kết quả ${k}`)
      for (const k of ['accs', 'leases', 'runs', 'data']) assert.deepEqual(after.s[k], before.s[k], `${k} giống hệt thân cũ`)
      let recovered = 0
      for (const [i, x] of ids.entries()) {
        const o = before.s.camps[i]; const n = after.s.camps[i]
        // Mô hình độc lập: sau khi thân cũ dọn xong, chiến dịch còn "đang chạy", không lease, không lượt mở, không token, không data chạy, quá 10 phút
        // và có bằng chứng engine (lượt chốt bao lần ghi cuối: lượt 'in', hoặc lượt mở vừa được job đóng và bắt đầu quanh lần ghi cuối).
        const held = before.s.leases.some(l => Number(l.campaign_id) === x.id)
        const stillOpen = x.state.open === 1
        const evidence = x.state.evidence === 'in' || (x.state.open === 15 && 15 <= x.ago + 120 && 15 >= x.ago - 10)
        const want = o.status === 'đang chạy' && !x.state.deleted && !x.state.token && !held && !stillOpen && x.ago > 10 && evidence && !(x.state.data && !x.state.open)
        assert.equal(n.status, want ? 'chờ xử lý' : o.status, `ca ${JSON.stringify(x)}`)
        if (want) recovered++
        else assert.equal(String(n.schedule), String(o.schedule))
        assert.equal(n.note, o.note)
      }
      assert.equal(after.r.recoveredCampaigns, recovered)
      assert.ok(recovered >= 15, `đủ ca được trả (${recovered})`)
      console.log(`     ${ids.length} chiến dịch ngẫu nhiên, ${recovered} được trả`)
    }
    pass('so ngẫu nhiên: lượt đóng, data, lease, tài khoản giống hệt thân cũ; chỉ chiến dịch mồ côi đổi, đúng mô hình độc lập')

    // ---- 9. Chạy lại, gỡ, apply lại -------------------------------------------------------------------------------------------------
    await db.query(`CREATE SCHEMA IF NOT EXISTS supabase_migrations`)
    await db.query(`CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text)`)
    await assert.rejects(db.query(V.migration), /thân close_stale khác bản production/, 'chạy lại bị chặn bằng md5')
    await db.query('ROLLBACK')
    await db.query(V.rollback)
    assert.equal(await fnMd5(), V.OLD_MD5, 'bản gỡ trả đúng thân cũ')
    await assert.rejects(db.query(V.rollback), /không phải bản V761/)
    await db.query('ROLLBACK')
    await db.query(`INSERT INTO supabase_migrations.schema_migrations(version, name) VALUES ('99990101000000', $1)`, [V.NAME])
    await assert.rejects(db.query(V.migration), /đã có trong sổ/, 'đã có trong sổ thì không chạy')
    await db.query('ROLLBACK')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE name = $1`, [V.NAME])
    await db.query(V.migration)
    assert.equal(await fnMd5(), V.NEW_MD5)
    const acl = await one(`SELECT p.proacl::text AS acl, pg_get_userbyid(p.proowner) AS owner FROM pg_proc p WHERE p.oid = to_regprocedure($1)`, [V.SIG])
    assert.deepEqual(acl, { acl: V.LIVE.functions[V.SIG].acl, owner: V.LIVE.functions[V.SIG].owner })
    pass('chạy lại bị chặn, có trong sổ thì chặn, bản gỡ trả đúng thân cũ, apply lại được, quyền hàm không đổi')

    console.log(`\n${checks} nhóm đạt`)
  } finally {
    await db.end()
    stop()
  }
}

main().catch(error => { console.error(error); process.exit(1) })
