-- migration_v794_notification_stop_when_expired: tổ chức không còn gói nào còn hạn thì thôi nhận email / thông báo đẩy của app.
--
-- Vì sao (đo trên akachat 14/12/2026, phương án docs/NOTIFICATION_STOP_WHEN_EXPIRED.md): hai hàm quyết định việc gửi chỉ hỏi
-- public.aka_agent_app_access_staff_allowed, mà hàm đó chỉ xét hạn gói với tổ chức tách quyền (có akaBiz Chat, 26 tổ chức);
-- mọi tổ chức khác luôn được qua. 7 ngày: 9.038 / 17.824 tin Chào ngày mới dựng cho tổ chức đã hết mọi gói (15 tin được xem),
-- 2.968 / 11.345 email thông báo tới nhóm này. Người dùng chốt 14/12/2026: dừng khi tổ chức không còn gói nào còn hạn.
--
-- Thay đổi (không thêm bảng, không thêm cột):
-- 1) Hàm mới private.aka_agent_notification_org_active(p_org, p_now): true khi công tắc notifications.expired_stop chưa bật
--    (bật = on / true / 1 / yes, như notifications.enabled),
--    hoặc tổ chức còn ít nhất một dòng org_organization_product chưa xoá có ngày hết hạn (ngày Việt Nam, như
--    private.app_access_packages) >= hôm nay - notifications.expired_grace_days. Gói nào cũng tính, kể cả dùng thử.
--    Không biết tổ chức (NULL) thì coi là còn gói: chỉ chặn khi biết chắc đã hết hạn.
-- 2) private.aka_agent_notification_schedule_reports: thêm điều kiện đó vào v_allowed. Không được phép thì không tạo Chào ngày
--    mới / báo cáo định kỳ, next_run_at vẫn nhảy sang mốc sau như trước (gia hạn xong tự nhận lại từ mốc kế tiếp, không dồn).
-- 3) private.aka_agent_notification_fanout: sau nhánh staff_not_allowed thêm nhánh package_expired cho mọi loại tin trừ
--    system.verify_email và system.test: email_state / push_state = 'skipped', last_error = 'package_expired', không tạo lượt
--    gửi. Tin vẫn nằm trong app (content_status không đổi).
-- 3b) Ba hàm tự tạo lượt gửi không qua fanout (tìm ra ở vòng kiểm thử 14/12/2026: trên production chỉ 5 hàm INSERT vào
--    auto_notification_deliveries): private.aka_agent_proactive_emit (Trợ lý aka chủ động, đẩy + email),
--    private.aka_agent_ai_assistant_notify (kết quả Trợ lý aka / Hẹn lịch aka, đẩy + email kể cả lịch khách tự bật email),
--    private.ai_core_emit (phiếu báo Trung tâm AI, chỉ đẩy): thêm cùng điều kiện vào v_allowed. Bị chặn thì như nhân viên bị
--    khoá sẵn có của từng hàm: tin vẫn ghi trong app, không lượt gửi, email_state / push_state 'none' (không đánh dấu).
-- 4) Hai dòng auto_system_settings: notifications.expired_stop = 'off' (áp xong CHƯA đổi hành vi; bật bằng
--    UPDATE public.auto_system_settings SET value = 'on', updated_at = now() WHERE key = 'notifications.expired_stop';)
--    và notifications.expired_grace_days = '3' (0 = dừng từ hôm sau ngày hết hạn; tối đa 365).
--
-- Không sửa public.aka_agent_app_access_staff_allowed (còn dùng cho đăng nhập, chạy chiến dịch, quét QR).
-- Cách dựng như V724: đọc định nghĩa đang chạy bằng pg_get_functiondef, khoá md5 bản đọc trên akachat 14/12/2026, thay đúng một
-- chỗ ở mỗi hàm rồi chạy lại; sau khi thay kiểm md5 đích và owner / quyền / SECURITY DEFINER / volatility / search_path không
-- đổi. Chữ ký năm hàm không đổi; một hàm khác bản đã đọc thì dừng, huỷ cả giao dịch (không hàm nào bị đổi dở).
-- Kiểm: scripts/notification-expired-stop/smoke_v794.sh (Postgres cục bộ). Gỡ: rollback_v794_notification_stop_when_expired.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $v794_guard$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
     AND EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v794_%') THEN
    RAISE EXCEPTION 'V794: sổ migration đã có migration_v794_%%, không chạy lại';
  END IF;
  IF to_regprocedure('private.aka_agent_notification_org_active(bigint,timestamp with time zone)') IS NOT NULL THEN
    RAISE EXCEPTION 'V794: private.aka_agent_notification_org_active đã có, không chạy lại';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key IN ('notifications.expired_stop', 'notifications.expired_grace_days')) THEN
    RAISE EXCEPTION 'V794: auto_system_settings đã có notifications.expired_stop / notifications.expired_grace_days';
  END IF;
  IF to_regprocedure('private.aka_agent_notification_setting(text,text)') IS NULL
     OR to_regprocedure('private.aka_agent_notification_int_setting(text,integer)') IS NULL THEN
    RAISE EXCEPTION 'V794: thiếu private.aka_agent_notification_setting / aka_agent_notification_int_setting';
  END IF;
END
$v794_guard$;

CREATE FUNCTION private.aka_agent_notification_org_active(p_org bigint, p_now timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT p_org IS NULL
      OR lower(btrim(coalesce(private.aka_agent_notification_setting('notifications.expired_stop', 'off'), 'off'))) NOT IN ('on', 'true', '1', 'yes')
      OR EXISTS (
        SELECT 1 FROM public.org_organization_product p
         WHERE p.organization_id = p_org AND p.is_deleted IS NOT TRUE
           AND (p.expiration_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
               >= (coalesce(p_now, now()) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                  - least(private.aka_agent_notification_int_setting('notifications.expired_grace_days', 3), 365))
$function$;

REVOKE ALL ON FUNCTION private.aka_agent_notification_org_active(bigint, timestamp with time zone) FROM PUBLIC;

INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active) VALUES
  ('notifications.expired_stop', 'off',
   'V794: on (hoặc true / 1 / yes) = tổ chức không còn gói nào còn hạn (quá notifications.expired_grace_days) thì không tạo Chào ngày mới / báo cáo định kỳ và không gửi email / thông báo đẩy. Giá trị khác = gửi như trước V794.',
   false, true),
  ('notifications.expired_grace_days', '3',
   'V794: số ngày sau ngày hết hạn của gói hết hạn muộn nhất vẫn gửi thông báo (0 = dừng từ hôm sau ngày hết hạn, tối đa 365). Chỉ có tác dụng khi notifications.expired_stop = on.',
   false, true);

DO $v794$
DECLARE
  c_reports_source_md5 constant text := 'c72d5b2380e374a7c6061a6b87367269';
  c_reports_target_md5 constant text := 'eb10ef5a029e74869b40d9a5502188a2';
  c_fanout_source_md5 constant text := '461b803b4ce316a214e4615679f40668';
  c_fanout_target_md5 constant text := 'a4cde0e7a12621da5e0db6c5f2ac30e8';
  c_reports_old constant text := $old$
      INTO v_allowed FROM public.org_staff st WHERE st.id = r.staff_id;
$old$;
  c_reports_new constant text := $new$
           -- V794: tổ chức không còn gói nào còn hạn (quá ân hạn) thì không lập Chào ngày mới / báo cáo định kỳ.
           AND private.aka_agent_notification_org_active(st.organization_id, p_now)
      INTO v_allowed FROM public.org_staff st WHERE st.id = r.staff_id;
$new$;
  c_fanout_old constant text := $old$
    RETURN jsonb_build_object('ok', true, 'email', 0, 'push', 0, 'skipped', 'staff_not_allowed');
  END IF;
$old$;
  c_fanout_new constant text := $new$
    RETURN jsonb_build_object('ok', true, 'email', 0, 'push', 0, 'skipped', 'staff_not_allowed');
  END IF;
  -- V794: tổ chức không còn gói nào còn hạn (quá ân hạn) thì không gửi email / thông báo đẩy; tin vẫn nằm trong app.
  -- Thư xác nhận địa chỉ và thư gửi thử vẫn đi.
  IF n.event_type NOT IN ('system.verify_email', 'system.test')
     AND NOT private.aka_agent_notification_org_active(n.organization_id, v_now) THEN
    UPDATE public.auto_notifications SET email_state = 'skipped', push_state = 'skipped', last_error = 'package_expired', updated_at = v_now
     WHERE id = n.id;
    RETURN jsonb_build_object('ok', true, 'email', 0, 'push', 0, 'skipped', 'package_expired');
  END IF;
$new$;
  c_emit_source_md5 constant text := '458a7ac22d06de94e2f5efa68a09bcf5';
  c_emit_target_md5 constant text := '46a7e85b820acd44bc0587f7773e9d5a';
  c_emit_old constant text := $old$
    INTO v_allowed FROM public.org_staff st WHERE st.id = p_staff_id;
$old$;
  c_emit_new constant text := $new$
         -- V794: tổ chức không còn gói nào còn hạn (quá ân hạn) thì không gửi đẩy / email của tin Trợ lý aka chủ động; tin vẫn nằm trong app.
         AND private.aka_agent_notification_org_active(st.organization_id, v_now)
    INTO v_allowed FROM public.org_staff st WHERE st.id = p_staff_id;
$new$;
  c_notify_source_md5 constant text := '5fe1f904c9efc35f0bc424103d6bc3d9';
  c_notify_target_md5 constant text := 'c6c2c0a83055e4956623a623c4d842f0';
  c_notify_old constant text := $old$
    INTO v_allowed FROM public.org_staff st WHERE st.id = m.assistant_staff_id;
$old$;
  c_notify_new constant text := $new$
         -- V794: tổ chức không còn gói nào còn hạn (quá ân hạn) thì không gửi đẩy / email kết quả Trợ lý aka, Hẹn lịch aka; tin vẫn nằm trong app.
         AND private.aka_agent_notification_org_active(st.organization_id, v_now)
    INTO v_allowed FROM public.org_staff st WHERE st.id = m.assistant_staff_id;
$new$;
  c_core_source_md5 constant text := 'e6b45a5587909a5976564577b3628639';
  c_core_target_md5 constant text := '33a8301df20f8b22acf15c08e4ca9d6d';
  c_core_old constant text := $old$
    INTO v_allowed FROM public.org_staff st WHERE st.id = n.staff_id;
$old$;
  c_core_new constant text := $new$
         -- V794: tổ chức không còn gói nào còn hạn (quá ân hạn) thì không gửi đẩy phiếu báo Trung tâm AI; tin vẫn nằm trong app.
         AND private.aka_agent_notification_org_active(st.organization_id, p_now)
    INTO v_allowed FROM public.org_staff st WHERE st.id = n.staff_id;
$new$;
  v_helper regprocedure := to_regprocedure('private.aka_agent_notification_org_active(bigint,timestamp with time zone)');
  v_item record;
  v_def text;
  v_next text;
  v_before jsonb;
  v_after jsonb;
BEGIN
  -- Hàm mới chỉ chủ hàm được gọi, như các hàm private khác của nền thông báo.
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = v_helper AND a.grantee <> p.proowner) THEN
    RAISE EXCEPTION 'V794: private.aka_agent_notification_org_active còn quyền cho vai trò khác chủ hàm';
  END IF;

  FOR v_item IN
    SELECT * FROM (VALUES
      ('private.aka_agent_notification_schedule_reports(timestamp with time zone)', c_reports_source_md5, c_reports_target_md5, c_reports_old, c_reports_new),
      ('private.aka_agent_notification_fanout(bigint)', c_fanout_source_md5, c_fanout_target_md5, c_fanout_old, c_fanout_new),
      ('private.aka_agent_proactive_emit(bigint,bigint,bigint[],text,boolean,boolean,timestamp with time zone)', c_emit_source_md5, c_emit_target_md5, c_emit_old, c_emit_new),
      ('private.aka_agent_ai_assistant_notify(bigint)', c_notify_source_md5, c_notify_target_md5, c_notify_old, c_notify_new),
      ('private.ai_core_emit(bigint,boolean,timestamp with time zone)', c_core_source_md5, c_core_target_md5, c_core_old, c_core_new)
    ) AS t(sig, source_md5, target_md5, old_text, new_text)
  LOOP
    IF to_regprocedure(v_item.sig) IS NULL THEN
      RAISE EXCEPTION 'V794: thiếu %', v_item.sig;
    END IF;
    v_def := pg_get_functiondef(to_regprocedure(v_item.sig));
    IF md5(v_def) = v_item.target_md5 THEN
      RAISE EXCEPTION 'V794: % đã là bản sau V794 (md5 %), không chạy lại', v_item.sig, v_item.target_md5;
    END IF;
    IF md5(v_def) IS DISTINCT FROM v_item.source_md5 THEN
      RAISE EXCEPTION 'V794: % khác bản đã đọc 14/12/2026 (md5 %, cần %), đọc lại rồi sinh lại', v_item.sig, md5(v_def), v_item.source_md5;
    END IF;
    IF (length(v_def) - length(replace(v_def, v_item.old_text, ''))) / length(v_item.old_text) <> 1 THEN
      RAISE EXCEPTION 'V794: đoạn cần sửa của % không xuất hiện đúng một lần', v_item.sig;
    END IF;
    v_next := replace(v_def, v_item.old_text, v_item.new_text);
    IF md5(v_next) IS DISTINCT FROM v_item.target_md5 THEN
      RAISE EXCEPTION 'V794: bản sau khi thay của % có md5 %, cần %', v_item.sig, md5(v_next), v_item.target_md5;
    END IF;

    SELECT jsonb_build_object('owner', pg_get_userbyid(p.proowner), 'acl', p.proacl::text, 'secdef', p.prosecdef,
                              'volatile', p.provolatile::text, 'config', p.proconfig::text)
      INTO v_before FROM pg_proc p WHERE p.oid = to_regprocedure(v_item.sig);

    EXECUTE v_next;

    IF md5(pg_get_functiondef(to_regprocedure(v_item.sig))) IS DISTINCT FROM v_item.target_md5 THEN
      RAISE EXCEPTION 'V794: sau khi thay % có md5 %, cần %', v_item.sig, md5(pg_get_functiondef(to_regprocedure(v_item.sig))), v_item.target_md5;
    END IF;
    SELECT jsonb_build_object('owner', pg_get_userbyid(p.proowner), 'acl', p.proacl::text, 'secdef', p.prosecdef,
                              'volatile', p.provolatile::text, 'config', p.proconfig::text)
      INTO v_after FROM pg_proc p WHERE p.oid = to_regprocedure(v_item.sig);
    IF v_after IS DISTINCT FROM v_before THEN
      RAISE EXCEPTION 'V794: thuộc tính % đổi sau khi thay (trước %, sau %)', v_item.sig, v_before, v_after;
    END IF;
  END LOOP;
END
$v794$;

COMMIT;
