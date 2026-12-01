-- V698 (01/12/2026): ba chỗ engine Zalo xử lý sai nguyên nhân (anh: "Làm bản sửa").
--   * "Thêm thành viên vào group": mã mới CFG21 "Không lấy được link của group cần thêm thành viên" (tạm dừng ngay, data về hàng đợi; như CFG01); DAT04 cho thao tác này
--     (4 data liền thì tạm dừng, data giữ lại, câu riêng); loại này vào danh sách chặn lúc lưu của V679. Tín hiệu do lõi mới phát; lõi cũ vẫn ra Z114.
--   * Gửi dạng chia sẻ: câu "… tạm ngưng tài khoản tới {until}" không còn mất giờ (có hiệu lực ngay ở mọi bản app).
--   * Đọc hồ sơ hỏng vì hết phiên (zpw_sek) ra Z600 thay EXC06 (có hiệu lực ngay ở mọi bản app).
-- Câu cho khách anh duyệt 01/12/2026. Thay thân aka_agent_engine_classify_signal (md5 bf0f2090bf4a413851990538f164769c → e9942d850f7ac3b5d42992bdc0123a42), bốn chỗ trong
-- aka_agent_engine_report_v1 (md5 48f8cf8115c8b712634329b61e332461 → 1b890b6bc9784eaf1531d7915de650cc), private.aka_agent_uid_guard_action (md5 a0b95d3e1268df0f40f5af5b572684c3 → a6fd35c2f3b2430546233a3c1d96d37f);
-- thêm 1 dòng auto_error, 2 dòng chính sách, 1 luật tín hiệu. Sinh bằng: node scripts/build-v698-sql.cjs
-- Kiểm: scripts/engine-v2-wrong-cause-v698-smoke.cjs   Gỡ: migrations/rollback_v698_engine_zalo_wrong_cause.sql
-- Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ cao điểm. Áp trước khi phát hành bản app có lõi mới.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v698\_%') THEN
      RAISE EXCEPTION 'V698 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
DO $pre$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'bf0f2090bf4a413851990538f164769c' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 01/12/2026, dừng (md5 %, cần bf0f2090bf4a413851990538f164769c)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 01/12/2026: %', row_to_json(p);
  END IF;
END $pre$;
DO $prereport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '48f8cf8115c8b712634329b61e332461' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 01/12/2026, dừng (md5 %, cần 48f8cf8115c8b712634329b61e332461)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 01/12/2026: %', row_to_json(p);
  END IF;
END $prereport$;
DO $preguard$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_uid_guard_action(text)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'a0b95d3e1268df0f40f5af5b572684c3' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_uid_guard_action(text) khác bản đã đọc 01/12/2026, dừng (md5 %, cần a0b95d3e1268df0f40f5af5b572684c3)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 'i'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_uid_guard_action(text) khác bản đã đọc 01/12/2026: %', row_to_json(p);
  END IF;
END $preguard$;
DO $data$
DECLARE n integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE (error_code = 'err_engine_zalo_group_link_unavailable' OR public_code = 'CFG21') AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có mã err_engine_zalo_group_link_unavailable / CFG21, dừng';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_signal_rules WHERE platform = 'zalo' AND signal_kind = 'engine' AND pattern = 'add_member_group_link')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE (error_code = 'err_engine_zalo_group_link_unavailable' OR source = 'v698') AND NOT is_delete)
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_engine_zalo_uid_other_account' AND action_code = 'zalo_add_group_member' AND NOT is_delete) THEN
    RAISE EXCEPTION 'Đã có chính sách hoặc luật của V698, dừng';
  END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies p WHERE p.error_code = 'err_media_file_missing' AND p.status_id IS NULL AND p.error_class IS NULL AND p.campaign_action_id IS NULL
   AND p.runtime_target IS NULL AND p.is_active AND NOT p.is_delete AND p.action_code IS NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'Cần đúng một dòng chính sách chung của err_media_file_missing, thấy %', n; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies p WHERE p.error_code = 'err_engine_zalo_uid_other_account' AND p.status_id IS NULL AND p.error_class IS NULL AND p.campaign_action_id IS NULL
   AND p.runtime_target IS NULL AND p.is_active AND NOT p.is_delete AND p.action_code = 'zalo_message_stranger';
  IF n <> 1 THEN RAISE EXCEPTION 'Cần đúng một dòng err_engine_zalo_uid_other_account × zalo_message_stranger, thấy %', n; END IF;
  SELECT count(*) INTO n FROM public.auto_outcome_policies p WHERE p.error_code = 'err_engine_zalo_target_is_self' AND p.action_code = 'zalo_add_group_member' AND p.is_active AND NOT p.is_delete;
  IF n <> 1 THEN RAISE EXCEPTION 'Cần đúng một dòng err_engine_zalo_target_is_self × zalo_add_group_member (V581), thấy %', n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_zalo_session_invalid' AND public_code = 'Z600' AND is_active AND NOT is_delete) THEN
    RAISE EXCEPTION 'Không thấy mã Z600 (err_zalo_session_invalid)';
  END IF;
END $data$;

CREATE TEMP TABLE v698_lint ON COMMIT DROP AS SELECT issue, subject FROM public.aka_agent_engine_policy_lint;
CREATE TEMP TABLE v698_before ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN (SELECT code FROM public.auto_account_actions WHERE flatform_type = 'zalo') a
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND e.error_code <> 'err_engine_zalo_group_link_unavailable';

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', 'err_engine_zalo_group_link_unavailable', 'Không lấy được link của group đích (Thêm thành viên vào group)', 'V698 (engine v2): Zalo trả 114 ở bước lấy link của group đích, chưa gửi cho ai; tài khoản không ở trong group nên mọi data đều hỏng. Cách xử lý như CFG01 (anh chốt 01/12/2026: dừng ngay, giữ data).', NULL, NULL, '{}', false, false, 'fixed_minutes', '{}', '{}',
  true, false, 'CFG21', (SELECT error_class FROM public.auto_error WHERE error_code = 'err_media_file_missing'), 'Không lấy được link của group cần thêm thành viên', 'Kiểm tra tài khoản còn trong group không hoặc chọn lại group, rồi bấm Tiếp tục chiến dịch.')
ON CONFLICT (error_code) DO UPDATE SET is_active = true, is_delete = false, public_code = EXCLUDED.public_code, error_class = EXCLUDED.error_class,
  error_name = EXCLUDED.error_name, error_desc = EXCLUDED.error_desc, customer_title = EXCLUDED.customer_title, customer_help = EXCLUDED.customer_help
  WHERE public.auto_error.error_type = 'engine v2';

INSERT INTO public.auto_outcome_policies (error_code, description, source, error_class, status_id, action_code, campaign_action_id, runtime_target, detail_mode, detail_status_id, sub_status_id, log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, requeue_after_minutes, remaining_steps, lock_action_codes, lock_mode, lock_minutes, lock_days, lock_time, run_effect, pace_mode, pace_seconds, campaign_effect, campaign_hold_minutes, account_effect, login_effect)
SELECT 'err_engine_zalo_group_link_unavailable', '[V698] Chép từ err_media_file_missing (CFG01): không lấy được link của group đích thì tạm dừng ngay, data về hàng đợi (anh chốt 01/12/2026).', 'v698', p.error_class, p.status_id, p.action_code, p.campaign_action_id, p.runtime_target, p.detail_mode, p.detail_status_id, p.sub_status_id, 'Không lấy được link của group cần thêm thành viên', 'Không lấy được link của group cần thêm thành viên (CFG21). Kiểm tra tài khoản còn trong group không hoặc chọn lại group, rồi bấm Tiếp tục chiến dịch.', p.quota_effect, p.target_streak_effect, p.streak_threshold, p.target_effect, p.requeue_after_minutes, p.remaining_steps, p.lock_action_codes, p.lock_mode, p.lock_minutes, p.lock_days, p.lock_time, p.run_effect, p.pace_mode, p.pace_seconds, p.campaign_effect, p.campaign_hold_minutes, p.account_effect, p.login_effect
  FROM public.auto_outcome_policies p WHERE p.error_code = 'err_media_file_missing' AND p.status_id IS NULL AND p.error_class IS NULL AND p.campaign_action_id IS NULL
   AND p.runtime_target IS NULL AND p.is_active AND NOT p.is_delete AND p.action_code IS NULL;
INSERT INTO public.auto_outcome_policies (error_code, description, source, error_class, status_id, action_code, campaign_action_id, runtime_target, detail_mode, detail_status_id, sub_status_id, log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, requeue_after_minutes, remaining_steps, lock_action_codes, lock_mode, lock_minutes, lock_days, lock_time, run_effect, pace_mode, pace_seconds, campaign_effect, campaign_hold_minutes, account_effect, login_effect)
SELECT 'err_engine_zalo_uid_other_account', '[V698] Chép từ err_engine_zalo_uid_other_account × zalo_message_stranger, câu riêng cho Thêm thành viên (anh duyệt 01/12/2026): 4 data liền thì tạm dừng chiến dịch, data giữ lại.', 'v698', p.error_class, p.status_id, 'zalo_add_group_member', p.campaign_action_id, p.runtime_target, p.detail_mode, p.detail_status_id, p.sub_status_id, 'Người này nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không thêm vào group được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này', 'Người này nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không thêm vào group được. Hãy chọn lại tài khoản đã quét danh sách, hoặc quét lại danh sách bằng tài khoản này', p.quota_effect, p.target_streak_effect, p.streak_threshold, p.target_effect, p.requeue_after_minutes, p.remaining_steps, p.lock_action_codes, p.lock_mode, p.lock_minutes, p.lock_days, p.lock_time, p.run_effect, p.pace_mode, p.pace_seconds, p.campaign_effect, p.campaign_hold_minutes, p.account_effect, p.login_effect
  FROM public.auto_outcome_policies p WHERE p.error_code = 'err_engine_zalo_uid_other_account' AND p.status_id IS NULL AND p.error_class IS NULL AND p.campaign_action_id IS NULL
   AND p.runtime_target IS NULL AND p.is_active AND NOT p.is_delete AND p.action_code = 'zalo_message_stranger';

INSERT INTO public.auto_outcome_signal_rules (platform, signal_kind, pattern, action_code, phase, error_code, priority, note, source)
VALUES ('zalo', 'engine', 'add_member_group_link', NULL, NULL, 'err_engine_zalo_group_link_unavailable', 10,
  '[V698] Lõi: Zalo trả 114 ở bước lấy link của group đích (Thêm thành viên vào group).', 'v698');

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
  IF md5(v_def) IS DISTINCT FROM '48f8cf8115c8b712634329b61e332461' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 01/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '  v_until timestamptz;
',
    '  v_until timestamptz;
  v_text_until timestamptz;
  v_batch_lock boolean;
');
  v_def := replace(v_def, '      IF NOT v_ok AND v_scope IN (''target_only'', ''batch_followup'') THEN
        v_policy := v_policy ||',
    '      v_batch_lock := NOT v_ok AND v_scope = ''batch_followup'' AND jsonb_array_length(coalesce(v_policy->''lock_action_codes'', ''[]''::jsonb)) > 0;
      IF NOT v_ok AND v_scope IN (''target_only'', ''batch_followup'') THEN
        v_policy := v_policy ||');
  v_def := replace(v_def, '          (v_policy->>''lock_days'')::integer, (v_policy->>''lock_time'')::time, v_now);
      END IF;

      v_log := CASE',
    '          (v_policy->>''lock_days'')::integer, (v_policy->>''lock_time'')::time, v_now);
      END IF;
      -- V698: giờ in trong câu cho khách. Lô gửi dạng chia sẻ bỏ khoá thao tác của từng data (V503) nên v_until trống dù câu có {until}: data được
      -- hẹn lại thì là giờ hẹn (v_schedule bên dưới), cả lô hỏng thì là giờ khoá mà data đứng đầu lô đặt cho tài khoản; không khoá, không hẹn thì không có giờ.
      v_text_until := coalesce(v_until,
        CASE WHEN v_policy->>''target_effect'' = ''requeue_after'' THEN v_now + make_interval(mins => (v_policy->>''requeue_after_minutes'')::integer) END,
        CASE WHEN v_batch_lock THEN public.aka_agent_engine_lock_until(v_policy->>''lock_mode'', (v_policy->>''lock_minutes'')::integer,
          (v_policy->>''lock_days'')::integer, (v_policy->>''lock_time'')::time, v_now) END);

      v_log := CASE');
  v_def := replace(v_def, '                  public.aka_agent_engine_render(v_policy->>''log_template'',
                    jsonb_build_object(''name'', coalesce(t.name, ''''), ''action'', v_action_name, ''message'', coalesce(v_signal->>''message'', ''''),
                      ''until'', public.aka_agent_engine_format_vn(v_until), ''code'', v_err.public_code)),
                  public.aka_agent_engine_render(coalesce(v_err.customer_title, v_err.noti_running_process, v_err.error_name),
                    jsonb_build_object(''name'', coalesce(t.name, ''''), ''action'', v_action_name, ''message'', coalesce(v_signal->>''message'', ''''),
                      ''until'', public.aka_agent_engine_format_vn(v_until), ''code'', v_err.public_code)),',
    '                  -- V698: câu cần giờ mà không có giờ thì dùng tên của mã (đã duyệt), không in câu thiếu giờ.
                  public.aka_agent_engine_render(CASE WHEN v_text_until IS NULL AND position(''{until}'' IN coalesce(v_policy->>''log_template'', '''')) > 0
                                                      THEN NULL ELSE v_policy->>''log_template'' END,
                    jsonb_build_object(''name'', coalesce(t.name, ''''), ''action'', v_action_name, ''message'', coalesce(v_signal->>''message'', ''''),
                      ''until'', public.aka_agent_engine_format_vn(v_text_until), ''code'', v_err.public_code)),
                  public.aka_agent_engine_render(coalesce(v_err.customer_title, v_err.noti_running_process, v_err.error_name),
                    jsonb_build_object(''name'', coalesce(t.name, ''''), ''action'', v_action_name, ''message'', coalesce(v_signal->>''message'', ''''),
                      ''until'', public.aka_agent_engine_format_vn(v_text_until), ''code'', v_err.public_code)),');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '1b890b6bc9784eaf1531d7915de650cc' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;

CREATE OR REPLACE FUNCTION private.aka_agent_uid_guard_action(p_action text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT p_action IN ('zalo_message_group_member', 'zalo_message_friend', 'zalo_message_remarketing_customer',
                      'zalo_cancel_sent_friend_request', 'zalo_add_group_member')
$function$
;

DO $post$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'e9942d850f7ac3b5d42992bdc0123a42' THEN
    RAISE EXCEPTION 'Thân phân loại mới không như bản sinh (md5 %, cần e9942d850f7ac3b5d42992bdc0123a42)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 01/12/2026: %', row_to_json(p);
  END IF;
END $post$;
DO $postreport$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '1b890b6bc9784eaf1531d7915de650cc' THEN
    RAISE EXCEPTION 'Thân report_v1 mới không như bản sinh (md5 %, cần 1b890b6bc9784eaf1531d7915de650cc)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc 01/12/2026: %', row_to_json(p);
  END IF;
END $postreport$;
DO $postguard$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_uid_guard_action(text)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'a6fd35c2f3b2430546233a3c1d96d37f' THEN
    RAISE EXCEPTION 'Thân aka_agent_uid_guard_action mới không như bản sinh (md5 %, cần a6fd35c2f3b2430546233a3c1d96d37f)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 'i'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_uid_guard_action(text) khác bản đã đọc 01/12/2026: %', row_to_json(p);
  END IF;
END $postguard$;
CREATE TEMP TABLE v698_after ON COMMIT DROP AS
SELECT e.error_code, a.code AS action_code, rt.t AS runtime_target, ph.p AS phase,
       public.aka_agent_engine_resolve_policy(e.error_code, NULL, a.code, NULL, rt.t, ph.p) - 'revisions' AS p
  FROM public.auto_error e CROSS JOIN (SELECT code FROM public.auto_account_actions WHERE flatform_type = 'zalo') a
 CROSS JOIN (VALUES ('desktop'), ('fly'), ('server')) rt(t) CROSS JOIN (VALUES ('before_send'), ('after_send')) ph(p)
 WHERE e.is_active AND NOT e.is_delete AND e.error_code <> 'err_engine_zalo_group_link_unavailable';
DO $sample$
DECLARE
  v text;
  n integer;
  p jsonb;
BEGIN
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: zpw_sek bị thiếu hoặc không đúng"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_zalo_session_invalid' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger before_send profile_unavailable ra %, cần err_zalo_session_invalid', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_friend', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Chưa có session Zalo"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_zalo_session_invalid' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_friend before_send profile_unavailable ra %, cần err_zalo_session_invalid', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: Zalo không trả hồ sơ"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger before_send profile_unavailable ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'before_send', '{"kind":"engine","code":"profile_unavailable","message":"Không đọc được hồ sơ Zalo của người nhận: fetch failed"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_profile_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger before_send profile_unavailable ra %, cần err_engine_zalo_profile_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_add_group_member', 'before_send', '{"kind":"engine","code":"add_member_group_link","message":"Tham số không hợp lệ"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_group_link_unavailable' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_add_group_member before_send add_member_group_link ra %, cần err_engine_zalo_group_link_unavailable', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_add_group_member', 'after_send', '{"kind":"engine","code":"uid_other_account","message":"UID được quét bằng tài khoản Zalo khác"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_uid_other_account' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_add_group_member after_send uid_other_account ra %, cần err_engine_zalo_uid_other_account', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_add_group_member', 'before_send', '{"kind":"engine","code":"target_is_self","message":"Không gửi cho chính tài khoản đang gửi"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_engine_zalo_target_is_self' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_add_group_member before_send target_is_self ra %, cần err_engine_zalo_target_is_self', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_add_group_member', 'after_send', '{"kind":"zalo_code","code":"114","message":"Tham số không hợp lệ"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_zalo_invalid_param' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_add_group_member after_send 114 ra %, cần err_zalo_invalid_param', coalesce(v, 'không có'); END IF;
  SELECT cs.error_code INTO v FROM public.aka_agent_engine_classify_signal('zalo', 'zalo_message_stranger', 'after_send', '{"kind":"zalo_code","code":"600","message":"zpw_sek bị thiếu hoặc không đúng"}'::jsonb) cs;
  IF v IS DISTINCT FROM 'err_zalo_session_invalid' THEN RAISE EXCEPTION 'Phân loại mẫu sai: zalo_message_stranger after_send 600 ra %, cần err_zalo_session_invalid', coalesce(v, 'không có'); END IF;
  -- Chỉ đúng cặp (DAT04 × Thêm thành viên) đổi chính sách.
  SELECT count(*) INTO n FROM v698_before b JOIN v698_after a USING (error_code, action_code, runtime_target, phase)
   WHERE a.p IS DISTINCT FROM b.p AND NOT (b.error_code = 'err_engine_zalo_uid_other_account' AND b.action_code = 'zalo_add_group_member');
  IF n > 0 THEN RAISE EXCEPTION '% cặp chính sách khác bị đổi', n; END IF;
  SELECT count(*) INTO n FROM (VALUES ('desktop'), ('fly'), ('server')) rt(t), (VALUES ('before_send')) ph(p)
   WHERE (public.aka_agent_engine_resolve_policy('err_engine_zalo_group_link_unavailable', NULL, 'zalo_add_group_member', NULL, rt.t, ph.p) - 'revisions' - 'policy_ids' - 'log_template' - 'campaign_note_template')
         IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('err_media_file_missing', NULL, 'zalo_add_group_member', NULL, rt.t, ph.p) - 'revisions' - 'policy_ids' - 'log_template' - 'campaign_note_template');
  IF n > 0 THEN RAISE EXCEPTION '% nơi chạy có chính sách CFG21 khác CFG01', n; END IF;
  p := public.aka_agent_engine_resolve_policy('err_engine_zalo_group_link_unavailable', NULL, 'zalo_add_group_member', NULL, 'server', 'before_send');
  IF p->>'campaign_effect' IS DISTINCT FROM 'pause' OR p->>'target_effect' IS DISTINCT FROM 'requeue' OR p->>'streak_threshold' IS NOT NULL
     OR p->>'campaign_note_template' IS DISTINCT FROM 'Không lấy được link của group cần thêm thành viên (CFG21). Kiểm tra tài khoản còn trong group không hoặc chọn lại group, rồi bấm Tiếp tục chiến dịch.' THEN
    RAISE EXCEPTION 'Chính sách CFG21 không như đã chốt: %', p;
  END IF;
  SELECT count(*) INTO n FROM (VALUES ('desktop'), ('fly'), ('server')) rt(t)
   WHERE (public.aka_agent_engine_resolve_policy('err_engine_zalo_uid_other_account', NULL, 'zalo_add_group_member', NULL, rt.t, 'after_send') - 'revisions' - 'policy_ids' - 'log_template' - 'campaign_note_template')
         IS DISTINCT FROM (public.aka_agent_engine_resolve_policy('err_engine_zalo_uid_other_account', NULL, 'zalo_message_stranger', NULL, rt.t, 'after_send') - 'revisions' - 'policy_ids' - 'log_template' - 'campaign_note_template');
  IF n > 0 THEN RAISE EXCEPTION 'Chính sách DAT04 × zalo_add_group_member khác nhắn tin theo UID'; END IF;
  IF NOT private.aka_agent_uid_guard_action('zalo_add_group_member') OR private.aka_agent_uid_guard_action('zalo_message_phone') THEN
    RAISE EXCEPTION 'Danh sách loại chặn lúc lưu sai';
  END IF;
  SELECT count(*) INTO n FROM public.aka_agent_engine_policy_lint l
   WHERE NOT EXISTS (SELECT 1 FROM v698_lint b WHERE b.issue IS NOT DISTINCT FROM l.issue AND b.subject IS NOT DISTINCT FROM l.subject);
  IF n > 0 THEN RAISE EXCEPTION '% dòng lint mới', n; END IF;
END $sample$;
COMMIT;
