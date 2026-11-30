-- Gỡ V687: trả hai hàm về thân đọc 30/11/2026, bỏ chính sách và tắt mã err_engine_media_unreachable. Sinh bằng scripts/build-v687-sql.cjs.
-- Thay thân hàm làm PostgREST nạp lại schema: chạy ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'bf0f2090bf4a413851990538f164769c' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_classify_signal không phải bản V687, dừng (md5 %, cần bf0f2090bf4a413851990538f164769c)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của hàm khác bản đã đọc 30/11/2026: %', row_to_json(p);
  END IF;
END $pre$;

CREATE OR REPLACE FUNCTION public.aka_agent_engine_classify_signal(p_platform text, p_action_code text, p_phase text, p_signal jsonb)
 RETURNS TABLE(error_code text, rule_id bigint, matched_by text, is_catch_all boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_kind text := lower(coalesce(p_signal->>'kind', ''));
  v_code text := coalesce(p_signal->>'code', '');
  v_msg text := coalesce(p_signal->>'message', '');
  v_direct text := nullif(p_signal->>'errorCode', '');
BEGIN
  IF v_direct IS NOT NULL AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = v_direct AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT v_direct, NULL::bigint, 'direct'::text, false;
    RETURN;
  END IF;
  -- Thứ tự: mã chính xác > câu lỗi (message_like) > mọi mã của đúng loại tín hiệu ('*') > bắt-tất-cả (engine '*').
  -- Cùng hạng thì luật của nền tảng trước luật 'system', có thao tác trước không thao tác, có pha trước không pha.
  RETURN QUERY
  SELECT r.error_code, r.id, r.signal_kind, (r.pattern = '*')
  FROM public.auto_outcome_signal_rules r
  JOIN public.auto_error e ON e.error_code = r.error_code AND e.is_active AND NOT e.is_delete
  WHERE r.is_active
    AND r.platform IN (p_platform, 'system')
    AND (r.action_code IS NULL OR r.action_code = p_action_code)
    AND (r.phase IS NULL OR r.phase = p_phase)
    AND (
      (r.signal_kind NOT IN ('message_like', 'engine') AND r.signal_kind = v_kind AND (r.pattern = v_code OR r.pattern = '*'))
      OR (r.signal_kind = 'engine' AND r.pattern <> '*' AND v_kind = 'engine' AND r.pattern = v_code)
      OR (r.signal_kind = 'message_like' AND v_msg <> '' AND v_msg ILIKE r.pattern)
      OR (r.signal_kind = 'engine' AND r.pattern = '*')
    )
  ORDER BY
    CASE WHEN r.signal_kind = 'engine' AND r.pattern = '*' THEN 3 WHEN r.pattern = '*' THEN 2
         WHEN r.signal_kind = 'message_like' THEN 1 ELSE 0 END,
    (r.platform = 'system'), (r.action_code IS NULL), (r.phase IS NULL), r.priority, r.id
  LIMIT 1;
END $function$
;

DO $report$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '48f8cf8115c8b712634329b61e332461' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 30/11/2026 (md5 %)', md5(v_def); END IF;
  EXECUTE replace(v_def, '        || coalesce(
          -- V687: thử lại tải tệp của chiến dịch mà vẫn không được thì câu dừng là lỗi tệp (CFG01) kèm bước tiếp theo; lúc còn thử lại là câu mạng.
          (SELECT e.customer_title || '' ('' || e.public_code || '')'' || coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''')
             FROM public.auto_error e WHERE v_last_error_code = ''err_engine_media_unreachable'' AND e.error_code = ''err_media_file_missing''),
          coalesce(v_note, ''Lỗi không xác định'')
        -- V558: câu bước tiếp theo của mã Facebook (anh duyệt 17/11, Q23) nối sau câu dừng; mã khác (Zalo, SYS) giữ nguyên câu cũ.
        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        || coalesce(''. '' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE ''FB%'' OR e.error_code = ''err_proxy_failed''))), ''''), ''''));', '        || coalesce(v_note, ''Lỗi không xác định'')
        -- V558: câu bước tiếp theo của mã Facebook (anh duyệt 17/11, Q23) nối sau câu dừng; mã khác (Zalo, SYS) giữ nguyên câu cũ.
        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        || coalesce(''. '' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE ''FB%'' OR e.error_code = ''err_proxy_failed''))), ''''), '''');');
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '014a3d036874e3ea6cfbee02f4aa9441' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;
DELETE FROM public.auto_outcome_policies WHERE source = 'v687' AND error_code = 'err_engine_media_unreachable';
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code = 'err_engine_media_unreachable';
UPDATE public.auto_system_settings SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb -> 'knownCodes') - 'err_engine_media_unreachable')::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb -> 'knownCodes') = 'array' AND (value::jsonb -> 'knownCodes') ? 'err_engine_media_unreachable';

DO $post$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'eeff92f6a8a2620bc486fe8ace0b7b0d' THEN
    RAISE EXCEPTION 'Thân sau khi gỡ không như bản đã đọc (md5 %, cần eeff92f6a8a2620bc486fe8ace0b7b0d)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của hàm khác bản đã đọc 30/11/2026: %', row_to_json(p);
  END IF;
END $post$;
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v687_engine_media_network';
  END IF;
END $ledger$;
COMMIT;
