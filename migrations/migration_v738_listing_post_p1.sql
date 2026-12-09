-- V738 LISTING POST P1. SINH TỪ scripts/build-v738-sql.cjs, không sửa tay.
-- Đăng tin BĐS đợt 1, phần 1: cột auto_accounts.web_site (trang của tài khoản Website) + quyền ghi cột cho Desktop.
-- Giao dịch ngắn (bảng tài khoản bị đọc liên tục); ràng buộc NOT VALID, p2 mới VALIDATE. Gỡ: rollback_v738_listing_post_p1.sql (gỡ p2 trước).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v738_listing_post_p1') THEN
      RAISE EXCEPTION 'V738 p1 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auto_accounts' AND column_name = 'web_site') THEN
    RAISE EXCEPTION 'V738 p1: auto_accounts.web_site đã có';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aka_agent_desktop') THEN RAISE EXCEPTION 'V738 p1: thiếu vai trò aka_agent_desktop'; END IF;
END $pre$;

ALTER TABLE public.auto_accounts ADD COLUMN web_site text;
ALTER TABLE public.auto_accounts ADD CONSTRAINT auto_accounts_web_site_check
  CHECK ((web_site IS NULL OR web_site IN ('batdongsan', 'nhatot', 'cafeland', 'alonhadat', 'muaban', 'guland')) AND (web_site IS NULL OR flatform_type = 'web')) NOT VALID;
COMMENT ON COLUMN public.auto_accounts.web_site IS 'Trang BĐS của tài khoản Website (batdongsan, nhatot…); trống = tài khoản Website chung (quét data). V738.';
GRANT INSERT (web_site), UPDATE (web_site) ON public.auto_accounts TO aka_agent_desktop;

DO $post$
BEGIN
  IF NOT has_column_privilege('aka_agent_desktop', 'public.auto_accounts', 'web_site', 'UPDATE')
     OR NOT has_column_privilege('aka_agent_desktop', 'public.auto_accounts', 'web_site', 'INSERT')
     OR NOT has_column_privilege('aka_agent_desktop', 'public.auto_accounts', 'web_site', 'SELECT') THEN
    RAISE EXCEPTION 'V738 p1 postflight: quyền cột web_site của Desktop';
  END IF;
END $post$;

COMMIT;
