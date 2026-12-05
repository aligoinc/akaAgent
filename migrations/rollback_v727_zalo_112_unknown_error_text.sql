-- Gỡ V727: câu từng lần của Z112 về "Nội dung quá dài" (log_template trống, lấy của dòng theo mã), thân aka_agent_engine_report_v1 về bản
-- sau V725 (md5 ded04ffdd76f23d1ea02ed97dda26940 → f380fadfac14409b73cc4a86daeb9985). SINH TỪ scripts/build-v727-sql.cjs. Thay thân hàm: PostgREST nạp lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.auto_outcome_policies WHERE error_code = 'err_engine_zalo_112_message_too_long' AND action_code = ANY (ARRAY['zalo_message_stranger', 'zalo_message_friend']) AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete AND target_streak_effect = 'increment' AND streak_threshold = 4 AND run_effect = 'continue' AND target_effect = 'complete'
     AND quota_effect = 'no_count' AND remaining_steps = 'skip' AND detail_mode = 'write' AND campaign_effect IS NULL AND source = 'v509' AND log_template = 'Zalo báo lỗi không xác định, chưa rõ nguyên nhân';
  IF n <> 2 THEN RAISE EXCEPTION 'Gỡ V727: chưa có V727 (cần 2 dòng chính sách có câu mới, thấy %)', n; END IF;
END $pre$;

DO $prereport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'ded04ffdd76f23d1ea02ed97dda26940' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) không phải bản V727, dừng (md5 %, cần ded04ffdd76f23d1ea02ed97dda26940)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 05/12/2026: %', row_to_json(p);
  END IF;
END $prereport$;

CREATE TEMP TABLE v727_rollback_before ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN (SELECT code FROM public.auto_account_actions WHERE flatform_type = 'zalo') a
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete;
CREATE TEMP TABLE v727_rollback_before_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

DO $report$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM 'ded04ffdd76f23d1ea02ed97dda26940' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 05/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        || coalesce(''. '' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE ''FB%'' OR e.error_code = ''err_proxy_failed''))), ''''), ''''));',
    '        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        -- V725: Z112 (Zalo từ chối chữ khi nhắn người lạ / bạn bè, dừng sau 4 data liền) cũng nối, như câu dừng ngay trước V725.
        || coalesce(''. '' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE ''FB%'' OR e.error_code IN (''err_proxy_failed'', ''err_engine_zalo_112_message_too_long'')))), ''''), ''''));');
  v_def := replace(v_def, '             FROM public.auto_error e WHERE v_last_error_code = ''err_engine_media_unreachable'' AND e.error_code = ''err_media_file_missing''),
          -- V727: Z112 ghi từng lần "Zalo báo lỗi không xác định, chưa rõ nguyên nhân" (log_template); đủ ngưỡng thì câu dừng nói nguyên nhân hay gặp
          -- (customer_title) kèm bước tiếp theo, như CFG01 ở trên (anh chốt 05/12/2026).
          (SELECT e.customer_title || '' ('' || e.public_code || '')'' || coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''')
             FROM public.auto_error e WHERE v_last_error_code = ''err_engine_zalo_112_message_too_long'' AND e.error_code = v_last_error_code),
          coalesce(v_note, ''Lỗi không xác định'')',
    '             FROM public.auto_error e WHERE v_last_error_code = ''err_engine_media_unreachable'' AND e.error_code = ''err_media_file_missing''),
          coalesce(v_note, ''Lỗi không xác định'')');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM 'f380fadfac14409b73cc4a86daeb9985' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;

UPDATE public.auto_outcome_policies
   SET log_template = NULL, description = replace(description, ' [V727] Câu từng lần: "Zalo báo lỗi không xác định, chưa rõ nguyên nhân"; câu dừng (4 data liền) vẫn là "Nội dung quá dài".', '')
 WHERE error_code = 'err_engine_zalo_112_message_too_long' AND action_code = ANY (ARRAY['zalo_message_stranger', 'zalo_message_friend']) AND status_id IS NULL AND error_class IS NULL
   AND campaign_action_id IS NULL AND runtime_target IS NULL AND is_active AND NOT is_delete AND target_streak_effect = 'increment' AND streak_threshold = 4 AND run_effect = 'continue' AND target_effect = 'complete'
     AND quota_effect = 'no_count' AND remaining_steps = 'skip' AND detail_mode = 'write' AND campaign_effect IS NULL AND source = 'v509' AND log_template = 'Zalo báo lỗi không xác định, chưa rõ nguyên nhân';

DO $postreport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'f380fadfac14409b73cc4a86daeb9985' THEN
    RAISE EXCEPTION 'Thân report_v1 sau khi gỡ không về bản sau V725 (md5 %, cần f380fadfac14409b73cc4a86daeb9985)', coalesce(v_md5, 'không có hàm');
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
        IF p->>'log_template' IS DISTINCT FROM 'Nội dung quá dài' OR p->>'campaign_note_template' IS DISTINCT FROM 'Nội dung quá dài, vui lòng rút ngắn nội dung chiến dịch (gửi kèm 1 ảnh thì chữ dưới 2.000 ký tự)'
           OR p->>'target_streak_effect' IS DISTINCT FROM 'increment' OR p->>'streak_threshold' IS DISTINCT FROM '4'
           OR p->>'target_effect' IS DISTINCT FROM 'complete' OR p->>'campaign_effect' IS DISTINCT FROM 'pause' THEN
          RAISE EXCEPTION 'Gỡ V727 postflight: chính sách Z112 × % (%, %) chưa đúng: %', a, t, ph, p;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO n FROM v727_rollback_before b
   WHERE NOT (b.error_code = 'err_engine_zalo_112_message_too_long' AND b.action_code = ANY (ARRAY['zalo_message_stranger', 'zalo_message_friend']))
     AND (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION 'Gỡ V727 postflight: % cặp (mã, thao tác, nơi chạy, pha) khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM v727_rollback_before b
   WHERE b.error_code = 'err_engine_zalo_112_message_too_long' AND b.action_code = ANY (ARRAY['zalo_message_stranger', 'zalo_message_friend'])
     AND ((public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions' - 'log_template' - 'policy_ids')
          IS DISTINCT FROM (b.p - 'log_template' - 'policy_ids'));
  IF n > 0 THEN RAISE EXCEPTION 'Gỡ V727 postflight: % cặp Z112 đổi ngoài câu từng lần', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v727_rollback_before_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION 'Gỡ V727 postflight: % dòng lint mới', n; END IF;
END $post$;

COMMIT;
