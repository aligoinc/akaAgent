#!/usr/bin/env node
// LC_ALL=C CHAT_REPO=<akaAgentChatApi> node scripts/tiktok-search/v805-smoke.cjs
// PG17 cục bộ. Dựng như v800-smoke (Nhóm data V778, V758 / V782 / V793 / V800 / V803), rồi nạp thân production đọc 17/12
// (.handoff/v805-functions, cùng .handoff/prod-functions của V800; cả hai không vào git). Không chạm DB thật.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const V = require('../build-v805-sql.cjs')
const V800 = require('../build-v800-sql.cjs')
const read = file => fs.readFileSync(path.join(__dirname, '..', '..', 'migrations', file + '.sql'), 'utf8')
const sql = Object.fromEntries(Object.entries(V.NAMES).map(([key, name]) => {
  assert.equal(read(name), V.sql[key], name)
  return [key, read(name)]
}))
const one = async (db, text, params) => (await db.query(text, params)).rows[0]
const value = async (db, text, params) => Object.values(await one(db, text, params))[0]
const rejects = async (db, text, re) => {
  try { await assert.rejects(db.query(text), re) } finally { await db.query('ROLLBACK') }
}
const pass = name => console.log('PASS', name)
const trial = key => sql[key].replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '')

// Bài kiểm V800 dựng DB tới hết V800 p3 và V803. Mượn nguyên phần dựng của nó (không chạy các bước kiểm của V800).
async function base(db) {
  const smoke = fs.readFileSync(path.join(__dirname, '../tiktok-message/v800-smoke.cjs'), 'utf8')
  const baseSource = smoke.match(/async function base\(db\) \{[\s\S]*?\n\}\n/)[0]
  const build = new Function('require', 'assert', 'fs', 'path', 'read', 'one', 'V', '__dirname',
    `const { buildSchema } = require('../tiktok/data-group-db.cjs'); ${baseSource}; return base`)
  const v800Base = build(rel => require(path.join(__dirname, '../tiktok-message', rel)), assert, fs, path, read, one, V800,
    path.join(__dirname, '../tiktok-message'))
  await v800Base(db)
  for (const key of ['p1', 'p2', 'p3']) await db.query(V800.sql[key])
  await db.query(read('migration_v803_tiktok_message_texts'))
  // Thân production 17/12 (sau V800 / V803 / V804). Mười hàm Nhóm data / kết thúc lượt phải trùng bản V800 đã vá, report_v1 nạp mới.
  await db.query('SET check_function_bodies = off')
  for (const f of V.patches) {
    const live = await value(db, 'SELECT (SELECT md5(pg_get_functiondef(oid)) FROM pg_proc WHERE oid = to_regprocedure($1)) AS m', [f.sig])
    if (live !== f.md5) {
      assert.ok(f.sig.includes('aka_agent_engine_report_v1'), `${f.sig}: fixture ${live} khác production ${f.md5}`)
      await db.query(f.body)
      await db.query(`REVOKE ALL ON FUNCTION ${f.sig} FROM PUBLIC, anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api`)
      for (const [, role] of f.rights.acl.matchAll(/(\w+)=X\/postgres/g)) {
        if (role !== f.rights.owner) await db.query(`GRANT EXECUTE ON FUNCTION ${f.sig} TO ${role}`)
      }
    }
    assert.deepEqual(await one(db, `SELECT pg_get_userbyid(proowner) AS owner, proacl::text AS acl, prosecdef AS security_definer,
      proconfig AS config, $1::text AS sig FROM pg_proc WHERE oid = $1::text::regprocedure`, [f.sig]), f.rights, f.sig)
  }
  // report_v1 khai biến theo kiểu dòng của bảng engine mà fixture Nhóm data không có: chỉ cần bảng để biên dịch lúc vá.
  await db.query(`CREATE TABLE IF NOT EXISTS public.auto_engine_outcomes (id bigint);
    CREATE TABLE IF NOT EXISTS public.auto_engine_target_runs (id bigint)`)
  const missing = await one(db, `SELECT
    (SELECT array_agg(code) FROM public.auto_account_actions WHERE code IN ('tiktok_comment', 'tiktok_like', 'tiktok_message')) actions,
    (SELECT count(*) FROM public.auto_error WHERE error_code IN (${V.CONTINUE.concat(V.LIMITED).map(c => `'${c}'`).join(',')})) errors,
    to_regclass('public.ai_model') IS NOT NULL ai_model, to_regclass('public.ai_form_configs') IS NOT NULL ai_form_configs`)
  assert.equal(Number(missing.errors), 17)
  const cols = (await db.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ai_model'
    AND is_nullable = 'NO' AND column_default IS NULL`)).rows
  const filler = { 'text': "'x'", 'character varying': "'x'", 'boolean': 'true', 'bigint': '0', 'integer': '0', 'jsonb': "'{}'", 'numeric': '0' }
  const extra = cols.filter(c => !['id', 'is_active'].includes(c.column_name))
  await db.query(`INSERT INTO public.ai_model (id, is_active${extra.map(c => ', ' + c.column_name).join('')})
    VALUES (21, true${extra.map(c => ', ' + (filler[c.data_type] || 'now()')).join('')}) ON CONFLICT DO NOTHING`)
  await db.query('SET check_function_bodies = on')
}

async function verify(db, after) {
  for (const f of V.patches) {
    const { checksum, action } = await one(db, `SELECT md5(pg_get_functiondef(oid)) AS checksum,
      position('''tiktok_search''' IN prosrc) > 0 OR position('''web'', ''tiktok''' IN prosrc) > 0 AS action
      FROM pg_proc WHERE oid = $1::regprocedure`, [f.sig])
    assert.equal(checksum, after ? f.after : f.md5, f.sig)
    assert.equal(action, after, f.sig)
  }
}

async function checkCatalog(db) {
  const action = await one(db, "SELECT * FROM public.auto_campaign_actions WHERE id = 'tiktok_search'")
  assert.equal(action.is_active, false)
  assert.equal(action.flatform_type, 'tiktok')
  assert.deepEqual(action.limit_check_action_codes, ['tiktok_comment', 'tiktok_like', 'tiktok_message'])
  const types = (await db.query(`SELECT i.code, m.target_contact_type FROM public.auto_campaign_action_data_types m
    JOIN public.category_item i ON i.id = m.data_type_category_item_id WHERE m.campaign_action_id = 'tiktok_search' ORDER BY m.sort_order`)).rows
  assert.deepEqual(types.map(t => t.code), ['tiktok_person', 'tiktok_search_keyword', 'tiktok_video_url'])
  for (const b of V.BLOCKS) assert.equal(await value(db, 'SELECT md5(code) FROM public.auto_blocks WHERE name = $1', [b.name]), b.md5)
  for (const e of V.ELEMENTS) assert.equal(await value(db, 'SELECT xpath FROM public.auto_elements WHERE name = $1', [e.name]), e.xpath)
  const policies = (await db.query(`SELECT error_code, target_effect, remaining_steps, run_effect, detail_mode, lock_action_codes
    FROM public.auto_outcome_policies WHERE source = 'v805' ORDER BY error_code`)).rows
  assert.equal(policies.length, V.CONTINUE.length + V.LIMITED.length)
  for (const p of policies) {
    assert.equal(p.remaining_steps, 'continue', p.error_code)
    assert.equal(p.detail_mode, null, p.error_code)
    if (V.LIMITED.includes(p.error_code)) assert.deepEqual([p.target_effect, p.run_effect], ['complete', 'continue'], p.error_code)
    else assert.deepEqual([p.target_effect, p.run_effect], [null, null], p.error_code)
  }
  // Chính sách chung của "TikTok - Nhắn tin" và Comment seeding không đổi.
  assert.equal(await value(db, `SELECT count(*)::int FROM public.auto_outcome_policies WHERE error_code = 'err_tiktok_message_rate_limited'
    AND campaign_action_id IS NULL AND remaining_steps = 'skip' AND run_effect = 'end_unit' AND target_effect = 'requeue'`), 1)
  const ai = await one(db, "SELECT * FROM public.ai_form_configs WHERE code = 'app_tiktok_search_keywords'")
  assert.equal(ai.desktop_section_id, V.AI.section)
  assert.deepEqual(ai.campaign_action_ids, ['tiktok_search'])
  assert.deepEqual(ai.output_schema, V.AI.schema)
  pass('Loại chiến dịch ẩn, 3 loại data, khối gợi ý + 3 element, chính sách riêng tiktok_search, cấu hình AI gợi ý từ khoá')
}

async function checkGroups(db) {
  await db.query('BEGIN')
  const videoId = '7301234567890123456'
  const uid = 'https://www.tiktok.com/@shop/video/' + videoId
  const id = Number((await value(db, `SELECT public.aka_agent_create_data_group(4, 1, 'Nhóm thử', '#2563EB', 'req-1', NULL)`)).id)
  const rows = [
    { contact_type: 'person', flatform_type: 'tiktok', uid: '@Shop', name: 'Shop' },
    { contact_type: 'campaign_input', flatform_type: 'tiktok', uid: 'Trà sữa hà nội', name: 'Trà sữa hà nội' },
    { contact_type: 'campaign_input', flatform_type: 'tiktok', uid: 'https://tiktok.com/@Shop/photo/' + videoId + '?lang=vi', name: 'Ảnh' },
    { contact_type: 'campaign_input', flatform_type: 'tiktok', uid, name: 'Video' }
  ]
  await db.query(`SELECT public.aka_agent_ingest_data_group(4,1,'req-2',$1,'scan',$2::jsonb,NULL,NULL,NULL,NULL,NULL,NULL,NULL)`, [id, JSON.stringify(rows)])
  await db.query(`INSERT INTO public.auto_campaigns (id, staff_id, organization_id, name, action_id, account_id,
    data_target_source_mode, status, is_delete, schedule, provisioning_state, extra_settings, schedule_type)
    SELECT k, 4, 1, 'Thử', 'tiktok_search', 14842, 'direct', 'tạm dừng', false, now(), 'ready',
      CASE WHEN k > 902 THEN '{"tiktokSearch":{"source":"keywords"}}' ELSE '{"tiktokSearch":{"source":"links"}}' END::jsonb, 'daily'
    FROM generate_series(901,904) k`)
  const preview = await one(db, `SELECT * FROM public.aka_agent_preview_data_group_campaign_targets(4,1,$1,'tiktok_search',ARRAY[14842]::bigint[])`, [id])
  assert.equal(Number(preview.valid_target_count), 3, JSON.stringify(preview))
  assert.equal(Number(preview.duplicate_target_count), 1)
  for (const campaign of [901, 903]) {
    assert.equal((await one(db, 'SELECT * FROM public.aka_agent_preflight_campaign_data_group_change(4,1,$1,$2)', [campaign, id])).allowed, true)
    assert.equal((await value(db, `SELECT public.aka_agent_bind_campaign_data_group_source(4,1,$1,$2,$3,NULL)`, ['req-b' + campaign, campaign, id])).status, 'active')
  }
  for (const campaign of [902, 904]) {
    await db.query(`SELECT public.aka_agent_snapshot_data_group_to_direct_campaign_v205_internal(4,1,$1,$2,$3,now(),'chờ xử lý',NULL,NULL)`,
      ['req-s' + campaign, campaign, id])
  }
  const links = [
    { uid: '@shop', name: '@shop', key: 'portable:tiktok_account:@shop' },
    { uid, name: '@shop · video ' + videoId, key: 'portable:tiktok_video_url:' + uid }
  ]
  const keywords = [{ uid: 'Trà sữa hà nội', name: 'Trà sữa hà nội', key: 'portable:tiktok_keyword:trà sữa hà nội' }]
  for (const [campaign, expected] of [[901, links], [902, links], [903, keywords], [904, keywords]]) {
    const inputs = await db.query('SELECT uid,name,canonical_target_key AS key FROM public.auto_campaign_input_data WHERE campaign_id=$1 ORDER BY uid', [campaign])
    assert.deepEqual(inputs.rows, expected, String(campaign))
  }
  await db.query('ROLLBACK')
  pass('Nhóm data: "Link có sẵn" nhận tài khoản + link video (ảnh = video), "Tìm theo từ khoá" chỉ nhận từ khoá, xem trước nhận cả ba')
}

async function checkJourney(db) {
  await db.query(`BEGIN; SET LOCAL session_replication_role = replica;
    INSERT INTO public.auto_campaigns (id, staff_id, organization_id, name, action_id, account_id, extra_settings, schedule_type, is_delete)
    VALUES (911, 4, 1, 'Thử', 'tiktok_search', 14842, '{"repeatAfterCompletionEnabled":true,"repeatAfterCompletionEvery":5,"repeatAfterCompletionUnit":"minute","repeatAfterCompletionMaxRuns":2}', 'daily', false);
    INSERT INTO public.auto_campaign_details (id, campaign_id, account_id, action_code, data) VALUES
      (912, 911, 14842, 'tiktok_message', '{"tiktok":{"username":"Recipient","nickname":"Tên người nhận","owner":"khac","ownerName":"Khác"}}'),
      (913, 911, 14842, 'tiktok_comment', '{"tiktok":{"username":"Recipient","nickname":"Tên người nhận","owner":"khac","ownerName":"Khác"}}');
    INSERT INTO public.auto_journey_enrollments (id,staff_id,organization_id,source_kind,source_campaign_id,source_ref,contact) VALUES
      (914,4,1,'campaign_result',911,912,'{}'), (915,4,1,'campaign_result',911,913,'{}');
    SET LOCAL session_replication_role = origin`)
  const group = enrollment => value(db, "SELECT private.aka_agent_journey_tiktok_group_row($1, 'tiktok_person', 1)", [enrollment])
  assert.equal(await value(db, "SELECT private.aka_agent_journey_non_person_action('tiktok_search')"), true)
  assert.equal((await value(db, 'SELECT private.aka_agent_campaign_repeat_config(c) FROM public.auto_campaigns c WHERE id=911')).unit, 'minute')
  assert.deepEqual([(await group(914)).row.uid, (await group(914)).row.name], ['@recipient', 'Tên người nhận'])
  assert.deepEqual([(await group(915)).row.uid, (await group(915)).row.name], ['@khac', 'Khác'])
  await db.query('ROLLBACK')
  pass('Nhóm kết quả: chi tiết nhắn tin lấy người nhận, chi tiết comment lấy chủ video; lặp theo phút')
}

async function checkFinish(db) {
  await db.query('BEGIN')
  await db.query(read('migration_v501_engine_schedule_completion')
    .match(/CREATE FUNCTION public\.aka_agent_engine_finalize_v501\([\s\S]*?END \$f\$;/)[0])
  const lease = '11111111-2222-4333-8444-555555555555'
  await db.query(`SET LOCAL session_replication_role = replica;
    INSERT INTO public.auto_campaigns (id, staff_id, organization_id, name, action_id, account_id, status, extra_settings, schedule_type, is_delete)
      VALUES (921, 4, 1, 'Thử kết thúc', 'tiktok_search', 14842, 'đang chạy',
        '{"findDataRerunEnabled":true,"findDataRerunAfterHours":24}', 'daily', false);
    INSERT INTO public.auto_engine_leases (account_id, campaign_id, lease_token, runner_id, runtime_target, expires_at)
      VALUES (14842, 921, '${lease}', 'desktop:search', 'desktop', now() + interval '3 minutes');
    SET LOCAL session_replication_role = origin`)
  assert.deepEqual(await value(db, 'SELECT public.aka_agent_engine_finish_campaign_v2(14842,$1,NULL)', [lease]),
    { ok: true, reason: 'completed_rerun_next_day', campaignStatus: 'hoàn thành' })
  await db.query('ROLLBACK')
  pass('Kết thúc lượt tiktok_search đi qua nhánh chạy lại sau N giờ')
}

async function main() {
  const cluster = await startCluster({ port: Number(process.env.TIKTOK_V805_PORT || 55805), label: 'aka-v805-', timeoutMs: 900000 })
  let db
  try {
    db = await cluster.connect()
    console.log(await value(db, 'SELECT version()'))
    await base(db)
    await verify(db, false)
    pass('Nạp thân production 17/12 trên DB tới V803')
    await rejects(db, sql.p2, /cần p1/)
    await db.query('BEGIN')
    for (const key of ['p1', 'p2']) await db.query(trial(key))
    await verify(db, true)
    await db.query('ROLLBACK')
    await verify(db, false)
    pass('Chạy thử p1–p2 rồi ROLLBACK')
    // Sai MD5 một hàm thì huỷ cả p1.
    const last = V.patches.at(-1)
    await db.query('BEGIN')
    await db.query(`ALTER FUNCTION ${last.sig} SET statement_timeout = '2s'`)
    await rejects(db, trial('p1'), /sai thân hàm/)
    await verify(db, false)
    await db.query('BEGIN')
    await db.query(`GRANT EXECUTE ON FUNCTION ${V.patches[0].sig} TO anon`)
    await rejects(db, trial('p1'), /sai owner, ACL/)
    await verify(db, false)
    pass('p1 từ chối khi lệch MD5, ACL và giữ nguyên các hàm')
    await db.query(sql.p1)
    await db.query(sql.p2)
    await verify(db, true)
    await rejects(db, sql.p1, /sai thân hàm/)
    await rejects(db, sql.p2, /đã có dữ liệu/)
    await rejects(db, sql.r1, /p2 trước/)
    pass('Thứ tự, từ chối chạy lại, kiểm MD5 và quyền của 11 hàm')
    await checkCatalog(db)
    await checkGroups(db)
    await checkJourney(db)
    await checkFinish(db)
    await db.query(`BEGIN; SET LOCAL session_replication_role = replica;
      INSERT INTO public.auto_campaigns (id, staff_id, organization_id, name, action_id, account_id, schedule_type, is_delete)
      VALUES (931, 4, 1, 'Đã có', 'tiktok_search', 14842, 'daily', false)`)
    await rejects(db, trial('r2'), /đã có chiến dịch/)
    for (const key of ['r2', 'r1']) await db.query(sql[key])
    await verify(db, false)
    assert.equal(await value(db, "SELECT count(*)::int FROM public.auto_outcome_policies WHERE source = 'v805'"), 0)
    for (const key of ['p1', 'p2']) await db.query(sql[key])
    await verify(db, true)
    pass('Gỡ r2–r1 khôi phục nguyên trạng (không gỡ khi đã có chiến dịch), cài lại thành công')
  } finally {
    try { await db?.end() } finally { cluster.stop() }
  }
}

// DB engine độc lập như checkReports của v800-smoke: report_v1 trước / sau V805 với dòng "Tìm kiếm TikTok" (không gắn thao tác).
async function checkReports() {
  const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, readMigration } = require('../engine-v2-facebook/fixture.cjs')
  const report = V.patches.find(p => p.sig.includes('aka_agent_engine_report_v1'))
  const cluster = await startCluster({ port: Number(process.env.TIKTOK_V805_REPORT_PORT || 55806), label: 'aka-v805r-', timeoutMs: 900000 })
  const lease = '11111111-2222-4333-8444-555555555555'
  let db
  try {
    db = await cluster.connect()
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const f of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(f))
    await db.query('SET check_function_bodies = off')
    await db.query(report.body)
    await db.query(`BEGIN;
      ALTER TABLE public.auto_outcome_policies ADD COLUMN IF NOT EXISTS campaign_hold_minutes integer;
      INSERT INTO public.auto_account_actions (flatform_type, name, code, operation_class) VALUES
        ('tiktok','Comment TikTok','tiktok_comment','delivery'), ('tiktok','Nhắn tin TikTok','tiktok_message','delivery');
      INSERT INTO public.auto_campaign_actions (id, name, flatform_type, is_active) VALUES ('tiktok_search','TikTok - Tìm kiếm & tương tác','tiktok',false);
      INSERT INTO public.auto_error (error_type, error_name, error_code, public_code, error_class)
        VALUES ('engine', 'Không có video phù hợp', 'err_tiktok_no_video', 'TT11', 'target_temporary');
      INSERT INTO public.auto_outcome_policies (error_code, detail_mode, target_effect, remaining_steps, quota_effect, target_streak_effect)
        VALUES ('err_tiktok_no_video', 'suppress', 'complete', 'skip', 'no_count', 'ignore');
      INSERT INTO public.auto_accounts (id, name, flatform_type, staff_id, organization_id, is_zalo_server)
        OVERRIDING SYSTEM VALUE VALUES (14842, 'Thử', 'tiktok', 4, 1, false);
      INSERT INTO public.auto_campaigns (id, name, action_id, account_id, staff_id, organization_id, status, is_delete)
        OVERRIDING SYSTEM VALUE VALUES (941, 'Tìm', 'tiktok_search', 14842, 4, 1, 'đang chạy', false);
      INSERT INTO public.auto_engine_leases (account_id, lease_token, runner_id, runtime_target, campaign_id, expires_at)
        VALUES (14842, '${lease}', 'desktop:search', 'desktop', 941, now() + interval '5 minutes')`)
    let run = 0
    const newRun = async () => {
      run++
      await db.query(`INSERT INTO public.auto_campaign_input_data (id, campaign_id, uid, name, status) OVERRIDING SYSTEM VALUE
          VALUES (${run},941,'trà sữa','trà sữa','đang chạy');
        INSERT INTO public.auto_engine_target_runs (id, input_data_id, campaign_id, account_id, lease_token, runner_id, runtime_target)
          VALUES (${run},${run},941,14842,'${lease}','desktop:search','desktop')`)
      return run
    }
    const send = (id, outcomes, final) => value(db, 'SELECT public.aka_agent_engine_report_v1($1,$2,$3::jsonb,$4,false)',
      [id, lease, JSON.stringify(outcomes), final])
    const found = id => ({ resultKey: `v2:${id}:found`, actionCode: '', actionName: 'Tìm kiếm TikTok', stepKey: 'found', ok: true,
      phase: 'after_send', customerLog: '🔎 Tìm được 2 kết quả',
      data: { tiktok: { accounts: 1, videos: 1, found: [{ k: 'account', u: 'shop' }, { k: 'video', u: 'shop', v: '7301234567890123456' }] } } })
    const details = id => db.query(`SELECT action_code, action_name, status, data #> '{tiktok,found}' IS NOT NULL AS has_found
      FROM public.auto_campaign_details WHERE input_data_id = $1 ORDER BY id`, [id]).then(r => r.rows)

    // Trước V805: report_v1 chỉ nhận kết quả không gắn thao tác cho Facebook / Website.
    assert.equal((await send(await newRun(), [found(run)], false)).reason, 'action_unknown')
    await db.query(report.next)
    pass('Trước V805 report_v1 từ chối dòng "Tìm kiếm TikTok" (action_unknown)')

    // Kiêm comment: dòng comment ghi trước, dòng "Tìm kiếm TikTok" ghi sau trong cùng data, rồi chốt lượt.
    const a = await newRun()
    const mark = await value(db, "SELECT public.aka_agent_engine_mark_sending_v1($1,$2,'tiktok_comment','comment:1')", [a, lease])
    assert.equal(mark.ok, true, JSON.stringify(mark))
    const c = await send(a, [{ resultKey: `v2:${a}:comment:1`, actionCode: 'tiktok_comment', stepKey: 'comment:1', ok: true, phase: 'after_send',
      customerLog: 'Đã comment video', data: { tiktok: { username: 'shop', videoId: '7301234567890123456' } } }], false)
    assert.equal(c.ok, true, JSON.stringify(c))
    assert.equal(c.target.done, false, JSON.stringify(c.target))
    assert.equal(c.outcomes[0].countsTowardLimit, true)
    const f = await send(a, [found(a)], false)
    assert.equal(f.ok, true, JSON.stringify(f))
    assert.equal(f.outcomes[0].countsTowardLimit, false)
    assert.equal(f.target.done, false)
    const end = await send(a, [], true)
    assert.equal(end.ok, true, JSON.stringify(end))
    assert.deepEqual([end.target.done, end.target.status], [true, 'hoàn thành'])
    assert.deepEqual(await details(a), [
      { action_code: 'tiktok_comment', action_name: 'Comment TikTok', status: 'thành công', has_found: false },
      { action_code: null, action_name: 'Tìm kiếm TikTok', status: 'thành công', has_found: true }])
    assert.equal(await value(db, `SELECT count(*)::int FROM public.auto_campaign_details WHERE input_data_id = ${a} AND counts_toward_limit`), 1)
    // Báo lại đúng lô (mất câu trả lời) không ghi thêm dòng.
    assert.equal((await send(a, [found(a)], false)).ok, true)
    assert.equal((await details(a)).length, 2)
    pass('Kiêm comment: dòng "Tìm kiếm TikTok" ghi sau dòng comment, không tính lượt, chốt lượt hoàn thành, báo lại không trùng')

    // Chỉ tìm: một dòng "Tìm kiếm TikTok" rồi chốt.
    const b = await newRun()
    assert.equal((await send(b, [found(b)], false)).ok, true)
    assert.deepEqual([(await send(b, [], true)).target.status], ['hoàn thành'])
    assert.deepEqual(await details(b), [{ action_code: null, action_name: 'Tìm kiếm TikTok', status: 'thành công', has_found: true }])
    pass('Chỉ tìm: một dòng "Tìm kiếm TikTok" và data hoàn thành')

    // Không tìm được gì: kết quả lỗi không gắn thao tác (TT11) chốt data, không ghi dòng.
    const d = await newRun()
    const none = await send(d, [{ resultKey: `v2:${d}:search`, actionCode: '', actionName: 'Tìm kiếm TikTok', stepKey: 'search', ok: false,
      phase: 'before_send', signal: { kind: 'block', code: 'tiktok:no_result', errorCode: 'err_tiktok_no_video',
        message: 'Không tìm thấy tài khoản, video phù hợp cho từ khoá "trà sữa"' } }], false)
    assert.equal(none.ok, true, JSON.stringify(none))
    assert.deepEqual([none.target.done, none.target.status], [true, 'hoàn thành'])
    assert.equal(none.outcomes[0].countsTowardLimit, false)
    assert.deepEqual(await details(d), [])
    pass('Không tìm được gì: TT11 không gắn thao tác chốt data hoàn thành, không ghi dòng, không tính lượt')

    // Chiến dịch Zalo vẫn bị từ chối dòng không gắn thao tác.
    await db.query(`SET LOCAL session_replication_role = replica;
      UPDATE public.auto_campaign_actions SET flatform_type = 'zalo' WHERE id = 'tiktok_search';
      SET LOCAL session_replication_role = origin`)
    assert.equal((await send(await newRun(), [found(run)], false)).reason, 'action_unknown')
    await db.query('ROLLBACK')
    pass('Nền tảng khác Facebook / Website / TikTok vẫn bị từ chối')
  } finally {
    try { await db?.end() } finally { cluster.stop() }
  }
}

main().then(checkReports).catch(err => {
  console.error(err.message?.slice(0, 1000), err.where || '', err.detail || '', err.stack?.split('\n').slice(1, 7).join('\n'))
  process.exitCode = 1
})
