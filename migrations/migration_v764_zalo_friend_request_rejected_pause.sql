-- V764 (12/12/2026): Zalo từ chối lời mời kết bạn (mã 311) 4 data liền thì tạm dừng chiến dịch. SINH TỪ scripts/build-v764-sql.cjs, không
-- sửa tay. Chạy sau V759. Zalo lọc theo chữ trong "Nội dung kết bạn" nhưng chỉ trả "Yêu cầu kết bạn không thành công"; trước đây app coi là lỗi
-- của từng người nhận nên gửi hỏng tới hết danh sách, không dừng, không báo khách (27/11 → 12/12/2026: 40 chiến dịch / 11 tổ chức).
--   * Dòng chính sách err_zalo_add_friend_failed × zalo_add_friend: cộng chuỗi data lỗi, ngưỡng 4, đủ ngưỡng thì tạm dừng; vẫn không tính lượt, data vẫn
--     đóng (không gửi lại); câu từng lần "Zalo từ chối nội dung lời mời kết bạn".
--   * Mã err_zalo_add_friend_failed: customer_title / customer_help (bộ chạy cũ không đọc hai cột này).
--   * aka_agent_engine_report_v1 (md5 6205677d49956df2eaf2cfdb5299473b → b480c9e46e7717ad72a3e757cac40e05): câu dừng "Dừng sau 4 data lỗi/thất bại liên
--     tiếp (ngưỡng 4): Zalo từ chối nội dung lời mời kết bạn (Z311). Hãy sửa ô "Nội dung kết bạn" rồi bấm Tiếp tục."
-- Có hiệu lực ngay ở mọi bản app chạy engine v2, không cần build hay deploy. Gỡ: rollback_v764_zalo_friend_request_rejected_pause.sql.
-- Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v764\_%') THEN
      RAISE EXCEPTION 'V764 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;

DO $pre$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE error_code = 'err_zalo_add_friend_failed' AND action_code = 'zalo_add_friend' AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete
   AND quota_effect = 'no_count' AND source = 'v500_review' AND target_effect IS NULL AND run_effect IS NULL AND remaining_steps IS NULL
   AND detail_mode IS NULL AND lock_action_codes IS NULL AND streak_after_delivery IS NULL AND target_streak_effect = 'ignore' AND streak_threshold IS NULL AND campaign_effect IS NULL AND log_template IS NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'V764: dòng chính sách 311 × kết bạn khác bản V500, không tự đổi (thấy %)', n; END IF;
  SELECT count(*) INTO n FROM public.auto_error WHERE error_code = 'err_zalo_add_friend_failed' AND public_code = 'Z311' AND error_class = 'target_permanent' AND is_active AND NOT is_delete AND customer_title = 'Yêu cầu kết bạn không thành công' AND customer_help IS NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'V764: mã err_zalo_add_friend_failed khác bản đã đọc 12/12/2026 (thấy %)', n; END IF;
END $pre$;

DO $prereport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '6205677d49956df2eaf2cfdb5299473b' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản sau V759, dừng (md5 %, cần 6205677d49956df2eaf2cfdb5299473b)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $prereport$;

CREATE TEMP TABLE v764_before ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN public.auto_account_actions a
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND (e.error_code = 'err_zalo_add_friend_failed' OR a.code = 'zalo_add_friend');
CREATE TEMP TABLE v764_before_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

DO $report$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '6205677d49956df2eaf2cfdb5299473b' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 12/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '             FROM public.auto_error e WHERE v_last_error_code = ''err_engine_media_unreachable'' AND e.error_code = ''err_media_file_missing''),
',
    '             FROM public.auto_error e WHERE v_last_error_code = ''err_engine_media_unreachable'' AND e.error_code = ''err_media_file_missing''),
          -- V764: Zalo từ chối lời mời kết bạn (311) đủ ngưỡng thì câu dừng là tên mã kèm bước tiếp theo (anh chốt 12/12/2026); xét cả mã làm đủ
          -- ngưỡng vì bước sau của cùng data (gắn tag, đổi tên) có thể cũng lỗi.
          (SELECT e.customer_title || '' ('' || e.public_code || '')'' || coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''')
             FROM public.auto_error e WHERE ''err_zalo_add_friend_failed'' IN (v_thr_source, v_last_error_code) AND e.error_code = ''err_zalo_add_friend_failed''),
');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM 'b480c9e46e7717ad72a3e757cac40e05' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;

UPDATE public.auto_outcome_policies
   SET target_streak_effect = 'increment', streak_threshold = 4, campaign_effect = 'pause', log_template = 'Zalo từ chối nội dung lời mời kết bạn',
       description = description || ' [V764] Cộng chuỗi data lỗi, 4 data liền thì tạm dừng; câu từng lần "Zalo từ chối nội dung lời mời kết bạn" (anh chốt 12/12/2026).'
 WHERE error_code = 'err_zalo_add_friend_failed' AND action_code = 'zalo_add_friend' AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete
   AND quota_effect = 'no_count' AND source = 'v500_review' AND target_effect IS NULL AND run_effect IS NULL AND remaining_steps IS NULL
   AND detail_mode IS NULL AND lock_action_codes IS NULL AND streak_after_delivery IS NULL AND target_streak_effect = 'ignore' AND streak_threshold IS NULL AND campaign_effect IS NULL AND log_template IS NULL;

UPDATE public.auto_error SET customer_title = 'Zalo từ chối nội dung lời mời kết bạn', customer_help = 'Hãy sửa ô "Nội dung kết bạn" rồi bấm Tiếp tục.'
 WHERE error_code = 'err_zalo_add_friend_failed' AND public_code = 'Z311' AND error_class = 'target_permanent' AND is_active AND NOT is_delete AND customer_title = 'Yêu cầu kết bạn không thành công' AND customer_help IS NULL;

DO $postreport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'b480c9e46e7717ad72a3e757cac40e05' THEN
    RAISE EXCEPTION 'Thân report_v1 mới không như bản sinh (md5 %, cần b480c9e46e7717ad72a3e757cac40e05)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 12/12/2026: %', row_to_json(p);
  END IF;
END $postreport$;

DO $post$
DECLARE n integer; t text; ph text; p jsonb;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE error_code = 'err_zalo_add_friend_failed' AND action_code = 'zalo_add_friend' AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete
   AND quota_effect = 'no_count' AND source = 'v500_review' AND target_effect IS NULL AND run_effect IS NULL AND remaining_steps IS NULL
   AND detail_mode IS NULL AND lock_action_codes IS NULL AND streak_after_delivery IS NULL AND target_streak_effect = 'increment' AND streak_threshold = 4 AND campaign_effect = 'pause' AND log_template = 'Zalo từ chối nội dung lời mời kết bạn';
  IF n <> 1 THEN RAISE EXCEPTION 'V764 postflight: dòng chính sách 311 × kết bạn chưa đổi đúng (thấy %)', n; END IF;
  SELECT count(*) INTO n FROM public.auto_error WHERE error_code = 'err_zalo_add_friend_failed' AND public_code = 'Z311' AND error_class = 'target_permanent' AND is_active AND NOT is_delete AND customer_title = 'Zalo từ chối nội dung lời mời kết bạn' AND customer_help = 'Hãy sửa ô "Nội dung kết bạn" rồi bấm Tiếp tục.';
  IF n <> 1 THEN RAISE EXCEPTION 'V764 postflight: câu của mã 311 chưa đổi đúng (thấy %)', n; END IF;
  FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
    FOREACH ph IN ARRAY ARRAY['before_send', 'in_flight', 'after_send'] LOOP
      p := public.aka_agent_engine_resolve_policy('err_zalo_add_friend_failed', NULL, 'zalo_add_friend', NULL, t, ph);
      IF p->>'target_streak_effect' IS DISTINCT FROM 'increment' OR p->>'streak_threshold' IS DISTINCT FROM '4'
         OR p->>'campaign_effect' IS DISTINCT FROM 'pause' OR p->>'log_template' IS DISTINCT FROM 'Zalo từ chối nội dung lời mời kết bạn'
         OR p->>'quota_effect' IS DISTINCT FROM 'no_count' OR p->>'target_effect' IS DISTINCT FROM 'complete' OR p->>'detail_mode' IS DISTINCT FROM 'write'
         OR p->>'remaining_steps' IS DISTINCT FROM 'continue' OR p->>'run_effect' IS DISTINCT FROM 'continue' THEN
        RAISE EXCEPTION 'V764 postflight: chính sách 311 × kết bạn (%, %) chưa đúng: %', t, ph, p;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO n FROM v764_before b
   WHERE NOT (b.error_code = 'err_zalo_add_friend_failed' AND b.action_code = 'zalo_add_friend')
     AND (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION 'V764 postflight: % cặp (mã, thao tác, nơi chạy, pha) khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM v764_before b
   WHERE b.error_code = 'err_zalo_add_friend_failed' AND b.action_code = 'zalo_add_friend'
     AND (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions' - 'target_streak_effect' - 'streak_threshold' - 'campaign_effect' - 'log_template' - 'policy_ids')
         IS DISTINCT FROM (b.p - 'target_streak_effect' - 'streak_threshold' - 'campaign_effect' - 'log_template' - 'policy_ids');
  IF n > 0 THEN RAISE EXCEPTION 'V764 postflight: % cặp 311 đổi ngoài chuỗi lỗi, ngưỡng, dừng và câu', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v764_before_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION 'V764 postflight: % dòng lint mới', n; END IF;
END $post$;

COMMIT;
