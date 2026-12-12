-- Gỡ V769: thân aka_agent_engine_report_v1 về bản V765 (md5 36f0ae0f584dbe97fb37e15868dc9d8b → e23b7abdbf4991c257c07077ac1dde03). SINH TỪ scripts/build-v769-sql.cjs.
-- Thay thân hàm: PostgREST nạp lại schema, chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $prereport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '36f0ae0f584dbe97fb37e15868dc9d8b' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) không phải bản V769, dừng (md5 %, cần 36f0ae0f584dbe97fb37e15868dc9d8b)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $prereport$;

DO $report$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '36f0ae0f584dbe97fb37e15868dc9d8b' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 12/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '      ELSE
        -- V769 (anh chốt 12/12/2026): HTTP 5xx khi mới có yêu cầu tải tệp lên (số đo hàng rào media: uploads ≥ 1, zaloRequestStarted = false) thì người
        -- nhận chưa nhận gì từ lần gửi tệp đó: lỗi trước khi gửi, không phải "không rõ đã gửi". Đã có yêu cầu gửi tin, hoặc không có số đo, thì giữ nguyên
        -- vì gửi lại có thể trùng. Đã giao một phần thì nhánh giao một phần ở dưới vẫn đóng data.
        IF v_platform = ''zalo'' AND v_signal->>''kind'' = ''http_status'' AND v_signal->>''code'' ~ ''^5[0-9][0-9]$''
           AND v_signal->''media''->>''zaloRequestStarted'' = ''false'' AND v_signal->''media''->>''uploads'' ~ ''^[1-9][0-9]{0,5}$'' THEN
          v_phase := ''before_send'';
          v_evidence := v_evidence - ''deliveryState'';
        END IF;
        SELECT cs.error_code, cs.rule_id, cs.matched_by, cs.is_catch_all INTO v_error_code, v_rule_id, v_matched_by, v_catch_all
',
    '      ELSE
        SELECT cs.error_code, cs.rule_id, cs.matched_by, cs.is_catch_all INTO v_error_code, v_rule_id, v_matched_by, v_catch_all
');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM 'e23b7abdbf4991c257c07077ac1dde03' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;

DO $postreport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'e23b7abdbf4991c257c07077ac1dde03' THEN
    RAISE EXCEPTION 'Thân report_v1 sau khi gỡ không về bản V765 (md5 %, cần e23b7abdbf4991c257c07077ac1dde03)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $postreport$;

-- Bỏ dòng sổ để apply lại được.
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v769_zalo_upload_http_5xx_not_sent';
  END IF;
END $ledger$;

COMMIT;
