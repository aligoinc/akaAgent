// Kiểm V705 (App Server thả tổ chức Fly đã giữ sẵn mọi tài khoản Zalo Server) trên PostgreSQL 17 cục bộ. Không chạm DB thật.
// Bốn hàm dựng bằng NGUYÊN VĂN bản production đọc 02/12/2026 (aka_agent_app_access_chat_organizations, recover_server_zalo_running_state,
// aka_agent_zalo_server_flag_route, private.aka_agent_zalo_server_mark_vps_released) nên preflight md5 của migration phải qua y như production;
// hàm khác là bản giả đọc bảng thử. Quyền của hai hàm thay được so với quyền dựng cục bộ (danh sách quyền production có vai trò chỉ Supabase có).
// Chạy: LC_ALL=C node scripts/test-v705-zalo-server-release-fly-bound.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')
const build = require('./build-v705-sql.cjs')

const ROOT = path.resolve(__dirname, '..')
const APPLY_RAW = fs.readFileSync(path.join(ROOT, `migrations/${build.NAME}.sql`), 'utf8')
const ROLLBACK_RAW = fs.readFileSync(path.join(ROOT, `migrations/${build.ROLLBACK_NAME}.sql`), 'utf8')
const LIVE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/zalo-server-fly-bound/live-functions-20261202.json'), 'utf8')).functions
const CHAT_ORGS = 'public.aka_agent_app_access_chat_organizations(bigint[])'
const RECOVER = 'public.recover_server_zalo_running_state(bigint,text,boolean)'
const FLAG_ROUTE = 'public.aka_agent_zalo_server_flag_route(bigint)'
const MARK = 'private.aka_agent_zalo_server_mark_vps_released(bigint)'
const liveDef = sig => LIVE[sig.replace(/^public\./, '')].definition.trimEnd() + ';'
const OLD = Object.fromEntries(build.FUNCS.map(f => [f.label, f.oldMd5]))
const NEW = Object.fromEntries(build.FUNCS.map(f => [f.label, f.newMd5]))
let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

const FIXTURE = `
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE ROLE aka_agent_chat_api NOLOGIN BYPASSRLS; CREATE ROLE aka_agent_desktop NOLOGIN;
  CREATE SCHEMA private;
  GRANT USAGE ON SCHEMA private TO anon, authenticated, service_role, aka_agent_chat_api, aka_agent_desktop;
  CREATE SCHEMA supabase_migrations;
  CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text);
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
  CREATE TABLE public.org_organization (id bigint PRIMARY KEY, use_new_zalo_runtime boolean NOT NULL DEFAULT false);
  CREATE TABLE public.org_organization_product (id bigserial PRIMARY KEY, organization_id bigint NOT NULL, product_id bigint,
    is_deleted boolean NOT NULL DEFAULT false, expiration_date timestamptz);
  CREATE TABLE public.aka_agent_staff_runtime_profile (id bigint PRIMARY KEY, organization_id bigint NOT NULL);
  CREATE TABLE public.auto_accounts (id bigint PRIMARY KEY, staff_id bigint, organization_id bigint, flatform_type text,
    is_zalo_show_web boolean NOT NULL DEFAULT false, is_zalo_server boolean NOT NULL DEFAULT false, is_active boolean NOT NULL DEFAULT true,
    is_delete boolean NOT NULL DEFAULT false, status text NOT NULL DEFAULT 'chờ xử lý', updated_at timestamptz);
  CREATE TABLE public.auto_campaigns (id bigint PRIMARY KEY, staff_id bigint, account_id bigint, is_delete boolean NOT NULL DEFAULT false,
    status text, updated_at timestamptz);
  CREATE TABLE public.auto_campaign_inputs (id bigint PRIMARY KEY, campaign_id bigint, status text, note text, is_delete boolean NOT NULL DEFAULT false);
  CREATE TABLE public.auto_campaign_input_data (id bigint PRIMARY KEY, campaign_id bigint, status text, note text, is_delete boolean NOT NULL DEFAULT false);
  CREATE TABLE public.chat_zalo_account_organization (id bigserial PRIMARY KEY, auto_account_id bigint, organization_id bigint,
    is_active boolean NOT NULL DEFAULT true, session_ciphertext text, session_format_version integer);
  ALTER TABLE public.chat_zalo_account_organization ENABLE ROW LEVEL SECURITY;
  CREATE TABLE private.auto_zalo_server_session_handoff (account_id bigint PRIMARY KEY, organization_id bigint, staff_id bigint,
    direction text NOT NULL, requested_at timestamptz NOT NULL DEFAULT clock_timestamp(), vps_released_at timestamptz, completed_at timestamptz,
    attempt_count integer NOT NULL DEFAULT 0, last_error text, updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
  CREATE TABLE public.test_caps (organization_id bigint PRIMARY KEY, qr boolean NOT NULL, server boolean NOT NULL);
  CREATE TABLE public.test_access (organization_id bigint PRIMARY KEY, separate boolean NOT NULL DEFAULT false, chat boolean NOT NULL DEFAULT false);
  CREATE TABLE public.test_closed_server_runs (staff_id bigint);
  GRANT SELECT, UPDATE ON public.auto_accounts, public.auto_campaigns, public.auto_campaign_inputs, public.auto_campaign_input_data
    TO service_role, aka_agent_chat_api, aka_agent_desktop;
  GRANT SELECT ON public.chat_zalo_account_organization TO service_role, aka_agent_chat_api;
  GRANT SELECT ON public.org_organization, public.org_organization_product, public.aka_agent_staff_runtime_profile, public.test_caps,
    public.test_access TO service_role, aka_agent_chat_api, aka_agent_desktop;
  GRANT INSERT ON public.test_closed_server_runs TO service_role, aka_agent_chat_api, aka_agent_desktop;
  CREATE FUNCTION public.resolve_organization_zalo_account_capabilities(p_organization_id bigint)
    RETURNS TABLE(entitlement_id bigint, qr_enabled boolean, server_enabled boolean, capability_revision text)
    LANGUAGE sql STABLE AS $$
      SELECT CASE WHEN c.organization_id IS NOT NULL THEN p_organization_id END, coalesce(c.qr, false), coalesce(c.server, false),
        'rev:' || p_organization_id
      FROM (SELECT p_organization_id AS org) AS x LEFT JOIN public.test_caps c ON c.organization_id = x.org $$;
  CREATE FUNCTION public.aka_agent_app_access_separate(p_org bigint) RETURNS boolean LANGUAGE sql STABLE
    AS $$ SELECT coalesce((SELECT separate FROM public.test_access WHERE organization_id = p_org), false) $$;
  CREATE FUNCTION public.aka_agent_app_access_chat_runtime(p_org bigint, p_server boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE
    AS $$ SELECT coalesce((SELECT chat FROM public.test_access WHERE organization_id = p_org), false) $$;
  CREATE FUNCTION public.aka_agent_staff_runtime_scope(p_staff_id bigint, p_mode text)
    RETURNS SETOF public.aka_agent_staff_runtime_profile LANGUAGE sql STABLE
    AS $$ SELECT * FROM public.aka_agent_staff_runtime_profile WHERE id = p_staff_id $$;
  CREATE FUNCTION public.aka_agent_lock_campaign_input_serialization(p_campaign_id bigint) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.aka_agent_engine_close_server_runs_v1(p_staff_id bigint) RETURNS integer LANGUAGE sql
    AS $$ INSERT INTO public.test_closed_server_runs VALUES (p_staff_id); SELECT 0 $$;
`

// Tổ chức thử (bật cờ, còn gói 16, có quyền QR + Server trừ khi ghi khác):
//   30 mọi tài khoản Server có binding Fly kèm phiên (tổ chức mới quét QR thẳng trên Fly)  → V705 thả
//   31 một tài khoản có binding, một tài khoản chưa, không dòng to_fly                     → giữ (chờ requestToFly)
//   32 chưa binding + dòng to_fly                                                          → thả (như V497)
//   33 chưa có tài khoản Server nào (chỉ tài khoản QR)                                     → V705 thả
//   34 TẮT cờ, có binding (đã trả về VPS)                                                  → giữ
//   35 gói hết hạn, có binding                                                             → giữ (không đi Fly)
//   36 tài khoản chưa binding nhưng is_active = false + một tài khoản có binding            → V705 thả (requestToFly không lấy)
//   37 binding không hoạt động                                                             → giữ
//   38 binding thiếu session_format_version                                                → giữ
//   39 tổ chức có Chat; 40 separate                                                         → thả (như cũ)
//   41 tài khoản chưa binding đã xoá + một tài khoản có binding                             → V705 thả
//   42 tài khoản Server chưa binding mà không có nhân viên                                  → V705 thả
//   43 có binding nhưng thiếu quyền Server                                                 → giữ
const ORGS = [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43]
const SEED = `
  INSERT INTO public.org_organization (id, use_new_zalo_runtime)
    SELECT x, x <> 34 FROM unnest(ARRAY[${ORGS.join(',')}]::bigint[]) AS x;
  INSERT INTO public.org_organization_product (organization_id, product_id, expiration_date)
    SELECT x, 16, CASE WHEN x = 35 THEN now() - interval '3 days' ELSE now() + interval '30 days' END
    FROM unnest(ARRAY[${ORGS.join(',')}]::bigint[]) AS x;
  INSERT INTO public.test_caps SELECT x, true, x <> 43 FROM unnest(ARRAY[${ORGS.join(',')}]::bigint[]) AS x;
  INSERT INTO public.test_access VALUES (39, false, true), (40, true, false);
  INSERT INTO public.aka_agent_staff_runtime_profile
    SELECT x * 10, x FROM unnest(ARRAY[${ORGS.join(',')}]::bigint[]) AS x;
  INSERT INTO public.auto_accounts (id, staff_id, organization_id, flatform_type, is_zalo_server, is_active, is_delete) VALUES
    (3001, 300, 30, 'zalo', true, true, false), (3002, 300, 30, 'zalo', true, true, false),
    (3101, 310, 31, 'zalo', true, true, false), (3102, 310, 31, 'zalo', true, true, false),
    (3201, 320, 32, 'zalo', true, true, false),
    (3301, 330, 33, 'zalo', false, true, false),
    (3401, 340, 34, 'zalo', true, true, false),
    (3501, 350, 35, 'zalo', true, true, false),
    (3601, 360, 36, 'zalo', true, false, false), (3602, 360, 36, 'zalo', true, true, false),
    (3701, 370, 37, 'zalo', true, true, false),
    (3801, 380, 38, 'zalo', true, true, false),
    (3901, 390, 39, 'zalo', true, true, false),
    (4001, 400, 40, 'zalo', true, true, false),
    (4101, 410, 41, 'zalo', true, true, true), (4102, 410, 41, 'zalo', true, true, false),
    (4201, NULL, 42, 'zalo', true, true, false),
    (4301, 430, 43, 'zalo', true, true, false);
  INSERT INTO public.chat_zalo_account_organization (auto_account_id, organization_id, is_active, session_ciphertext, session_format_version) VALUES
    (3001, 30, true, 'c', 1), (3002, 30, true, 'c', 1), (3101, 31, true, 'c', 1), (3401, 34, true, 'c', 1), (3501, 35, true, 'c', 1),
    (3602, 36, true, 'c', 1), (3701, 37, false, 'c', 1), (3801, 38, true, 'c', NULL), (3901, 39, true, 'c', 1), (4001, 40, true, 'c', 1),
    (4102, 41, true, 'c', 1), (4301, 43, true, 'c', 1);
  INSERT INTO private.auto_zalo_server_session_handoff (account_id, organization_id, staff_id, direction) VALUES (3201, 32, 320, 'to_fly');
`
// Mỗi tài khoản Server của nhân viên 300 / 310 / 340 đang chạy dở một chiến dịch: tài khoản, chiến dịch, đợt data, data đều "đang chạy".
const RUNNING = `
  UPDATE public.auto_accounts SET status = 'đang chạy' WHERE id IN (3001, 3002, 3101, 3102, 3401, 3901);
  INSERT INTO public.auto_campaigns (id, staff_id, account_id, status) VALUES
    (93001, 300, 3001, 'đang chạy'), (93002, 300, 3002, 'đang chạy'), (93101, 310, 3101, 'đang chạy'), (93102, 310, 3102, 'đang chạy'),
    (93401, 340, 3401, 'đang chạy'), (93901, 390, 3901, 'đang chạy');
  INSERT INTO public.auto_campaign_inputs (id, campaign_id, status) SELECT id, id, 'đang chạy' FROM public.auto_campaigns;
  INSERT INTO public.auto_campaign_input_data (id, campaign_id, status) SELECT id * 10, id, 'đang chạy' FROM public.auto_campaigns;
`
const EXPECT_BEFORE = [32, 39, 40]
const EXPECT_AFTER = [30, 32, 33, 36, 39, 40, 41, 42]

async function main() {
  const { connect, stop } = startCluster({ port: Number(process.env.V705_TEST_PORT || 55705), label: 'aka-v705-' })
  const db = await connect()
  const q = (text, args = []) => db.query(text, args)
  const val = async (text, args = []) => Object.values((await q(text, args)).rows[0] || {})[0]
  const md5Of = sig => val(`SELECT md5(pg_get_functiondef('${sig}'::regprocedure))`)
  const aclOf = sig => val(`SELECT proacl::text FROM pg_proc WHERE oid = '${sig}'::regprocedure`)
  const chatOrgs = async (role = 'service_role') => {
    await q(`SET ROLE ${role}`)
    try {
      return (await q(`SELECT array_agg(x ORDER BY x)::bigint[] AS ids
        FROM public.aka_agent_app_access_chat_organizations(ARRAY[${ORGS.join(',')}]::bigint[]) AS x`)).rows[0].ids?.map(Number) ?? []
    } finally { await q('RESET ROLE') }
  }
  // Gọi recover trong một giao dịch rồi huỷ, trả kết quả + trạng thái sau khi gọi.
  const recoverIn = async (role, staffId, requireServer = false) => {
    await q('BEGIN')
    try {
      await q(`SET LOCAL ROLE ${role}`)
      const result = (await q(`SELECT public.recover_server_zalo_running_state($1, $2, $3) AS r`,
        [staffId, requireServer ? `rev:${staffId / 10}` : null, requireServer])).rows[0].r
      await q('RESET ROLE')
      const state = (await q(`SELECT
        (SELECT json_object_agg(id, status) FROM public.auto_accounts WHERE staff_id = $1) AS accounts,
        (SELECT json_object_agg(id, status) FROM public.auto_campaigns WHERE staff_id = $1) AS campaigns,
        (SELECT json_object_agg(d.id, d.status) FROM public.auto_campaign_input_data d JOIN public.auto_campaigns c ON c.id = d.campaign_id
          WHERE c.staff_id = $1) AS data,
        (SELECT json_object_agg(i.id, i.status) FROM public.auto_campaign_inputs i JOIN public.auto_campaigns c ON c.id = i.campaign_id
          WHERE c.staff_id = $1) AS inputs,
        (SELECT json_object_agg(account_id, vps_released_at IS NOT NULL) FROM private.auto_zalo_server_session_handoff WHERE staff_id = $1) AS released`,
      [staffId])).rows[0]
      return { result, state }
    } finally { await q('ROLLBACK') }
  }
  const allRunning = obj => Object.values(obj || {}).every(v => v === 'đang chạy')
  const noneRunning = obj => Object.values(obj || {}).every(v => v !== 'đang chạy')
  // Danh sách quyền production có vai trò chỉ Supabase có: thay bằng quyền dựng cục bộ, phần kiểm "quyền không đổi" vẫn chạy.
  const localize = (sql, localAcl) => build.FUNCS.reduce((text, f) => text.split(`'${f.acl}'`).join(`'${localAcl[f.label]}'`), sql)

  try {
    await q(FIXTURE)
    await q('SET check_function_bodies = off')
    for (const sig of [FLAG_ROUTE, MARK, CHAT_ORGS, RECOVER]) await q(liveDef(sig))
    await q('RESET check_function_bodies')
    await q(`REVOKE ALL ON FUNCTION ${CHAT_ORGS} FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION ${CHAT_ORGS} TO service_role;
      REVOKE ALL ON FUNCTION ${MARK} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${MARK} TO service_role;
      REVOKE ALL ON FUNCTION ${FLAG_ROUTE} FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION ${FLAG_ROUTE} TO service_role, aka_agent_chat_api;
      GRANT EXECUTE ON FUNCTION ${RECOVER} TO service_role, aka_agent_chat_api, aka_agent_desktop;`)
    assert.equal(await md5Of(CHAT_ORGS), OLD.chat_organizations)
    assert.equal(await md5Of(RECOVER), OLD.recover)
    assert.equal(await md5Of(FLAG_ROUTE), LIVE['aka_agent_zalo_server_flag_route(bigint)'].md5)
    assert.equal(await md5Of(MARK), LIVE['private.aka_agent_zalo_server_mark_vps_released(bigint)'].md5)
    const localAcl = { chat_organizations: await aclOf(CHAT_ORGS), recover: await aclOf(RECOVER) }
    const APPLY = localize(APPLY_RAW, localAcl)
    const ROLLBACK = localize(ROLLBACK_RAW, localAcl)
    await q(SEED)
    await q(RUNNING)
    pass('dựng bốn hàm nguyên văn production (md5 khớp bản đọc 02/12/2026)')

    assert.deepEqual(await chatOrgs(), EXPECT_BEFORE)
    pass(`trước V705 App Server chỉ bỏ qua ${EXPECT_BEFORE.join(', ')} (tổ chức 30/33/36/41/42 Fly giữ sẵn mà App Server vẫn nhận)`)

    const before300 = await recoverIn('service_role', 300)
    assert.equal(before300.result.campaign_input_data_completed, 2)
    assert.ok(noneRunning(before300.state.data) && noneRunning(before300.state.accounts))
    pass('trước V705: App Server dọn tài khoản Fly đang giữ (data Fly đang gửi thành "hoàn thành", lỗi gặp 02/12)')

    // Apply bị chặn khi sổ đã có số V705 khác.
    await q(`INSERT INTO supabase_migrations.schema_migrations VALUES ('x', 'migration_v705_other')`)
    await assert.rejects(q(APPLY), /Số V705 đã có migration khác/)
    await q('ROLLBACK').catch(() => {})
    await q(`DELETE FROM supabase_migrations.schema_migrations`)
    assert.equal(await md5Of(CHAT_ORGS), OLD.chat_organizations)
    pass('preflight: số V705 đã có migration khác thì dừng, không đổi gì')

    // Apply bị chặn khi bản production lệch bản đã đọc.
    await q(`CREATE OR REPLACE FUNCTION ${CHAT_ORGS.replace('(bigint[])', '(p_orgs bigint[])')} RETURNS SETOF bigint LANGUAGE sql STABLE SECURITY DEFINER
      SET search_path TO 'pg_catalog', 'public', 'private' AS $f$ SELECT id FROM unnest(p_orgs) id $f$`)
    await assert.rejects(q(APPLY), /chat_organizations khác bản mong đợi/)
    await q('ROLLBACK').catch(() => {})
    await q(liveDef(CHAT_ORGS))
    assert.equal(await md5Of(CHAT_ORGS), OLD.chat_organizations)
    pass('preflight: thân hàm lệch bản đã đọc thì dừng')

    await q(APPLY)
    assert.equal(await md5Of(CHAT_ORGS), NEW.chat_organizations)
    assert.equal(await md5Of(RECOVER), NEW.recover)
    assert.equal(await aclOf(CHAT_ORGS), localAcl.chat_organizations)
    assert.equal(await aclOf(RECOVER), localAcl.recover)
    pass('apply: md5 đúng bản sinh, quyền hai hàm giữ nguyên')

    await assert.rejects(q(APPLY), /V705 đã chạy/)
    await q('ROLLBACK').catch(() => {})
    pass('apply lần hai bị từ chối')

    assert.deepEqual(await chatOrgs(), EXPECT_AFTER)
    pass(`sau V705 App Server bỏ qua ${EXPECT_AFTER.join(', ')}: giữ 31 (chờ requestToFly), 34 (tắt cờ), 35 (hết gói), 37/38 (binding chưa đủ), 43 (không quyền Server)`)

    // Tài khoản chưa binding được tạo mới (vd khách thêm tài khoản Server cũ chưa quét QR) thì App Server nhận lại tới khi ChatApi tạo dòng to_fly.
    await q(`INSERT INTO public.auto_accounts (id, staff_id, organization_id, flatform_type, is_zalo_server) VALUES (3003, 300, 30, 'zalo', true)`)
    assert.ok(!(await chatOrgs()).includes(30))
    await q(`INSERT INTO private.auto_zalo_server_session_handoff (account_id, organization_id, staff_id, direction) VALUES (3003, 30, 300, 'to_fly')`)
    assert.ok((await chatOrgs()).includes(30))
    await q(`DELETE FROM private.auto_zalo_server_session_handoff WHERE account_id = 3003; DELETE FROM public.auto_accounts WHERE id = 3003`)
    pass('tổ chức có thêm tài khoản chưa binding: App Server giữ lại tới khi có dòng to_fly (an toàn V497 giữ nguyên)')

    const s300 = await recoverIn('service_role', 300)
    assert.equal(s300.result.accounts_skipped_on_fly, 2)
    assert.equal(s300.result.campaign_input_data_completed, 0)
    assert.equal(s300.result.accounts_reset, 0)
    assert.ok(allRunning(s300.state.data) && allRunning(s300.state.accounts) && allRunning(s300.state.campaigns) && allRunning(s300.state.inputs))
    pass('App Server gọi recover cho nhân viên Fly giữ sẵn: không đụng tài khoản / chiến dịch / data Fly đang chạy')

    const s300boot = await recoverIn('service_role', 300, true)
    assert.equal(s300boot.result.accounts_skipped_on_fly, 2)
    assert.ok(allRunning(s300boot.state.data))
    pass('App Server khởi động (p_require_server_mode true) cũng bỏ qua')

    const s310 = await recoverIn('service_role', 310)
    assert.equal(s310.result.accounts_skipped_on_fly, 1)
    assert.equal(s310.state.accounts['3101'], 'đang chạy')
    assert.equal(s310.state.accounts['3102'], 'chờ xử lý')
    assert.equal(s310.state.data['931010'], 'đang chạy')
    assert.equal(s310.state.data['931020'], 'hoàn thành')
    pass('tổ chức bật cờ một phần: tài khoản có binding Fly giữ nguyên, tài khoản VPS chạy được dọn như cũ')

    const s340 = await recoverIn('service_role', 340)
    assert.equal(s340.result.accounts_skipped_on_fly, 0)
    assert.ok(noneRunning(s340.state.data) && noneRunning(s340.state.accounts))
    pass('tổ chức đã tắt cờ (trả về VPS) còn binding Fly cũ: App Server dọn như trước')

    const s320 = await recoverIn('service_role', 320)
    assert.deepEqual(s320.state.released, { 3201: true })
    pass('mốc vps_released_at của dòng to_fly vẫn ghi khi App Server thả (V497)')

    for (const role of ['aka_agent_chat_api', 'aka_agent_desktop']) {
      const r = await recoverIn(role, 300)
      assert.equal(r.result.accounts_skipped_on_fly, 0)
      assert.equal(r.result.campaign_input_data_completed, 2)
      assert.ok(noneRunning(r.state.data))
    }
    const fly390 = await recoverIn('aka_agent_chat_api', 390)
    assert.equal(fly390.result.campaign_input_data_completed, 1)
    pass('Fly / Desktop gọi recover: hành vi như trước V705')

    await q(ROLLBACK)
    assert.equal(await md5Of(CHAT_ORGS), OLD.chat_organizations)
    assert.equal(await md5Of(RECOVER), OLD.recover)
    assert.equal(await aclOf(CHAT_ORGS), localAcl.chat_organizations)
    assert.equal(await aclOf(RECOVER), localAcl.recover)
    assert.deepEqual(await chatOrgs(), EXPECT_BEFORE)
    pass('gỡ: trả đúng md5 và quyền bản production, App Server lại nhận như trước')

    await assert.rejects(q(ROLLBACK), /V705 đã gỡ/)
    await q('ROLLBACK').catch(() => {})
    await q(APPLY)
    assert.deepEqual(await chatOrgs(), EXPECT_AFTER)
    pass('gỡ lần hai bị từ chối; apply lại sau khi gỡ được')

    console.log(`\n${checks} PASS`)
  } finally {
    await db.end().catch(() => {})
    stop()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
