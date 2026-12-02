-- V687 (30/11/2026): không tải được tệp của chiến dịch từ kho lưu trữ (chưa gửi gì) thì thử lại thay vì tạm dừng ngay.
-- Trước đây mọi lần không tải được tệp đều là CFG01: tạm dừng chiến dịch ngay, kể cả khi chỉ đứt mạng một nhịp (28/11 09:50 VN VPS đứt mạng
-- một phút làm dừng 5 chiến dịch Zalo Server).
--   * Lý do mạng (không nối được, quá 60 giây, đứt giữa lúc tải, HTTP 408 / 425 / 429 / 5xx): mã nội bộ mới err_engine_media_unreachable với câu, mã công khai và
--     cách xử lý của NET01 (data về hàng đợi, khoá thao tác của tài khoản 5 phút, không tính lượt, 4 lần liền mới tạm dừng).
--   * Thử lại mãi không được, phải tạm dừng: câu dừng là câu CFG01 kèm "chọn lại ảnh…" (anh chốt 30/11/2026: còn thử lại báo mạng, dừng báo ảnh).
--   * HTTP 403 / 404, tệp không còn trên máy (CFG20), không có nguồn, quá số tệp, ảnh hỏng: giữ nguyên (dừng ngay).
-- Không có câu mới cho khách. Thay thân aka_agent_engine_classify_signal (md5 eeff92f6a8a2620bc486fe8ace0b7b0d → bf0f2090bf4a413851990538f164769c) và một chỗ trong
-- aka_agent_engine_report_v1 (md5 014a3d036874e3ea6cfbee02f4aa9441 → 48f8cf8115c8b712634329b61e332461); thêm 1 dòng auto_error, chép dòng chính sách của NET01,
-- thêm mã mới vào knownCodes của engine.error_watch (nơi NET01 và CFG01 đang có).
-- Có hiệu lực ngay ở mọi bản app. Sinh bằng: node scripts/build-v687-sql.cjs   Kiểm: scripts/engine-v2-media-network-v687-smoke.cjs
-- Gỡ: migrations/rollback_v687_engine_media_network.sql. Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v687\_%') THEN
      RAISE EXCEPTION 'V687 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
DO $pre$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'eeff92f6a8a2620bc486fe8ace0b7b0d' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_classify_signal khác bản đã đọc 30/11/2026, dừng (md5 %, cần eeff92f6a8a2620bc486fe8ace0b7b0d)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của hàm khác bản đã đọc 30/11/2026: %', row_to_json(p);
  END IF;
END $pre$;
DO $prereport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '014a3d036874e3ea6cfbee02f4aa9441' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1 khác bản đã đọc 30/11/2026, dừng (md5 %, cần 014a3d036874e3ea6cfbee02f4aa9441)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của hàm khác bản đã đọc 30/11/2026: %', row_to_json(p);
  END IF;
END $prereport$;
DO $policy$
DECLARE
  a text;
  p jsonb;
BEGIN
  FOREACH a IN ARRAY ARRAY['zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group', 'fb_post_group', 'fb_post_my_profile', 'fb_comment', 'fb_message_stranger', 'fb_message_friend', 'fb_post_page', 'fb_message_page_inbox_customer'] LOOP
    p := public.aka_agent_engine_resolve_policy('err_network_offline', NULL, a, NULL, 'desktop', 'before_send');
    IF p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5' OR p->>'streak_threshold' IS DISTINCT FROM '4' THEN
      RAISE EXCEPTION 'Chính sách NET01 của % khác bản đã đọc: %', a, p;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_media_file_missing' AND public_code = 'CFG01' AND is_active AND NOT is_delete
                   AND customer_title IS NOT NULL AND customer_help IS NOT NULL) THEN
    RAISE EXCEPTION 'Không thấy câu của CFG01 (err_media_file_missing) để dùng chung';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_engine_media_unreachable' AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE (error_code = 'err_engine_media_unreachable' OR source = 'v687') AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã hoặc chính sách của V687, dừng';
  END IF;
END $policy$;

CREATE TEMP TABLE v687_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
SELECT 'engine v2', 'err_engine_media_unreachable', 'Mạng gián đoạn lúc tải tệp của chiến dịch',
  'V687 (engine v2): không tải được tệp của chiến dịch từ kho vì mạng hoặc kho lỗi tạm thời, chưa gửi gì. Câu, mã công khai, cách xử lý của NET01; thử lại 4 lần không được thì câu dừng là CFG01 (anh chốt 30/11/2026).',
  NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}', true, false, c.public_code, c.error_class, c.customer_title, c.customer_help
  FROM public.auto_error c WHERE c.error_code = 'err_network_offline'
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

INSERT INTO public.auto_outcome_policies (error_code, description, source, log_template, campaign_note_template, error_class, status_id, action_code, campaign_action_id, runtime_target, detail_mode, detail_status_id, sub_status_id,
  quota_effect, target_streak_effect, streak_threshold, target_effect, requeue_after_minutes, remaining_steps,
  lock_action_codes, lock_mode, lock_minutes, lock_days, lock_time, run_effect, pace_mode, pace_seconds, campaign_effect, campaign_hold_minutes,
  account_effect, login_effect)
SELECT 'err_engine_media_unreachable', '[V687] Chép nguyên từ err_network_offline (id ' || p.id || '): mạng gián đoạn lúc tải tệp của chiến dịch (anh chốt 30/11/2026).', 'v687', p.log_template, p.campaign_note_template, p.error_class, p.status_id, p.action_code, p.campaign_action_id, p.runtime_target, p.detail_mode, p.detail_status_id, p.sub_status_id, p.quota_effect, p.target_streak_effect, p.streak_threshold, p.target_effect, p.requeue_after_minutes, p.remaining_steps, p.lock_action_codes, p.lock_mode, p.lock_minutes, p.lock_days, p.lock_time, p.run_effect, p.pace_mode, p.pace_seconds, p.campaign_effect, p.campaign_hold_minutes, p.account_effect, p.login_effect
  FROM public.auto_outcome_policies p WHERE p.error_code = 'err_network_offline' AND p.is_active AND NOT p.is_delete;

-- Bộ kiểm lỗi Facebook đã coi NET01 và CFG01 là mã có kết luận (29/11/2026): mã tách ra từ hai mã đó cũng vậy, không để thành ca mới.
UPDATE public.auto_system_settings SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb -> 'knownCodes') || '["err_engine_media_unreachable"]'::jsonb)::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb -> 'knownCodes') = 'array'
   AND (value::jsonb -> 'knownCodes') ?& ARRAY['err_network_offline', 'err_media_file_missing'] AND NOT (value::jsonb -> 'knownCodes') ? 'err_engine_media_unreachable';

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
  IF md5(v_def) IS DISTINCT FROM '014a3d036874e3ea6cfbee02f4aa9441' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 30/11/2026 (md5 %)', md5(v_def); END IF;
  EXECUTE replace(v_def, '        || coalesce(v_note, ''Lỗi không xác định'')
        -- V558: câu bước tiếp theo của mã Facebook (anh duyệt 17/11, Q23) nối sau câu dừng; mã khác (Zalo, SYS) giữ nguyên câu cũ.
        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        || coalesce(''. '' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE ''FB%'' OR e.error_code = ''err_proxy_failed''))), ''''), '''');', '        || coalesce(
          -- V687: thử lại tải tệp của chiến dịch mà vẫn không được thì câu dừng là lỗi tệp (CFG01) kèm bước tiếp theo; lúc còn thử lại là câu mạng.
          (SELECT e.customer_title || '' ('' || e.public_code || '')'' || coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''')
             FROM public.auto_error e WHERE v_last_error_code = ''err_engine_media_unreachable'' AND e.error_code = ''err_media_file_missing''),
          coalesce(v_note, ''Lỗi không xác định'')
        -- V558: câu bước tiếp theo của mã Facebook (anh duyệt 17/11, Q23) nối sau câu dừng; mã khác (Zalo, SYS) giữ nguyên câu cũ.
        -- V659: NET02 (proxy của tài khoản, Facebook lẫn Zalo) cũng nối câu bước tiếp theo (anh chốt 26/11).
        || coalesce(''. '' || nullif(btrim((SELECT e.customer_help FROM public.auto_error e
                                          WHERE e.error_code = v_last_error_code
                                            AND (e.public_code LIKE ''FB%'' OR e.error_code = ''err_proxy_failed''))), ''''), ''''));');
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '48f8cf8115c8b712634329b61e332461' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;

DO $post$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'bf0f2090bf4a413851990538f164769c' THEN
    RAISE EXCEPTION 'Thân mới không như bản sinh (md5 %, cần bf0f2090bf4a413851990538f164769c)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của hàm khác bản đã đọc 30/11/2026: %', row_to_json(p);
  END IF;
END $post$;
DO $postreport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '48f8cf8115c8b712634329b61e332461' THEN
    RAISE EXCEPTION 'Thân report_v1 mới không như bản sinh (md5 %, cần 48f8cf8115c8b712634329b61e332461)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của hàm khác bản đã đọc 30/11/2026: %', row_to_json(p);
  END IF;
END $postreport$;
DO $sample$
DECLARE
  v text;
  n integer;
BEGIN
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"media_unavailable","errorCode":"err_media_file_missing","message":"Không dùng được media \"a.jpg\": không có local path và cloud URL không tải được (fetch failed)"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_media_unreachable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo zalo_message_stranger before_send ra %, cần err_engine_media_unreachable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_group', 'before_send', '{"kind":"engine","code":"media_unavailable","errorCode":"err_media_file_missing","message":"Không dùng được media \"a.jpg\": không có local path và cloud URL không tải được (The operation was aborted due to timeout)"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_media_unreachable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo zalo_message_group before_send ra %, cần err_engine_media_unreachable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"fly_command","code":"campaign_media_download_failed","message":"Không tải được media chiến dịch a.png: terminated"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_media_unreachable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo zalo_message_friend before_send ra %, cần err_engine_media_unreachable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_group', 'before_send', '{"kind":"fly_command","code":"campaign_media_download_failed","message":"Không tải được media chiến dịch a.png: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_media_unreachable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo zalo_message_group before_send ra %, cần err_engine_media_unreachable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', '{"kind":"engine","code":"media_unavailable","errorCode":"err_media_file_missing","message":"Không dùng được media \"a.jpg\": không có local path và cloud URL không tải được (HTTP 500)"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_media_unreachable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: facebook fb_post_group before_send ra %, cần err_engine_media_unreachable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', '{"kind":"exception","message":"Không dùng được media \"a.jpg\": không có local path và cloud URL không tải được (fetch failed)"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_media_unreachable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: facebook fb_post_group before_send ra %, cần err_engine_media_unreachable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"media_unavailable","errorCode":"err_media_file_missing","message":"Không dùng được media \"a.jpg\": không có local path và cloud URL không tải được (HTTP 404)"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_media_file_missing' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo zalo_message_stranger before_send ra %, cần err_media_file_missing', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'in_flight', '{"kind":"engine","code":"media_unavailable","errorCode":"err_media_file_missing","message":"Không dùng được media \"a.jpg\": không có local path và cloud URL không tải được (fetch failed)"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_media_file_missing' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo zalo_message_stranger in_flight ra %, cần err_media_file_missing', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"media_unavailable","errorCode":"err_media_local_file_missing","message":"Không dùng được media \"a.jpg\": local path không tồn tại và không có cloud URL fallback"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_media_local_file_missing' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo zalo_message_stranger before_send ra %, cần err_media_local_file_missing', coalesce(v, 'không có'); END IF;
  SELECT count(*) INTO n FROM public.auto_account_actions a, (VALUES ('desktop'), ('fly'), ('server')) rt(t), (VALUES ('before_send')) ph(p)
   WHERE (a.code LIKE 'zalo\_%' OR a.code LIKE 'fb\_%')
     AND (public.aka_agent_engine_resolve_policy('err_engine_media_unreachable', NULL, a.code, NULL, rt.t, ph.p) - 'revisions' - 'policy_ids')
         IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('err_network_offline', NULL, a.code, NULL, rt.t, ph.p) - 'revisions' - 'policy_ids');
  IF n > 0 THEN RAISE EXCEPTION '% cặp (thao tác, nơi chạy) có chính sách khác NET01', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v687_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '% dòng lint mới', n; END IF;
END $sample$;
COMMIT;
