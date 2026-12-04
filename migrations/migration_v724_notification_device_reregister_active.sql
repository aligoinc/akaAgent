-- migration_v724_notification_device_reregister_active: app iPhone làm mới đăng ký máy nhận thông báo không còn hỏng.
--
-- Lỗi (V457, giữ nguyên ở V621): register_device của private.aka_agent_notification_center ghi
--   is_active = NOT (dv.deactivated_reason = 'user_removed' AND dv.staff_id = EXCLUDED.staff_id AND NOT v_explicit)
-- Máy đang hoạt động có deactivated_reason = NULL, nên NULL = 'user_removed' ra NULL; cùng nhân viên và lượt làm mới tự động
-- (explicit = false) thì cả biểu thức là NULL, cột is_active NOT NULL báo 23502 và cả lượt đăng ký bị huỷ. Kết quả: mọi lần app
-- tự làm mới máy đang hoạt động đều hỏng, token mới / quyền thông báo / phiên bản app không được lưu (04/12/2026: 11/11 máy
-- trên akachat ở trạng thái này, có máy chưa cập nhật được từ 23/11). Token đổi mà không lưu được thì Apple báo token hỏng và
-- máy bị tắt token_invalid.
--
-- Sửa: chỉ dòng đó, thành NOT coalesce(<cùng điều kiện>, false). Luật giữ nguyên: máy bị gỡ từ nơi khác (user_removed) chỉ bật
-- lại khi chính người đó bật tay trên máy (explicit) hoặc máy chuyển sang người khác; deactivated_reason (CASE, NULL ra ELSE
-- NULL) vốn đúng nên không đổi.
--
-- Cách dựng: đọc định nghĩa đang chạy bằng pg_get_functiondef, khoá md5 bản đọc trên akachat 04/12/2026 (trùng đích của V621),
-- thay đúng một chỗ rồi chạy lại; không chép thân hàm 28 KB từ migration cũ. Sau khi thay kiểm md5 đích, owner, quyền,
-- SECURITY DEFINER, volatility và search_path không đổi. Chữ ký không đổi; hàm nằm ở schema private nên API không đổi, nhưng
-- CREATE OR REPLACE là DDL nên trigger chung của Supabase có thể cho PostgREST nạp lại schema (ngắn, vô hại).
-- Kiểm: node scripts/test-v724-notification-device-reregister.cjs (PG17 cục bộ). Gỡ: rollback_v724_notification_device_reregister_active.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $v724$
DECLARE
  c_source_md5 constant text := '00d45d1c0fcad33d75134f8269fa6565';
  c_target_md5 constant text := 'd1e9163dd47b507457421ded827c5c4a';
  c_old constant text := $old$is_active = NOT (dv.deactivated_reason = 'user_removed' AND dv.staff_id = EXCLUDED.staff_id AND NOT v_explicit),$old$;
  c_new constant text := $new$is_active = NOT coalesce(dv.deactivated_reason = 'user_removed' AND dv.staff_id = EXCLUDED.staff_id AND NOT v_explicit, false),$new$;
  v_fn regprocedure := to_regprocedure('private.aka_agent_notification_center(bigint,bigint,text,text,jsonb,uuid)');
  v_def text;
  v_next text;
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v724_%') THEN
      RAISE EXCEPTION 'V724: sổ migration đã có migration_v724_%%, không chạy lại';
    END IF;
  END IF;
  IF v_fn IS NULL THEN
    RAISE EXCEPTION 'V724: thiếu private.aka_agent_notification_center(bigint,bigint,text,text,jsonb,uuid)';
  END IF;
  v_def := pg_get_functiondef(v_fn);
  IF md5(v_def) = c_target_md5 THEN
    RAISE EXCEPTION 'V724: hàm đã là bản sau V724 (md5 %), không chạy lại', c_target_md5;
  END IF;
  IF md5(v_def) IS DISTINCT FROM c_source_md5 THEN
    RAISE EXCEPTION 'V724: private.aka_agent_notification_center khác bản đã đọc 04/12/2026 (md5 %, cần %), đọc lại rồi sinh lại',
      md5(v_def), c_source_md5;
  END IF;
  IF (length(v_def) - length(replace(v_def, c_old, ''))) / length(c_old) <> 1 THEN
    RAISE EXCEPTION 'V724: dòng is_active cần sửa không xuất hiện đúng một lần';
  END IF;
  v_next := replace(v_def, c_old, c_new);
  IF md5(v_next) IS DISTINCT FROM c_target_md5 THEN
    RAISE EXCEPTION 'V724: bản sau khi thay có md5 %, cần %', md5(v_next), c_target_md5;
  END IF;

  SELECT jsonb_build_object('owner', pg_get_userbyid(p.proowner), 'acl', p.proacl::text, 'secdef', p.prosecdef,
                            'volatile', p.provolatile::text, 'config', p.proconfig::text)
    INTO v_before FROM pg_proc p WHERE p.oid = v_fn;

  EXECUTE v_next;

  IF md5(pg_get_functiondef(v_fn)) IS DISTINCT FROM c_target_md5 THEN
    RAISE EXCEPTION 'V724: sau khi thay hàm có md5 %, cần %', md5(pg_get_functiondef(v_fn)), c_target_md5;
  END IF;
  SELECT jsonb_build_object('owner', pg_get_userbyid(p.proowner), 'acl', p.proacl::text, 'secdef', p.prosecdef,
                            'volatile', p.provolatile::text, 'config', p.proconfig::text)
    INTO v_after FROM pg_proc p WHERE p.oid = v_fn;
  IF v_after IS DISTINCT FROM v_before THEN
    RAISE EXCEPTION 'V724: thuộc tính hàm đổi sau khi thay (trước %, sau %)', v_before, v_after;
  END IF;
END
$v724$;

COMMIT;
