#!/usr/bin/env node
// Kiểm V793 (TT14 comment bị TikTok ẩn) trên PostgreSQL 17 cục bộ, không chạm DB thật:
//   LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/tiktok/v793-smoke.cjs
// Nền: DB thử engine v2 (fixture Facebook như v762-smoke) + thân aka_agent_engine_report_v1 đúng bản production 14/12/2026 (sau V769, md5
// 36f0ae0f…) + câu chờ sau V762; thêm dòng TT07 / thao tác tiktok_comment như V758. Kiểm: apply, chạy lại / mã đã có bị từ chối, chính sách
// gộp, rồi chạy thật: comment bị ẩn ghi "thất bại", tính lượt, data hoàn thành; 3 data liền thì tài khoản nghỉ Comment TikTok 6 giờ, chiến dịch
// không dừng, câu chờ "⏳ Comment bị TikTok ẩn, chạy tiếp lúc … (TT14)"; comment công khai xen giữa thì chuỗi về 0; gỡ tắt mã + chính sách.
'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')
const V = require('../build-v793-sql.cjs')
const V769 = require('../build-v769-sql.cjs')
const V762 = require('../build-v762-sql.cjs')

let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

async function main() {
  assert.equal(V769.REPORT_NEW_MD5, '36f0ae0f584dbe97fb37e15868dc9d8b', 'report_v1 production 14/12/2026')
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, readMigration } = require('../engine-v2-facebook/fixture.cjs')
  const cluster = startCluster({ port: Number(process.env.TIKTOK_V793_PORT || 55793), label: 'aka-tt-v793-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  const row = async (sql, params) => (await db.query(sql, params)).rows[0]
  const rejects = async (sql, pattern) => {
    try { await db.query(sql) } catch (error) {
      await db.query('ROLLBACK').catch(() => undefined)
      assert.match(String(error.message), pattern)
      return
    }
    assert.fail('câu lệnh phải bị từ chối')
  }
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await db.query(`DO $r$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['service_role', 'aka_agent_chat_api', 'aka_agent_desktop'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I', r); END IF; END LOOP; END $r$`)
    await db.query('SET check_function_bodies = off')
    await db.query(V769.REPORT_NEW_DEF)
    await db.query(V762.WAIT.newDef)
    await db.query(`ALTER TABLE public.auto_outcome_policies ADD COLUMN IF NOT EXISTS campaign_hold_minutes integer`)
    // Phần V758 mà V793 cần: mã TT07, thao tác "Comment TikTok".
    await db.query(`INSERT INTO public.auto_error (error_type, error_name, error_code, public_code, customer_title, detail_status, counts_toward_limit, counts_toward_bad_target, error_class)
      VALUES ('engine', 'Không thấy ô comment TikTok', 'err_tiktok_comment_box_not_found', 'TT07', 'Không thấy ô bình luận dưới video', 'thất bại', false, false, 'ui_changed')`)
    const actCols = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auto_account_actions'`)).rows.map(r => r.column_name)
    const copy = actCols.filter(c => !['id', 'code', 'name'].includes(c)).map(c => `"${c}"`).join(', ')
    await db.query(`INSERT INTO public.auto_account_actions (code, name${copy ? ', ' + copy : ''}) SELECT 'tiktok_comment', 'Comment TikTok'${copy ? ', ' + copy : ''}
      FROM public.auto_account_actions WHERE code = 'fb_post_group' ON CONFLICT DO NOTHING`)

    const MIGRATION = readMigration(`${V.NAME}.sql`)
    const ROLLBACK = readMigration(`${V.ROLLBACK_NAME}.sql`)

    await check('bộ sinh khớp file', async () => {
      const { execFileSync } = require('node:child_process')
      execFileSync(process.execPath, [require.resolve('../build-v793-sql.cjs'), '--check'], { stdio: 'pipe' })
    })
    await check('bản gỡ từ chối khi V793 chưa apply', async () => { await rejects(ROLLBACK, /Gỡ V793: chưa có mã TT14/) })
    await check('apply từ chối khi chưa có V758 / cột V762, không để lại gì', async () => {
      await db.query(`UPDATE public.auto_error SET error_code = 'err_tiktok_comment_box_not_found_x' WHERE error_code = 'err_tiktok_comment_box_not_found'`)
      await rejects(MIGRATION, /chưa có dữ liệu TikTok của V758/)
      await db.query(`UPDATE public.auto_error SET error_code = 'err_tiktok_comment_box_not_found' WHERE error_code = 'err_tiktok_comment_box_not_found_x'`)
      assert.equal((await row(`SELECT count(*)::int AS n FROM public.auto_error WHERE error_code = $1`, [V.CODE])).n, 0)
    })

    await db.query(MIGRATION)
    const resolve = async phase => (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, NULL::bigint, 'tiktok_comment', 'tiktok_comment_seeding', 'desktop', $2) AS p`,
      [V.CODE, phase])).rows[0].p
    await check('apply: một mã TT14 + một chính sách; chính sách gộp đúng ở mọi pha', async () => {
      const e = await row(`SELECT public_code, customer_title, noti_campaign, detail_status, error_class, is_active FROM public.auto_error WHERE error_code = $1`, [V.CODE])
      assert.deepEqual(e, { public_code: 'TT14', customer_title: 'Comment bị TikTok ẩn', noti_campaign: 'Comment bị TikTok ẩn', detail_status: 'thất bại',
        error_class: 'account_restricted', is_active: true })
      for (const phase of ['before_send', 'in_flight', 'after_send']) {
        const p = await resolve(phase)
        assert.deepEqual([p.detail_mode, p.quota_effect, p.target_streak_effect, p.streak_threshold, p.target_effect, p.campaign_effect, p.campaign_hold_minutes,
          p.log_template], ['write', 'count', 'increment', 3, 'complete', 'hold', 360, 'Comment bị TikTok ẩn'], phase)
      }
    })
    await check('apply lần hai bị từ chối; sổ đã có V793 cũng bị từ chối', async () => {
      await rejects(MIGRATION, /V793: mã TT14 đã có/)
      await db.query(`CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[])`)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261214999991', 'migration_v793_cua_phien_khac')`)
      await rejects(MIGRATION, /V793 đã có trong sổ/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261214999991'`)
    })

    // Chạy thật report_v1 production: một chiến dịch, mỗi data một comment.
    const ACC = 95793, CAMP = 96793
    const insert = async (table, rows) => {
      const cols = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [table])).rows.map(r => r.column_name)
      const keys = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => cols.includes(k))
      const list = keys.map(k => `"${k}"`).join(', ')
      await db.query(`INSERT INTO public."${table}" (${list}) OVERRIDING SYSTEM VALUE SELECT ${list} FROM jsonb_populate_recordset(NULL::public."${table}", $1::jsonb)`, [JSON.stringify(rows)])
    }
    await db.query(`INSERT INTO public.org_organization (id, name) VALUES (578, 'TikTok thử V793') ON CONFLICT DO NOTHING`)
    await db.query(`INSERT INTO public.org_staff (id, organization_id, username, password) VALUES (9793, 578, 'v793', 'pw')`)
    await db.query(`INSERT INTO public.org_organization_product (organization_id, product_id, package_type, expiration_date) VALUES (578, 3, 'paid', now() + interval '30 days')`)
    await db.query(`UPDATE public.auto_system_settings SET value = '{"mode":"all"}' WHERE key = 'engine.facebook'`)
    const sched = new Date(Date.now() - 60_000).toISOString()
    const account = id => ({ id, name: `TT ${id}`, flatform_type: 'facebook', login_status: 'đã đăng nhập', status: 'chờ xử lý', is_active: true, is_delete: false,
      staff_id: 9793, organization_id: 578, is_zalo_server: false, is_zalo_show_web: false })
    const campaign = (id, accountId) => ({ id, name: `Comment ${id}`, action_id: 'facebook_group_post', account_id: accountId, status: 'chờ xử lý', is_delete: false,
      staff_id: 9793, organization_id: 578, schedule: sched, schedule_type: 'daily', extra_settings: { actionLimits: { dailyLimit: 500, rateLimitCount: 500, rateLimitMinutes: 60 } } })
    let nextInput = 9793000
    const inputs = (campaignId, n) => insert('auto_campaign_input_data', Array.from({ length: n }, () => ({ id: ++nextInput, campaign_id: campaignId, status: 'chờ xử lý', uid: `@u${nextInput}`, name: `@u${nextInput}`, is_delete: false })))
    await insert('auto_accounts', [account(ACC)])
    await insert('auto_campaigns', [campaign(CAMP, ACC)])
    await inputs(CAMP, 10)
    const ACTIONS = [{ code: 'tiktok_comment' }]
    const HIDDEN = run => ({ resultKey: `v2:${run}:comment`, actionCode: 'tiktok_comment', stepKey: 'comment', ok: false, phase: 'after_send',
      signal: { kind: 'block', code: 'tiktok:hidden', errorCode: V.CODE, message: 'TikTok trả comment.status 2: comment chỉ tài khoản đăng thấy' } })
    const OK = run => ({ resultKey: `v2:${run}:comment`, actionCode: 'tiktok_comment', stepKey: 'comment', ok: true, phase: 'after_send', statusCode: 'campaign_detail_success' })
    const unit = async plan => {
      const out = { responses: [], end: null }
      let lease = null
      for (const step of plan) {
        const claim = (await row('SELECT public.aka_agent_engine_claim_target_v1($1) AS r', [{ staffId: 9793, accountId: ACC, campaignId: CAMP, runnerId: 'desktop:v793',
          runtimeTarget: 'desktop', actions: ACTIONS, ...(lease ? { leaseToken: lease } : {}) }])).r
        lease = claim.leaseToken ?? lease
        if (claim.status !== 'claimed') { out.end = claim; break }
        const run = Number(claim.targetRunId)
        await db.query('SELECT public.aka_agent_engine_mark_sending_v1($1, $2, $3, $4)', [run, lease, 'tiktok_comment', 'comment'])
        const res = (await row('SELECT public.aka_agent_engine_report_v1($1, $2, $3::jsonb, true, false) AS r', [run, lease, JSON.stringify([step(run)])])).r
        assert.equal(res.ok, true, JSON.stringify(res))
        out.responses.push({ ...res, run })
        if (res.next !== 'next_target') { out.end = res; break }
      }
      if (lease) await db.query('SELECT public.aka_agent_engine_release_v1($1, $2)', [ACC, lease])
      return out
    }
    const LOCK = `SELECT is_disable, disabled_error_code, round(extract(epoch FROM date_enable - disabled_at) / 60)::int AS minutes
      FROM public.auto_account_action_status WHERE account_id = $1 AND action_code = 'tiktok_comment'`
    const detail = async run => row(`SELECT d.status, d.log, d.counts_toward_limit FROM public.auto_campaign_details d
      JOIN public.auto_engine_outcomes o ON o.detail_id = d.id WHERE o.target_run_id = $1`, [run])
    const campaignState = async () => ({ ...(await row('SELECT status, note FROM public.auto_campaigns WHERE id = $1', [CAMP])),
      pending: (await row(`SELECT count(*)::int AS n FROM public.auto_campaign_input_data WHERE campaign_id = $1 AND status = 'chờ xử lý'`, [CAMP])).n })

    await check('chạy thật: comment bị ẩn → dòng "thất bại" câu TT14, tính lượt, data hoàn thành; công khai xen giữa thì chuỗi về 0', async () => {
      const r = await unit([HIDDEN, OK, HIDDEN, HIDDEN])
      assert.deepEqual(r.responses.map(x => [x.next, x.target.status, x.streak.count]),
        [['next_target', 'hoàn thành', 1], ['next_target', 'hoàn thành', 0], ['next_target', 'hoàn thành', 1], ['next_target', 'hoàn thành', 2]])
      const d = await detail(r.responses[0].run)
      assert.equal(d.status, 'thất bại')
      assert.match(d.log, /Comment bị TikTok ẩn/)
      assert.equal(d.counts_toward_limit, true)
      assert.equal((await row(LOCK, [ACC]))?.is_disable ?? false, false)
    })
    await check('chạy thật: data ẩn thứ 3 liền → tài khoản nghỉ Comment TikTok 6 giờ, kết thúc lượt; chiến dịch không dừng; lượt sau chờ với câu TT14', async () => {
      const r = await unit([HIDDEN, OK])
      assert.deepEqual(r.responses.map(x => [x.next, x.streak.count, x.campaign.effect]), [['end_unit', 3, 'none']])
      const lock = await row(LOCK, [ACC])
      assert.deepEqual([lock.is_disable, lock.disabled_error_code, lock.minutes], [true, V.CODE, 360])
      const next = await unit([OK])
      assert.deepEqual([next.responses.length, next.end.status, next.end.wait?.errorCode], [0, 'wait', V.CODE])
      const s = await campaignState()
      assert.equal(s.status, 'chờ xử lý')
      assert.match(s.note, /^⏳ Comment bị TikTok ẩn, chạy tiếp (lúc \d\d:\d\d \d\d\/\d\d|vào ngày \d\d\/\d\d) \(TT14\)$/)
      assert.equal(s.pending, 5)
    })

    await db.query(ROLLBACK)
    await check('bản gỡ: mã TT14 + chính sách tắt, không xoá; gỡ lần hai bị từ chối', async () => {
      assert.deepEqual(await row(`SELECT is_active FROM public.auto_error WHERE error_code = $1`, [V.CODE]), { is_active: false })
      assert.deepEqual(await row(`SELECT bool_or(is_active) AS a FROM public.auto_outcome_policies WHERE error_code = $1`, [V.CODE]), { a: false })
      await rejects(ROLLBACK, /Gỡ V793: chưa có mã TT14/)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
  console.log(`\n${passed} đạt, ${failed} hỏng`)
  process.exit(failed ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(1) })
