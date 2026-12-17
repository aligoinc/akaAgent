// LC_ALL=C CHAT_REPO=/path/to/akaAgentChatApi node scripts/run-priority/v807-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { ROOT, startCluster, buildFixture } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const sql = name => fs.readFileSync(ROOT + '/migrations/' + name + '.sql', 'utf8')
const original = ['532953944687fe2ee6a50612f97418ec', '5e2c0fdaee6a786a05e3724fa2ea35e4', 'ff51612553bd6ded6cdc94b464a798c7']
const signatures = ['public.create_control_campaign_v2(bigint,bigint,text,jsonb,jsonb,text)',
  'public.update_control_campaign_atomic(bigint,bigint,bigint,timestamp with time zone,jsonb,jsonb,boolean,text,integer,jsonb)',
  'private.aka_agent_account_campaign_load_core(bigint,bigint,bigint[],bigint)']
const hashes = async db => (await db.query('SELECT md5(pg_get_functiondef(to_regprocedure(sig))) hash FROM unnest($1::text[]) sig', [signatures])).rows.map(r => r.hash)

async function fixture(db) {
  await buildFixture(db, [])
  await require('../fixtures/campaign-parallel-run/setup.cjs').installLive(db, [], {
    skip: Object.keys(require('../build-v670-sql.cjs').defs), ledger: false
  })
  for (const part of [1, 2]) await db.query(sql('migration_v670_campaign_parallel_run_p' + part))
  const v670 = sql('migration_v670_campaign_parallel_run_p3')
  await db.query(v670.slice(v670.indexOf('CREATE OR REPLACE FUNCTION public.create_control_campaign_v2'),
    v670.indexOf('CREATE OR REPLACE FUNCTION public.aka_agent_engine_parallel_wait_v1')))
  await db.query(`
    CREATE FUNCTION private.aka_agent_desktop_data_context() RETURNS TABLE(staff_id bigint,organization_id bigint,system_admin boolean)
      LANGUAGE sql STABLE AS $$ SELECT 7::bigint,9::bigint,false WHERE current_setting('role')='aka_agent_desktop' $$;
    CREATE FUNCTION public.aka_agent_lock_campaign_input_serialization(bigint) RETURNS void LANGUAGE sql AS $$ SELECT $$;
    CREATE SCHEMA supabase_migrations;
    CREATE TABLE supabase_migrations.schema_migrations(name text PRIMARY KEY);
    CREATE TABLE public.org_staff(id bigint PRIMARY KEY, organization_id bigint, is_admin_akabiz boolean, is_active boolean, deleted_at timestamptz);
    INSERT INTO public.org_staff VALUES (7,9,false,true,NULL),(8,9,true,true,NULL);
    INSERT INTO public.auto_accounts(id,staff_id,organization_id,name,is_active,is_zalo_server,is_zalo_show_web,flatform_type)
      OVERRIDING SYSTEM VALUE VALUES (11,7,9,'Mẫu',true,false,false,'zalo'),(12,7,9,'Mẫu',true,false,false,'sms'),(13,8,9,'Mẫu',true,false,false,'zalo');
  `)
  await db.query(sql('migration_v806_account_campaign_load'))
  assert.deepEqual(await hashes(db), original)
  console.log('PG17 · MD5 nguồn khớp trước khi vá', await hashes(db))
}
async function run() {
  const cluster = startCluster({ port: 55806, label: 'v807-' })
  const db = await cluster.connect()
  try {
    await fixture(db)
    const p3 = sql('migration_v807_run_priority_p3')
    await db.query(sql('migration_v807_run_priority_p1'))
    await db.query(sql('migration_v807_run_priority_p2_index'))
    await assert.rejects(db.query(p3), /V807 cần/)
    await db.query('ROLLBACK')
    await db.query("INSERT INTO supabase_migrations.schema_migrations VALUES ('migration_v806_account_campaign_load'),('migration_v807_run_priority_p1')")
    for (const sig of signatures) {
      await db.query('BEGIN')
      await db.query('ALTER FUNCTION ' + sig + " SET statement_timeout TO '11s'")
      await assert.rejects(db.query(p3), /V807 sai md5 nguồn/)
      await db.query('ROLLBACK')
      assert.deepEqual(await hashes(db), original)
    }
    console.log('PASS từ chối khi thiếu sổ hoặc một trong ba hàm sai MD5 trước vá')
    await db.query(p3.replace(/COMMIT;\s*$/, 'ROLLBACK;'))
    assert.deepEqual(await hashes(db), original)
    await db.query(p3)
    console.log('MD5 đích', await hashes(db), (await db.query("SELECT proname,md5(pg_get_functiondef(oid)) FROM pg_proc WHERE proname LIKE '%run_priority%'")).rows)
    const value = async (expr, args = []) => (await db.query('SELECT ' + expr + ' AS result', args)).rows[0].result
    const read = (staff = 7, ids = [11]) => value('public.aka_agent_control_account_campaign_load($1,9,$2)', [staff, ids])
    const audience = mode => db.query("UPDATE auto_system_settings SET value=$1 WHERE key='campaign.run_priority'", [JSON.stringify({ audience: mode })])
    const mk = async (name, patch = {}) => Number((await value("public.create_control_campaign_v2(7,9,$1,$2)", [name,
      { name, actionId: 'zalo_message_phone', accountId: 11, ...patch }])).campaign_id)
    const edit = (id, patch) => value('public.update_control_campaign_atomic(7,9,$1,(SELECT updated_at FROM auto_campaigns WHERE id=$1),$2)', [id, patch])
    const priority = id => value('(SELECT run_priority FROM auto_campaigns WHERE id=$1)', [id])
    const quick = (id, p, staff = 7) => value('public.aka_agent_control_set_campaign_run_priority($1,9,$2,$3::smallint)', [staff, id, p])
    const before = await mk('Cũ')
    assert.equal(await priority(before), 0)
    assert.equal((await read()).runPriorityEnabled, false)
    await assert.rejects(quick(before, 1), /run_priority_disabled/)
    await audience('admin_akabiz')
    assert.equal((await read()).runPriorityEnabled, false)
    assert.equal((await read(8, [])).runPriorityEnabled, true)
    await audience('all')
    assert.equal((await read()).runPriorityEnabled, true)
    const id = await mk('Cao', { runPriority: 1, parallelRunEnabled: true })
    assert.equal(await priority(id), 1)
    await db.query("UPDATE auto_campaigns SET status='tạm dừng' WHERE id=$1", [id])
    assert.equal((await edit(id, { name: 'Giữ' })).updated, true)
    assert.equal(await priority(id), 1)
    assert.equal((await edit(id, { runPriority: -1 })).updated, true)
    assert.equal(await priority(id), -1)
    const load = await read()
    assert.deepEqual(load.priorityCampaigns, [{ id, runPriority: -1 }])
    assert.equal(load.accounts[0].campaigns.find(c => c.id === id).runPriority, -1)
    await db.query('SET ROLE aka_agent_desktop')
    assert.deepEqual((await value('public.aka_agent_desktop_account_campaign_load(ARRAY[11])')).priorityCampaigns, load.priorityCampaigns)
    await assert.rejects(quick(id, 1), { code: '42501' })
    await db.query('RESET ROLE')
    await db.query("UPDATE auto_campaigns SET status='đang chạy' WHERE id=$1", [id])
    assert.equal((await edit(id, { runPriority: 1 })).reason, 'campaign_running')
    const snapshot = async () => (await db.query("SELECT to_jsonb(c)-'updated_at'-'run_priority' AS row FROM auto_campaigns c WHERE id=$1", [id])).rows[0].row
    const row = await snapshot()
    await db.query('SET ROLE service_role')
    assert.deepEqual(await quick(id, 1), { campaignId: id, runPriority: 1 })
    await db.query('RESET ROLE')
    assert.deepEqual(await snapshot(), row)
    assert.equal(await priority(id), 1)
    await assert.rejects(quick(id, 2), /invalid_run_priority/)
    await assert.rejects(quick(id, 1, 8), /campaign_not_found/)
    await assert.rejects(db.query('UPDATE auto_campaigns SET run_priority=2 WHERE id=$1', [id]), { code: '23514' })
    for (const actionId of ['sms_send', 'voice_call']) {
      const sms = await mk(actionId, { actionId, accountId: 12, runPriority: -1 })
      assert.equal(await priority(sms), 0)
      assert.equal((await edit(sms, { runPriority: 1 })).updated, true)
      assert.equal(await priority(sms), 0)
      await assert.rejects(quick(sms, 1), /invalid_run_priority/)
    }
    await db.query("UPDATE auto_campaigns SET is_delete=true WHERE id=$1", [id])
    await assert.rejects(quick(id, 0), /campaign_not_found/)
    assert.deepEqual((await read()).priorityCampaigns, [])
    await assert.rejects(db.query('UPDATE auto_campaigns SET run_priority=2 WHERE id=$1',[before]), { code:'23514' })
    await db.query(`
      INSERT INTO public.auto_campaigns(staff_id,organization_id,account_id,action_id,name,status,is_delete,run_priority)
      SELECT 7,9,11,'zalo_message_phone','Mẫu','tạm dừng',false,CASE WHEN i%2=0 THEN 1 ELSE -1 END
      FROM generate_series(1,2001) i
    `)
    const many = (await read(7, [])).priorityCampaigns
    assert.equal(many.length, 2000)
    assert(many.every((c, i) => (i === 0 || c.id > many[i-1].id) && Math.abs(c.runPriority) === 1))
    assert.deepEqual((await read(8, [])).priorityCampaigns, [])
    console.log('PASS CHECK, hơn 2.000 chiến dịch, thứ tự theo id, lọc nhân viên')
    await db.query(sql('rollback_v807_run_priority'))
    assert.deepEqual(await hashes(db), original)
    assert.equal((await read()).runPriorityEnabled, false)
    assert.equal(await value("to_regclass('public.idx_auto_campaigns_run_priority')"), null)
    console.log('V807 OK · tạo, sửa, ứng dụng cũ, đổi nhanh, SMS/voice, quyền, cài đặt, rollback')
  } finally { await db.end(); cluster.stop() }
}
run().catch(e => { console.error(e); process.exitCode = 1 })
