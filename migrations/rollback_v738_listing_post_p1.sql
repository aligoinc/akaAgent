-- V738 LISTING POST P1. SINH TỪ scripts/build-v738-sql.cjs, không sửa tay.
-- Gỡ V738 p1. Chạy sau khi đã gỡ p2. Dữ liệu cột web_site bị xoá.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF to_regprocedure('public.aka_agent_listing_post_v1(text,jsonb)') IS NOT NULL THEN RAISE EXCEPTION 'Gỡ p2 trước'; END IF;
END $pre$;
ALTER TABLE public.auto_accounts DROP CONSTRAINT IF EXISTS auto_accounts_web_site_check;
ALTER TABLE public.auto_accounts DROP COLUMN IF EXISTS web_site;
DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v738_listing_post_p1';
COMMIT;
