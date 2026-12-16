-- V802. Khoá / mở khoá máy chủ dữ liệu khi chuyển Supabase cloud ↔ máy tự vận hành ở Việt Nam (anh: "Làm công tắc cloud", 16/12/2026).
-- Một lệnh khoá máy chủ để app / web / server cũ ở đâu cũng không ghi được nữa, một lệnh mở lại ngay khi cần quay về.
-- Áp cho CẢ cloud lẫn máy Viettel (đêm chuyển khoá cloud; quay về thì khoá Viettel, mở cloud).
--
--   Khoá:     CALL private.aka_server_lock('viettel');   -- tham số: ghi luôn công tắc Desktop (V801) trước khi khoá; NULL = không ghi
--   Mở khoá: SET default_transaction_read_only = off;
--             CALL private.aka_server_unlock();           -- hoặc unlock('cloud') để ghi công tắc Desktop sau khi mở
--   Gọi bằng psql (CALL ngoài giao dịch): thủ tục COMMIT giữa chừng rồi mới ngắt kết nối cũ.
--
-- Khi khoá:
--   1. Cửa API: hàm chạy trước mọi request (public.aka_agent_block_denied_ip_request, pgrst.db_pre_request) trả 503
--      AKA_SERVER_MOVED, trừ 3 RPC Desktop đọc trước đăng nhập (công tắc, nhắc cập nhật, nội dung màn đăng nhập).
--      Desktop bản có công tắc gặp 503 thì hỏi lại công tắc và tự chuyển.
--   2. Database chỉ đọc cho kết nối mới (ALTER DATABASE … default_transaction_read_only = on) rồi ngắt kết nối cũ của
--      authenticator, aka_agent_chat_api, supabase_auth_admin, supabase_storage_admin, postgres, pgbouncer: chương trình
--      nối thẳng database (aka-agent-chat-api), Auth, Storage không ghi được. supabase_admin (nền tảng) không ngắt được.
--   3. Tạm dừng mọi cron đang bật, ghi nhớ danh sách; mở khoá bật lại đúng các job đó.
-- Bản sao dữ liệu (logical replication) chỉ đọc nên vẫn chạy khi khoá.
-- Thay hàm chạy trước request + tạo hàm / bảng nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
-- Hàm chạy trước request dựng từ bản production đọc 16/12/2026 (md5 ecfc0149…), chỉ thêm khối V802 ở đầu.
-- Gỡ: migrations/rollback/rollback_v802_server_lock.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v802\_%') THEN
      RAISE EXCEPTION 'V802 đã có trong sổ';
    END IF;
  END IF;
  IF to_regprocedure('public.aka_agent_block_denied_ip_request()') IS NULL THEN
    RAISE EXCEPTION 'V802: thiếu public.aka_agent_block_denied_ip_request()';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.aka_agent_block_denied_ip_request()'))) <> 'ecfc014981c5058f9cd84e0e8e504bed'
     OR (SELECT proacl::text FROM pg_proc WHERE oid = to_regprocedure('public.aka_agent_block_denied_ip_request()')) <> '{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'V802: hàm chạy trước request khác bản đã đọc 16/12/2026, đối chiếu trước khi sửa';
  END IF;
  IF to_regclass('private.aka_server_lock_state') IS NOT NULL OR to_regprocedure('private.aka_server_is_locked()') IS NOT NULL
     OR to_regprocedure('private.aka_server_lock(text)') IS NOT NULL OR to_regprocedure('private.aka_server_unlock(text)') IS NOT NULL THEN
    RAISE EXCEPTION 'V802: đã có đối tượng khoá máy chủ';
  END IF;
  IF to_regnamespace('cron') IS NULL OR to_regprocedure('cron.alter_job(bigint,text,text,text,text,boolean)') IS NULL THEN
    RAISE EXCEPTION 'V802: thiếu pg_cron (cron.alter_job)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'auto_system_settings'
      AND indexdef = 'CREATE UNIQUE INDEX auto_system_settings_key_unique ON public.auto_system_settings USING btree (key)') THEN
    RAISE EXCEPTION 'V802: auto_system_settings thiếu chỉ mục khoá duy nhất';
  END IF;
END $pre$;

CREATE TABLE private.aka_server_lock_state (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  locked boolean NOT NULL DEFAULT false,
  desktop_target text CHECK (desktop_target IN ('cloud', 'viettel')),
  cron_job_ids bigint[],
  changed_at timestamptz,
  changed_by text
);
INSERT INTO private.aka_server_lock_state (id, locked) VALUES (1, false);
ALTER TABLE private.aka_server_lock_state OWNER TO postgres;
REVOKE ALL ON TABLE private.aka_server_lock_state FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION private.aka_server_is_locked()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT COALESCE((SELECT locked FROM private.aka_server_lock_state WHERE id = 1), false);
$function$;
ALTER FUNCTION private.aka_server_is_locked() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.aka_server_is_locked() FROM PUBLIC, anon, authenticated, service_role;
-- Cùng các role được gọi hàm chạy trước request.
GRANT EXECUTE ON FUNCTION private.aka_server_is_locked() TO anon, authenticated, service_role, aka_agent_desktop;

CREATE OR REPLACE FUNCTION public.aka_agent_block_denied_ip_request()
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_headers jsonb := COALESCE(
    NULLIF(pg_catalog.current_setting('request.headers', true), '')::jsonb,
    '{}'::jsonb
  );
  v_candidate text;
  v_ip inet;
BEGIN
  -- V802: máy chủ đang khoá (private.aka_server_lock) thì từ chối mọi request API, trừ ba RPC Desktop đọc trước
  -- đăng nhập (công tắc máy chủ, nhắc cập nhật, nội dung màn đăng nhập). Trả 503 để Desktop bản có công tắc hỏi lại.
  IF private.aka_server_is_locked()
     AND COALESCE(pg_catalog.current_setting('request.path', true), '') NOT IN (
       '/rpc/aka_agent_desktop_server_target', '/rpc/aka_agent_desktop_startup_policy',
       '/rpc/aka_agent_desktop_login_content') THEN
    RAISE SQLSTATE 'PT503' USING MESSAGE = 'AKA_SERVER_MOVED', DETAIL = 'Hệ thống đã chuyển máy chủ.';
  END IF;

  -- Cloudflare supplies cf-connecting-ip on this project's live API route.
  -- Inspect all forwarded candidates as well, so supplying a different
  -- client-controlled forwarded value cannot hide a denied originating hop.
  -- No writes: this also works for GET/HEAD read-only transactions.
  FOREACH v_candidate IN ARRAY pg_catalog.string_to_array(
    pg_catalog.concat_ws(',',
      v_headers ->> 'cf-connecting-ip',
      v_headers ->> 'x-real-ip',
      v_headers ->> 'x-forwarded-for'
    ), ','
  ) LOOP
    v_candidate := pg_catalog.btrim(v_candidate);
    IF v_candidate = '' THEN
      CONTINUE;
    END IF;

    BEGIN
      v_ip := v_candidate::inet;
    EXCEPTION WHEN invalid_text_representation THEN
      CONTINUE;
    END;

    IF pg_catalog.host(v_ip) IN ('14.254.197.100', '::ffff:14.254.197.100', '42.117.87.143', '::ffff:42.117.87.143') THEN
      RAISE SQLSTATE 'PT403' USING MESSAGE = 'Access denied';
    END IF;
  END LOOP;
END;
$function$;

CREATE PROCEDURE private.aka_server_lock(p_desktop_target text DEFAULT NULL)
 LANGUAGE plpgsql
AS $procedure$
DECLARE
  v_at timestamptz := pg_catalog.clock_timestamp();
  v_jobs bigint[];
  v_job bigint;
  v_killed integer;
  v_left integer;
BEGIN
  IF pg_catalog.current_setting('transaction_read_only') = 'on' THEN
    RAISE EXCEPTION 'Phiên đang chỉ đọc: chạy SET default_transaction_read_only = off; rồi CALL lại.';
  END IF;
  IF p_desktop_target IS NOT NULL AND p_desktop_target NOT IN ('cloud', 'viettel') THEN
    RAISE EXCEPTION 'Công tắc Desktop chỉ nhận cloud hoặc viettel';
  END IF;
  IF (SELECT locked FROM private.aka_server_lock_state WHERE id = 1 FOR UPDATE) THEN
    RAISE EXCEPTION 'Máy chủ đã khoá từ trước';
  END IF;
  IF p_desktop_target IS NOT NULL THEN
    INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active)
    VALUES ('desktop.server.target', p_desktop_target, 'Máy chủ dữ liệu Desktop: cloud | viettel', false, true)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, is_active = true, is_secret = false, updated_at = pg_catalog.now();
  END IF;
  SELECT COALESCE(pg_catalog.array_agg(j.jobid ORDER BY j.jobid), '{}') INTO v_jobs FROM cron.job j WHERE j.active;
  FOREACH v_job IN ARRAY v_jobs LOOP
    PERFORM cron.alter_job(job_id := v_job, active := false);
  END LOOP;
  UPDATE private.aka_server_lock_state
     SET locked = true, desktop_target = p_desktop_target, cron_job_ids = v_jobs, changed_at = v_at, changed_by = current_user
   WHERE id = 1;
  EXECUTE pg_catalog.format('ALTER DATABASE %I SET default_transaction_read_only = on', pg_catalog.current_database());
  COMMIT;
  -- Kết nối đang mở giữ chế độ ghi cũ: ngắt để kết nối lại ở chế độ chỉ đọc.
  SELECT count(*) INTO v_killed FROM (
    SELECT pg_catalog.pg_terminate_backend(a.pid) FROM pg_catalog.pg_stat_activity a
     WHERE a.datname = pg_catalog.current_database() AND a.pid <> pg_catalog.pg_backend_pid() AND a.backend_type = 'client backend'
       AND a.usename IN ('authenticator', 'aka_agent_chat_api', 'supabase_auth_admin', 'supabase_storage_admin', 'postgres', 'pgbouncer')) t;
  PERFORM pg_catalog.pg_sleep(2);
  PERFORM pg_catalog.pg_stat_clear_snapshot();  -- pg_stat_activity giữ ảnh chụp trong cùng giao dịch
  SELECT count(*) INTO v_left FROM pg_catalog.pg_stat_activity a
   WHERE a.datname = pg_catalog.current_database() AND a.pid <> pg_catalog.pg_backend_pid() AND a.backend_type = 'client backend'
     AND a.backend_start < v_at
     AND a.usename IN ('authenticator', 'aka_agent_chat_api', 'supabase_auth_admin', 'supabase_storage_admin', 'postgres', 'pgbouncer');
  RAISE NOTICE 'ĐÃ KHOÁ lúc %: % cron tạm dừng, công tắc Desktop %, ngắt % kết nối, còn % kết nối mở trước khi khoá',
    v_at, pg_catalog.cardinality(v_jobs), COALESCE(p_desktop_target, '(không đổi)'), v_killed, v_left;
END;
$procedure$;

CREATE PROCEDURE private.aka_server_unlock(p_desktop_target text DEFAULT NULL)
 LANGUAGE plpgsql
AS $procedure$
DECLARE
  v_at timestamptz := pg_catalog.clock_timestamp();
  v_jobs bigint[];
  v_job bigint;
  v_restored integer := 0;
  v_killed integer;
BEGIN
  IF pg_catalog.current_setting('transaction_read_only') = 'on' THEN
    RAISE EXCEPTION 'Phiên đang chỉ đọc: chạy SET default_transaction_read_only = off; rồi CALL lại.';
  END IF;
  IF p_desktop_target IS NOT NULL AND p_desktop_target NOT IN ('cloud', 'viettel') THEN
    RAISE EXCEPTION 'Công tắc Desktop chỉ nhận cloud hoặc viettel';
  END IF;
  SELECT cron_job_ids INTO v_jobs FROM private.aka_server_lock_state WHERE id = 1 AND locked FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Máy chủ đang không khoá';
  END IF;
  EXECUTE pg_catalog.format('ALTER DATABASE %I RESET default_transaction_read_only', pg_catalog.current_database());
  FOREACH v_job IN ARRAY COALESCE(v_jobs, '{}') LOOP
    IF EXISTS (SELECT 1 FROM cron.job j WHERE j.jobid = v_job AND NOT j.active) THEN
      PERFORM cron.alter_job(job_id := v_job, active := true);
      v_restored := v_restored + 1;
    END IF;
  END LOOP;
  IF p_desktop_target IS NOT NULL THEN
    INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active)
    VALUES ('desktop.server.target', p_desktop_target, 'Máy chủ dữ liệu Desktop: cloud | viettel', false, true)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, is_active = true, is_secret = false, updated_at = pg_catalog.now();
  END IF;
  UPDATE private.aka_server_lock_state
     SET locked = false, desktop_target = p_desktop_target, cron_job_ids = NULL, changed_at = v_at, changed_by = current_user
   WHERE id = 1;
  COMMIT;
  SELECT count(*) INTO v_killed FROM (
    SELECT pg_catalog.pg_terminate_backend(a.pid) FROM pg_catalog.pg_stat_activity a
     WHERE a.datname = pg_catalog.current_database() AND a.pid <> pg_catalog.pg_backend_pid() AND a.backend_type = 'client backend'
       AND a.usename IN ('authenticator', 'aka_agent_chat_api', 'supabase_auth_admin', 'supabase_storage_admin', 'postgres', 'pgbouncer')) t;
  RAISE NOTICE 'ĐÃ MỞ KHOÁ lúc %: bật lại %/% cron, công tắc Desktop %, ngắt % kết nối chỉ đọc',
    v_at, v_restored, pg_catalog.cardinality(COALESCE(v_jobs, '{}')), COALESCE(p_desktop_target, '(không đổi)'), v_killed;
END;
$procedure$;

ALTER PROCEDURE private.aka_server_lock(text) OWNER TO postgres;
ALTER PROCEDURE private.aka_server_unlock(text) OWNER TO postgres;
REVOKE ALL ON PROCEDURE private.aka_server_lock(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON PROCEDURE private.aka_server_unlock(text) FROM PUBLIC, anon, authenticated, service_role;

DO $post$
BEGIN
  IF md5(pg_get_functiondef('public.aka_agent_block_denied_ip_request()'::regprocedure)) <> '6b06975c52414d1eaedef12e856d4fde'
     OR (SELECT proacl::text FROM pg_proc WHERE oid = 'public.aka_agent_block_denied_ip_request()'::regprocedure) <> '{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres,aka_agent_desktop=X/postgres}'
     OR (SELECT proacl::text FROM pg_proc WHERE oid = 'private.aka_server_is_locked()'::regprocedure) <> '{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres,aka_agent_desktop=X/postgres}'
     OR (SELECT proacl::text FROM pg_proc WHERE oid = 'private.aka_server_lock(text)'::regprocedure) <> '{postgres=X/postgres}'
     OR (SELECT proacl::text FROM pg_proc WHERE oid = 'private.aka_server_unlock(text)'::regprocedure) <> '{postgres=X/postgres}'
     OR private.aka_server_is_locked() THEN
    RAISE EXCEPTION 'V802: hậu kiểm không đạt';
  END IF;
END $post$;
COMMIT;
