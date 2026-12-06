// Kiểm V728 (bảng auto_notification_events + hai hàm ghi tương tác thông báo) trên PG cục bộ. Không chạm DB thật.
// Chạy: CHAT_REPO=<thư mục có node_modules/pg> node scripts/notification-events/v728-smoke.cjs
// Tuỳ chọn DASHBOARD_REPO=<SqlServerDashboard>: so cột / ràng buộc với bảng dashboard dùng để thử (server/test-support/aka-noti-app-pglite.ts).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')

const ROOT = path.resolve(__dirname, '../..')
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const APPLY = read('migrations/migration_v728_notification_events.sql')
const ROLLBACK = read('migrations/rollback_v728_notification_events.sql')

let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

// auto_assert_automation_identity: nguyên văn thân production (md5 f5079643…, đọc 06/12/2026).
const IDENTITY_FN = `
CREATE OR REPLACE FUNCTION public.auto_assert_automation_identity(p_staff_id bigint, p_organization_id bigint, p_auth_username text, p_auth_password text)
 RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_claim_role text; v_claims jsonb;
BEGIN
  PERFORM private.aka_agent_assert_request_ownership(p_staff_id, NULL, NULL);
  v_claim_role := NULLIF(current_setting('request.jwt.claim.role', true), '');
  IF v_claim_role IS NULL THEN
    BEGIN v_claims := NULLIF(current_setting('request.jwt.claims', true), '')::jsonb; v_claim_role := NULLIF(v_claims ->> 'role', '');
    EXCEPTION WHEN OTHERS THEN v_claim_role := NULL; END;
  END IF;
  IF v_claim_role IS NULL THEN v_claim_role := NULLIF(auth.jwt() ->> 'role', ''); END IF;
  IF v_claim_role = 'service_role' THEN RETURN; END IF;
  IF p_auth_username IS NULL OR p_auth_password IS NULL THEN RAISE EXCEPTION 'automation_auth_required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.org_staff AS staff WHERE staff.id = p_staff_id AND staff.organization_id = p_organization_id
      AND staff.is_active = true AND staff.username = p_auth_username AND staff.password = p_auth_password) THEN
    RAISE EXCEPTION 'automation_auth_invalid';
  END IF;
END;
$function$;`

async function main() {
  const { connect, stop } = startCluster({ port: Number(process.env.V728_TEST_PORT || 55728), label: 'aka-v728-', timeoutMs: 120000 })
  const db = await connect()
  try {
    const rows = async (sql, args = []) => (await db.query(sql, args)).rows
    const val = async (sql, args = []) => Object.values((await rows(sql, args))[0] || {})[0]
    const expectError = async (fn, pattern, label) => {
      let error = null
      try { await fn() } catch (e) { error = e }
      assert.ok(error, `${label}: phải báo lỗi`)
      assert.match(`${error.code} ${error.message}`, pattern, label)
    }
    const runFailing = async (sql, pattern, label) => {
      let error = null
      try { await db.query(sql) } catch (e) { error = e }
      await db.query('ROLLBACK')
      assert.ok(error, `${label}: phải dừng`)
      assert.match(error.message, pattern, label)
    }

    await db.query(`
      CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
      CREATE ROLE aka_agent_chat_api NOLOGIN BYPASSRLS; CREATE ROLE aka_agent_desktop NOLOGIN;
      CREATE SCHEMA private; CREATE SCHEMA auth; CREATE SCHEMA supabase_migrations;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role, aka_agent_desktop, aka_agent_chat_api;
      -- Như Supabase: đối tượng mới trong public mặc định được cấp cho anon / authenticated / service_role.
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
      CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text);
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
      GRANT USAGE ON SCHEMA auth TO PUBLIC;
      CREATE TABLE public.org_staff (id bigint PRIMARY KEY, organization_id bigint NOT NULL, is_active boolean NOT NULL DEFAULT true,
        username text NOT NULL, password text NOT NULL);
      CREATE TABLE public.auto_system_settings (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, key text NOT NULL CONSTRAINT auto_system_settings_key_unique UNIQUE,
        value text, description text, is_secret boolean NOT NULL DEFAULT false, is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE public.auto_notifications (id bigint PRIMARY KEY, organization_id bigint NOT NULL, staff_id bigint NOT NULL,
        event_type text NOT NULL, content_status text NOT NULL DEFAULT 'ready', merged_into_id bigint, read_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now());
      -- Phạm vi token Desktop: thử bằng một cài đặt phiên (production đọc từ JWT phiên Desktop).
      CREATE FUNCTION private.aka_agent_assert_request_ownership(p_staff_id bigint DEFAULT NULL, p_account_id bigint DEFAULT NULL, p_campaign_id bigint DEFAULT NULL)
      RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $$
      DECLARE v_staff bigint := NULLIF(current_setting('test.desktop_staff', true), '')::bigint;
      BEGIN
        IF v_staff IS NULL THEN RETURN true; END IF;
        IF v_staff <= 0 OR (p_staff_id IS NOT NULL AND p_staff_id IS DISTINCT FROM v_staff) THEN
          RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='desktop_staff_scope_denied'; END IF;
        RETURN true;
      END $$;
      GRANT USAGE ON SCHEMA private TO aka_agent_desktop, service_role;
      INSERT INTO public.org_staff VALUES (10, 1, true, 'nv10', 'mk10'), (11, 1, true, 'nv11', 'mk11'), (20, 2, true, 'nv20', 'mk20');
      INSERT INTO public.auto_notifications (id, organization_id, staff_id, event_type, content_status, merged_into_id, read_at) VALUES
        (101, 1, 10, 'report.morning', 'ready', NULL, NULL),
        (102, 1, 10, 'report.scheduled', 'ready', NULL, NULL),
        (103, 1, 10, 'report.morning', 'ready', NULL, now()),
        (104, 1, 10, 'report.morning', 'pending', NULL, NULL),
        (105, 1, 10, 'report.morning', 'ready', 101, NULL),
        (106, 1, 10, 'assistant.proactive', 'ready', NULL, NULL),
        (201, 1, 11, 'report.morning', 'ready', NULL, NULL),
        (301, 2, 20, 'report.morning', 'ready', NULL, NULL);
    `)
    await db.query(IDENTITY_FN)

    // 1. Chốt chặn trước khi chạy.
    await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ('1', 'migration_v728_notification_events')`)
    await runFailing(APPLY, /sổ migration đã có migration_v728_/, 'từ chối khi sổ đã có V728')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations`)
    await db.query(`ALTER FUNCTION public.auto_assert_automation_identity(bigint,bigint,text,text) RENAME TO x_identity`)
    await runFailing(APPLY, /thiếu hàm xác thực Desktop/, 'từ chối khi thiếu hàm xác thực Desktop')
    await db.query(`ALTER FUNCTION public.x_identity(bigint,bigint,text,text) RENAME TO auto_assert_automation_identity`)
    pass('chốt chặn trước khi chạy')

    await db.query(APPLY)
    assert.equal(await val(`SELECT to_regclass('public.auto_notification_events')::text`), 'auto_notification_events')
    assert.equal(await val(`SELECT value FROM public.auto_system_settings WHERE key = 'notifications.events_enabled'`), 'true')
    await runFailing(APPLY, /đã có, không chạy lại/, 'không chạy lại lần hai')
    pass('apply V728')

    // 2. Quyền.
    const priv = await rows(`SELECT
      has_table_privilege('service_role', 'public.auto_notification_events', 'SELECT') AS sr_sel,
      has_table_privilege('anon', 'public.auto_notification_events', 'SELECT') AS anon_sel,
      has_table_privilege('aka_agent_desktop', 'public.auto_notification_events', 'INSERT') AS desk_ins,
      has_function_privilege('service_role', 'public.aka_agent_notification_event(bigint,bigint,text,jsonb)', 'EXECUTE') AS sr_fn,
      has_function_privilege('anon', 'public.aka_agent_notification_event(bigint,bigint,text,jsonb)', 'EXECUTE') AS anon_fn,
      has_function_privilege('authenticated', 'public.aka_agent_notification_event_desktop(bigint,bigint,text,text,jsonb)', 'EXECUTE') AS auth_desk,
      has_function_privilege('aka_agent_desktop', 'public.aka_agent_notification_event_desktop(bigint,bigint,text,text,jsonb)', 'EXECUTE') AS desk_fn,
      has_function_privilege('aka_agent_desktop', 'public.aka_agent_notification_event(bigint,bigint,text,jsonb)', 'EXECUTE') AS desk_web,
      has_function_privilege('service_role', 'private.aka_agent_notification_event_record(bigint,bigint,text,jsonb)', 'EXECUTE') AS sr_private`)
    assert.deepEqual(priv[0], { sr_sel: false, anon_sel: false, desk_ins: false, sr_fn: true, anon_fn: false, auth_desk: false,
      desk_fn: true, desk_web: false, sr_private: false })
    assert.equal(await val(`SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_notification_events'::regclass`), true)
    pass('quyền: bảng đóng, service_role chỉ gọi hàm Web, Desktop chỉ gọi hàm Desktop')

    // Chạy một câu dưới một role trong giao dịch riêng (lỗi thì huỷ, không để giao dịch hỏng cho bước sau).
    const asRole = async (role, sql, args = [], desktopStaff = null) => {
      await db.query('BEGIN')
      try {
        if (desktopStaff != null) await db.query(`SELECT set_config('test.desktop_staff', $1, true)`, [String(desktopStaff)])
        await db.query(`SET LOCAL ROLE ${role}`)
        const out = await rows(sql, args)
        await db.query('COMMIT')
        return out
      } catch (e) { await db.query('ROLLBACK'); throw e }
    }
    // 3. Hàm Web chạy dưới role service_role.
    const web = async (staff, org, surface, payload) =>
      (await asRole('service_role', `SELECT public.aka_agent_notification_event($1, $2, $3, $4::jsonb) AS r`, [staff, org, surface, JSON.stringify(payload)]))[0].r
    const events = () => rows(`SELECT notification_id::int AS id, staff_id::int AS staff_id, organization_id::int AS org, event, surface, detail, suspect, hits, client_version AS v
      FROM public.auto_notification_events ORDER BY notification_id, event, surface, detail, suspect`)
    assert.deepEqual(await web(10, 1, 'web', { event: 'open', ids: [101, 102, 201, 301, 999], clientVersion: 'web-1' }), { ok: true, recorded: 2 })
    assert.deepEqual((await events()).map(e => [e.id, e.staff_id, e.org, e.event, e.surface, e.hits, e.v]),
      [[101, 10, 1, 'open', 'web', 1, 'web-1'], [102, 10, 1, 'open', 'web', 1, 'web-1']])
    pass('chỉ ghi thông báo của đúng nhân viên + tổ chức (id người khác / tổ chức khác / không có bị bỏ)')

    assert.deepEqual(await web(10, 1, 'web', { event: 'open', ids: [101, 101] }), { ok: true, recorded: 1 })
    const e101 = (await events()).find(e => e.id === 101)
    assert.equal(e101.hits, 2)
    assert.equal(e101.v, 'web-1', 'không có phiên bản mới thì giữ phiên bản cũ')
    assert.equal((await events()).length, 2)
    pass('lần sau chỉ tăng hits, id lặp trong một lần gọi tính một')

    await web(10, 1, 'email', { event: 'email_click', ids: [101], detail: 'Open Campaign!!', suspect: true })
    await web(10, 1, 'email', { event: 'email_click', ids: [101], detail: 'Open Campaign!!', suspect: false })
    await web(10, 1, 'email', { event: 'email_click', ids: [101], detail: 'open campaign!!' })
    await web(10, 1, 'ios', { event: 'push_open', ids: [102], suspect: true })
    const clicks = (await events()).filter(e => e.event === 'email_click')
    assert.deepEqual(clicks.map(e => [e.detail, e.suspect, e.hits]), [['open_campaign_', false, 2], ['open_campaign_', true, 1]])
    assert.equal((await events()).find(e => e.event === 'push_open').suspect, false, 'chỉ email_click mang cờ nghi máy quét')
    await web(10, 1, 'web', { event: 'action_click', ids: [106], detail: 'x'.repeat(90) })
    assert.equal((await events()).find(e => e.event === 'action_click').detail.length, 60)
    await web(10, 1, 'web', { event: 'action_click', ids: [106], detail: 'https://evil.example/a?b=c&d=e' })
    assert.ok((await events()).some(e => e.detail === 'https:_evil.example_a_b_c_d_e'), 'chi tiết chỉ giữ ký tự an toàn')
    pass('email_click tách nghi máy quét / thật, chi tiết chuẩn hoá và cắt 60 ký tự')

    await expectError(() => web(10, 1, 'web', { event: 'email_click', ids: [101] }), /notification_event_surface_mismatch/, 'email_click ở web')
    await expectError(() => web(10, 1, 'email', { event: 'open', ids: [101] }), /notification_event_surface_mismatch/, 'open ở email')
    await expectError(() => web(10, 1, 'web', { event: 'push_open', ids: [101] }), /notification_event_surface_mismatch/, 'push_open ở web')
    await expectError(() => web(10, 1, 'desktop', { event: 'open', ids: [101] }), /notification_event_invalid_surface/, 'hàm Web không nhận desktop')
    await expectError(() => web(10, 1, 'web', { event: 'delete', ids: [101] }), /notification_event_invalid_event/, 'sự kiện lạ')
    await expectError(() => web(10, 1, 'web', { event: 'open' }), /notification_event_ids_required/, 'thiếu ids')
    await expectError(() => web(10, 1, 'web', { event: 'open', ids: Array.from({ length: 201 }, (_, i) => i + 1) }), /notification_event_too_many_ids/, 'quá 200 id')
    await expectError(() => web(null, 1, 'web', { event: 'open', ids: [101] }), /notification_event_identity_required/, 'thiếu nhân viên')
    await expectError(() => web(10, 1, 'web', [1, 2]), /notification_event_invalid_payload/, 'payload không phải object')
    assert.deepEqual(await web(10, 1, 'web', { event: 'open', ids: ['101', -5, 1.5, null, {}, 12345678901234567890] }), { ok: true, recorded: 0 })
    pass('đầu vào sai bị từ chối / bỏ qua')

    // 4. "Đọc tất cả": gọi trước khi đánh dấu, ghi các thông báo chưa đọc tới upToId.
    assert.deepEqual(await web(10, 1, 'web', { event: 'read_all', upToId: 105 }), { ok: true, recorded: 2 })
    assert.deepEqual((await events()).filter(e => e.event === 'read_all').map(e => e.id), [101, 102])
    assert.deepEqual(await web(10, 1, 'ios', { event: 'read_all', upToId: 999, eventType: 'assistant.proactive' }), { ok: true, recorded: 1 })
    assert.deepEqual((await events()).filter(e => e.event === 'read_all' && e.surface === 'ios').map(e => e.id), [106])
    await expectError(() => web(10, 1, 'web', { event: 'read_all', upToId: '105' }), /notification_event_invalid_up_to_id/, 'upToId chữ')
    pass('read_all: chỉ thông báo chưa đọc, đã dựng nội dung, không bị gộp, đúng loại')

    // 5. Công tắc khẩn.
    const before = (await events()).length
    await db.query(`UPDATE public.auto_system_settings SET value = 'false' WHERE key = 'notifications.events_enabled'`)
    assert.deepEqual(await web(10, 1, 'web', { event: 'open', ids: [102] }), { ok: true, recorded: 0, disabled: true })
    assert.equal((await events()).length, before)
    await db.query(`UPDATE public.auto_system_settings SET value = 'true' WHERE key = 'notifications.events_enabled'`)
    pass('công tắc khẩn false thì không ghi')

    // 6. Hàm Desktop dưới role aka_agent_desktop, token phiên gắn nhân viên 10.
    const desk = async (staff, org, user, pw, payload, tokenStaff = 10) =>
      (await asRole('aka_agent_desktop', `SELECT public.aka_agent_notification_event_desktop($1, $2, $3, $4, $5::jsonb) AS r`,
        [staff, org, user, pw, JSON.stringify(payload)], tokenStaff))[0].r
    assert.deepEqual(await desk(10, 1, 'nv10', 'mk10', { event: 'toast_click', ids: [101], detail: 'report.morning', clientVersion: '10.9.1' }), { ok: true, recorded: 1 })
    const toast = (await events()).find(e => e.event === 'toast_click')
    assert.deepEqual([toast.surface, toast.detail, toast.v], ['desktop', 'report.morning', '10.9.1'])
    await expectError(() => desk(10, 1, 'nv10', 'sai', { event: 'open', ids: [101] }), /automation_auth_invalid/, 'sai mật khẩu')
    await expectError(() => desk(10, 1, null, null, { event: 'open', ids: [101] }), /automation_auth_required/, 'thiếu tài khoản')
    await expectError(() => desk(11, 1, 'nv11', 'mk11', { event: 'open', ids: [201] }), /desktop_staff_scope_denied/, 'token phiên của nhân viên khác')
    await expectError(() => desk(10, 1, 'nv10', 'mk10', { event: 'push_open', ids: [101] }), /notification_event_surface_mismatch/, 'Desktop không có push_open')
    await expectError(() => asRole('aka_agent_desktop', `SELECT public.aka_agent_notification_event(10, 1, 'web', '{"event":"open","ids":[101]}'::jsonb)`),
      /permission denied/, 'Desktop không gọi được hàm Web')
    await expectError(() => asRole('service_role', `SELECT count(*) FROM public.auto_notification_events`), /permission denied/, 'service_role không đọc thẳng bảng')
    await expectError(() => asRole('anon', `SELECT public.aka_agent_notification_event_desktop(10, 1, 'nv10', 'mk10', '{"event":"open","ids":[102]}'::jsonb)`),
      /permission denied/, 'anon không gọi được hàm Desktop')
    pass('hàm Desktop: xác thực như trung tâm thông báo, nơi luôn là desktop')

    // 7. Dọn thông báo thì dọn luôn tương tác.
    await db.query(`DELETE FROM public.auto_notifications WHERE id = 101`)
    assert.equal(await val(`SELECT count(*)::int FROM public.auto_notification_events WHERE notification_id = 101`), 0)
    pass('xoá thông báo xoá theo tương tác (cascade)')

    // 8. So với bảng dashboard dùng để thử (cùng cột, kiểu, mặc định, ràng buộc).
    const dash = process.env.DASHBOARD_REPO
    if (dash) {
      const src = fs.readFileSync(path.join(dash, 'server/test-support/aka-noti-app-pglite.ts'), 'utf8')
      const m = src.match(/SQL_BANG_SU_KIEN = `([\s\S]*?)`;/)
      assert.ok(m, 'không thấy SQL_BANG_SU_KIEN trong fixture dashboard')
      await db.query('CREATE SCHEMA dash')
      await db.query(m[1].replace('create table public.auto_notification_events', 'create table dash.auto_notification_events'))
      const shape = schema => rows(`SELECT column_name, data_type, is_nullable, coalesce(regexp_replace(column_default, 'nextval.*', 'seq'), '') AS def
        FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'auto_notification_events' ORDER BY column_name`, [schema])
      assert.deepEqual(await shape('public'), await shape('dash'))
      const checksOf = schema => rows(`SELECT pg_get_constraintdef(c.oid) AS d FROM pg_constraint c WHERE c.conrelid = ($1 || '.auto_notification_events')::regclass
        AND c.contype IN ('c', 'u') ORDER BY 1`, [schema])
      const norm = list => list.map(r => r.d).filter(d => !d.includes('hits >= 1') && !d.includes('client_version')).sort()
      assert.deepEqual(norm(await checksOf('public')), norm(await checksOf('dash')))
      await db.query('DROP SCHEMA dash CASCADE')
      pass('khớp cột / ràng buộc với bảng dashboard dùng để thử')
    } else console.log('SKIP so với dashboard (đặt DASHBOARD_REPO)')

    // 9. Gỡ rồi apply lại.
    await db.query(ROLLBACK)
    assert.equal(await val(`SELECT to_regclass('public.auto_notification_events')`), null)
    assert.equal(await val(`SELECT to_regprocedure('public.aka_agent_notification_event(bigint,bigint,text,jsonb)')`), null)
    assert.equal(await val(`SELECT to_regprocedure('private.aka_agent_notification_event_record(bigint,bigint,text,jsonb)')`), null)
    assert.equal(await val(`SELECT count(*)::int FROM public.auto_system_settings WHERE key = 'notifications.events_enabled'`), 0)
    await db.query(APPLY)
    assert.deepEqual(await web(10, 1, 'web', { event: 'open', ids: [102] }), { ok: true, recorded: 1 })
    pass('gỡ sạch, apply lại được')

    console.log(`\nV728 smoke: ${checks} nhóm đạt`)
  } finally {
    await db.end().catch(() => {})
    stop()
  }
}

main().catch(error => { console.error(error); process.exit(1) })
