-- Gỡ V698: trả ba hàm về thân đọc 01/12/2026, bỏ chính sách, luật và tắt mã err_engine_zalo_group_link_unavailable. Sinh bằng scripts/build-v698-sql.cjs.
-- Bản app có lõi mới còn chạy thì gỡ xong tín hiệu 'add_member_group_link' rơi vào luật chung (data về hàng đợi). Nạp lại schema: chạy ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'e9942d850f7ac3b5d42992bdc0123a42' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_engine_classify_signal(text,text,text,jsonb) không phải bản V698, dừng (md5 %, cần e9942d850f7ac3b5d42992bdc0123a42)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 01/12/2026: %', row_to_json(p);
  END IF;
END $pre$;
DO $preguard$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_uid_guard_action(text)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'a6fd35c2f3b2430546233a3c1d96d37f' THEN
    RAISE EXCEPTION 'Thân private.aka_agent_uid_guard_action(text) không phải bản V698, dừng (md5 %, cần a6fd35c2f3b2430546233a3c1d96d37f)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 'i'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_uid_guard_action(text) khác bản đã đọc 01/12/2026: %', row_to_json(p);
  END IF;
END $preguard$;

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
  IF md5(v_def) IS DISTINCT FROM '1b890b6bc9784eaf1531d7915de650cc' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 khác bản đã đọc 01/12/2026 (md5 %)', md5(v_def); END IF;
  v_def := replace(v_def, '                  -- V698: câu cần giờ mà không có giờ thì dùng tên của mã (đã duyệt), không in câu thiếu giờ.
                  public.aka_agent_engine_render(CASE WHEN v_text_until IS NULL AND position(''{until}'' IN coalesce(v_policy->>''log_template'', '''')) > 0
                                                      THEN NULL ELSE v_policy->>''log_template'' END,
                    jsonb_build_object(''name'', coalesce(t.name, ''''), ''action'', v_action_name, ''message'', coalesce(v_signal->>''message'', ''''),
                      ''until'', public.aka_agent_engine_format_vn(v_text_until), ''code'', v_err.public_code)),
                  public.aka_agent_engine_render(coalesce(v_err.customer_title, v_err.noti_running_process, v_err.error_name),
                    jsonb_build_object(''name'', coalesce(t.name, ''''), ''action'', v_action_name, ''message'', coalesce(v_signal->>''message'', ''''),
                      ''until'', public.aka_agent_engine_format_vn(v_text_until), ''code'', v_err.public_code)),',
    '                  public.aka_agent_engine_render(v_policy->>''log_template'',
                    jsonb_build_object(''name'', coalesce(t.name, ''''), ''action'', v_action_name, ''message'', coalesce(v_signal->>''message'', ''''),
                      ''until'', public.aka_agent_engine_format_vn(v_until), ''code'', v_err.public_code)),
                  public.aka_agent_engine_render(coalesce(v_err.customer_title, v_err.noti_running_process, v_err.error_name),
                    jsonb_build_object(''name'', coalesce(t.name, ''''), ''action'', v_action_name, ''message'', coalesce(v_signal->>''message'', ''''),
                      ''until'', public.aka_agent_engine_format_vn(v_until), ''code'', v_err.public_code)),');
  v_def := replace(v_def, '          (v_policy->>''lock_days'')::integer, (v_policy->>''lock_time'')::time, v_now);
      END IF;
      -- V698: giờ in trong câu cho khách. Lô gửi dạng chia sẻ bỏ khoá thao tác của từng data (V503) nên v_until trống dù câu có {until}: data được
      -- hẹn lại thì là giờ hẹn (v_schedule bên dưới), cả lô hỏng thì là giờ khoá mà data đứng đầu lô đặt cho tài khoản; không khoá, không hẹn thì không có giờ.
      v_text_until := coalesce(v_until,
        CASE WHEN v_policy->>''target_effect'' = ''requeue_after'' THEN v_now + make_interval(mins => (v_policy->>''requeue_after_minutes'')::integer) END,
        CASE WHEN v_batch_lock THEN public.aka_agent_engine_lock_until(v_policy->>''lock_mode'', (v_policy->>''lock_minutes'')::integer,
          (v_policy->>''lock_days'')::integer, (v_policy->>''lock_time'')::time, v_now) END);

      v_log := CASE',
    '          (v_policy->>''lock_days'')::integer, (v_policy->>''lock_time'')::time, v_now);
      END IF;

      v_log := CASE');
  v_def := replace(v_def, '      v_batch_lock := NOT v_ok AND v_scope = ''batch_followup'' AND jsonb_array_length(coalesce(v_policy->''lock_action_codes'', ''[]''::jsonb)) > 0;
      IF NOT v_ok AND v_scope IN (''target_only'', ''batch_followup'') THEN
        v_policy := v_policy ||',
    '      IF NOT v_ok AND v_scope IN (''target_only'', ''batch_followup'') THEN
        v_policy := v_policy ||');
  v_def := replace(v_def, '  v_until timestamptz;
  v_text_until timestamptz;
  v_batch_lock boolean;
',
    '  v_until timestamptz;
');
  EXECUTE v_def;
  v_def := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
  IF md5(v_def) IS DISTINCT FROM '48f8cf8115c8b712634329b61e332461' THEN RAISE EXCEPTION 'aka_agent_engine_report_v1 sau khi thay không như bản sinh (md5 %)', md5(v_def); END IF;
END $report$;

CREATE OR REPLACE FUNCTION private.aka_agent_uid_guard_action(p_action text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT p_action IN ('zalo_message_group_member', 'zalo_message_friend', 'zalo_message_remarketing_customer',
                      'zalo_cancel_sent_friend_request')
$function$
;

DELETE FROM public.auto_outcome_signal_rules WHERE source = 'v698';
DELETE FROM public.auto_outcome_policies WHERE source = 'v698';
UPDATE public.auto_error SET is_active = false, is_delete = true WHERE error_type = 'engine v2' AND error_code = 'err_engine_zalo_group_link_unavailable';

DO $post$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_engine_classify_signal(text,text,text,jsonb)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'bf0f2090bf4a413851990538f164769c' THEN
    RAISE EXCEPTION 'Thân phân loại sau khi gỡ không như bản đã đọc (md5 %, cần bf0f2090bf4a413851990538f164769c)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 's'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của public.aka_agent_engine_classify_signal(text,text,text,jsonb) khác bản đã đọc 01/12/2026: %', row_to_json(p);
  END IF;
END $post$;
DO $postguard$
DECLARE
  v_oid regprocedure := to_regprocedure('private.aka_agent_uid_guard_action(text)');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM 'a0b95d3e1268df0f40f5af5b572684c3' THEN
    RAISE EXCEPTION 'Thân aka_agent_uid_guard_action sau khi gỡ không như bản đã đọc (md5 %, cần a0b95d3e1268df0f40f5af5b572684c3)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM false OR p.provolatile IS DISTINCT FROM 'i'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của private.aka_agent_uid_guard_action(text) khác bản đã đọc 01/12/2026: %', row_to_json(p);
  END IF;
END $postguard$;
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v698_engine_zalo_wrong_cause';
  END IF;
END $ledger$;
COMMIT;
