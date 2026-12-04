-- rollback_v724_notification_device_reregister_active: trả private.aka_agent_notification_center về bản trước V724
-- (md5 00d45d1c0fcad33d75134f8269fa6565, đích của V621). Gỡ xong thì lỗi 23502 khi app làm mới đăng ký máy quay lại.
-- Chỉ chạy được khi hàm đúng là bản sau V724; khác thì dừng, không đổi gì. Không đụng sổ migration.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $v724_rollback$
DECLARE
  c_source_md5 constant text := 'd1e9163dd47b507457421ded827c5c4a';
  c_target_md5 constant text := '00d45d1c0fcad33d75134f8269fa6565';
  c_old constant text := $old$is_active = NOT coalesce(dv.deactivated_reason = 'user_removed' AND dv.staff_id = EXCLUDED.staff_id AND NOT v_explicit, false),$old$;
  c_new constant text := $new$is_active = NOT (dv.deactivated_reason = 'user_removed' AND dv.staff_id = EXCLUDED.staff_id AND NOT v_explicit),$new$;
  v_fn regprocedure := to_regprocedure('private.aka_agent_notification_center(bigint,bigint,text,text,jsonb,uuid)');
  v_def text;
  v_next text;
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF v_fn IS NULL THEN
    RAISE EXCEPTION 'rollback V724: thiếu private.aka_agent_notification_center(bigint,bigint,text,text,jsonb,uuid)';
  END IF;
  v_def := pg_get_functiondef(v_fn);
  IF md5(v_def) IS DISTINCT FROM c_source_md5 THEN
    RAISE EXCEPTION 'rollback V724: hàm không phải bản sau V724 (md5 %, cần %)', md5(v_def), c_source_md5;
  END IF;
  IF (length(v_def) - length(replace(v_def, c_old, ''))) / length(c_old) <> 1 THEN
    RAISE EXCEPTION 'rollback V724: dòng is_active của V724 không xuất hiện đúng một lần';
  END IF;
  v_next := replace(v_def, c_old, c_new);
  IF md5(v_next) IS DISTINCT FROM c_target_md5 THEN
    RAISE EXCEPTION 'rollback V724: bản sau khi gỡ có md5 %, cần %', md5(v_next), c_target_md5;
  END IF;

  SELECT jsonb_build_object('owner', pg_get_userbyid(p.proowner), 'acl', p.proacl::text, 'secdef', p.prosecdef,
                            'volatile', p.provolatile::text, 'config', p.proconfig::text)
    INTO v_before FROM pg_proc p WHERE p.oid = v_fn;

  EXECUTE v_next;

  IF md5(pg_get_functiondef(v_fn)) IS DISTINCT FROM c_target_md5 THEN
    RAISE EXCEPTION 'rollback V724: sau khi gỡ hàm có md5 %, cần %', md5(pg_get_functiondef(v_fn)), c_target_md5;
  END IF;
  SELECT jsonb_build_object('owner', pg_get_userbyid(p.proowner), 'acl', p.proacl::text, 'secdef', p.prosecdef,
                            'volatile', p.provolatile::text, 'config', p.proconfig::text)
    INTO v_after FROM pg_proc p WHERE p.oid = v_fn;
  IF v_after IS DISTINCT FROM v_before THEN
    RAISE EXCEPTION 'rollback V724: thuộc tính hàm đổi sau khi gỡ (trước %, sau %)', v_before, v_after;
  END IF;
END
$v724_rollback$;

COMMIT;
