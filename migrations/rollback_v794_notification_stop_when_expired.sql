-- rollback_v794_notification_stop_when_expired: trả private.aka_agent_notification_schedule_reports và
-- private.aka_agent_notification_fanout về bản trước V794 (md5 c72d5b2380e374a7c6061a6b87367269 và
-- 461b803b4ce316a214e4615679f40668), xoá private.aka_agent_notification_org_active và hai dòng cài đặt
-- notifications.expired_stop / notifications.expired_grace_days. Gỡ xong tổ chức hết hạn lại nhận thông báo như trước.
-- Muốn dừng tạm thì KHÔNG cần gỡ: UPDATE public.auto_system_settings SET value = 'off' WHERE key = 'notifications.expired_stop'.
-- Chỉ chạy được khi cả hai hàm đúng là bản sau V794; khác thì dừng, không đổi gì. Không đụng sổ migration.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $v794_rollback$
DECLARE
  c_reports_source_md5 constant text := 'eb10ef5a029e74869b40d9a5502188a2';
  c_reports_target_md5 constant text := 'c72d5b2380e374a7c6061a6b87367269';
  c_fanout_source_md5 constant text := 'a4cde0e7a12621da5e0db6c5f2ac30e8';
  c_fanout_target_md5 constant text := '461b803b4ce316a214e4615679f40668';
  c_reports_old constant text := $old$
           -- V794: tổ chức không còn gói nào còn hạn (quá ân hạn) thì không lập Chào ngày mới / báo cáo định kỳ.
           AND private.aka_agent_notification_org_active(st.organization_id, p_now)
      INTO v_allowed FROM public.org_staff st WHERE st.id = r.staff_id;
$old$;
  c_reports_new constant text := $new$
      INTO v_allowed FROM public.org_staff st WHERE st.id = r.staff_id;
$new$;
  c_fanout_old constant text := $old$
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
$old$;
  c_fanout_new constant text := $new$
    RETURN jsonb_build_object('ok', true, 'email', 0, 'push', 0, 'skipped', 'staff_not_allowed');
  END IF;
$new$;
  v_item record;
  v_def text;
  v_next text;
  v_before jsonb;
  v_after jsonb;
BEGIN
  -- Kiểm cả hai hàm trước khi đổi bất cứ gì.
  FOR v_item IN
    SELECT * FROM (VALUES
      ('private.aka_agent_notification_schedule_reports(timestamp with time zone)', c_reports_source_md5),
      ('private.aka_agent_notification_fanout(bigint)', c_fanout_source_md5)
    ) AS t(sig, source_md5)
  LOOP
    IF to_regprocedure(v_item.sig) IS NULL THEN
      RAISE EXCEPTION 'rollback V794: thiếu %', v_item.sig;
    END IF;
    IF md5(pg_get_functiondef(to_regprocedure(v_item.sig))) IS DISTINCT FROM v_item.source_md5 THEN
      RAISE EXCEPTION 'rollback V794: % không phải bản sau V794 (md5 %, cần %)', v_item.sig,
        md5(pg_get_functiondef(to_regprocedure(v_item.sig))), v_item.source_md5;
    END IF;
  END LOOP;

  FOR v_item IN
    SELECT * FROM (VALUES
      ('private.aka_agent_notification_schedule_reports(timestamp with time zone)', c_reports_target_md5, c_reports_old, c_reports_new),
      ('private.aka_agent_notification_fanout(bigint)', c_fanout_target_md5, c_fanout_old, c_fanout_new)
    ) AS t(sig, target_md5, old_text, new_text)
  LOOP
    v_def := pg_get_functiondef(to_regprocedure(v_item.sig));
    IF (length(v_def) - length(replace(v_def, v_item.old_text, ''))) / length(v_item.old_text) <> 1 THEN
      RAISE EXCEPTION 'rollback V794: đoạn V794 của % không xuất hiện đúng một lần', v_item.sig;
    END IF;
    v_next := replace(v_def, v_item.old_text, v_item.new_text);
    IF md5(v_next) IS DISTINCT FROM v_item.target_md5 THEN
      RAISE EXCEPTION 'rollback V794: bản sau khi gỡ của % có md5 %, cần %', v_item.sig, md5(v_next), v_item.target_md5;
    END IF;

    SELECT jsonb_build_object('owner', pg_get_userbyid(p.proowner), 'acl', p.proacl::text, 'secdef', p.prosecdef,
                              'volatile', p.provolatile::text, 'config', p.proconfig::text)
      INTO v_before FROM pg_proc p WHERE p.oid = to_regprocedure(v_item.sig);

    EXECUTE v_next;

    IF md5(pg_get_functiondef(to_regprocedure(v_item.sig))) IS DISTINCT FROM v_item.target_md5 THEN
      RAISE EXCEPTION 'rollback V794: sau khi gỡ % có md5 %, cần %', v_item.sig,
        md5(pg_get_functiondef(to_regprocedure(v_item.sig))), v_item.target_md5;
    END IF;
    SELECT jsonb_build_object('owner', pg_get_userbyid(p.proowner), 'acl', p.proacl::text, 'secdef', p.prosecdef,
                              'volatile', p.provolatile::text, 'config', p.proconfig::text)
      INTO v_after FROM pg_proc p WHERE p.oid = to_regprocedure(v_item.sig);
    IF v_after IS DISTINCT FROM v_before THEN
      RAISE EXCEPTION 'rollback V794: thuộc tính % đổi sau khi gỡ (trước %, sau %)', v_item.sig, v_before, v_after;
    END IF;
  END LOOP;
END
$v794_rollback$;

-- Hai hàm đã thôi gọi hàm mới nên xoá được.
DROP FUNCTION private.aka_agent_notification_org_active(bigint, timestamp with time zone);
DELETE FROM public.auto_system_settings WHERE key IN ('notifications.expired_stop', 'notifications.expired_grace_days');

COMMIT;
