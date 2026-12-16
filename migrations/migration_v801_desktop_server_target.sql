-- V801. Công tắc máy chủ dữ liệu cho Desktop (cloud Singapore / máy tự vận hành ở Việt Nam).
-- RPC đọc trước đăng nhập, cùng mẫu aka_agent_desktop_startup_policy: SECURITY DEFINER, STABLE,
-- search_path pg_catalog, chỉ anon + service_role được gọi. Chỉ trả {"value":"cloud"|"viettel"} hoặc NULL,
-- không bao giờ trả địa chỉ (địa chỉ khóa cứng trong app, src/main/data/serverTarget.ts).
-- Không tạo dòng thiết lập: chưa có dòng / dòng tắt / giá trị lạ = NULL = Desktop giữ máy đang dùng.
-- Bật công tắc ở đêm chuyển, trên CẢ cloud lẫn máy Viettel (hai bên phải giống nhau):
--   INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active)
--   VALUES ('desktop.server.target', 'viettel', 'Máy chủ dữ liệu Desktop: cloud | viettel', false, true)
--   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, is_active = true, updated_at = now();
-- Tạo hàm mới nên PostgREST nạp lại schema: apply ngoài giờ làm việc (AGENTS.md). Gỡ: migrations/rollback/rollback_v801_desktop_server_target.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v801\_%') THEN
      RAISE EXCEPTION 'V801 đã có trong sổ';
    END IF;
  END IF;
  IF to_regprocedure('public.aka_agent_desktop_server_target()') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public.aka_agent_desktop_server_target()'))) <> 'f4a68a37b4856e5ef94eb3088080176d' THEN
    RAISE EXCEPTION 'V801: public.aka_agent_desktop_server_target() đã có với thân khác';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auto_system_settings'
        AND (column_name, data_type) IN (('key','text'), ('value','text'), ('is_active','boolean'), ('is_secret','boolean'))) <> 4
     OR NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'auto_system_settings'
        AND indexdef = 'CREATE UNIQUE INDEX auto_system_settings_key_unique ON public.auto_system_settings USING btree (key)') THEN
    RAISE EXCEPTION 'V801: bảng auto_system_settings khác bản đã đọc 16/12/2026';
  END IF;
END $pre$;

CREATE OR REPLACE FUNCTION public.aka_agent_desktop_server_target()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT jsonb_build_object('value', value) FROM public.auto_system_settings
    WHERE key = 'desktop.server.target' AND is_active AND NOT is_secret AND value IN ('cloud', 'viettel');
$function$;

ALTER FUNCTION public.aka_agent_desktop_server_target() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.aka_agent_desktop_server_target() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.aka_agent_desktop_server_target() TO anon, service_role;

DO $post$
DECLARE
  v_oid oid := 'public.aka_agent_desktop_server_target()'::regprocedure;
BEGIN
  IF md5(pg_get_functiondef(v_oid)) <> 'f4a68a37b4856e5ef94eb3088080176d'
     OR (SELECT proacl::text FROM pg_proc WHERE oid = v_oid) <> '{postgres=X/postgres,anon=X/postgres,service_role=X/postgres}'
     OR NOT (SELECT prosecdef AND provolatile = 's' AND proconfig = ARRAY['search_path=pg_catalog'] AND proowner = 'postgres'::regrole
             FROM pg_proc WHERE oid = v_oid) THEN
    RAISE EXCEPTION 'V801: hậu kiểm hàm không đạt';
  END IF;
END $post$;
COMMIT;
