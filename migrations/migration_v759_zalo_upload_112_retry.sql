-- V759 (11/12/2026): Zalo trả mã 112 cho yêu cầu tải ảnh / video / tệp lên, chưa có yêu cầu gửi tin nào, thì thử lại như lỗi mạng thay vì
-- "Nội dung quá dài". 11/12/2026 16:03–16:17 VN Zalo trả 112 ở bước tải lên cho mọi tài khoản: 1.023 lượt, 135 chiến dịch / 85 tổ chức bị dừng với
-- câu "Rút ngắn nội dung tin nhắn", ~1.000 người nhận bị đóng dù chưa nhận gì.
--   * Mã nội bộ mới err_engine_zalo_upload_rejected (Z112, "Zalo báo lỗi khi tải ảnh, video hoặc tệp lên"): chính sách của NET01 (data về hàng đợi, tạm ngưng tài khoản 5 phút,
--     không tính lượt, 4 lần liền mới tạm dừng chiến dịch), câu từng lần "Zalo báo lỗi khi tải ảnh, video hoặc tệp lên; thử lại lúc {until}", câu dừng "Zalo báo lỗi khi tải ảnh, video hoặc tệp lên (Z112). Bấm Tiếp tục chiến dịch để chạy lại." (anh chốt 11/12/2026).
--   * Nhận ra theo số đo hàng rào media của lần gửi (zaloRequestStarted = false, có lượt tải lên), chỉ khi nhắn người lạ / bạn bè / nhóm.
--   * Người lạ / bạn bè, 112 không thể do chữ dài: giao một phần mà chữ đã tới rồi tệp lỗi (4 lần liền mới dừng, người nhận không gửi lại); không có
--     số đo (Zalo trình duyệt, Desktop dưới 11.4, tin chỉ có chữ) mà mẫu chữ dài nhất ≤ 2000 ký tự, không AI viết lại. Tin chỉ có chữ ra mã
--     err_engine_zalo_send_rejected ("Zalo báo lỗi khi gửi tin"), cùng chính sách.
--   * Giữ nguyên: 112 sau khi đã có yêu cầu gửi (có số đo), giao một phần mà tệp đã tới rồi chữ lỗi, chữ dài / AI viết lại, 114 / 600.
-- Thay thân aka_agent_engine_classify_signal (md5 e9942d850f7ac3b5d42992bdc0123a42 → 4af5d0ffef08dc3c313f56e70fbe2cc5) và 5 chỗ trong aka_agent_engine_report_v1
-- (md5 79de5ad3da1f41655ffd862e339aaf8a → 6205677d49956df2eaf2cfdb5299473b); thêm hàm đo, 2 dòng auto_error, chép dòng chính sách NET01 của Zalo cho mỗi mã.
-- Có hiệu lực ngay ở mọi bản app chạy engine v2. Sinh bằng: node scripts/build-v759-sql.cjs   Kiểm: scripts/campaign-outcome-engine-v759-smoke.cjs
-- Gỡ: migrations/rollback_v759_zalo_upload_112_retry.sql. Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v759\_%') THEN
      RAISE EXCEPTION 'V759 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;

DO $pre$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'e9942d850f7ac3b5d42992bdc0123a42' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 11/12/2026, dừng (md5 %, cần e9942d850f7ac3b5d42992bdc0123a42)', coalesce(v_md5, 'không có hàm');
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
  IF v_md5 IS DISTINCT FROM '79de5ad3da1f41655ffd862e339aaf8a' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 11/12/2026, dừng (md5 %, cần 79de5ad3da1f41655ffd862e339aaf8a)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 11/12/2026: %', row_to_json(p);
  END IF;
END $prereport$;

DO $pre$
DECLARE
  a text;
  p jsonb;
BEGIN
  FOREACH a IN ARRAY ARRAY['zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group'] LOOP
    p := public.aka_agent_engine_resolve_policy('err_network_offline', NULL, a, NULL, 'desktop', 'before_send');
    IF p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5' OR p->>'streak_threshold' IS DISTINCT FROM '4'
       OR p->>'campaign_effect' IS DISTINCT FROM 'pause' OR p->>'quota_effect' IS DISTINCT FROM 'no_count' THEN
      RAISE EXCEPTION 'Chính sách NET01 của % khác bản đã đọc 11/12/2026: %', a, p;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code IN ('err_engine_zalo_upload_rejected', 'err_engine_zalo_send_rejected') AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE (error_code IN ('err_engine_zalo_upload_rejected', 'err_engine_zalo_send_rejected') OR source = 'v759') AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã hoặc chính sách của V759, dừng';
  END IF;
  IF (SELECT count(*) FROM public.auto_error WHERE error_code IN ('err_engine_zalo_112_message_too_long', 'err_zalo_112_message_group')
        AND public_code = 'Z112' AND is_active AND NOT is_delete) <> 2 THEN
    RAISE EXCEPTION 'Hai mã Z112 hiện có khác bản đã đọc 11/12/2026';
  END IF;
END $pre$;

CREATE TEMP TABLE v759_before ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN (SELECT code FROM public.auto_account_actions WHERE code LIKE 'zalo\_%') a(code)
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND e.error_code NOT IN ('err_engine_zalo_upload_rejected', 'err_engine_zalo_send_rejected');
CREATE TEMP TABLE v759_before_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', 'err_engine_zalo_upload_rejected', 'Zalo báo lỗi khi tải tệp lên (112)',
  'V759 (engine v2): Zalo trả mã 112 cho yêu cầu tải ảnh / video / tệp lên khi chưa có yêu cầu gửi tin nào, hoặc sau khi chữ đã tới (giao một phần), hoặc bản app không gửi số đo mà chữ của chiến dịch ngắn. Chính sách của NET01: data về hàng đợi, tạm ngưng tài khoản 5 phút, 4 lần liền mới tạm dừng (anh chốt 11/12/2026).',
  NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}', true, false, 'Z112', 'transient', 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên', 'Bấm Tiếp tục chiến dịch để chạy lại.')
-- Gỡ chỉ tắt dòng (is_delete): apply lại sau khi gỡ bật lại đúng dòng đó.
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

INSERT INTO public.auto_outcome_policies (error_code, description, source, log_template, campaign_note_template, error_class, status_id, action_code, campaign_action_id, runtime_target, detail_mode, detail_status_id, sub_status_id,
  quota_effect, target_streak_effect, streak_threshold, target_effect, requeue_after_minutes, remaining_steps,
  lock_action_codes, lock_mode, lock_minutes, lock_days, lock_time, run_effect, pace_mode, pace_seconds, campaign_effect, campaign_hold_minutes,
  account_effect, login_effect)
SELECT 'err_engine_zalo_upload_rejected', '[V759] Chép từ err_network_offline (id ' || p.id || ') chỉ thay câu: Zalo báo lỗi khi tải ảnh, video hoặc tệp lên (112) (anh chốt 11/12/2026).', 'v759',
  CASE WHEN p.log_template IS NULL THEN NULL WHEN position('{until}' IN p.log_template) > 0 THEN 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên; thử lại lúc {until}' ELSE 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên' END,
  CASE WHEN p.campaign_note_template IS NULL THEN NULL ELSE 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên' END,
  p.error_class, p.status_id, p.action_code, p.campaign_action_id, p.runtime_target, p.detail_mode, p.detail_status_id, p.sub_status_id, p.quota_effect, p.target_streak_effect, p.streak_threshold, p.target_effect, p.requeue_after_minutes, p.remaining_steps, p.lock_action_codes, p.lock_mode, p.lock_minutes, p.lock_days, p.lock_time, p.run_effect, p.pace_mode, p.pace_seconds, p.campaign_effect, p.campaign_hold_minutes, p.account_effect, p.login_effect
  FROM public.auto_outcome_policies p WHERE p.error_code = 'err_network_offline' AND p.is_active AND NOT p.is_delete AND (p.action_code IS NULL OR p.action_code LIKE 'zalo\_%');

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', 'err_engine_zalo_send_rejected', 'Zalo báo lỗi khi gửi tin (112)',
  'V759 (engine v2): Zalo trả mã 112 khi gửi tin chỉ có chữ mà chữ của chiến dịch ngắn (không thể do nội dung quá dài), người nhận chưa nhận gì. Chính sách của NET01: data về hàng đợi, tạm ngưng tài khoản 5 phút, 4 lần liền mới tạm dừng (anh chốt 11/12/2026).',
  NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}', true, false, 'Z112', 'transient', 'Zalo báo lỗi khi gửi tin', 'Bấm Tiếp tục chiến dịch để chạy lại.')
-- Gỡ chỉ tắt dòng (is_delete): apply lại sau khi gỡ bật lại đúng dòng đó.
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

INSERT INTO public.auto_outcome_policies (error_code, description, source, log_template, campaign_note_template, error_class, status_id, action_code, campaign_action_id, runtime_target, detail_mode, detail_status_id, sub_status_id,
  quota_effect, target_streak_effect, streak_threshold, target_effect, requeue_after_minutes, remaining_steps,
  lock_action_codes, lock_mode, lock_minutes, lock_days, lock_time, run_effect, pace_mode, pace_seconds, campaign_effect, campaign_hold_minutes,
  account_effect, login_effect)
SELECT 'err_engine_zalo_send_rejected', '[V759] Chép từ err_network_offline (id ' || p.id || ') chỉ thay câu: Zalo báo lỗi khi gửi tin (112) (anh chốt 11/12/2026).', 'v759',
  CASE WHEN p.log_template IS NULL THEN NULL WHEN position('{until}' IN p.log_template) > 0 THEN 'Zalo báo lỗi khi gửi tin; thử lại lúc {until}' ELSE 'Zalo báo lỗi khi gửi tin' END,
  CASE WHEN p.campaign_note_template IS NULL THEN NULL ELSE 'Zalo báo lỗi khi gửi tin' END,
  p.error_class, p.status_id, p.action_code, p.campaign_action_id, p.runtime_target, p.detail_mode, p.detail_status_id, p.sub_status_id, p.quota_effect, p.target_streak_effect, p.streak_threshold, p.target_effect, p.requeue_after_minutes, p.remaining_steps, p.lock_action_codes, p.lock_mode, p.lock_minutes, p.lock_days, p.lock_time, p.run_effect, p.pace_mode, p.pace_seconds, p.campaign_effect, p.campaign_hold_minutes, p.account_effect, p.login_effect
  FROM public.auto_outcome_policies p WHERE p.error_code = 'err_network_offline' AND p.is_active AND NOT p.is_delete AND (p.action_code IS NULL OR p.action_code LIKE 'zalo\_%');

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
  -- Zalo trả 112 cho yêu cầu tải ảnh / video / tệp lên khi chưa có yêu cầu gửi tin nào (số đo hàng rào media của lần gửi): người nhận chưa nhận
  -- gì, không phải nội dung quá dài; thử lại như lỗi mạng. Lượt chữ đã tới trước (content_then_media) là giao một phần, giữ như cũ.
  IF v_kind = 'zalo_code' AND v_code = '112' AND p_action_code IN ('zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group')
     AND p_signal->'media'->>'zaloRequestStarted' = 'false' AND coalesce(p_signal->'media'->>'uploads', '') ~ '^[1-9][0-9]*$'
     AND coalesce(p_signal->'media'->>'sequence', '') <> 'content_then_media'
     AND EXISTS (SELECT 1 FROM public.auto_error e WHERE e.error_code = 'err_engine_zalo_upload_rejected' AND e.is_active AND NOT e.is_delete) THEN
    RETURN QUERY SELECT 'err_engine_zalo_upload_rejected'::text, NULL::bigint, 'media_upload'::text, false;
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

CREATE OR REPLACE FUNCTION private.aka_agent_engine_zalo_112_short_kind(p_content text, p_extra jsonb, p_images jsonb,
  p_has_media_record boolean)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $fn$
-- Mẫu chữ dài nhất của chiến dịch nhắn tin Zalo không quá 2000 ký tự (đo trên nội dung đã lưu, trước khi điền biến; đếm như độ dài chuỗi
-- của lõi: ký tự ngoài BMP như emoji tính 2) thì trả 'media' (chắc chắn có tệp) hoặc 'text' (không có tệp, hoặc nội dung nâng cao có mục có tệp
-- lẫn mục không); chữ dài hơn, hoặc AI viết lại mỗi lượt (chữ gửi đi có thể dài hơn), trả NULL.
-- Mẫu tách như splitContentVariants của lõi: dấu | ngoài mọi cặp ngoặc {…}, ký tự sau \ được giữ; ngoặc { không đóng thì phần sau không tách.
-- Nội dung định dạng bỏ thẻ HTML trước khi đo; nội dung nâng cao mỗi mục là một mẫu.
DECLARE
  v_extra jsonb := CASE WHEN jsonb_typeof(p_extra) = 'object' THEN p_extra ELSE '{}'::jsonb END;
  v_items jsonb := CASE WHEN jsonb_typeof(p_extra->'advancedContentItems') = 'array' THEN p_extra->'advancedContentItems' ELSE '[]'::jsonb END;
  v_chars text[];
  v_n integer;
  v_i integer := 1;
  v_depth integer := 0;
  v_seg integer := 0;
  v_max integer := 0;
  v_ch text;
  v_with integer;
BEGIN
  IF v_extra->>'rewriteContentEachRun' = 'true' THEN RETURN NULL; END IF;
  IF v_extra->>'advancedContentEnabled' = 'true' THEN
    IF coalesce((SELECT max(char_length(coalesce(it->>'content', '')) + (SELECT count(*) FROM regexp_split_to_table(coalesce(it->>'content', ''), '') ch
        WHERE ascii(ch) > 65535)) FROM jsonb_array_elements(v_items) it), 0) > 2000 THEN
      RETURN NULL;
    END IF;
    SELECT count(*) FILTER (WHERE coalesce(it->>'mediaOption', 'none') <> 'none' AND jsonb_typeof(it->'mediaItems') = 'array'
             AND jsonb_array_length(it->'mediaItems') > 0)
      INTO v_with FROM jsonb_array_elements(v_items) it;
    RETURN CASE WHEN coalesce(p_has_media_record, false) OR (v_with > 0 AND v_with = jsonb_array_length(v_items)) THEN 'media' ELSE 'text' END;
  END IF;
  v_chars := regexp_split_to_array(CASE WHEN v_extra->>'formattedContentEnabled' = 'true'
    THEN regexp_replace(coalesce(p_content, ''), '<[^>]*>', '', 'g') ELSE coalesce(p_content, '') END, '');
  v_n := coalesce(array_length(v_chars, 1), 0);
  WHILE v_i <= v_n LOOP
    v_ch := v_chars[v_i];
    IF v_ch = '\' AND v_i < v_n AND v_chars[v_i + 1] IN ('{', '}', '|', '\') THEN
      v_seg := v_seg + 1 + CASE WHEN ascii(v_chars[v_i + 1]) > 65535 THEN 2 ELSE 1 END;
      v_i := v_i + 2;
      CONTINUE;
    END IF;
    IF v_ch = '{' THEN
      v_depth := v_depth + 1;
    ELSIF v_ch = '}' AND v_depth > 0 THEN
      v_depth := v_depth - 1;
    ELSIF v_ch = '|' AND v_depth = 0 THEN
      v_max := greatest(v_max, v_seg);
      v_seg := 0;
      v_i := v_i + 1;
      CONTINUE;
    END IF;
    v_seg := v_seg + CASE WHEN ascii(v_ch) > 65535 THEN 2 ELSE 1 END;
    v_i := v_i + 1;
  END LOOP;
  IF greatest(v_max, v_seg) > 2000 THEN RETURN NULL; END IF;
  RETURN CASE WHEN coalesce(p_has_media_record, false) OR (coalesce(v_extra->>'imageOption', 'all') <> 'none' AND jsonb_typeof(p_images) = 'array'
    AND jsonb_array_length(p_images) > 0) THEN 'media' ELSE 'text' END;
END
$fn$;
REVOKE ALL ON FUNCTION private.aka_agent_engine_zalo_112_short_kind(text, jsonb, jsonb, boolean) FROM PUBLIC;
DO $acl$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION private.aka_agent_engine_zalo_112_short_kind(text, jsonb, jsonb, boolean) FROM %I', r); END IF;
  END LOOP;
END $acl$;

DO $report$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  IF md5(v_def) IS DISTINCT FROM '79de5ad3da1f41655ffd862e339aaf8a' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 11/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '          (SELECT e.customer_title || '' ('' || e.public_code || '')'' || coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''')
             FROM public.auto_error e WHERE v_last_error_code = ''err_engine_zalo_112_message_too_long'' AND e.error_code = v_last_error_code),', '          -- V759: Zalo trả 112 ở bước tải tệp lên / khi gửi tin chữ ngắn 4 lần liền cũng dừng với tên mã kèm bước tiếp theo (anh chốt 11/12/2026).
          (SELECT e.customer_title || '' ('' || e.public_code || '')'' || coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''')
             FROM public.auto_error e WHERE v_last_error_code IN (''err_engine_zalo_112_message_too_long'', ''err_engine_zalo_upload_rejected'', ''err_engine_zalo_send_rejected'') AND e.error_code = v_last_error_code),');
  v_def := replace(v_def, '        v_error_code := coalesce(v_error_code, ''err_undefined'');
', '        v_error_code := coalesce(v_error_code, ''err_undefined'');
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
');
  v_def := replace(v_def, '          ''target_streak_effect'', CASE WHEN v_signal->>''code'' = ''campaign_media_timeout'' THEN v_policy->>''target_streak_effect'' ELSE ''ignore'' END,
', '          ''target_streak_effect'', CASE WHEN v_signal->>''code'' = ''campaign_media_timeout'' OR v_error_code IN (''err_engine_zalo_upload_rejected'', ''err_engine_zalo_send_rejected'')
                                       THEN v_policy->>''target_streak_effect'' ELSE ''ignore'' END,
');
  v_def := replace(v_def, '          ''campaign_effect'', CASE WHEN v_signal->>''code'' IS DISTINCT FROM ''campaign_media_timeout'' AND (v_policy->>''streak_threshold'') IS NOT NULL
', '          ''campaign_effect'', CASE WHEN v_signal->>''code'' IS DISTINCT FROM ''campaign_media_timeout'' AND (v_policy->>''streak_threshold'') IS NOT NULL
                                       AND v_error_code NOT IN (''err_engine_zalo_upload_rejected'', ''err_engine_zalo_send_rejected'')
');
  v_def := replace(v_def, '            ELSE ''Người nhận đã nhận ảnh nhưng chưa nhận được chữ. '' END || v_log;
', '            ELSE ''Người nhận đã nhận ảnh nhưng chưa nhận được chữ. '' END
                 || CASE WHEN v_error_code IN (''err_engine_zalo_upload_rejected'', ''err_engine_zalo_send_rejected'') THEN v_err.customer_title || '' ('' || v_err.public_code || '')'' ELSE v_log END;
');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '6205677d49956df2eaf2cfdb5299473b' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;

DO $post$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '4af5d0ffef08dc3c313f56e70fbe2cc5' THEN
    RAISE EXCEPTION 'Thân phân loại mới không như bản sinh (md5 %, cần 4af5d0ffef08dc3c313f56e70fbe2cc5)', coalesce(v_md5, 'không có hàm');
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
  IF v_md5 IS DISTINCT FROM '6205677d49956df2eaf2cfdb5299473b' THEN
    RAISE EXCEPTION 'Thân report_v1 mới không như bản sinh (md5 %, cần 6205677d49956df2eaf2cfdb5299473b)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 11/12/2026: %', row_to_json(p);
  END IF;
END $postreport$;

DO $post$
DECLARE
  v text;
  n integer;
  a text;
  t text;
  p jsonb;
BEGIN
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'after_send', '{"kind":"zalo_code","code":"112","message":"Lỗi không xác định","media":{"sequence":"media_then_content","kind":"image","stage":"wait_file_done","zaloRequestStarted":false,"uploads":2,"uploadMs":900,"attempts":1,"files":[{"ext":"jpg","kind":"image"},{"ext":"jpg","kind":"image"}]}}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_upload_rejected' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger after_send ra %, cần err_engine_zalo_upload_rejected', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'after_send', '{"kind":"zalo_code","code":"112","message":"Lỗi không xác định","media":{"sequence":"combined","kind":"image","stage":"upload","zaloRequestStarted":false,"uploads":1,"uploadMs":900,"attempts":1,"files":[{"ext":"jpg","kind":"image"},{"ext":"jpg","kind":"image"}]}}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_upload_rejected' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend after_send ra %, cần err_engine_zalo_upload_rejected', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_group', 'after_send', '{"kind":"zalo_code","code":"112","message":"Lỗi không xác định","media":{"sequence":"media_only","kind":"image","stage":"wait_file_done","zaloRequestStarted":false,"uploads":2,"uploadMs":900,"attempts":1,"files":[{"ext":"jpg","kind":"image"},{"ext":"jpg","kind":"image"}]}}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_upload_rejected' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_group after_send ra %, cần err_engine_zalo_upload_rejected', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"zalo_code","code":"112","message":"Lỗi không xác định","media":{"sequence":"media_then_content","kind":"video","stage":"wait_file_done","zaloRequestStarted":false,"uploads":1,"uploadMs":900,"attempts":1,"files":[{"ext":"mp4","kind":"video"}]}}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_upload_rejected' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger before_send ra %, cần err_engine_zalo_upload_rejected', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'after_send', '{"kind":"zalo_code","code":"112","message":"Lỗi không xác định","media":{"sequence":"media_then_content","kind":"image","stage":"send","zaloRequestStarted":true,"uploads":2,"uploadMs":900,"attempts":1,"files":[{"ext":"jpg","kind":"image"},{"ext":"jpg","kind":"image"}]}}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_112_message_too_long' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger after_send ra %, cần err_engine_zalo_112_message_too_long', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'after_send', '{"kind":"zalo_code","code":"112","message":"Lỗi không xác định","media":{"sequence":"media_then_content","kind":"image","stage":"upload","zaloRequestStarted":false,"uploads":0,"uploadMs":900,"attempts":1,"files":[{"ext":"jpg","kind":"image"},{"ext":"jpg","kind":"image"}]}}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_112_message_too_long' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend after_send ra %, cần err_engine_zalo_112_message_too_long', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'after_send', '{"kind":"zalo_code","code":"112","message":"Lỗi không xác định","media":{"sequence":"content_then_media","kind":"image","stage":"wait_file_done","zaloRequestStarted":false,"uploads":2,"uploadMs":900,"attempts":1,"files":[{"ext":"jpg","kind":"image"},{"ext":"jpg","kind":"image"}]}}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_112_message_too_long' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger after_send ra %, cần err_engine_zalo_112_message_too_long', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'after_send', '{"kind":"zalo_code","code":"112","message":"Lỗi không xác định","media":{"sequence":"media_then_content","kind":"image","uploadMs":900,"attempts":1,"files":[{"ext":"jpg","kind":"image"},{"ext":"jpg","kind":"image"}]}}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_112_message_too_long' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger after_send ra %, cần err_engine_zalo_112_message_too_long', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_group', 'after_send', '{"kind":"zalo_code","code":"112","message":"Lỗi không xác định"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_zalo_112_message_group' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_group after_send ra %, cần err_zalo_112_message_group', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'after_send', '{"kind":"zalo_code","code":"112","message":"Lỗi không xác định"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_112_message_too_long' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger after_send ra %, cần err_engine_zalo_112_message_too_long', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_group', 'after_send', '{"kind":"zalo_code","code":"114","message":"Tham số không hợp lệ","media":{"sequence":"media_then_content","kind":"image","stage":"wait_file_done","zaloRequestStarted":false,"uploads":2,"uploadMs":900,"attempts":1,"files":[{"ext":"jpg","kind":"image"},{"ext":"jpg","kind":"image"}]}}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_zalo_invalid_param' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_group after_send ra %, cần err_zalo_invalid_param', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'after_send', '{"kind":"zalo_code","code":"600","message":"zpw_sek bị thiếu hoặc không đúng","media":{"sequence":"media_then_content","kind":"image","stage":"wait_file_done","zaloRequestStarted":false,"uploads":2,"uploadMs":900,"attempts":1,"files":[{"ext":"jpg","kind":"image"},{"ext":"jpg","kind":"image"}]}}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_zalo_session_invalid' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger after_send ra %, cần err_zalo_session_invalid', coalesce(v, 'không có'); END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('Chào #{FULL_NAME}, bên em có ưu đãi', '{}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM 'media' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 1'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '{}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM 'media' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 2'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '{}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 3'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀', '{}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM 'media' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 4'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀', '{}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 5'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '{}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM 'media' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 6'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('{aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa}', '{}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 7'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '{}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 8'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa{chưa đóng|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '{}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 9'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('Ngắn', '{"rewriteContentEachRun":true}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 10'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('Ngắn', '{"rewriteContentEachRun":true}'::jsonb, '[]'::jsonb, false)
     IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 11'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('Ngắn', '{}'::jsonb, '[]'::jsonb, false)
     IS DISTINCT FROM 'text' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 12'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '{}'::jsonb, '[]'::jsonb, false)
     IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 13'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('Ngắn', '{}'::jsonb, '[]'::jsonb, true)
     IS DISTINCT FROM 'media' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 14'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('Ngắn', '{"imageOption":"none"}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM 'text' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 15'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('<p>aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa</p><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b>', '{"formattedContentEnabled":true}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM 'media' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 16'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('x', '{"advancedContentEnabled":true,"advancedContentItems":[{"content":"Ngắn","mediaOption":"all","mediaItems":[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]}]}'::jsonb, '[]'::jsonb, false)
     IS DISTINCT FROM 'media' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 17'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('x', '{"advancedContentEnabled":true,"advancedContentItems":[{"content":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","mediaOption":"all","mediaItems":[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]}]}'::jsonb, '[]'::jsonb, false)
     IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 18'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('x', '{"advancedContentEnabled":true,"advancedContentItems":[{"content":"Ngắn","mediaOption":"none","mediaItems":[]}]}'::jsonb, '[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]'::jsonb, false)
     IS DISTINCT FROM 'text' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 19'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('x', '{"advancedContentEnabled":true,"advancedContentItems":[{"content":"Ngắn","mediaOption":"all","mediaItems":[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]},{"content":"Ngắn","mediaOption":"none"}]}'::jsonb, '[]'::jsonb, false)
     IS DISTINCT FROM 'text' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 20'; END IF;
  IF private.aka_agent_engine_zalo_112_short_kind('x', '{"advancedContentEnabled":true,"advancedContentItems":[{"content":"Ngắn","mediaOption":"all","mediaItems":[{"name":"a.jpg","cloudUrl":"https://cdn/a.jpg"}]},{"content":"Ngắn","mediaOption":"none"}]}'::jsonb, '[]'::jsonb, true)
     IS DISTINCT FROM 'media' THEN RAISE EXCEPTION 'Hàm đo chữ ngắn sai ở mẫu 21'; END IF;
  IF has_function_privilege('service_role', 'private.aka_agent_engine_zalo_112_short_kind(text, jsonb, jsonb, boolean)', 'EXECUTE') THEN RAISE EXCEPTION 'Hàm đo chữ ngắn còn quyền gọi'; END IF;
  SELECT count(*) INTO n FROM (SELECT code FROM public.auto_account_actions WHERE code LIKE 'zalo\_%') a(code), (VALUES ('desktop'), ('fly'), ('server')) rt(t),
       (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
   WHERE (public.aka_agent_engine_resolve_policy('err_engine_zalo_upload_rejected', NULL, a.code, NULL, rt.t, ph.p) - 'revisions' - 'policy_ids' - 'log_template' - 'campaign_note_template')
         IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('err_network_offline', NULL, a.code, NULL, rt.t, ph.p) - 'revisions' - 'policy_ids' - 'log_template' - 'campaign_note_template');
  IF n > 0 THEN RAISE EXCEPTION 'V759 postflight: % cặp (thao tác Zalo, nơi chạy, pha) của err_engine_zalo_upload_rejected có chính sách khác NET01', n; END IF;
  FOREACH a IN ARRAY ARRAY['zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group'] LOOP
    FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
      p := public.aka_agent_engine_resolve_policy('err_engine_zalo_upload_rejected', NULL, a, NULL, t, 'after_send');
      IF p->>'log_template' IS DISTINCT FROM 'Zalo báo lỗi khi tải ảnh, video hoặc tệp lên; thử lại lúc {until}' OR p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5'
         OR p->>'streak_threshold' IS DISTINCT FROM '4' OR p->>'campaign_effect' IS DISTINCT FROM 'pause' OR p->>'quota_effect' IS DISTINCT FROM 'no_count' THEN
        RAISE EXCEPTION 'V759 postflight: chính sách err_engine_zalo_upload_rejected % × % chưa đúng: %', a, t, p;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO n FROM (SELECT code FROM public.auto_account_actions WHERE code LIKE 'zalo\_%') a(code), (VALUES ('desktop'), ('fly'), ('server')) rt(t),
       (VALUES ('before_send'), ('in_flight'), ('after_send')) ph(p)
   WHERE (public.aka_agent_engine_resolve_policy('err_engine_zalo_send_rejected', NULL, a.code, NULL, rt.t, ph.p) - 'revisions' - 'policy_ids' - 'log_template' - 'campaign_note_template')
         IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('err_network_offline', NULL, a.code, NULL, rt.t, ph.p) - 'revisions' - 'policy_ids' - 'log_template' - 'campaign_note_template');
  IF n > 0 THEN RAISE EXCEPTION 'V759 postflight: % cặp (thao tác Zalo, nơi chạy, pha) của err_engine_zalo_send_rejected có chính sách khác NET01', n; END IF;
  FOREACH a IN ARRAY ARRAY['zalo_message_stranger', 'zalo_message_friend', 'zalo_message_group'] LOOP
    FOREACH t IN ARRAY ARRAY['desktop', 'fly', 'server'] LOOP
      p := public.aka_agent_engine_resolve_policy('err_engine_zalo_send_rejected', NULL, a, NULL, t, 'after_send');
      IF p->>'log_template' IS DISTINCT FROM 'Zalo báo lỗi khi gửi tin; thử lại lúc {until}' OR p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'lock_minutes' IS DISTINCT FROM '5'
         OR p->>'streak_threshold' IS DISTINCT FROM '4' OR p->>'campaign_effect' IS DISTINCT FROM 'pause' OR p->>'quota_effect' IS DISTINCT FROM 'no_count' THEN
        RAISE EXCEPTION 'V759 postflight: chính sách err_engine_zalo_send_rejected % × % chưa đúng: %', a, t, p;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO n FROM v759_before b
   WHERE (public.aka_agent_engine_resolve_policy(b.error_code, NULL, b.action_code, NULL, b.runtime_target, b.phase) - 'revisions') IS DISTINCT FROM b.p;
  IF n > 0 THEN RAISE EXCEPTION 'V759 postflight: % cặp (mã, thao tác, nơi chạy, pha) của mã khác bị đổi chính sách', n; END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v759_before_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION 'V759 postflight: % dòng lint mới', n; END IF;
END $post$;

COMMIT;
