-- V725 (05/12/2026): Zalo 112 khi nhắn người lạ / bạn bè không dừng chiến dịch ở lần đầu (anh: "ok làm bản sửa đi").
-- SINH TỪ scripts/build-v725-sql.cjs, không sửa tay.
--
-- Chiều 04/12/2026 Zalo trả 112 "Lỗi không xác định" hàng loạt trong ba đợt ~40 giây (76 lượt, 73 chiến dịch, 56 tổ chức, cả Desktop / Fly / VPS,
-- nội dung chỉ vài trăm ký tự); chính sách V509 coi mọi 112 là "Nội dung quá dài" và dừng chiến dịch ngay nên cả 73 chiến dịch bị dừng.
--   * Hai dòng chính sách Z112 × zalo_message_stranger / zalo_message_friend: bỏ qua data đó (data hoàn thành, ghi "thất bại", không tính lượt,
--     không thử lại), cộng chuỗi data lỗi, ngưỡng 4, lượt chạy tiếp (trước: data về hàng đợi, không ghi lịch sử, dừng ngay).
--     Giữ: bỏ bước còn lại, tạm dừng chiến dịch khi đủ ngưỡng.
--   * aka_agent_engine_report_v1 (md5 1b890b6bc9784eaf1531d7915de650cc → f380fadfac14409b73cc4a86daeb9985): giao một phần (album đã tới rồi chữ bị từ chối) mà lỗi
--     thuộc nhóm content_config thì vẫn dừng chiến dịch ngay, bỏ ngưỡng; câu dừng đủ ngưỡng của Z112 nối câu bước tiếp theo (customer_help V509).
-- Thay thân hàm (CREATE OR REPLACE) nên PostgREST nạp lại schema: apply ngoài giờ làm việc. Bộ chạy cũ không có mã này nên không đổi.
-- Gỡ: rollback_v725_zalo_112_pause_after_streak.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v725\_%') THEN
      RAISE EXCEPTION 'V725 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;

DO $pre$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE error_code = 'err_engine_zalo_112_message_too_long' AND action_code = ANY (ARRAY['zalo_message_stranger', 'zalo_message_friend']) AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete;
  IF n <> 2 THEN RAISE EXCEPTION 'V725: cần đúng 2 dòng chính sách Z112 × nhắn người lạ / bạn bè (thấy %)', n; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE error_code = 'err_engine_zalo_112_message_too_long' AND action_code = ANY (ARRAY['zalo_message_stranger', 'zalo_message_friend']) AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete AND target_streak_effect = 'ignore' AND streak_threshold IS NULL AND run_effect = 'stop_campaign' AND target_effect = 'requeue'
     AND quota_effect = 'no_count' AND remaining_steps = 'skip' AND detail_mode = 'suppress' AND campaign_effect IS NULL AND source = 'v509';
  IF n <> 2 THEN RAISE EXCEPTION 'V725: dòng chính sách Z112 × nhắn người lạ / bạn bè khác bản V509, không tự đổi'; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE error_code = 'err_engine_zalo_112_message_too_long' AND action_code IS NULL AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete AND campaign_effect = 'pause' AND source = 'v509'
     AND detail_mode = 'write' AND detail_status_id = (SELECT s.id FROM public.auto_status s WHERE s.code = 'campaign_detail_failed'
                                                        AND s.component_type = 'campaign_detail' ORDER BY s.id LIMIT 1);
  IF n <> 1 THEN RAISE EXCEPTION 'V725: dòng chính sách theo mã của Z112 (tạm dừng chiến dịch, ghi "thất bại") khác bản V509'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_engine_zalo_112_message_too_long' AND error_class = 'content_config' AND public_code = 'Z112'
                   AND is_active AND NOT is_delete AND nullif(btrim(customer_help), '') IS NOT NULL) THEN
    RAISE EXCEPTION 'V725: mã err_engine_zalo_112_message_too_long khác bản V509 (nhóm content_config, Z112, có câu bước tiếp theo)';
  END IF;
END $pre$;

DO $prereport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '1b890b6bc9784eaf1531d7915de650cc' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 05/12/2026, dừng (md5 %, cần 1b890b6bc9784eaf1531d7915de650cc)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 05/12/2026: %', row_to_json(p);
  END IF;
END $prereport$;

CREATE TEMP TABLE v725_before ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN (SELECT code FROM public.auto_account_actions WHERE flatform_type = 'zalo') a
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete;
CREATE TEMP TABLE v725_before_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

DO $report$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '1b890b6bc9784eaf1531d7915de650cc' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 05/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '          ''campaign_effect'', CASE WHEN v_signal->>''code'' IS DISTINCT FROM ''campaign_media_timeout'' AND (v_policy->>''streak_threshold'') IS NOT NULL
                                  THEN ''none'' ELSE v_policy->>''campaign_effect'' END,
          ''target_effect'', ''complete'');',
    '          -- V725: lỗi do nội dung (content_config, ví dụ Z112: album ảnh đã tới rồi Zalo từ chối chữ) thì áp ngay, bỏ ngưỡng: data nào
          -- cũng lỗi như nhau, chạy tiếp thì người nhận nào cũng chỉ nhận được ảnh.
          ''campaign_effect'', CASE WHEN v_signal->>''code'' IS DISTINCT FROM ''campaign_media_timeout'' AND (v_policy->>''streak_threshold'') IS NOT NULL
                                       AND v_policy->>''error_class'' IS DISTINCT FROM ''content_config''
                                  THEN ''none'' ELSE v_policy->>''campaign_effect'' END,
          ''streak_threshold'', CASE WHEN v_signal->>''code'' IS DISTINCT FROM ''campaign_media_timeout'' AND v_policy->>''error_class'' = ''content_config''
                                   THEN NULL ELSE v_policy->''streak_threshold'' END,
          ''target_effect'', ''complete'');');
  v_def := replace(v_def, '        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        || coalesce(''. '' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE ''FB%'' OR e.error_code = ''err_proxy_failed''))), ''''), ''''));',
    '        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        -- V725: Z112 (Zalo từ chối chữ khi nhắn người lạ / bạn bè, dừng sau 4 data liền) cũng nối, như câu dừng ngay trước V725.
        || coalesce(''. '' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE ''FB%'' OR e.error_code IN (''err_proxy_failed'', ''err_engine_zalo_112_message_too_long'')))), ''''), ''''));');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM 'f380fadfac14409b73cc4a86daeb9985' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;

UPDATE public.auto_outcome_policies
   SET target_streak_effect = 'increment', streak_threshold = 4, run_effect = 'continue', target_effect = 'complete', detail_mode = 'write',
       description = description || ' [V725] 112 lẻ (Zalo trả hàng loạt 04/12/2026) không dừng chiến dịch: bỏ qua data đó (ghi thất bại, không tính lượt), 4 data liền mới tạm dừng.'
 WHERE error_code = 'err_engine_zalo_112_message_too_long' AND action_code = ANY (ARRAY['zalo_message_stranger', 'zalo_message_friend']) AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete AND target_streak_effect = 'ignore' AND streak_threshold IS NULL AND run_effect = 'stop_campaign' AND target_effect = 'requeue'
     AND quota_effect = 'no_count' AND remaining_steps = 'skip' AND detail_mode = 'suppress' AND campaign_effect IS NULL AND source = 'v509';

DO $postreport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'f380fadfac14409b73cc4a86daeb9985' THEN
    RAISE EXCEPTION 'Thân report_v1 mới không như bản sinh (md5 %, cần f380fadfac14409b73cc4a86daeb9985)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 05/12/2026: %', row_to_json(p);
  END IF;
END $postreport$;

DO $post$
DECLARE n integer; a text; t text; ph text; p jsonb;
BEGIN
  FOREACH a IN ARRAY ARRAY['zalo_message_stranger', 'zalo_message_friend'] LOOP
    FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
      FOREACH ph IN ARRAY ARRAY['before_send', 'in_flight', 'after_send'] LOOP
        p := public.aka_agent_engine_resolve_policy('err_engine_zalo_112_message_too_long', NULL, a, NULL, t, ph);
        IF p->>'campaign_effect' IS DISTINCT FROM 'pause'
           OR p->>'quota_effect' IS DISTINCT FROM 'no_count'
           OR p->>'remaining_steps' IS DISTINCT FROM 'skip'
           OR p->>'error_class' IS DISTINCT FROM 'content_config'
           OR p->>'target_streak_effect' IS DISTINCT FROM 'increment'
           OR p->>'streak_threshold' IS DISTINCT FROM '4'
           OR p->>'run_effect' IS DISTINCT FROM 'continue'
           OR p->>'target_effect' IS DISTINCT FROM 'complete'
           OR p->>'detail_mode' IS DISTINCT FROM 'write' THEN
          RAISE EXCEPTION 'V725 postflight: chính sách Z112 × % (%, %) chưa đúng: %', a, t, ph, p;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO n FROM v725_before b
   WHERE NOT (b.error_code = 'err_engine_zalo_112_message_too_long' AND b.action_code = ANY (ARRAY['zalo_message_stranger', 'zalo_message_friend']))
     AND (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION 'V725 postflight: % cặp (mã, thao tác, nơi chạy, pha) khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v725_before_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION 'V725 postflight: % dòng lint mới', n; END IF;
END $post$;

COMMIT;
