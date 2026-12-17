// LC_ALL=C CHAT_REPO=/path/to/akaAgentChatApi node scripts/account-campaign-load/v806-smoke.cjs
// Chỉ dùng cụm PG17 riêng của fixture, không đọc chuỗi kết nối bên ngoài.
'use strict'
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { ROOT, buildFixture, startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')

const sql = name => readFileSync(join(ROOT, 'migrations', name + '.sql'), 'utf8')
const apply = sql('migration_v806_account_campaign_load')
const rollback = sql('rollback_v806_account_campaign_load')
const control = 'public.aka_agent_control_account_campaign_load'
const desktop = 'public.aka_agent_desktop_account_campaign_load'
const core = 'private.aka_agent_account_campaign_load_core'
const signatures = [core + '(bigint,bigint,bigint[],bigint)', control + '(bigint,bigint,bigint[],bigint)', desktop + '(bigint[],bigint)']

async function seed(db) {
  await buildFixture(db, [])
  // Ảnh chụp có trước V670. Dựng đúng hai phần đã có của "Chạy cùng lúc".
  for (const part of [1, 2]) await db.query(sql('migration_v670_campaign_parallel_run_p' + part))
  await db.query(`
    CREATE FUNCTION private.aka_agent_desktop_data_context()
    RETURNS TABLE(staff_id bigint, organization_id bigint, system_admin boolean) LANGUAGE sql STABLE AS $$
      SELECT 7::bigint, 9::bigint, false WHERE current_setting('role') = 'aka_agent_desktop'
        AND current_setting('fixture.logged_in', true) = 'yes'
    $$;
    SET timezone = 'America/Los_Angeles';
    INSERT INTO public.auto_accounts(id, staff_id, organization_id, name, is_zalo_server, is_delete)
    OVERRIDING SYSTEM VALUE SELECT id, CASE WHEN id = 17 THEN 8 ELSE 7 END,
      CASE WHEN id = 18 THEN 10 ELSE 9 END, 'Mẫu', false, id = 19 FROM generate_series(11,19) id;

    WITH dates AS (SELECT date_trunc('day', now(), 'Asia/Ho_Chi_Minh') AS midnight)
    INSERT INTO public.auto_campaigns(id, staff_id, organization_id, account_id, secondary_account_id,
      name, status, schedule_type, schedule_end_date, schedule, action_id, parallel_run_enabled, is_delete)
    OVERRIDING SYSTEM VALUE
    SELECT id, CASE WHEN id = 20 THEN 8 ELSE 7 END, CASE WHEN id = 21 THEN 10 ELSE 9 END,
      nick, secondary, 'Mẫu ' || id, status, recurrence, midnight + ends * interval '1 second',
      '2026-12-01T00:00:00Z'::timestamptz + hours * interval '1 hour',
      CASE WHEN id = 3 THEN 'zalo_add_group_member' ELSE 'zalo_message_phone' END, id = 2, id = 9
    FROM dates CROSS JOIN (VALUES
      (1, 11, 12, 'đang chạy', 'daily', NULL, 12),
      (2, 11, 12, 'chờ xử lý', 'daily', NULL, 4),
      (3, 11, NULL, 'chờ xử lý', 'daily', NULL, 2),
      (4, 11, NULL, 'chờ xử lý', 'daily', NULL, 2),
      (5, 11, NULL, 'hoàn thành', 'weekly', 0, 3),
      (6, 11, NULL, 'tạm dừng', 'daily', NULL, 1),
      (7, 11, NULL, 'lỗi', 'daily', NULL, 2),
      (8, 11, NULL, 'hoàn thành', 'daily', NULL, 1),
      (9, 11, 12, 'đang chạy', 'daily', NULL, 1),
      (10, 13, NULL, 'hoàn thành', 'weekly', -1, 1),
      (11, 13, NULL, 'hoàn thành', 'monthly', -1, 1),
      (12, 14, NULL, 'hoàn thành', 'monthly', 0, 2),
      (13, 14, NULL, 'hoàn thành', 'weekly', NULL, 1),
      (14, 14, NULL, 'hoàn thành', 'monthly', 86400, 3),
      (15, 14, NULL, 'hoàn thành', 'weekly', 86400, 4),
      (16, 15, NULL, 'lỗi', 'daily', NULL, NULL),
      (17, 15, 14, 'tạm dừng', 'daily', NULL, 1),
      (20, 11, 12, 'đang chạy', 'daily', NULL, 1),
      (21, 11, 12, 'đang chạy', 'daily', NULL, 1)
    ) AS fixture(id, nick, secondary, status, recurrence, ends, hours)
  `)
}

async function verify(db) {
  const value = async (text, args) => (await db.query('SELECT ' + text + ' AS result', args)).rows[0].result
  const read = (ids, exclude = null) => value(control + '(7, 9, $1, $2)', [ids, exclude])
  const readDesktop = (ids, exclude = null) => value(desktop + '($1, $2)', [ids, exclude])
  for (const role of ['anon', 'authenticated', 'aka_agent_chat_api', 'aka_agent_desktop', 'service_role']) {
    await db.query('SET ROLE ' + role)
    await assert.rejects(value(core + '(7, 9, ARRAY[11], NULL)'), { code: '42501' })
    if (role !== 'service_role') await assert.rejects(read([11]), { code: '42501' })
    if (role === 'aka_agent_desktop' || role === 'service_role') {
      await assert.rejects(readDesktop([11]), { code: '42501', message: 'account_campaign_load_identity_required' })
    } else {
      await assert.rejects(readDesktop([11]), { code: '42501' })
    }
    await db.query('RESET ROLE')
  }

  const ids = [19, 18, 17, 16, 15, 14, 13, 12, 11, 11, 999]
  await db.query('SET ROLE service_role')
  for (const input of [null, [], [17, 18, 19, 999]]) assert.deepEqual((await read(input)).accounts, [])
  const tooMany = { code: '22023', message: 'account_campaign_load_too_many_accounts' }
  await assert.rejects(read(Array(501).fill(11)), tooMany)
  const result = await value(control + '(7, 9, $1)', [ids])
  assert.match(result.generatedAt, /^\d{4}-\d\d-\d\dT.*(Z|\+00:00)$/)
  const { accounts, generatedAt, ...meta } = result
  assert.deepEqual(meta, { version: 1, runPriorityEnabled: false, priorityCampaigns: [] })
  assert.deepEqual(accounts.map(a => a.accountId), [11, 12, 13, 14, 15, 16])
  const [main, second, expired, periodic, paused, empty] = accounts
  const zero = { accountId: 16, running: 0, waiting: 0, betweenPeriods: 0, paused: 0, secondary: 0,
    byAction: [], campaigns: [], campaignsTotal: 0 }
  assert.deepEqual(empty, zero)
  assert.deepEqual(expired, { ...zero, accountId: 13 })
  assert.deepEqual({ ...main, campaigns: [] }, { ...zero, accountId: 11, running: 1, waiting: 3,
    paused: 2, betweenPeriods: 1, campaignsTotal: 7, byAction: [
      { actionId: 'zalo_add_group_member', active: 1, activeExclusive: 1 },
      { actionId: 'zalo_message_phone', active: 3, activeExclusive: 2 }
    ] })
  const campaignIds = row => row.campaigns.map(c => c.id)
  assert.deepEqual(campaignIds(main), [1, 3, 4, 2, 5])
  assert.deepEqual(main.campaigns[0], { id: 1, name: 'Mẫu 1', actionId: 'zalo_message_phone',
    status: 'đang chạy', schedule: '2026-12-01T12:00:00+00:00', role: 'primary', parallelRun: false, runPriority: 0 })
  assert.deepEqual({ ...second, campaigns: [] }, { ...zero, accountId: 12, secondary: 2, campaignsTotal: 2 })
  assert.deepEqual(campaignIds(second), [1, 2])
  assert.ok(second.campaigns.every(c => c.role === 'secondary' && c.runPriority === 0))
  assert.equal(second.campaigns[1].parallelRun, true)
  assert.equal(periodic.betweenPeriods, 4)
  assert.equal(periodic.secondary, 0) // Vai phụ tạm dừng chỉ có trong danh sách, không tính là đang bận.
  assert.equal(periodic.campaignsTotal, 5)
  assert.deepEqual(campaignIds(periodic), [13, 12, 14, 15, 17])
  assert.equal(periodic.campaigns[4].role, 'secondary')
  assert.equal(paused.paused, 2)
  assert.deepEqual(campaignIds(paused), [17, 16])
  assert.equal(paused.campaigns[1].schedule, null)
  const excluded = (await read(ids, 2)).accounts
  assert.equal(excluded[0].waiting, 2)
  assert.equal(excluded[0].campaignsTotal, 6)
  assert.deepEqual(campaignIds(excluded[0]), [1, 3, 4, 5, 6])
  assert.deepEqual(excluded[0].byAction[1], { actionId: 'zalo_message_phone', active: 2, activeExclusive: 2 })
  assert.equal(excluded[1].secondary, 1)
  assert.deepEqual(campaignIds(excluded[1]), [1])

  await db.query("RESET ROLE; SET ROLE aka_agent_desktop; SET fixture.logged_in = 'yes'")
  assert.deepEqual((await value(desktop + '($1)', [ids])).accounts, accounts)
  assert.deepEqual((await readDesktop(ids, 2)).accounts, excluded)
  assert.deepEqual((await readDesktop(null)).accounts, [])
  await assert.rejects(readDesktop(Array(501).fill(1)), tooMany)
  await db.query('RESET ROLE; RESET fixture.logged_in')
}

async function run() {
  const cluster = startCluster({ port: 55805, label: 'v806-' })
  try {
    const db = await cluster.connect()
    assert.ok(Number((await db.query('SHOW server_version_num')).rows[0].server_version_num) >= 170000)
    const absent = async () => assert.deepEqual((await db.query(
      'SELECT to_regprocedure(sig) AS id FROM unnest($1::text[]) sig', [signatures])).rows.map(r => r.id), [null, null, null])
    await seed(db)
    await absent()
    await db.query(apply.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    await absent()
    await db.query(apply)
    await verify(db)
    await assert.rejects(db.query(apply), /V806 đã có hàm/)
    await db.query('ROLLBACK')
    await db.query('BEGIN; ALTER FUNCTION ' + signatures[1] + " SET statement_timeout = '11s'")
    await assert.rejects(db.query(rollback.replace(/^BEGIN;/m, '')), /sai định nghĩa/)
    await db.query('ROLLBACK')
    await db.query(rollback)
    await absent()
    await db.query(apply)
    await verify(db)

    await db.query(`
      INSERT INTO public.auto_accounts(id, name, staff_id, organization_id, is_zalo_server)
      OVERRIDING SYSTEM VALUE SELECT id, 'Mẫu', 7, 9, false FROM generate_series(1000,1499) id;
      INSERT INTO public.auto_campaigns(id, name, staff_id, organization_id, account_id, status, action_id) OVERRIDING SYSTEM VALUE
      SELECT i + 100, 'Mẫu', 7, 9, 1000 + i % 500, 'chờ xử lý', 'zalo_message_phone' FROM generate_series(1,20000) i;
      ANALYZE public.auto_campaigns;
      SET ROLE service_role
    `)
    const started = performance.now()
    const large = (await db.query('SELECT ' + control + '(7,9,ARRAY(SELECT generate_series(1000,1499))) AS data')).rows[0].data
    assert.equal(large.accounts.length, 500)
    assert.ok(large.accounts.every(a => a.waiting === 40 && a.campaignsTotal === 40 && a.campaigns.length === 5))
    console.log('V806 PG17 OK · quyền, danh tính, phạm vi, lịch, kết quả, rollback và áp lại · 500 nick / 20.000 chiến dịch:',
      Math.round(performance.now() - started), 'ms')
    await db.end()
  } finally { cluster.stop() }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
