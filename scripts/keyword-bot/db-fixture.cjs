// DB thử của bot từ khoá: bảng / hàm nền tối thiểu theo production (đọc chỉ đọc 30/11/2026) + V692 + lời gọi RPC theo phiên Desktop giả.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const ROOT = path.resolve(__dirname, '../..')
const UP = fs.readFileSync(path.join(ROOT, 'migrations/migration_v692_keyword_bot.sql'), 'utf8')
const DOWN = fs.readFileSync(path.join(ROOT, 'migrations/rollback_v692_keyword_bot.sql'), 'utf8')

const FIXTURE = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE aka_agent_desktop NOLOGIN; CREATE ROLE aka_agent_chat_api NOLOGIN BYPASSRLS;
CREATE SCHEMA private; CREATE SCHEMA supabase_migrations; CREATE SCHEMA cron;
GRANT USAGE ON SCHEMA private TO anon, authenticated, aka_agent_desktop;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text, command text);
CREATE FUNCTION cron.schedule(text, text, text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job(jobname, schedule, command) VALUES ($1,$2,$3) RETURNING jobid $$;
CREATE FUNCTION cron.unschedule(text) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobname = $1 RETURNING true $$;
CREATE TABLE public.org_staff (id bigint PRIMARY KEY, organization_id bigint, is_admin_akabiz boolean NOT NULL DEFAULT false, is_active boolean, deleted_at timestamptz);
CREATE TABLE public.org_organization_product (id bigserial PRIMARY KEY, organization_id bigint NOT NULL, product_id bigint, max_accounts integer, max_staff integer,
  expiration_date timestamptz, is_deleted boolean NOT NULL DEFAULT false);
CREATE TABLE public.auto_accounts (id bigint PRIMARY KEY, staff_id bigint, organization_id bigint, name text, flatform_type text, login_status text, is_delete boolean, proxy_id bigint);
CREATE TABLE public.auto_media_files (id bigserial PRIMARY KEY, provider text NOT NULL DEFAULT 'r2', original_name text NOT NULL, local_path text, cloud_url text NOT NULL,
  object_key text, mime_type text, size_bytes bigint, is_delete boolean NOT NULL DEFAULT false, staff_id bigint NOT NULL, organization_id bigint);
CREATE TABLE public.auto_system_settings (id bigserial PRIMARY KEY, key text UNIQUE, value text, description text, is_secret boolean, is_active boolean);
CREATE TABLE public.test_blocked (account_id bigint PRIMARY KEY);
CREATE FUNCTION private.aka_agent_desktop_data_context() RETURNS TABLE(staff_id bigint, organization_id bigint, system_admin boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $$
 SELECT s.id, s.organization_id, false FROM public.org_staff s WHERE current_setting('role',true)='aka_agent_desktop' AND s.id = NULLIF(current_setting('test.staff', true),'')::bigint $$;
-- nguyên văn production đọc 30/11/2026
CREATE FUNCTION private.app_access_packages(p_org bigint, p_app text, p_platform text DEFAULT NULL::text)
 RETURNS TABLE(id bigint, product_id bigint, max_accounts integer, max_staff integer)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT p.id,p.product_id,p.max_accounts,p.max_staff FROM public.org_organization_product p
  WHERE p.organization_id=p_org AND p.is_deleted=false
    AND (p.expiration_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    AND CASE p_app WHEN 'akaChat' THEN p.product_id=5 WHEN 'akaAgent' THEN
      CASE p_platform WHEN 'zalo' THEN p.product_id IN (16,18)
        WHEN 'facebook' THEN p.product_id IN (3,10) WHEN 'email' THEN p.product_id=13
        WHEN 'sms' THEN p.product_id=17 WHEN 'web' THEN p.product_id IN (3,10,13,16,17,18) WHEN NULL THEN false
        ELSE p_platform IS NULL AND p.product_id IN (3,10,13,16,17,18) END ELSE false END
$function$;
CREATE FUNCTION public.aka_agent_app_access_account_allowed(p_account bigint, p_app text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
AS $$ SELECT NOT EXISTS (SELECT 1 FROM public.test_blocked b WHERE b.account_id = p_account) $$;
REVOKE ALL ON FUNCTION private.aka_agent_desktop_data_context(), private.app_access_packages(bigint,text,text) FROM PUBLIC;
INSERT INTO public.org_staff VALUES (4, 1, true, true, null), (5, 1, false, true, null), (6, 2, false, true, null), (7, 3, false, true, null), (8, 1, false, false, null);
INSERT INTO public.org_organization_product (organization_id, product_id, expiration_date) VALUES (1, 3, now() + interval '30 days'), (2, 10, now() + interval '1 day'), (3, 16, now() + interval '30 days');
INSERT INTO public.auto_accounts VALUES
 (135, 4, 1, 'fb LD', 'facebook', 'đã đăng nhập', false, null), (149, 4, 1, 'fb MH', 'Facebook', 'chưa đăng nhập', false, 9),
 (150, 4, 1, 'fb xoá', 'facebook', 'đã đăng nhập', true, null), (151, 4, 1, 'zalo', 'zalo', 'đã đăng nhập', false, null),
 (200, 5, 1, 'fb của 5', 'facebook', 'đã đăng nhập', false, null), (300, 6, 2, 'fb của 6', 'facebook', 'đã đăng nhập', false, null),
 (152, 4, null, 'fb ba', 'facebook', 'đã đăng nhập', null, null);
INSERT INTO public.auto_media_files (id, original_name, cloud_url, mime_type, size_bytes, staff_id) VALUES
 (1, 'a.jpg', 'https://r2/a.jpg', 'image/jpeg', 1000, 4), (2, 'b.png', 'https://r2/b.png', 'image/png', 2000, 4),
 (3, 'c.mp4', 'https://r2/c.mp4', 'video/mp4', 2000, 4), (4, 'x.jpg', 'https://r2/x.jpg', 'image/jpeg', 2000, 5);
`

const CLIENT = { kind: 'desktop', version: '10.9.0', channels: ['facebook_messenger'], ruleFormat: 1 }
/** App có kênh TikTok (V782). */
const TIKTOK_CLIENT = { ...CLIENT, version: '11.9.0', channels: ['facebook_messenger', 'tiktok_dm'] }
const read = file => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')
/** Phần TikTok của V758 cần cho V782 (bảng block / element, quyền gói tiktok, tiktok.campaigns = tổ chức 1) + tài khoản TikTok thử. Chạy sau FIXTURE. */
const TIKTOK_FIXTURE = `
CREATE TABLE public.auto_blocks (id bigserial PRIMARY KEY, name text NOT NULL UNIQUE, description text, icon text, category text NOT NULL, kind text NOT NULL DEFAULT 'js', system_type text,
  code text NOT NULL DEFAULT '', config_schema jsonb NOT NULL DEFAULT '[]', output_schema jsonb NOT NULL DEFAULT '[]', default_config jsonb DEFAULT '{}', is_builtin boolean NOT NULL DEFAULT false,
  staff_id bigint, organization_id bigint, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.auto_elements (id bigserial PRIMARY KEY, name text NOT NULL UNIQUE, xpath text NOT NULL, description text, category text, is_builtin boolean NOT NULL DEFAULT false,
  staff_id bigint, organization_id bigint, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
INSERT INTO public.auto_blocks (name, category, code) VALUES ('khác', 'facebook', 'return 1');
-- V758 p2: gói akaAgent bất kỳ dùng được tài khoản TikTok (nguyên văn production 14/12/2026).
CREATE OR REPLACE FUNCTION private.app_access_packages(p_org bigint, p_app text, p_platform text DEFAULT NULL::text)
 RETURNS TABLE(id bigint, product_id bigint, max_accounts integer, max_staff integer)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT p.id,p.product_id,p.max_accounts,p.max_staff FROM public.org_organization_product p
  WHERE p.organization_id=p_org AND p.is_deleted=false
    AND (p.expiration_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    AND CASE p_app WHEN 'akaChat' THEN p.product_id=5 WHEN 'akaAgent' THEN
      CASE p_platform WHEN 'zalo' THEN p.product_id IN (16,18)
        WHEN 'facebook' THEN p.product_id IN (3,10) WHEN 'email' THEN p.product_id=13
        WHEN 'sms' THEN p.product_id=17 WHEN 'web' THEN p.product_id IN (3,10,13,16,17,18) WHEN 'tiktok' THEN p.product_id IN (3,10,13,16,17,18) WHEN NULL THEN false
        ELSE p_platform IS NULL AND p.product_id IN (3,10,13,16,17,18) END ELSE false END
$function$;
${read('migration_v758_tiktok_comment_seeding_p2.sql').match(/CREATE FUNCTION public\.aka_agent_tiktok_org_enabled[\s\S]*?END \$function\$;/)[0]}
INSERT INTO public.auto_system_settings (key, value, is_active) VALUES ('tiktok.campaigns', '{"organizationIds":[1]}', true);
INSERT INTO public.auto_accounts VALUES
 (14842, 4, 1, 'TikTok thử 1', 'tiktok', 'đã đăng nhập', false, null), (14843, 4, 1, 'TikTok xoá', 'tiktok', 'đã đăng nhập', true, null),
 (14844, 5, 1, 'TikTok của 5', 'TikTok', 'chưa đăng nhập', false, null), (14845, 7, 3, 'TikTok tổ chức 3', 'tiktok', 'đã đăng nhập', false, null);
`

/** Gọi RPC như Desktop của nhân viên `staff`; trả nguyên `{ok, data | code}`. */
async function callRpc(conn, staff, action, payload = {}, client = CLIENT) {
  await conn.query('BEGIN')
  try {
    await conn.query("SELECT set_config('test.staff', $1, true)", [String(staff)])
    await conn.query('SET LOCAL ROLE aka_agent_desktop')
    const r = await conn.query('SELECT public.aka_agent_desktop_keyword_bot($1, $2::jsonb) AS v', [action, JSON.stringify({ client, ...payload })])
    await conn.query('COMMIT')
    return r.rows[0].v
  } catch (e) {
    await conn.query('ROLLBACK')
    throw e
  }
}

module.exports = { FIXTURE, UP, DOWN, CLIENT, TIKTOK_CLIENT, TIKTOK_FIXTURE, callRpc }
