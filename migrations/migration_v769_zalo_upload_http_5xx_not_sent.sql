-- V769 (12/12/2026): HTTP 5xx lúc tải tệp lên Zalo, khi chưa có yêu cầu gửi tin nào, xử lý như lỗi mạng (NET01). SINH TỪ scripts/build-v769-sql.cjs, không
-- sửa tay. Chạy sau V765. Trước đây data bị đóng "không rõ đã gửi" (UNK01), tính một lượt và không gửi lại, dù người nhận chưa nhận gì.
--   * aka_agent_engine_report_v1 (md5 e23b7abdbf4991c257c07077ac1dde03 → 36f0ae0f584dbe97fb37e15868dc9d8b): tín hiệu http_status 5xx có số đo media uploads ≥ 1 và
--     zaloRequestStarted = false được phân loại như lỗi trước khi gửi: data về hàng đợi, không tính lượt, khoá thao tác 5 phút, 4 lần liền mới dừng.
--   * zaloRequestStarted = true hoặc không có số đo: giữ nguyên, vì gửi lại có thể trùng. Đã giao một phần: data vẫn đóng.
--   * Không thêm mã, câu hay dòng chính sách nào.
-- Có hiệu lực ngay ở mọi bản app đã gửi số đo media (từ 07/12/2026), không cần build hay deploy. Gỡ: rollback_v769_zalo_upload_http_5xx_not_sent.sql.
-- Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v769\_%') THEN
      RAISE EXCEPTION 'V769 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;

DO $prereport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'e23b7abdbf4991c257c07077ac1dde03' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản V765, dừng (md5 %, cần e23b7abdbf4991c257c07077ac1dde03)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $prereport$;

DO $rule$
DECLARE a text; st text; rt text; v_code text; p jsonb;
BEGIN
  FOREACH a IN ARRAY ARRAY['zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group'] LOOP
    FOREACH st IN ARRAY ARRAY['500', '502', '503', '504'] LOOP
      SELECT cs.error_code INTO v_code FROM public.aka_agent_engine_classify_signal('zalo', a, 'before_send',
        jsonb_build_object('kind', 'http_status', 'code', st, 'message', 'Request failed with status code ' || st)) cs;
      IF v_code IS DISTINCT FROM 'err_network_offline' THEN RAISE EXCEPTION 'V769: HTTP % × % trước khi gửi ra % thay vì err_network_offline', st, a, v_code; END IF;
    END LOOP;
    FOREACH rt IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
      p := public.aka_agent_engine_resolve_policy('err_network_offline', NULL, a, NULL, rt, 'before_send');
      IF p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'quota_effect' IS DISTINCT FROM 'no_count' OR p->>'lock_minutes' IS DISTINCT FROM '5'
         OR p->>'target_streak_effect' IS DISTINCT FROM 'increment' OR p->>'streak_threshold' IS DISTINCT FROM '4' OR p->>'campaign_effect' IS DISTINCT FROM 'pause' THEN
        RAISE EXCEPTION 'V769: chính sách NET01 × % (%) khác bản đã đọc 12/12/2026: %', a, rt, p;
      END IF;
    END LOOP;
  END LOOP;
END $rule$;

DO $report$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM 'e23b7abdbf4991c257c07077ac1dde03' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 12/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '      ELSE
        SELECT cs.error_code, cs.rule_id, cs.matched_by, cs.is_catch_all INTO v_error_code, v_rule_id, v_matched_by, v_catch_all
',
    '      ELSE
        -- V769 (anh chốt 12/12/2026): HTTP 5xx khi mới có yêu cầu tải tệp lên (số đo hàng rào media: uploads ≥ 1, zaloRequestStarted = false) thì người
        -- nhận chưa nhận gì từ lần gửi tệp đó: lỗi trước khi gửi, không phải "không rõ đã gửi". Đã có yêu cầu gửi tin, hoặc không có số đo, thì giữ nguyên
        -- vì gửi lại có thể trùng. Đã giao một phần thì nhánh giao một phần ở dưới vẫn đóng data.
        IF v_platform = ''zalo'' AND v_signal->>''kind'' = ''http_status'' AND v_signal->>''code'' ~ ''^5[0-9][0-9]$''
           AND v_signal->''media''->>''zaloRequestStarted'' = ''false'' AND v_signal->''media''->>''uploads'' ~ ''^[1-9][0-9]{0,5}$'' THEN
          v_phase := ''before_send'';
          v_evidence := v_evidence - ''deliveryState'';
        END IF;
        SELECT cs.error_code, cs.rule_id, cs.matched_by, cs.is_catch_all INTO v_error_code, v_rule_id, v_matched_by, v_catch_all
');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '36f0ae0f584dbe97fb37e15868dc9d8b' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;

DO $postreport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '36f0ae0f584dbe97fb37e15868dc9d8b' THEN
    RAISE EXCEPTION 'Thân report_v1 mới không như bản sinh (md5 %, cần 36f0ae0f584dbe97fb37e15868dc9d8b)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $postreport$;

COMMIT;
