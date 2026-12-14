-- Gỡ V793 (TikTok TT14: comment bị TikTok ẩn). Sinh bằng scripts/build-v793-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $undo$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_tiktok_comment_hidden' AND is_active) THEN RAISE EXCEPTION 'Gỡ V793: chưa có mã TT14 đang bật'; END IF;
  UPDATE public.auto_outcome_policies SET is_active = false, updated_at = now() WHERE error_code = 'err_tiktok_comment_hidden' AND source = 'v793';
  UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = 'err_tiktok_comment_hidden';
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v793_tiktok_comment_hidden';
  END IF;
END $undo$;
COMMIT;
