// Kiểm V741 (tổ chức đi đường Chat thì tự bật cờ use_new_zalo_runtime) trên PG17 cục bộ. Hai hàm định tuyến
// (aka_agent_app_access_separate, aka_agent_app_access_chat_runtime) và cờ chính sách tách quyền dựng nguyên văn từ thân
// production đọc 09/12/2026 (scripts/fixtures/new-zalo-runtime-on-chat/live-20261209.json) để preflight md5 khớp; các
// hàm / bảng chúng gọi là bản tối thiểu. Không chạm DB thật.
// Chạy: node scripts/test-v741-new-zalo-runtime-on-chat.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')

const ROOT = path.resolve(__dirname, '..')
const APPLY = fs.readFileSync(path.join(ROOT, 'migrations/migration_v741_new_zalo_runtime_on_chat.sql'), 'utf8')
const ROLLBACK = fs.readFileSync(path.join(ROOT, 'migrations/rollback_v741_new_zalo_runtime_on_chat.sql'), 'utf8')
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/new-zalo-runtime-on-chat/live-20261209.json'), 'utf8'))
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

async function main() {
  const { connect, stop } = startCluster({ port: Number(process.env.V741_TEST_PORT || 55741), label: 'aka-v741-' })
  const db = await connect()
  const notices = []
  db.on('notice', n => notices.push(n.message))
  try {
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const flags = async () => Object.fromEntries((await db.query(`SELECT id, use_new_zalo_runtime FROM public.org_organization ORDER BY id`)).rows
      .map(r => [Number(r.id), r.use_new_zalo_runtime]))
    const syncCalls = async () => Number(await val(`SELECT count(*) FROM public.sync_calls`))
    const setFlag = (id, on) => db.query(`UPDATE public.org_organization SET use_new_zalo_runtime = $2 WHERE id = $1`, [id, on])
    const addProduct = (org, product, chat, expiresInDays, deleted = false) => db.query(
      `INSERT INTO public.org_organization_product (organization_id, product_id, is_chat_sync, is_deleted, expiration_date)
       VALUES ($1, $2, $3, $4, now() + make_interval(days => $5)) RETURNING id`, [org, product, chat, deleted, expiresInDays])
        .then(r => Number(r.rows[0].id))

    // Nền: vai trò, schema, bảng tối thiểu với các cột mà hai hàm định tuyến đọc; V371 (mặc định true + trigger ép
    // true khi INSERT) như production; trigger đồng bộ đơn hàng giả đếm số lần cờ đổi.
    await db.query(`
      CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
      CREATE SCHEMA private;
      CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text);
      CREATE TABLE public.org_organization (id bigint PRIMARY KEY, name text, use_new_zalo_runtime boolean NOT NULL DEFAULT true);
      CREATE FUNCTION private.aka_agent_org_default_new_zalo_runtime() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
        AS $f$ BEGIN NEW.use_new_zalo_runtime := true; RETURN NEW; END; $f$;
      CREATE TRIGGER trg_use_new_zalo_runtime_on_insert BEFORE INSERT ON public.org_organization
        FOR EACH ROW EXECUTE FUNCTION private.aka_agent_org_default_new_zalo_runtime();
      CREATE TABLE public.sync_calls (org_id bigint, flag boolean);
      CREATE FUNCTION private.fake_sync() RETURNS trigger LANGUAGE plpgsql AS $f$
        BEGIN INSERT INTO public.sync_calls VALUES (NEW.id, NEW.use_new_zalo_runtime); RETURN NULL; END; $f$;
      CREATE TRIGGER trg_sync_organization_orders AFTER UPDATE ON public.org_organization
        FOR EACH ROW WHEN (old.* IS DISTINCT FROM new.*) EXECUTE FUNCTION private.fake_sync();
      ALTER TABLE public.org_organization ENABLE ROW LEVEL SECURITY;
      CREATE TABLE public.org_organization_product (id bigserial PRIMARY KEY, organization_id bigint, product_id bigint,
        is_chat_sync boolean, is_deleted boolean DEFAULT false, expiration_date timestamptz, max_sends_per_day integer);
      CREATE TABLE public.org_staff (id bigint PRIMARY KEY, organization_id bigint);
      CREATE TABLE public.auto_accounts (id bigint PRIMARY KEY, staff_id bigint, flatform_type text, runtime_operation_claim_token uuid, status text);
      CREATE TABLE public.auto_campaigns (id bigint PRIMARY KEY, account_id bigint, secondary_account_id bigint,
        runtime_claim_token uuid, runtime_unit_token uuid);
      CREATE TABLE private.stub_app_packages (org bigint, app text);
      CREATE FUNCTION private.app_access_packages(p_org bigint, p_app text, p_platform text DEFAULT NULL)
        RETURNS TABLE (org bigint) LANGUAGE sql STABLE AS $f$ SELECT org FROM private.stub_app_packages WHERE org = p_org AND app = p_app $f$;
      CREATE TABLE private.stub_caps (org bigint, qr_enabled boolean, server_enabled boolean);
      CREATE FUNCTION public.resolve_organization_zalo_account_capabilities(p_organization_id bigint)
        RETURNS TABLE (qr_enabled boolean, server_enabled boolean) LANGUAGE sql STABLE
        AS $f$ SELECT qr_enabled, server_enabled FROM private.stub_caps WHERE org = p_organization_id $f$;
      GRANT USAGE ON SCHEMA public, private TO service_role;
      GRANT SELECT, INSERT, UPDATE ON public.org_organization_product TO service_role;
      GRANT USAGE ON SEQUENCE public.org_organization_product_id_seq TO service_role;
      GRANT SELECT ON public.org_organization TO service_role;
    `)
    await db.query(LIVE.policy.def)
    await db.query(LIVE.separate.def)
    await db.query(LIVE.chat_runtime.def)
    for (const [key, sig] of [['separate', 'public.aka_agent_app_access_separate(bigint)'],
      ['chat_runtime', 'public.aka_agent_app_access_chat_runtime(bigint,boolean)'], ['policy', 'private.app_access_policy_enabled()']]) {
      assert.equal(await val(`SELECT md5(pg_get_functiondef($1::regprocedure))`, [sig]), LIVE[key].md5, `${key} phải trùng md5 production`)
    }
    pass('dựng nguyên văn 3 hàm định tuyến production (md5 trùng)')

    // Tổ chức có sẵn trước V741 (tạo xong tắt cờ bằng UPDATE như các tổ chức cũ).
    // 1 Chat còn hạn, 2 Chat hết hạn, 3 tách quyền (gói 5), 4 gói 16 không Chat, 5 đã bật cờ, 6 Chat còn hạn nhưng dòng đã xoá.
    await db.query(`INSERT INTO public.org_organization (id, name) SELECT g, 'Tổ chức ' || g FROM generate_series(1, 12) g`)
    for (const id of [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12]) await setFlag(id, false)
    await addProduct(1, 16, true, 30)
    const p2 = await addProduct(2, 16, true, -3)
    await addProduct(3, 5, null, 365)
    const p4 = await addProduct(4, 16, false, 30)
    await addProduct(5, 18, true, 30)
    const p6 = await addProduct(6, 16, true, 30, true)
    await db.query(`TRUNCATE public.sync_calls`)
    const before = await flags()
    assert.deepEqual([1, 2, 3, 4, 5, 6].map(id => before[id]), [false, false, false, false, true, false])
    pass('nền trước V741: tổ chức 1 (Chat) và 3 (tách quyền) đang tắt cờ')

    await db.query(APPLY)
    let f = await flags()
    assert.deepEqual([1, 2, 3, 4, 5, 6].map(id => f[id]), [true, false, true, false, true, false])
    assert.ok(notices.some(m => /bật bù cờ cho 2 tổ chức: 1, 3$/.test(m)), `thông báo bật bù: ${notices.join(' | ')}`)
    assert.equal(await syncCalls(), 2, 'chỉ hai tổ chức đổi cờ')
    assert.equal(await val(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_zz_new_zalo_runtime_on_chat'`), 'O')
    assert.equal(await val(`SELECT has_function_privilege('anon', 'private.aka_agent_org_new_zalo_runtime_on_chat()', 'EXECUTE')`), false)
    pass('apply: bật bù đúng tổ chức Chat còn hạn + tách quyền; Chat hết hạn, không Chat, dòng đã xoá giữ nguyên')

    await db.query(`TRUNCATE public.sync_calls`)
    await db.query(`UPDATE public.org_organization_product SET is_chat_sync = true WHERE id = $1`, [p4])
    await db.query(`UPDATE public.org_organization_product SET expiration_date = now() + interval '30 days' WHERE id = $1`, [p2])
    f = await flags()
    assert.equal(f[4], true, 'bật Chat cho gói 16 còn hạn')
    assert.equal(f[2], true, 'gia hạn gói Chat đã hết hạn')
    pass('sửa gói: bật is_chat_sync hoặc gia hạn gói Chat thì bật cờ')

    await addProduct(7, 18, true, 30)
    await addProduct(8, 16, true, -1)
    await addProduct(9, 18, false, 30)
    await addProduct(10, 5, null, 30)
    f = await flags()
    assert.deepEqual([7, 8, 9, 10].map(id => f[id]), [true, false, false, true])
    pass('thêm gói: Chat còn hạn / tách quyền thì bật; Chat hết hạn hoặc gói không Chat thì không')

    await db.query(`UPDATE public.org_organization_product SET max_sends_per_day = 5 WHERE id = $1`, [p6])
    assert.equal((await flags())[6], false, 'sửa cột khác không chạy trigger')
    await db.query(`UPDATE public.org_organization_product SET is_deleted = false WHERE id = $1`, [p6])
    assert.equal((await flags())[6], true, 'khôi phục dòng Chat còn hạn thì bật')
    pass('dòng Chat đã xoá: sửa cột không liên quan không bật; khôi phục thì bật')

    await db.query(`TRUNCATE public.sync_calls`)
    await db.query(`UPDATE public.org_organization_product SET expiration_date = expiration_date + interval '1 day' WHERE organization_id = 1`)
    await setFlag(11, false)
    await db.query(`UPDATE public.org_organization_product SET is_chat_sync = false WHERE organization_id = 4`)
    f = await flags()
    assert.equal(f[4], true, 'tắt Chat không tắt cờ')
    assert.equal(await syncCalls(), 0, 'cờ đã bật thì không ghi lại dòng tổ chức (không chạy đồng bộ đơn hàng)')
    pass('tổ chức đã bật cờ: sửa gói không ghi lại dòng tổ chức; tắt Chat không tắt cờ')

    // Bên ghi gói (CRM / API Web chạy bằng service_role) không có quyền UPDATE org_organization: hàm trigger SECURITY
    // DEFINER vẫn bật được cờ, lệnh ghi gói không hỏng.
    await db.query(`BEGIN; SET LOCAL ROLE service_role;`)
    await db.query(`INSERT INTO public.org_organization_product (organization_id, product_id, is_chat_sync, expiration_date)
      VALUES (11, 16, true, now() + interval '30 days')`)
    await db.query(`COMMIT`)
    assert.equal((await flags())[11], true)
    pass('service_role thêm gói Chat (không có quyền sửa bảng tổ chức) vẫn bật được cờ')

    // Tách quyền khi chính sách tắt: không đi đường Chat nên không bật.
    await db.query(`CREATE OR REPLACE FUNCTION private.app_access_policy_enabled() RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $function$ SELECT false $function$`)
    await addProduct(12, 5, null, 30)
    assert.equal((await flags())[12], false)
    await db.query(LIVE.policy.def)
    pass('chính sách tách quyền tắt thì thêm gói 5 không bật cờ')

    await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ('20261209120000', 'migration_v741_new_zalo_runtime_on_chat')`)
    await assert.rejects(db.query(APPLY), /V741 đã có trong sổ migration/)
    await db.query('ROLLBACK').catch(() => {})
    await db.query(`DELETE FROM supabase_migrations.schema_migrations`)
    await assert.rejects(db.query(APPLY), /hàm private\.aka_agent_org_new_zalo_runtime_on_chat\(\) đã có/)
    await db.query('ROLLBACK').catch(() => {})
    pass('apply lần hai bị chặn (sổ migration, hoặc hàm đã có)')

    const flagsBeforeRollback = await flags()
    await db.query(ROLLBACK)
    assert.equal(await val(`SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_zz_new_zalo_runtime_on_chat'`), '0')
    assert.equal(await val(`SELECT to_regprocedure('private.aka_agent_org_new_zalo_runtime_on_chat()')::text`), null)
    assert.deepEqual(await flags(), flagsBeforeRollback, 'gỡ không tắt cờ nào')
    await setFlag(12, false)
    await db.query(`INSERT INTO public.org_organization_product (organization_id, product_id, is_chat_sync, expiration_date)
      VALUES (12, 16, true, now() + interval '30 days')`)
    assert.equal((await flags())[12], false, 'sau khi gỡ, thêm gói Chat không bật cờ')
    await assert.rejects(db.query(ROLLBACK), /không thấy trigger/)
    await db.query('ROLLBACK').catch(() => {})
    pass('gỡ: bỏ trigger + hàm, không tắt cờ; gỡ lần hai bị chặn')

    await db.query(`CREATE OR REPLACE FUNCTION public.aka_agent_app_access_separate(p_org bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
      SET search_path TO 'pg_catalog', 'public', 'private' AS $function$ SELECT false $function$`)
    await assert.rejects(db.query(APPLY), /aka_agent_app_access_separate khác bản đã đọc/)
    await db.query('ROLLBACK').catch(() => {})
    assert.equal(await val(`SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_zz_new_zalo_runtime_on_chat'`), '0')
    await db.query(LIVE.separate.def)
    pass('luật định tuyến bị sửa khác bản đã đọc thì V741 từ chối, không tạo gì')

    notices.length = 0
    await db.query(APPLY)
    assert.equal((await flags())[12], true, 'apply lại bật bù tổ chức 12 (Chat còn hạn, thêm lúc đã gỡ)')
    assert.ok(notices.some(m => /bật bù cờ cho 1 tổ chức: 12$/.test(m)), notices.join(' | '))
    pass('apply lại sau khi gỡ: bật bù tổ chức có Chat thêm trong lúc gỡ')
  } finally {
    await db.end().catch(() => {})
    stop()
  }
  console.log(`\n${checks} nhóm kiểm tra đạt`)
}

main().catch(err => { console.error(err); process.exit(1) })
