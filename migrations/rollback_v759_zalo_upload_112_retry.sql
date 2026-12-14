-- Gỡ V759: trả aka_agent_engine_classify_signal và aka_agent_engine_report_v1 về thân đọc 11/12/2026, bỏ chính sách và tắt mã err_engine_zalo_upload_rejected,
-- err_engine_zalo_send_rejected.
-- Sinh bằng scripts/build-v759-sql.cjs. Thay thân hàm làm PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $pre$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '4af5d0ffef08dc3c313f56e70fbe2cc5' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_classify_signal(text,text,text,jsonb) không phải bản V759, dừng (md5 %, cần 4af5d0ffef08dc3c313f56e70fbe2cc5)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 11/12/2026: %', row_to_json(p);
  END IF;
END $pre$;
DO $prereport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '6205677d49956df2eaf2cfdb5299473b' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) không phải bản V759, dừng (md5 %, cần 6205677d49956df2eaf2cfdb5299473b)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 11/12/2026: %', row_to_json(p);
  END IF;
END $prereport$;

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
  -- Không tải được tệp của chiến dịch từ kho vì mạng, chưa gửi gì: thử lại sau vài phút thay vì mã tệp tạm dừng chiến dịch ngay (câu dừng sau N lần
  -- liền ở report_v1 mới nói tới tệp). Xét trước mã nơi chạy gửi kèm vì nơi chạy luôn gửi kèm mã tệp.
  IF p_phase = 'before_send' AND coalesce(v_direct, 'err_media_file_missing') = 'err_media_file_missing'
     AND (v_msg ~ 'Không dùng được media ".*cloud URL không tải được \((fetch failed|terminated|(The|This) operation was aborted|HTTP (408|425|429|5[0-9][0-9]))' OR v_msg ~ '^Không tải được media chiến dịch .*: (fetch failed|terminated|(The|This) operation was aborted|HTTP (408|425|429|5[0-9][0-9]))')
     AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = 'err_engine_media_unreachable' AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT 'err_engine_media_unreachable'::text, NULL::bigint, 'media_download'::text, false;
    RETURN;
  END IF;
  IF v_direct IS NOT NULL AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = v_direct AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT v_direct, NULL::bigint, 'direct'::text, false;
    RETURN;
  END IF;
  -- Cần hồ sơ của người nhận để kiểm loại trừ gửi mà Zalo trả lời là tài khoản đã hết phiên: báo hết phiên như mọi bước khác (data về hàng đợi, tài
  -- khoản "chưa đăng nhập"), không giữ data với mã không đọc được hồ sơ.
  IF v_kind = 'engine' AND v_code = 'profile_unavailable' AND v_msg ~ '(zpw_sek bị thiếu hoặc không đúng|Chưa có session Zalo)'
     AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = 'err_zalo_session_invalid' AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT 'err_zalo_session_invalid'::text, NULL::bigint, 'profile_session'::text, false;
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
  IF md5(v_def) IS DISTINCT FROM '6205677d49956df2eaf2cfdb5299473b' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 11/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '            ELSE ''Người nhận đã nhận ảnh nhưng chưa nhận được chữ. '' END
                 || CASE WHEN v_error_code IN (''err_engine_zalo_upload_rejected'', ''err_engine_zalo_send_rejected'') THEN v_err.customer_title || '' ('' || v_err.public_code || '')'' ELSE v_log END;
', '            ELSE ''Người nhận đã nhận ảnh nhưng chưa nhận được chữ. '' END || v_log;
');
  v_def := replace(v_def, '          ''campaign_effect'', CASE WHEN v_signal->>''code'' IS DISTINCT FROM ''campaign_media_timeout'' AND (v_policy->>''streak_threshold'') IS NOT NULL
                                       AND v_error_code NOT IN (''err_engine_zalo_upload_rejected'', ''err_engine_zalo_send_rejected'')
', '          ''campaign_effect'', CASE WHEN v_signal->>''code'' IS DISTINCT FROM ''campaign_media_timeout'' AND (v_policy->>''streak_threshold'') IS NOT NULL
');
  v_def := replace(v_def, '          ''target_streak_effect'', CASE WHEN v_signal->>''code'' = ''campaign_media_timeout'' OR v_error_code IN (''err_engine_zalo_upload_rejected'', ''err_engine_zalo_send_rejected'')
                                       THEN v_policy->>''target_streak_effect'' ELSE ''ignore'' END,
', '          ''target_streak_effect'', CASE WHEN v_signal->>''code'' = ''campaign_media_timeout'' THEN v_policy->>''target_streak_effect'' ELSE ''ignore'' END,
');
  v_def := replace(v_def, '        v_error_code := coalesce(v_error_code, ''err_undefined'');
        -- V759 (anh chốt 11/12/2026): Zalo trả 112 khi nhắn người lạ / bạn bè mà không phải do chữ dài thì xử lý như lỗi tạm thời của Zalo.
        --   * Giao một phần, chữ đã tới rồi tệp bị 112: chữ đi được nên không phải nội dung quá dài (lỗi lúc tải tệp lên).
        --   * Còn lại (không có số đo, đã gửi yêu cầu gửi tin, tệp đã tới rồi chữ bị 112): chữ của chiến dịch ngắn (mẫu dài nhất ≤ 2000 ký
        --     tự, không AI viết lại) thì không thể do chữ dài: lỗi lúc tải tệp lên khi chưa có yêu cầu gửi tin nào và có tệp, còn lại lỗi khi gửi
        --     tin. Zalo đã trả lỗi nên người nhận chưa nhận gì ở lần gửi đó. Chữ dài / AI viết lại thì giữ "Nội dung quá dài".
        IF v_error_code = ''err_engine_zalo_112_message_too_long'' AND v_signal->>''kind'' = ''zalo_code'' AND v_signal->>''code'' = ''112''
           AND (SELECT count(*) FROM public.auto_error e WHERE e.error_code IN (''err_engine_zalo_upload_rejected'', ''err_engine_zalo_send_rejected'') AND e.is_active AND NOT e.is_delete) = 2 THEN
          IF coalesce(v_evidence->>''partialDelivery'', '''') = ''true'' AND v_evidence->>''partialStage'' = ''media_after_content'' THEN
            v_error_code := ''err_engine_zalo_upload_rejected'';
            v_matched_by := ''v759_partial_media'';
          ELSE
            v_error_code := coalesce((
              SELECT CASE WHEN k.kind IS NULL THEN NULL
                          WHEN coalesce(v_evidence->>''partialDelivery'', '''') = ''true'' THEN ''err_engine_zalo_send_rejected''
                          WHEN v_signal->''media''->>''zaloRequestStarted'' = ''true'' OR v_signal->''media''->>''sequence'' = ''content_then_media''
                               OR k.kind = ''text'' THEN ''err_engine_zalo_send_rejected''
                          ELSE ''err_engine_zalo_upload_rejected'' END
                FROM private.aka_agent_engine_zalo_112_short_kind(c.content, c.extra_settings, to_jsonb(c.images), v_signal->''media'' IS NOT NULL) AS k(kind)), v_error_code);
            IF v_error_code <> ''err_engine_zalo_112_message_too_long'' THEN
              v_matched_by := CASE WHEN coalesce(v_evidence->>''partialDelivery'', '''') = ''true'' THEN ''v759_partial_text''
                                   WHEN v_signal->''media''->>''zaloRequestStarted'' = ''true'' THEN ''v759_short_send''
                                   ELSE ''v759_short_text'' END;
            END IF;
          END IF;
        END IF;
', '        v_error_code := coalesce(v_error_code, ''err_undefined'');
');
  v_def := replace(v_def, '          -- V759: Zalo trả 112 ở bước tải tệp lên / khi gửi tin chữ ngắn 4 lần liền cũng dừng với tên mã kèm bước tiếp theo (anh chốt 11/12/2026).
          (SELECT e.customer_title || '' ('' || e.public_code || '')'' || coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''')
             FROM public.auto_error e WHERE v_last_error_code IN (''err_engine_zalo_112_message_too_long'', ''err_engine_zalo_upload_rejected'', ''err_engine_zalo_send_rejected'') AND e.error_code = v_last_error_code),', '          (SELECT e.customer_title || '' ('' || e.public_code || '')'' || coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''')
             FROM public.auto_error e WHERE v_last_error_code = ''err_engine_zalo_112_message_too_long'' AND e.error_code = v_last_error_code),');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '79de5ad3da1f41655ffd862e339aaf8a' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;
DROP FUNCTION IF EXISTS private.aka_agent_engine_zalo_112_short_kind(text, jsonb, jsonb, boolean);
DELETE FROM public.auto_outcome_policies WHERE source = 'v759' AND error_code IN ('err_engine_zalo_upload_rejected', 'err_engine_zalo_send_rejected');
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code IN ('err_engine_zalo_upload_rejected', 'err_engine_zalo_send_rejected');

DO $post$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'e9942d850f7ac3b5d42992bdc0123a42' THEN
    RAISE EXCEPTION 'Thân phân loại sau khi gỡ không như bản đã đọc (md5 %, cần e9942d850f7ac3b5d42992bdc0123a42)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 11/12/2026: %', row_to_json(p);
  END IF;
END $post$;
DO $postreport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '79de5ad3da1f41655ffd862e339aaf8a' THEN
    RAISE EXCEPTION 'Thân report_v1 sau khi gỡ không như bản đã đọc (md5 %, cần 79de5ad3da1f41655ffd862e339aaf8a)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 11/12/2026: %', row_to_json(p);
  END IF;
END $postreport$;
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v759_zalo_upload_112_retry';
  END IF;
END $ledger$;
COMMIT;
