// "Ngày mới chạy tiếp lúc X" (04/12/2026): DB PostgreSQL cục bộ dùng một lần có hai hàm nhận lượt đúng bản production đọc 04/12/2026
// (bộ cũ aka_agent_claim_campaign_runtime_v2 + aka_agent_claim_campaign_runtime_checked và hàm phụ, engine aka_agent_engine_claim_target_v1),
// quyền chạy như production; withV722 thì apply migration V722 thật (từ chối chạy lại, gỡ, apply lại, quyền gọi hàm dời lịch, luật giờ X
// SQL = TS); fakeClock thì đổi now() / clock_timestamp()… trong thân mọi hàm public / private thành public.sim_now() (đặt giờ qua
// UPDATE public.sim_clock). Dùng chung cho scripts/campaign-next-day-start-overnight-sim.cjs và
// scripts/campaign-next-day-start-v722-scheduler-smoke.cjs. Cần CHAT_REPO (thư mục có node_modules/pg), LC_ALL=C trên macOS.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const ROOT = path.resolve(__dirname, '../../..')
const transpile = code => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
const PROD_MD5 = {
  legacy: ['public.aka_agent_claim_campaign_runtime_v2(bigint,bigint,bigint,text,uuid)', '9dae5143fd5e8833e3c555e87bb14ea7'],
  engine: ['public.aka_agent_engine_claim_target_v1(jsonb)', '8d45e070990c03a5a98884f5660a19e6']
}

// ------------------------------------------------------------------------------------------------ luật giờ X: SQL (V722) ↔ TS
/** private.aka_agent_next_day_start_time (V722) phải trùng resolveNextDayStartTime (src/shared/campaignNextDayStart.ts) + giờ hẹn gốc của
 * resolveNextSchedule (campaignRepository.ts) trên mọi đầu vào. */
async function nextDayStartParity(db, n = 4000) {
  const source = fs.readFileSync(path.join(ROOT, 'src/shared/campaignNextDayStart.ts'), 'utf8')
  const m = { exports: {} }
  new Function('module', 'exports', 'require', transpile(source))(m, m.exports, require)
  const nd = m.exports
  let seed = 7221
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  const pick = list => list[Math.floor(rnd() * list.length)]
  const pad = (v, w = 2) => String(v).padStart(w, '0')
  const timeText = () => pick([
    () => `${pad(Math.floor(rnd() * 24))}:${pad(Math.floor(rnd() * 60))}`, () => `${Math.floor(rnd() * 24)}:${pad(Math.floor(rnd() * 60))}`,
    () => `${pad(Math.floor(rnd() * 24))}:${pad(Math.floor(rnd() * 60))}:${pad(Math.floor(rnd() * 60))}`, () => '08:00:59.5', () => '23:58', () => '23:59',
    () => '00:00', () => ' 06:30 ', () => '\u00a007:15\u3000', () => '\ufeff09:00', () => '24:00', () => '12:60', () => '7:5', () => '', () => 'abc',
    () => '08:00 ', () => '1:00:61', () => '19:00:00.123'])()
  const settings = () => pick([() => undefined, () => ({}), () => ({ nextDayStartTime: timeText() }), () => ({ nextDayStartTime: timeText() }),
    () => ({ nextDayStartTime: 8 }), () => ({ nextDayStartTime: null }), () => ({ nextDayStartTime: true }), () => ({ other: '06:00' })])()
  const stamp = () => new Date(Date.parse('2026-11-01T00:00:00Z') + Math.floor(rnd() * 40 * 86_400_000)).toISOString()
  const cases = []
  for (let i = 0; i < n; i++) {
    const c = {
      scheduleType: pick(['daily', 'daily', 'daily', 'weekly', 'monthly', '', null]),
      continueNextDay: pick([false, false, null, true]),
      actionId: pick(['zalo_message_phone', 'facebook_group_post', 'zalo_message_friend', 'facebook_newsfeed_interaction', 'zalo_message_birthday',
        'zalo_message_group_realtime', 'sms_send', 'voice_call', null]),
      dailyStopTime: pick([null, null, `${pad(Math.floor(rnd() * 24))}:${pad(Math.floor(rnd() * 60))}:${pad(Math.floor(rnd() * 60))}`, '08:00:00', '07:59:59', '23:59:00']),
      extraSettings: settings(),
      originalSchedule: pick([null, stamp(), stamp()]),
      schedule: stamp()
    }
    const time = nd.resolveNextDayStartTime(c)
    let want
    if (!nd.campaignUsesNextDayStart(c)) want = null
    else if (time) want = `${time}:00`
    else {
      const src = new Date(c.originalSchedule || c.schedule)
      want = new Date(src.getTime() + 7 * 3_600_000).toISOString().slice(11, 19)
    }
    cases.push({ c, want })
  }
  const rows = (await db.query(`SELECT x.i, private.aka_agent_next_day_start_time(x.st, x.cnd, x.act, x.stop::time, x.es, x.orig, x.sched)::text AS got
    FROM jsonb_to_recordset($1::jsonb) AS x(i int, st text, cnd boolean, act text, stop text, es jsonb, orig timestamptz, sched timestamptz) ORDER BY x.i`,
  [JSON.stringify(cases.map(({ c }, i) => ({ i, st: c.scheduleType, cnd: c.continueNextDay, act: c.actionId, stop: c.dailyStopTime,
    es: c.extraSettings === undefined ? null : c.extraSettings, orig: c.originalSchedule, sched: c.schedule })))])).rows
  const diff = rows.filter(r => (r.got ?? null) !== cases[r.i].want).map(r => ({ case: cases[r.i].c, sql: r.got, ts: cases[r.i].want }))
  assert.deepEqual(diff.slice(0, 5), [], 'luật giờ X: SQL (V722) khác TS')
  return { cases: n, uses: cases.filter(x => x.want !== null).length }
}

// ------------------------------------------------------------------------------------------------ DB cục bộ với hai hàm nhận lượt production
const TIME_FN = /\b(?:pg_catalog\.)?(?:now|clock_timestamp|statement_timestamp|transaction_timestamp)\s*\(\s*\)/gi
async function openDb({ withV722 = true, fakeClock = false, label = 'aka-next-day-' } = {}) {
  const { buildV667Db } = require('../engine-v2-server/db.cjs')
  const { installLive } = require('../campaign-parallel-run/setup.cjs')
  const v670 = require('../../build-v670-sql.cjs')
  const T = await buildV667Db({ label, applyV667: true })
  const { db, md5Of } = T
  try {
    await installLive(db, [], { skip: ['claim'], ledger: false })
    await db.query(v670.p1)
    await db.query(v670.p2)
    await db.query(`INSERT INTO supabase_migrations.schema_migrations(version, name, statements) VALUES ('20261126999901', $1, '{}')`, [v670.V667_P2])
    await db.query(v670.p3)
    for (const [sig, md5] of Object.values(PROD_MD5)) assert.equal(await md5Of(sig), md5, `DB thử: ${sig} phải như production`)
    // Hàm nhận lượt bộ cũ gọi aka_agent_claim_campaign_runtime_checked (chặn lịch chưa tới giờ / quá giờ dừng qua
    // private.campaign_dispatch_schedule_allowed) mà DB thử chưa có: cài bản production đọc 04/12/2026 cùng cột / kiểu nó cần.
    const live = require('./legacy-claim-live-20261204.json').functions
    await db.query(`ALTER TABLE public.org_staff ADD COLUMN IF NOT EXISTS name text, ADD COLUMN IF NOT EXISTS phone text,
      ADD COLUMN IF NOT EXISTS username text, ADD COLUMN IF NOT EXISTS is_active boolean DEFAULT true, ADD COLUMN IF NOT EXISTS is_admin boolean DEFAULT false,
      ADD COLUMN IF NOT EXISTS is_admin_akabiz boolean DEFAULT false, ADD COLUMN IF NOT EXISTS use_test_workflow boolean DEFAULT false,
      ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS expiration_date timestamptz,
      ADD COLUMN IF NOT EXISTS max_running_zalo_web_accounts integer, ADD COLUMN IF NOT EXISTS max_running_facebook_accounts integer`)
    await db.query(`ALTER TABLE public.org_organization ADD COLUMN IF NOT EXISTS use_staff_expiration boolean DEFAULT false`)
    await db.query(`ALTER TABLE public.auto_accounts ADD COLUMN IF NOT EXISTS facebook_random_run_enabled boolean DEFAULT false`)
    if (!(await db.query(`SELECT to_regtype('public.aka_agent_staff_runtime_profile') t`)).rows[0].t) {
      const profile = ['id', 'organization_id', 'name', 'phone', 'username', 'is_active', 'is_admin', 'is_admin_akabiz', 'use_test_workflow', 'deleted_at',
        'expiration_date', 'max_running_zalo_web_accounts', 'max_running_facebook_accounts']
      const types = new Map((await db.query(`SELECT attname, format_type(atttypid, atttypmod) t FROM pg_attribute
        WHERE attrelid = 'public.org_staff'::regclass AND attnum > 0 AND NOT attisdropped`)).rows.map(r => [r.attname, r.t]))
      await db.query(`CREATE TYPE public.aka_agent_staff_runtime_profile AS (${profile.map(c => `${c} ${types.get(c)}`).join(', ')})`)
    }
    await db.query('DROP FUNCTION IF EXISTS public.aka_agent_staff_runtime_scope(bigint,text)')
    await db.query('SET check_function_bodies = off')
    for (const f of live) await db.query(f.definition)
    await db.query('SET check_function_bodies = on')
    for (const f of live) {
      const sig = f.signature.startsWith('private.') ? f.signature : `public.${f.signature}`
      assert.equal(await md5Of(sig), f.md5, `DB thử: ${sig} phải như production`)
    }
    // Production cấp USAGE schema private cho các vai trò này (đọc 04/12/2026); DB thử thì chưa.
    for (const role of ['aka_agent_desktop', 'aka_agent_chat_api', 'service_role', 'anon', 'authenticated']) {
      if ((await db.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [role])).rowCount) await db.query(`GRANT USAGE ON SCHEMA private TO ${role}`)
    }
    let parity = null
    if (withV722) {
      const V722 = require('../../build-v722-sql.cjs')
      // Quyền chạy hai hàm nhận lượt như production (đọc 04/12/2026): DB thử dựng từ bộ khác nên quyền lệch, preflight của V722 kiểm đúng.
      for (const sig of [V722.SIG.legacy, V722.SIG.engine]) {
        for (const role of ['PUBLIC', 'anon', 'authenticated', 'service_role', 'aka_agent_chat_api', 'aka_agent_desktop']) {
          if (role === 'PUBLIC' || (await db.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [role])).rowCount) await db.query(`REVOKE ALL ON FUNCTION ${sig} FROM ${role}`)
        }
        for (const role of ['service_role', 'aka_agent_chat_api', 'aka_agent_desktop']) await db.query(`GRANT EXECUTE ON FUNCTION ${sig} TO ${role}`)
      }
      await db.query(V722.migration)
      for (const key of ['legacy', 'engine']) assert.equal(await md5Of(V722.SIG[key]), V722.NEW_MD5[key], `V722: ${key}`)
      await assert.rejects(db.query(V722.migration), /V722: hàm phụ đã có/, 'V722 không chạy lại được')
      await db.query('ROLLBACK').catch(() => {})
      await db.query(V722.rollback)
      for (const key of ['legacy', 'engine']) assert.equal(await md5Of(V722.SIG[key]), V722.LIVE_MD5[key], `gỡ V722: ${key}`)
      assert.equal((await db.query(`SELECT to_regprocedure($1) r`, [V722.SIG.defer])).rows[0].r, null, 'gỡ V722: hàm dời lịch')
      await db.query(V722.migration)
      // Hàm nhận lượt bộ cũ chạy bằng quyền người gọi: ba vai trò gọi nó phải gọi được hàm dời lịch, anon thì không.
      const rolesChecked = []
      for (const role of ['aka_agent_desktop', 'aka_agent_chat_api', 'service_role', 'anon']) {
        if (!(await db.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [role])).rowCount) continue
        rolesChecked.push(role)
        await db.query('BEGIN')
        try {
          await db.query(`SET LOCAL ROLE ${role}`)
          const call = db.query(`SELECT private.aka_agent_next_day_start_defer(-1, now()) AS r`)
          if (role === 'anon') await assert.rejects(call, /permission denied/, 'anon không được gọi hàm dời lịch')
          else assert.equal((await call).rows[0].r, null, `${role} gọi được hàm dời lịch`)
        } finally { await db.query('ROLLBACK') }
      }
      parity = { ...(await nextDayStartParity(db)), rolesChecked }
    }
    let rewritten = 0
    if (fakeClock) {
    // Giờ giả cho mọi hàm public / private.
    await db.query(`CREATE TABLE public.sim_clock (t timestamptz NOT NULL); INSERT INTO public.sim_clock VALUES (now());
      CREATE FUNCTION public.sim_now() RETURNS timestamptz LANGUAGE sql STABLE AS $f$ SELECT t FROM public.sim_clock $f$;
      GRANT SELECT ON public.sim_clock TO PUBLIC; GRANT EXECUTE ON FUNCTION public.sim_now() TO PUBLIC`)
    const fns = (await db.query(`SELECT p.oid::regprocedure::text sig, pg_get_functiondef(p.oid) def FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang
      WHERE n.nspname IN ('public', 'private') AND p.prokind = 'f' AND l.lanname IN ('plpgsql', 'sql') AND p.proname <> 'sim_now'
        AND p.prosrc ~* '(now|clock_timestamp|statement_timestamp|transaction_timestamp)\\s*\\(\\s*\\)|current_timestamp|localtimestamp|current_date'`)).rows
    await db.query('SET check_function_bodies = off')
    const failed = []
    for (const f of fns) {
      const def = f.def.replace(TIME_FN, 'public.sim_now()')
        .replace(/\bcurrent_timestamp\b/gi, 'public.sim_now()')
        .replace(/\blocaltimestamp\b/gi, "(public.sim_now() AT TIME ZONE current_setting('TimeZone'))")
        .replace(/\bcurrent_date\b/gi, "((public.sim_now() AT TIME ZONE current_setting('TimeZone'))::date)")
      try { await db.query(def); rewritten++ } catch (e) { failed.push(`${f.sig}: ${e.message}`) }
    }
    await db.query('SET check_function_bodies = on')
    assert.deepEqual(failed, [], 'đổi giờ trong thân hàm')
    const left = (await db.query(`SELECT p.oid::regprocedure::text s FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE p.oid::regprocedure::text IN ($1, $2) AND p.prosrc ~* 'clock_timestamp\\(\\)|\\mnow\\(\\)'`, [PROD_MD5.legacy[0].replace('public.', ''), PROD_MD5.engine[0].replace('public.', '')])).rows
    assert.deepEqual(left, [], 'hai hàm nhận lượt không còn đọc giờ thật')
    }
    return { ...T, rewritten, parity }
  } catch (e) { await T.stop(); throw e }
}

module.exports = { openDb, PROD_MD5, nextDayStartParity }
