// Kiểm V724 (app iPhone làm mới đăng ký máy nhận thông báo không còn lỗi 23502) trên PG17 cục bộ. Không chạm DB thật.
// Dựng private.aka_agent_notification_center từ đúng câu CREATE của V621 (md5 phải trùng bản đọc trên akachat 04/12/2026),
// tái hiện lỗi, apply V724, kiểm từng nhánh của luật user_removed, gỡ, apply lại, và các chốt chặn của migration.
// Chạy: node scripts/test-v724-notification-device-reregister.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { startCluster } = require('./fixtures/campaign-outcome-engine/pg-fixture.cjs')

const ROOT = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8')
const APPLY = read('migrations/migration_v724_notification_device_reregister_active.sql')
const ROLLBACK = read('migrations/rollback_v724_notification_device_reregister_active.sql')
const V621 = read('migrations/migration_v621_notification_daily_reports.sql')
const V457 = read('migrations/migration_v457_notification_center.sql')
// md5(pg_get_functiondef) đọc trên akachat 04/12/2026.
const PROD_CENTER_MD5 = '00d45d1c0fcad33d75134f8269fa6565'
const PROD_FLAG_MD5 = '149fe3f20b7d4d03fbf0bb2c6050a0a5'
const TARGET_CENTER_MD5 = 'd1e9163dd47b507457421ded827c5c4a'
const SIG = 'private.aka_agent_notification_center(bigint,bigint,text,text,jsonb,uuid)'

// Cắt đúng một câu CREATE của hàm từ tệp migration (tới dòng đóng $function$ / $$ đầu tiên sau nó).
function extractFunction(source, header, closer) {
  const start = source.indexOf(header)
  assert.notEqual(start, -1, `không thấy ${header}`)
  assert.equal(source.indexOf(header, start + 1), -1, `${header} xuất hiện hơn một lần`)
  const end = source.indexOf(closer, start)
  assert.notEqual(end, -1, `không thấy ${closer} sau ${header}`)
  return source.slice(start, end + closer.length)
}
// V621 chép nguyên văn pg_get_functiondef rồi thêm ";" ở dòng riêng.
const CENTER_SQL = extractFunction(V621, 'CREATE OR REPLACE FUNCTION private.aka_agent_notification_center(', '\n$function$\n;')
const FLAG_SQL = extractFunction(V457, 'CREATE FUNCTION private.aka_agent_notification_flag(', '\n$$;')

let checks = 0
const pass = label => { checks++; console.log('PASS', label) }

const SESSION_10 = '00000000-0000-4000-8000-000000000010'
const SESSION_11 = '00000000-0000-4000-8000-000000000011'
const INSTALL_A = '00000000-0000-4000-8000-0000000000aa'
const INSTALL_B = '00000000-0000-4000-8000-0000000000bb'
const TOKEN = n => String(n).repeat(64).slice(0, 64)

async function main() {
  const { connect, stop } = startCluster({ port: Number(process.env.V724_TEST_PORT || 55724), label: 'aka-v724-' })
  const db = await connect()
  try {
    const val = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0]
    const centerMd5 = () => val(`SELECT md5(pg_get_functiondef('${SIG}'::regprocedure))`)
    const attrs = () => val(`SELECT jsonb_build_object('owner', pg_get_userbyid(proowner), 'acl', proacl::text, 'secdef', prosecdef,
      'volatile', provolatile::text, 'config', proconfig::text) FROM pg_proc WHERE oid = '${SIG}'::regprocedure`)
    const center = (staff, session, action, payload) => db.query(
      `SELECT private.aka_agent_notification_center($1, 1, 'ios', $2, $3::jsonb, $4::uuid) AS r`,
      [staff, action, JSON.stringify(payload), session]).then(r => r.rows[0].r)
    const register = (staff, session, installationId, extra = {}) => center(staff, session, 'register_device', {
      installationId, bundleId: 'net.akabiz.agent', apnsEnvironment: 'production', permissionStatus: 'granted', ...extra })
    const device = installationId => db.query(`SELECT id, staff_id, is_active, deactivated_reason, push_token, app_version, permission_status
      FROM public.auto_notification_devices WHERE installation_id = $1`, [installationId]).then(r => r.rows[0])
    const expectError = async (fn, pattern, label) => {
      await db.query('SAVEPOINT expect_error')
      let error = null
      try { await fn() } catch (e) { error = e }
      await db.query('ROLLBACK TO SAVEPOINT expect_error')
      assert.ok(error, `${label}: phải báo lỗi`)
      assert.match(`${error.code} ${error.message}`, pattern, label)
    }
    // Migration tự BEGIN/COMMIT: lỗi giữa chừng để lại giao dịch hỏng, phải ROLLBACK trên client.
    const runFailing = async (sql, pattern, label) => {
      let error = null
      try { await db.query(sql) } catch (e) { error = e }
      await db.query('ROLLBACK')
      assert.ok(error, `${label}: phải dừng`)
      assert.match(error.message, pattern, label)
    }

    // Chỉ các bảng / hàm mà nhánh register_device / unregister_device đọc; bảng thiết bị theo đúng DDL production.
    await db.query(`
      CREATE SCHEMA private;
      CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text);
      CREATE TABLE public.org_staff (id bigint PRIMARY KEY, organization_id bigint NOT NULL, is_active boolean, deleted_at timestamptz);
      CREATE TABLE public.auto_control_sessions (id uuid PRIMARY KEY, staff_id bigint NOT NULL, client_type text NOT NULL,
        revoked_at timestamptz, expires_at timestamptz NOT NULL);
      CREATE TABLE public.auto_email_notification_settings (staff_id bigint PRIMARY KEY);
      CREATE TABLE public.auto_notifications (id bigint PRIMARY KEY);
      CREATE TABLE public.auto_notification_devices (
        id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        staff_id bigint NOT NULL, organization_id bigint NOT NULL, control_session_id uuid,
        installation_id uuid NOT NULL CONSTRAINT auto_notification_devices_installation_unique UNIQUE,
        platform text NOT NULL DEFAULT 'ios' CHECK (platform = 'ios'),
        device_name text CHECK (device_name IS NULL OR char_length(device_name) <= 120),
        device_model text CHECK (device_model IS NULL OR char_length(device_model) <= 120),
        os_version text CHECK (os_version IS NULL OR char_length(os_version) <= 40),
        app_version text CHECK (app_version IS NULL OR char_length(app_version) <= 40),
        bundle_id text NOT NULL CHECK (bundle_id = ANY (ARRAY['net.akabiz.agent', 'net.akabiz.agent.dev'])),
        provider text NOT NULL DEFAULT 'apns' CHECK (provider = 'apns'),
        push_token text CHECK (push_token IS NULL OR push_token ~ '^[0-9a-f]{32,200}$'),
        apns_environment text NOT NULL DEFAULT 'production' CHECK (apns_environment = ANY (ARRAY['sandbox', 'production'])),
        permission_status text CHECK (permission_status IS NULL OR permission_status = ANY (ARRAY['granted', 'denied', 'undetermined', 'provisional'])),
        is_enabled boolean NOT NULL DEFAULT true,
        is_active boolean NOT NULL DEFAULT true,
        deactivated_reason text CHECK (deactivated_reason IS NULL OR deactivated_reason = ANY (ARRAY['logout', 'session_revoked', 'token_invalid', 'staff_changed', 'user_removed'])),
        last_registered_at timestamptz NOT NULL DEFAULT now(), last_success_at timestamptz, last_failure_at timestamptz,
        failure_count integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
      CREATE UNIQUE INDEX uq_auto_notification_devices_active_token ON public.auto_notification_devices (push_token) WHERE is_active AND push_token IS NOT NULL;
      INSERT INTO public.org_staff VALUES (10, 1, true, NULL), (11, 1, true, NULL);
      INSERT INTO public.auto_control_sessions VALUES ('${SESSION_10}', 10, 'native', NULL, now() + interval '1 day'),
                                                      ('${SESSION_11}', 11, 'native', NULL, now() + interval '1 day');
    `)
    await db.query(FLAG_SQL)
    await db.query(CENTER_SQL)
    await db.query(`REVOKE ALL ON FUNCTION ${SIG} FROM PUBLIC`)
    assert.equal(await val(`SELECT md5(pg_get_functiondef('private.aka_agent_notification_flag(jsonb,boolean)'::regprocedure))`), PROD_FLAG_MD5)
    assert.equal(await centerMd5(), PROD_CENTER_MD5, 'hàm dựng từ V621 phải trùng md5 production, nếu không preflight V724 không kiểm được gì')
    const prodAttrs = await attrs()
    assert.deepEqual(prodAttrs, { owner: 'postgres', acl: '{postgres=X/postgres}', secdef: true, volatile: 'v', config: '{"search_path=pg_catalog, public"}' })
    pass('dựng lại hàm từ V621: md5 và thuộc tính trùng production')

    // Tái hiện lỗi production.
    await db.query('BEGIN')
    const first = await register(10, SESSION_10, INSTALL_A, { pushToken: TOKEN(1) })
    assert.equal(first.active, true)
    await expectError(() => register(10, SESSION_10, INSTALL_A, { pushToken: TOKEN(2) }), /23502 .*is_active/, 'làm mới tự động')
    await register(10, SESSION_10, INSTALL_A, { pushToken: TOKEN(2), explicit: true })
    await db.query('ROLLBACK')
    pass('trước V724: lần đầu được, làm mới tự động máy đang hoạt động báo 23502 is_active; bật tay thì được')

    // Chốt chặn trước khi apply.
    await db.query(`INSERT INTO supabase_migrations.schema_migrations VALUES ('20261204000000', 'migration_v724_test')`)
    await runFailing(APPLY, /sổ migration đã có migration_v724_/, 'sổ đã có V724')
    await db.query(`DELETE FROM supabase_migrations.schema_migrations`)
    await db.query(CENTER_SQL.replace("'notification_invalid_client'", "'notification_invalid_client_drift'"))
    await runFailing(APPLY, /khác bản đã đọc 04\/12\/2026/, 'hàm lệch md5')
    await db.query(CENTER_SQL)
    assert.equal(await centerMd5(), PROD_CENTER_MD5)
    await runFailing(ROLLBACK, /không phải bản sau V724/, 'gỡ khi chưa apply')
    assert.equal(await centerMd5(), PROD_CENTER_MD5)
    pass('chốt chặn: sổ đã có V724, hàm lệch md5 và gỡ khi chưa apply đều dừng, không đổi gì')

    await db.query(APPLY)
    assert.equal(await centerMd5(), TARGET_CENTER_MD5)
    assert.deepEqual(await attrs(), prodAttrs)
    const body = await val(`SELECT prosrc FROM pg_proc WHERE oid = '${SIG}'::regprocedure`)
    assert.ok(body.includes("is_active = NOT coalesce(dv.deactivated_reason = 'user_removed' AND dv.staff_id = EXCLUDED.staff_id AND NOT v_explicit, false),"))
    assert.ok(!body.includes("is_active = NOT (dv.deactivated_reason"))
    pass('apply V724: md5 đích d1e9163d, owner / quyền / SECURITY DEFINER / search_path giữ nguyên')

    await runFailing(APPLY, /đã là bản sau V724/, 'apply lần hai')
    pass('apply lần hai dừng, không đổi gì')

    const behaviour = async label => {
      await db.query('BEGIN')
      // 1. Làm mới tự động máy đang hoạt động: lưu token / phiên bản / quyền mới, vẫn hoạt động.
      await register(10, SESSION_10, INSTALL_A, { pushToken: TOKEN(1), appVersion: '1.0' })
      const refreshed = await register(10, SESSION_10, INSTALL_A, { pushToken: TOKEN(2), appVersion: '1.1', permissionStatus: 'provisional' })
      assert.equal(refreshed.active, true)
      assert.deepEqual(await device(INSTALL_A), { ...(await device(INSTALL_A)), is_active: true, deactivated_reason: null,
        push_token: TOKEN(2), app_version: '1.1', permission_status: 'provisional' })
      // 2. Bị gỡ từ nơi khác (user_removed), làm mới tự động cùng người: giữ tắt, giữ lý do.
      const id = (await device(INSTALL_A)).id
      assert.equal((await center(10, SESSION_10, 'unregister_device', { deviceId: Number(id) })).updated, 1)
      const kept = await register(10, SESSION_10, INSTALL_A, { pushToken: TOKEN(2) })
      assert.equal(kept.active, false)
      assert.equal((await device(INSTALL_A)).deactivated_reason, 'user_removed')
      // 3. Người đó bật tay trên chính máy: bật lại, xoá lý do.
      const explicit = await register(10, SESSION_10, INSTALL_A, { pushToken: TOKEN(2), explicit: true })
      assert.equal(explicit.active, true)
      assert.equal((await device(INSTALL_A)).deactivated_reason, null)
      // 4. Bị gỡ rồi máy chuyển sang người khác: bật cho người mới.
      await center(10, SESSION_10, 'unregister_device', { deviceId: Number(id) })
      const moved = await register(11, SESSION_11, INSTALL_A, { pushToken: TOKEN(3) })
      assert.equal(moved.active, true)
      assert.equal((await device(INSTALL_A)).staff_id, '11')
      // 5. Đăng xuất (logout) rồi làm mới tự động: bật lại như trước.
      await center(11, SESSION_11, 'unregister_device', { current: true })
      assert.equal((await device(INSTALL_A)).deactivated_reason, 'logout')
      assert.equal((await register(11, SESSION_11, INSTALL_A, { pushToken: TOKEN(3) })).active, true)
      // 6. Máy khác lấy token đang dùng: máy cũ tắt staff_changed (không đổi).
      await register(11, SESSION_11, INSTALL_B, { pushToken: TOKEN(3) })
      assert.equal((await device(INSTALL_A)).deactivated_reason, 'staff_changed')
      assert.equal((await device(INSTALL_B)).is_active, true)
      // 7. Làm mới máy chưa có token.
      assert.equal((await register(11, SESSION_11, INSTALL_B, {})).active, true)
      await db.query('ROLLBACK')
      pass(label)
    }
    await behaviour('sau V724: làm mới tự động được; user_removed, bật tay, đổi người, logout, staff_changed giữ đúng luật cũ')

    await db.query(ROLLBACK)
    assert.equal(await centerMd5(), PROD_CENTER_MD5)
    assert.deepEqual(await attrs(), prodAttrs)
    await db.query('BEGIN')
    await register(10, SESSION_10, INSTALL_A, { pushToken: TOKEN(1) })
    await expectError(() => register(10, SESSION_10, INSTALL_A, { pushToken: TOKEN(1) }), /23502/, 'sau khi gỡ')
    await db.query('ROLLBACK')
    pass('gỡ V724: về đúng md5 production và thuộc tính cũ, lỗi cũ quay lại')

    await db.query(APPLY)
    assert.equal(await centerMd5(), TARGET_CENTER_MD5)
    await behaviour('apply lại sau khi gỡ: hành vi như lần đầu')
    console.log(`OK: ${checks} bước kiểm đạt`)
  } finally {
    await db.end().catch(() => {})
    stop()
  }
}

main().catch(error => { console.error(error); process.exit(1) })
