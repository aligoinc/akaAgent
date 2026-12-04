#!/usr/bin/env node
// V723: ngày kết thúc đồng bộ Nhóm data. Chạy trên PostgreSQL 17 dựng tạm (không chạm DB thật), bảng dựng theo cột live và
// thân 10 hàm production chụp chỉ đọc ngày 04/12/2026 (scripts/fixtures/data-group-sync-end/live-20261204.json).
// Hàm đẩy snapshot / quyền đọc nhóm / xác thực phiên là bản giả (ghi lại lời gọi).
//
//   CHAT_REPO=<akaAgentChatApi có node_modules/pg> LC_ALL=C node scripts/data-group-sync-end/v723-smoke.cjs
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { buildSchema } = require('./fixture-db.cjs')

const ROOT = path.resolve(__dirname, '../..')
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/migration_v723_data_group_sync_end.sql'), 'utf8')
const ROLLBACK = fs.readFileSync(path.join(ROOT, 'migrations/rollback_v723_data_group_sync_end.sql'), 'utf8')

let passed = 0
const results = []
async function step(name, fn) {
  try { await fn(); passed += 1; results.push(`PASS ${name}`) } catch (error) { results.push(`FAIL ${name}: ${error.message}`); throw error }
}

async function seed(db) {
  await db.query(`
    INSERT INTO public.org_staff (id, organization_id, is_active) VALUES (10, 1, true), (11, 1, false), (12, 1, true);
    INSERT INTO public.auto_accounts (id, staff_id, organization_id, flatform_type, name, is_delete)
      VALUES (100, 10, 1, 'facebook', 'fb A', false), (101, 11, 1, 'facebook', 'fb B', false), (102, 12, 1, 'facebook', 'fb C', false);
    INSERT INTO public.auto_account_contact_groups (id, staff_id, organization_id, purpose, is_delete, revision, name)
      VALUES (500, 10, 1, 'data_group', false, 3, 'Nhóm A'), (501, 11, 1, 'data_group', false, 1, 'Nhóm B'),
             (502, 12, 1, 'data_group', false, 1, 'Nhóm C')`)
}

// Chiến dịch Nhóm data + nguồn. data: số dòng "chờ xử lý".
async function makeCampaign(db, { id, staff = 10, account = 100, group = 500, status = 'chờ xử lý', source = 'active',
  stopReason = null, syncEnd = null, syncOnce = false, data = 0, endDate = null, name = `CD ${id}` }) {
  await db.query(`INSERT INTO public.auto_campaigns (id, staff_id, organization_id, account_id, data_target_source_mode, data_group_id,
      status, name, is_delete, schedule_end_date) VALUES ($1, $2, 1, $3, 'data_group', $4, $5, $6, false, $7)`,
  [id, staff, account, group, status, name, endDate])
  await db.query(`INSERT INTO public.auto_campaign_data_group_sources (campaign_id, group_id, staff_id, organization_id, status, stop_reason,
      stopped_at, sync_end_date, sync_once, baseline_revision, started_at)
    VALUES ($1, $2, $3, 1, $4, $5, CASE WHEN $4 = 'stopped' THEN now() END, $6, $7, 1, now())`,
  [id, group, staff, source, stopReason, syncEnd, syncOnce])
  for (let i = 0; i < data; i += 1) {
    await db.query(`INSERT INTO public.auto_campaign_input_data (campaign_id, status, is_delete) VALUES ($1, 'chờ xử lý', false)`, [id])
  }
}

const vnToday = async db => (await db.query(`SELECT private.aka_agent_vn_today()::text AS d`)).rows[0].d
const source = async (db, campaign) => (await db.query(`SELECT status, stop_reason, sync_end_date::text, sync_once FROM public.auto_campaign_data_group_sources WHERE campaign_id = $1`, [campaign])).rows[0]
const campaignStatus = async (db, id) => (await db.query(`SELECT status FROM public.auto_campaigns WHERE id = $1`, [id])).rows[0].status
const logs = async (db, id) => (await db.query(`SELECT log FROM public.auto_campaign_logs WHERE campaign_id = $1 ORDER BY id`, [id])).rows.map(r => r.log)
async function setSync(db, id, enabled, date, initial, { staff = 10, req = `r-${id}-${Date.now()}-${Math.random()}` } = {}) {
  return (await db.query(`SELECT public.aka_agent_set_campaign_data_group_sync($1, 1, $2, $3, $4::date, $5, $6) AS r`,
    [staff, id, enabled, date, initial, req])).rows[0].r
}
async function rejects(promise, code) {
  await assert.rejects(promise, error => { assert.match(error.message, new RegExp(code)); return true })
}

async function main() {
  const cluster = startCluster({ port: 55723, label: 'aka-v723-' })
  const db = await cluster.connect()
  const other = await cluster.connect()
  try {
    await buildSchema(db)
    await seed(db)

    await step('apply V723 trên schema dựng theo production', async () => {
      await db.query(MIGRATION)
      const job = await db.query(`SELECT schedule, command FROM cron.job WHERE jobname = 'aka-agent-data-group-sync-end'`)
      assert.equal(job.rows[0].schedule, '* * * * *')
      assert.match(job.rows[0].command, /aka_agent_data_group_sync_end_run\(200, 20000\)/)
    })
    await step('apply lại bị từ chối', async () => {
      await rejects(db.query(MIGRATION), 'đã có cột')
      await db.query('ROLLBACK').catch(() => {})
    })
    await step('quyền: anon / authenticated không gọi được, Desktop chỉ gọi bản 9 tham số', async () => {
      const acl = await db.query(`SELECT p.oid::regprocedure::text AS sig, p.proacl::text AS acl FROM pg_proc p
        WHERE p.proname = 'aka_agent_set_campaign_data_group_sync' ORDER BY 1`)
      const core = acl.rows.find(r => r.sig.endsWith('boolean,text)'))
      const wrapper = acl.rows.find(r => r.sig.endsWith('text,text)'))
      assert.ok(core && wrapper)
      assert.doesNotMatch(core.acl, /anon|authenticated|aka_agent_desktop|[{,]=X\//)
      assert.match(core.acl, /service_role=X/)
      assert.match(wrapper.acl, /aka_agent_desktop=X/)
      assert.doesNotMatch(wrapper.acl, /anon|authenticated|[{,]=X\//)
    })

    const today = await vnToday(db)
    const plus = async days => (await db.query(`SELECT (private.aka_agent_vn_today() + $1::int)::text AS d`, [days])).rows[0].d

    await step('tích lần đầu: lưu ngày, nguồn giữ nguyên trạng thái', async () => {
      await makeCampaign(db, { id: 1001 })
      const end = await plus(30)
      const r = await setSync(db, 1001, true, end, true)
      assert.equal(r.sync_end_date, end)
      assert.equal(r.sync_once, false)
      assert.equal(r.status, 'active')
    })
    await step('kiểm ngày: thiếu / đã qua / quá 365 ngày; hôm nay và đúng +365 được', async () => {
      await rejects(setSync(db, 1001, true, null, true), 'data_group_sync_end_date_required')
      await rejects(setSync(db, 1001, true, await plus(-1), true), 'data_group_sync_end_date_past')
      await rejects(setSync(db, 1001, true, await plus(366), true), 'data_group_sync_end_date_too_far')
      assert.equal((await setSync(db, 1001, true, today, false)).sync_end_date, today)
      assert.equal((await setSync(db, 1001, true, await plus(365), false)).sync_end_date, await plus(365))
    })
    await step('không so với ngày kết thúc của chiến dịch (câu 11)', async () => {
      await makeCampaign(db, { id: 1002, endDate: await plus(5) })
      assert.equal((await setSync(db, 1002, true, await plus(200), true)).sync_end_date, await plus(200))
    })
    await step('chiến dịch đã hết ngày kết thúc: từ chối', async () => {
      await makeCampaign(db, { id: 1003 })
      await db.query(`UPDATE public.auto_campaign_data_group_sources SET status = 'active' WHERE campaign_id = 1003`)
      await db.query(`UPDATE public.auto_campaigns SET schedule_end_date = now() - interval '1 minute' WHERE id = 1003`)
      await rejects(setSync(db, 1003, true, await plus(3), false), 'data_group_campaign_terminal')
    })
    await step('bỏ tích lần đầu, không có việc đẩy nền: dừng ngay (sync_once)', async () => {
      await makeCampaign(db, { id: 1004, data: 3 })
      const r = await setSync(db, 1004, false, null, true)
      assert.equal(r.status, 'stopped')
      assert.equal(r.stop_reason, 'sync_once')
      assert.equal(r.sync_once, true)
      assert.equal(await campaignStatus(db, 1004), 'chờ xử lý')
    })
    await step('bỏ tích lần đầu khi nhóm còn việc đẩy nền: chờ, job chỉ dừng khi việc đẩy xong', async () => {
      await makeCampaign(db, { id: 1005, group: 502, staff: 12, account: 102, data: 2 })
      await db.query(`INSERT INTO private.auto_data_group_route_jobs (kind, group_id, status) VALUES ('baseline', 502, 'running')`)
      const r = await setSync(db, 1005, false, null, true, { staff: 12 })
      assert.equal(r.status, 'active')
      assert.equal(r.sync_once, true)
      await db.query(`CALL private.aka_agent_data_group_sync_end_run(200, 20000)`)
      assert.equal((await source(db, 1005)).status, 'active')
      await db.query(`UPDATE private.auto_data_group_route_jobs SET status = 'done' WHERE group_id = 502`)
      await db.query(`CALL private.aka_agent_data_group_sync_end_run(200, 20000)`)
      const s = await source(db, 1005)
      assert.equal(s.status, 'stopped')
      assert.equal(s.stop_reason, 'sync_once')
      assert.equal(await campaignStatus(db, 1005), 'chờ xử lý', 'còn data thì chạy tiếp')
      assert.deepEqual(await logs(db, 1005), [], 'chỉ lấy một lần thì không ghi dòng hết ngày')
    })
    await step('form Sửa bỏ tích: dừng nhận ngay như nút Dừng (manual_stop)', async () => {
      const r = await setSync(db, 1001, false, null, false)
      assert.equal(r.status, 'stopped')
      assert.equal(r.stop_reason, 'manual_stop')
    })
    await step('form Sửa / hộp bật lại tích với nguồn đã dừng: bật lại, nạp lại nhóm, mở lại chiến dịch đã hoàn thành', async () => {
      await db.query(`UPDATE public.auto_campaigns SET status = 'hoàn thành' WHERE id = 1001`)
      await db.query(`UPDATE public.auto_campaign_data_group_sources SET status = 'stopped' WHERE campaign_id = 1001`)
      const before = (await db.query(`SELECT count(*)::int n FROM public.test_calls WHERE fn = 'route_group_snapshot'`)).rows[0].n
      const end = await plus(10)
      const r = await setSync(db, 1001, true, end, false)
      assert.equal(r.status, 'active')
      assert.equal(r.sync_end_date, end, 'trigger không đè ngày khách vừa chọn')
      assert.equal(await campaignStatus(db, 1001), 'chờ xử lý')
      const after = (await db.query(`SELECT count(*)::int n FROM public.test_calls WHERE fn = 'route_group_snapshot'`)).rows[0].n
      assert.equal(after, before + 1)
    })
    await step('app cũ bật lại nguồn hết ngày: tự đặt hôm nay + 30; nguồn chưa có mốc thì giữ NULL', async () => {
      await makeCampaign(db, { id: 1006, source: 'stopped', stopReason: 'sync_ended', syncEnd: await plus(-3) })
      await db.query(`SELECT public.aka_agent_reactivate_campaign_data_group_source(10, 1, 1006, 'old-app-1006', NULL)`)
      let s = await source(db, 1006)
      assert.equal(s.status, 'active')
      assert.equal(s.sync_end_date, await plus(30))
      await makeCampaign(db, { id: 1007, source: 'stopped', stopReason: 'sync_once', syncOnce: true })
      await db.query(`SELECT public.aka_agent_reactivate_campaign_data_group_source(10, 1, 1007, 'old-app-1007', NULL)`)
      s = await source(db, 1007)
      assert.equal(s.sync_once, false)
      assert.equal(s.sync_end_date, await plus(30))
      await makeCampaign(db, { id: 1008, source: 'stopped', stopReason: 'manual_stop' })
      await db.query(`SELECT public.aka_agent_reactivate_campaign_data_group_source(10, 1, 1008, 'old-app-1008', NULL)`)
      s = await source(db, 1008)
      assert.equal(s.status, 'active')
      assert.equal(s.sync_end_date, null)
    })
    await step('service_role cập nhật thẳng bảng nguồn cũng qua trigger bật lại', async () => {
      await makeCampaign(db, { id: 1009, source: 'stopped', stopReason: 'sync_ended', syncEnd: await plus(-4) })
      await db.query(`GRANT USAGE ON SCHEMA public TO service_role; GRANT SELECT, UPDATE ON public.auto_campaign_data_group_sources TO service_role`)
      await db.query('BEGIN')
      await db.query('SET LOCAL ROLE service_role')
      await db.query(`UPDATE public.auto_campaign_data_group_sources SET status = 'active' WHERE campaign_id = 1009`)
      await db.query('COMMIT')
      assert.equal((await source(db, 1009)).sync_end_date, await plus(30))
    })
    await step('job: hết ngày còn data → dừng nguồn + dòng lịch sử, chiến dịch chạy tiếp', async () => {
      await makeCampaign(db, { id: 1010, syncEnd: await plus(-1), data: 2, name: 'Chiến dịch X' })
      await db.query(`CALL private.aka_agent_data_group_sync_end_run(200, 20000)`)
      const s = await source(db, 1010)
      assert.equal(s.status, 'stopped')
      assert.equal(s.stop_reason, 'sync_ended')
      assert.equal(await campaignStatus(db, 1010), 'chờ xử lý')
      const lines = await logs(db, 1010)
      assert.equal(lines.length, 1)
      const [d, m, y] = (await plus(-1)).split('-').reverse()
      assert.match(lines[0], new RegExp(`^\\d{2}:\\d{2}:\\d{2} \\d{2}/\\d{2}/\\d{4} - fb A - Chiến dịch X - ⏹ Đã dừng nhận data mới từ Nhóm data \\(hết ngày đồng bộ ${d}/${m}/${y}\\)$`))
    })
    await step('job: hết ngày, hết data → hoàn thành + dòng ✅', async () => {
      await makeCampaign(db, { id: 1011, syncEnd: await plus(-2), name: 'Chiến dịch Y' })
      await db.query(`CALL private.aka_agent_data_group_sync_end_run(200, 20000)`)
      assert.equal(await campaignStatus(db, 1011), 'hoàn thành')
      const lines = await logs(db, 1011)
      assert.equal(lines.length, 2)
      assert.match(lines[1], / - fb A - Chiến dịch Y - ✅ Hoàn thành chiến dịch$/)
    })
    await step('job: ngày đồng bộ là hôm nay thì chưa dừng; chiến dịch tạm dừng hết ngày thì dừng nguồn, giữ tạm dừng', async () => {
      await makeCampaign(db, { id: 1012, syncEnd: today })
      await makeCampaign(db, { id: 1013, syncEnd: await plus(-1), status: 'tạm dừng' })
      await db.query(`CALL private.aka_agent_data_group_sync_end_run(200, 20000)`)
      assert.equal((await source(db, 1012)).status, 'active')
      assert.equal((await source(db, 1013)).status, 'stopped')
      assert.equal(await campaignStatus(db, 1013), 'tạm dừng')
    })
    await step('job phần 2: nguồn đã dừng (lý do bất kỳ), hết data, còn "chờ xử lý" → hoàn thành; nhân viên đã khoá thì bỏ qua', async () => {
      await makeCampaign(db, { id: 1020, source: 'stopped', stopReason: 'group_deleted' })
      await makeCampaign(db, { id: 1021, source: 'stopped', stopReason: 'manual_stop', data: 1 })
      await makeCampaign(db, { id: 1022, staff: 11, account: 101, group: 501, source: 'stopped', stopReason: 'manual_stop' })
      await db.query(`CALL private.aka_agent_data_group_sync_end_run(200, 20000)`)
      assert.equal(await campaignStatus(db, 1020), 'hoàn thành')
      assert.equal(await campaignStatus(db, 1021), 'chờ xử lý', 'còn data thì để chạy')
      assert.equal(await campaignStatus(db, 1022), 'chờ xử lý', 'nhân viên đã khoá: không đụng')
    })
    await step('job bỏ qua chiến dịch đang bị khoá dòng, không treo, lượt sau làm', async () => {
      await makeCampaign(db, { id: 1030, syncEnd: await plus(-1) })
      await other.query('BEGIN')
      await other.query(`SELECT 1 FROM public.auto_campaigns WHERE id = 1030 FOR UPDATE`)
      const t0 = Date.now()
      await db.query(`CALL private.aka_agent_data_group_sync_end_run(200, 20000)`)
      assert.ok(Date.now() - t0 < 5000)
      assert.equal((await source(db, 1030)).status, 'active')
      await other.query('ROLLBACK')
      await db.query(`CALL private.aka_agent_data_group_sync_end_run(200, 20000)`)
      assert.equal((await source(db, 1030)).status, 'stopped')
      assert.equal(await campaignStatus(db, 1030), 'hoàn thành')
    })
    await step('bản 9 tham số: phiên Desktop đúng nhân viên gọi được, nhân viên khác bị chặn', async () => {
      await makeCampaign(db, { id: 1040 })
      const end7 = await plus(7)
      await db.query(`GRANT USAGE ON SCHEMA private TO aka_agent_desktop`)
      await db.query('BEGIN')
      await db.query(`SET LOCAL ROLE aka_agent_desktop`)
      await db.query(`SELECT set_config('test.staff', '10', true)`)
      const ok = (await db.query(`SELECT public.aka_agent_set_campaign_data_group_sync(10, 1, 1040, true, $1::date, true, 'w-1040', NULL, NULL) AS r`, [end7])).rows[0].r
      assert.equal(ok.sync_end_date, end7)
      await db.query('ROLLBACK')
      await db.query('BEGIN')
      await db.query(`SET LOCAL ROLE aka_agent_desktop`)
      await db.query(`SELECT set_config('test.staff', '12', true)`)
      await rejects(db.query(`SELECT public.aka_agent_set_campaign_data_group_sync(10, 1, 1040, true, $1::date, true, 'w-1040b', NULL, NULL)`, [end7]), 'desktop_staff_scope_denied')
      await db.query('ROLLBACK')
      await db.query('BEGIN')
      await db.query(`SET LOCAL ROLE aka_agent_desktop`)
      await rejects(db.query(`SELECT public.aka_agent_set_campaign_data_group_sync(10, 1, 1040, true, CURRENT_DATE, true, 'w-1040c')`), 'permission denied')
      await db.query('ROLLBACK')
    })
    await step('gỡ V723 sạch, apply lại được', async () => {
      await db.query(ROLLBACK)
      const left = await db.query(`SELECT
        (SELECT count(*) FROM information_schema.columns WHERE table_name = 'auto_campaign_data_group_sources' AND column_name IN ('sync_end_date','sync_once'))::int AS cols,
        (SELECT count(*) FROM pg_proc WHERE proname IN ('aka_agent_set_campaign_data_group_sync','aka_agent_data_group_sync_end_run','aka_agent_vn_today','aka_agent_data_group_route_pending','aka_agent_data_group_source_sync_reopen','aka_agent_data_group_sync_log_prefix'))::int AS fns,
        (SELECT count(*) FROM cron.job WHERE jobname = 'aka-agent-data-group-sync-end')::int AS jobs,
        (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_aka_agent_data_group_source_sync_reopen')::int AS trg`)
      assert.deepEqual(left.rows[0], { cols: 0, fns: 0, jobs: 0, trg: 0 })
      await db.query(MIGRATION)
    })
    await step('sổ migration đã có V723 thì preflight từ chối', async () => {
      await db.query(ROLLBACK)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204000000', 'migration_v723_data_group_sync_end')`)
      await rejects(db.query(MIGRATION), 'không chạy lại')
      await db.query('ROLLBACK').catch(() => {})
    })
  } finally {
    for (const line of results) console.log(line)
    console.log(`${passed}/${results.length} bước đạt`)
    await other.end().catch(() => {})
    await db.end().catch(() => {})
    cluster.stop()
  }
}

main().catch(error => { console.error(error); process.exit(1) })
