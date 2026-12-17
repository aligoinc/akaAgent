-- Gỡ V802: trả hàm chạy trước request về bản production 16/12/2026 (ecfc0149…), xoá thủ tục / hàm / bảng khoá máy chủ.
-- Từ chối khi máy chủ đang khoá (mở khoá trước: SET default_transaction_read_only = off; CALL private.aka_server_unlock();).
-- PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.aka_agent_block_denied_ip_request()'))) <> '6b06975c52414d1eaedef12e856d4fde' THEN
    RAISE EXCEPTION 'Gỡ V802: hàm chạy trước request đã khác bản V802, đối chiếu trước khi gỡ';
  END IF;
  IF to_regclass('private.aka_server_lock_state') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM private.aka_server_lock_state WHERE locked) THEN
      RAISE EXCEPTION 'Gỡ V802: máy chủ đang khoá, mở khoá trước';
    END IF;
  END IF;
END $pre$;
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
DROP PROCEDURE IF EXISTS private.aka_server_lock(text);
DROP PROCEDURE IF EXISTS private.aka_server_unlock(text);
DROP FUNCTION IF EXISTS private.aka_server_is_locked();
DROP TABLE IF EXISTS private.aka_server_lock_state;
DO $post$
BEGIN
  IF md5(pg_get_functiondef('public.aka_agent_block_denied_ip_request()'::regprocedure)) <> 'ecfc014981c5058f9cd84e0e8e504bed' THEN
    RAISE EXCEPTION 'Gỡ V802: hậu kiểm không đạt';
  END IF;
END $post$;
COMMIT;
