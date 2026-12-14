-- Gỡ V754: bỏ hàm danh sách người bị chặn, luật và chính sách của mã err_engine_blocked_by_account, tắt mã. Lõi đọc danh sách lỗi (thiếu hàm) thì
-- gửi như trước V754; tín hiệu blocked_by_account không còn ai phát. Tạo / xoá hàm làm PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_signal_rules WHERE source = 'v754') OR to_regprocedure('public.aka_agent_engine_blocked_people_v1(bigint,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Chưa có V754, không gỡ';
  END IF;
END $pre$;
DROP FUNCTION public.aka_agent_engine_blocked_people_v1(bigint,uuid);
DELETE FROM public.auto_outcome_signal_rules WHERE source = 'v754';
DELETE FROM public.auto_outcome_policies WHERE source = 'v754';
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code = 'err_engine_blocked_by_account';
DO $post$
BEGIN
  IF (SELECT cs.error_code FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind": "engine", "code": "blocked_by_account"}'::jsonb) cs)
     = 'err_engine_blocked_by_account' THEN RAISE EXCEPTION 'Gỡ V754: tín hiệu vẫn ra mã mới'; END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v754_zalo_blocked_phone_after_lookup';
  END IF;
END $post$;
COMMIT;
