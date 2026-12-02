-- v705: Form Facebook trên Web chạy bằng Nhóm data (docs/WEB_FACEBOOK_FORM_PARITY_PLAN.md, đợt B mục 1).
--
-- V696 ghi cứng data_target_source_mode='direct', chặn sửa chiến dịch Nhóm data bằng mã nhầm 'campaign_running' và
-- trả 'not_found' khi thêm data. Desktop cho 4 loại Facebook của form Web chạy bằng Nhóm data (đăng bài vào group,
-- tham gia group, comment seeding, comment vào bài viết); 30 ngày tới 02/12/2026: 868 + 127 + 69 + 7 chiến dịch.
--
-- Chỉ thay thân 3 hàm của V696 (bản production đọc 02/12/2026 = bản trong file V696, khoá md5 bên dưới):
-- 1. create: nhận p_campaign.dataGroupId; khi có thì không nhận data trực tiếp, refresh_data = false, rồi gắn nguồn bằng
--    hàm có sẵn aka_agent_bind_campaign_data_group_source (6 tham số) trong cùng giao dịch: hàm đó kiểm nhóm cùng tổ chức,
--    loại dữ liệu hợp loại chiến dịch (trigger semantic type), đưa data phù hợp vào chiến dịch như Desktop. Lỗi thì không
--    còn chiến dịch dở. Khoá gắn = '<khoá tạo>:data-group' nên gửi lại cùng khoá trả đúng chiến dịch cũ.
-- 2. update: sửa được chiến dịch Nhóm data đã sẵn sàng; không đổi nguồn (data_group_source_change_not_allowed), không đổi
--    tài khoản (data_group_account_change_not_allowed), refresh_data luôn false như Desktop.
-- 3. append: chiến dịch Nhóm data trả reason 'data_group' (trước: 'not_found').
--
-- CREATE OR REPLACE FUNCTION nên PostgREST nạp lại schema: apply ngoài giờ cao điểm.
-- Gỡ: migrations/rollback_v705_web_facebook_form_data_group.sql (trả đúng thân V696).
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
DECLARE
  v_md5 text;
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v705_%') THEN
    RAISE EXCEPTION 'v705 đã có trong sổ migration, không chạy lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v696_%') THEN
    RAISE EXCEPTION 'v705 cần V696';
  END IF;
  IF to_regprocedure('public.aka_agent_bind_campaign_data_group_source(bigint,bigint,text,bigint,bigint,bigint)') IS NULL THEN
    RAISE EXCEPTION 'v705 cần aka_agent_bind_campaign_data_group_source (6 tham số)';
  END IF;
  SELECT md5(pg_get_functiondef('public.aka_agent_control_facebook_campaign_create(bigint,bigint,text,jsonb,jsonb,text)'::regprocedure)) INTO v_md5;
  IF v_md5 IS DISTINCT FROM 'cd2ac5169810952aea5d7c1789d7d5ba' THEN RAISE EXCEPTION 'create khác bản V696 (md5 %)', v_md5; END IF;
  SELECT md5(pg_get_functiondef('public.aka_agent_control_facebook_campaign_update(bigint,bigint,bigint,timestamp with time zone,jsonb)'::regprocedure)) INTO v_md5;
  IF v_md5 IS DISTINCT FROM '4370cc7f4b617292a8f4c5c960e47b34' THEN RAISE EXCEPTION 'update khác bản V696 (md5 %)', v_md5; END IF;
  SELECT md5(pg_get_functiondef('public.aka_agent_control_facebook_campaign_append(bigint,bigint,bigint,text,jsonb)'::regprocedure)) INTO v_md5;
  IF v_md5 IS DISTINCT FROM 'f711695b95cd238578f5806564f006e2' THEN RAISE EXCEPTION 'append khác bản V696 (md5 %)', v_md5; END IF;
END
$preflight$;

CREATE OR REPLACE FUNCTION public.aka_agent_control_facebook_campaign_create(
  p_staff_id bigint,
  p_organization_id bigint,
  p_idempotency_key text,
  p_campaign jsonb,
  p_inputs jsonb DEFAULT '[]'::jsonb,
  p_initial_status text DEFAULT 'chờ xử lý'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
SET statement_timeout TO '60s'
AS $function$
DECLARE
  v_key text := NULLIF(btrim(COALESCE(p_idempotency_key, '')), '');
  v_access jsonb;
  v_campaign_id bigint;
  v_account_id bigint;
  v_secondary_id bigint;
  v_action_id text;
  v_schedule timestamptz;
  v_extra jsonb;
  v_images jsonb;
  v_input_count integer := 0;
  v_updated_at timestamptz;
  v_group_id bigint;
  v_source jsonb;
BEGIN
  IF p_staff_id IS NULL OR p_staff_id <= 0 OR p_organization_id IS NULL OR p_organization_id <= 0 THEN
    RAISE EXCEPTION 'invalid_control_identity';
  END IF;
  IF v_key IS NULL OR length(v_key) > 200 THEN
    RAISE EXCEPTION 'invalid_idempotency_key';
  END IF;
  IF p_initial_status IS NULL OR p_initial_status NOT IN ('chờ xử lý', 'tạm dừng') THEN
    RAISE EXCEPTION 'invalid_control_campaign_initial_status';
  END IF;
  IF jsonb_typeof(COALESCE(p_campaign, '{}'::jsonb)) <> 'object'
    OR jsonb_typeof(COALESCE(p_inputs, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'invalid_control_campaign_payload';
  END IF;
  IF jsonb_array_length(COALESCE(p_inputs, '[]'::jsonb)) > 10000 THEN
    RAISE EXCEPTION 'too_many_campaign_inputs';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_staff_id::text || ':' || v_key, 0));

  SELECT campaign.id, campaign.updated_at INTO v_campaign_id, v_updated_at
  FROM public.auto_campaigns AS campaign
  WHERE campaign.staff_id = p_staff_id
    AND campaign.organization_id = p_organization_id
    AND campaign.control_idempotency_key = v_key
  LIMIT 1;
  IF FOUND THEN
    SELECT count(*)::integer INTO v_input_count
    FROM public.auto_campaign_input_data
    WHERE campaign_id = v_campaign_id AND COALESCE(is_delete, false) = false;
    RETURN jsonb_build_object('campaign_id', v_campaign_id, 'input_count', v_input_count,
      'created', false, 'updated_at', v_updated_at);
  END IF;

  v_access := private.aka_agent_web_facebook_form_access(p_staff_id, p_organization_id);
  IF COALESCE((v_access->>'enabled')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'facebook_form_disabled';
  END IF;

  v_account_id := NULLIF(p_campaign->>'accountId', '')::bigint;
  v_secondary_id := NULLIF(p_campaign->>'secondaryAccountId', '')::bigint;
  v_action_id := NULLIF(btrim(COALESCE(p_campaign->>'actionId', '')), '');
  IF v_account_id IS NULL OR v_action_id IS NULL OR NULLIF(btrim(COALESCE(p_campaign->>'name', '')), '') IS NULL THEN
    RAISE EXCEPTION 'campaign_account_and_action_required';
  END IF;
  IF NOT (v_access->'actionIds') @> to_jsonb(v_action_id) THEN
    RAISE EXCEPTION 'control_action_not_allowed';
  END IF;
  v_schedule := NULLIF(p_campaign->>'schedule', '')::timestamptz;
  IF v_schedule IS NULL THEN
    RAISE EXCEPTION 'invalid_campaign_schedule';
  END IF;
  v_extra := CASE WHEN jsonb_typeof(p_campaign->'extraSettings') = 'object' THEN p_campaign->'extraSettings' ELSE '{}'::jsonb END;
  -- V705: chạy bằng Nhóm data (như Desktop: data_target_source_mode='data_group', không có data trực tiếp, không làm mới data).
  v_group_id := NULLIF(p_campaign->>'dataGroupId', '')::bigint;
  IF v_group_id IS NOT NULL THEN
    IF v_group_id <= 0 OR v_action_id NOT IN ('facebook_group_post', 'facebook_join_group', 'facebook_comment_seeding', 'facebook_comment_seeding_post') THEN
      RAISE EXCEPTION 'data_group_campaign_action_incompatible';
    END IF;
    IF jsonb_array_length(COALESCE(p_inputs, '[]'::jsonb)) > 0 THEN
      RAISE EXCEPTION 'invalid_control_campaign_payload';
    END IF;
  END IF;
  v_images := CASE WHEN jsonb_typeof(p_campaign->'images') = 'array' THEN p_campaign->'images' ELSE '[]'::jsonb END;

  PERFORM private.aka_agent_web_facebook_validate_campaign(
    p_staff_id, p_organization_id, v_action_id, v_account_id, v_secondary_id, v_extra);

  INSERT INTO public.auto_campaigns (
    name, action_id, account_id, secondary_account_id, status, schedule, original_schedule,
    content, schedule_type, schedule_end_date, daily_stop_time, schedule_days, schedule_week_days,
    continue_next_day, refresh_data, extra_settings, images, log, is_delete, staff_id, organization_id,
    data_target_source_mode, provisioning_state, control_idempotency_key, created_at, updated_at
  ) VALUES (
    left(btrim(p_campaign->>'name'), 500),
    v_action_id,
    v_account_id,
    v_secondary_id,
    p_initial_status,
    v_schedule,
    COALESCE(NULLIF(p_campaign->>'originalSchedule', '')::timestamptz, v_schedule),
    COALESCE(p_campaign->>'content', ''),
    CASE WHEN p_campaign->>'scheduleType' IN ('daily', 'weekly', 'monthly') THEN p_campaign->>'scheduleType' ELSE 'daily' END,
    NULLIF(p_campaign->>'scheduleEndDate', '')::timestamptz,
    NULLIF(p_campaign->>'dailyStopTime', '')::time,
    COALESCE(p_campaign->>'scheduleDays', ''),
    COALESCE(p_campaign->>'scheduleWeekDays', ''),
    COALESCE((p_campaign->>'continueNextDay')::boolean, false),
    CASE WHEN v_group_id IS NULL THEN COALESCE((p_campaign->>'refreshData')::boolean, false) ELSE false END,
    v_extra,
    v_images,
    '',
    false,
    p_staff_id,
    p_organization_id,
    'direct',
    'ready',
    v_key,
    now(),
    now()
  ) RETURNING id, updated_at INTO v_campaign_id, v_updated_at;

  INSERT INTO public.auto_campaign_input_data (
    campaign_id, input_id, name, phone, uid, email, info1, info2, info3, info4, info5,
    status, note, schedule, is_delete, created_at
  )
  SELECT
    v_campaign_id, NULL,
    NULLIF(item->>'name', ''), NULLIF(item->>'phone', ''), NULLIF(item->>'uid', ''), NULLIF(item->>'email', ''),
    NULLIF(item->>'info1', ''), NULLIF(item->>'info2', ''), NULLIF(item->>'info3', ''),
    NULLIF(item->>'info4', ''), NULLIF(item->>'info5', ''),
    'chờ xử lý', NULL, NULLIF(item->>'schedule', '')::timestamptz, false, now()
  FROM jsonb_array_elements(COALESCE(p_inputs, '[]'::jsonb)) AS item
  WHERE NULLIF(btrim(COALESCE(item->>'uid', '')), '') IS NOT NULL;
  GET DIAGNOSTICS v_input_count = ROW_COUNT;

  -- Gắn nguồn Nhóm data trong cùng giao dịch (hàm có sẵn kiểm nhóm cùng tổ chức, loại dữ liệu hợp loại, đưa data phù hợp vào
  -- chiến dịch); lỗi thì không còn chiến dịch dở.
  IF v_group_id IS NOT NULL THEN
    v_source := public.aka_agent_bind_campaign_data_group_source(
      p_staff_id, p_organization_id, v_key || ':data-group', v_campaign_id, v_group_id, NULL);
    SELECT count(*)::integer INTO v_input_count
    FROM public.auto_campaign_input_data AS input
    WHERE input.campaign_id = v_campaign_id AND COALESCE(input.is_delete, false) = false;
    SELECT campaign.updated_at INTO v_updated_at FROM public.auto_campaigns AS campaign WHERE campaign.id = v_campaign_id;
  END IF;

  RETURN jsonb_build_object('campaign_id', v_campaign_id, 'input_count', v_input_count,
    'created', true, 'updated_at', v_updated_at, 'data_group_id', v_group_id);
END
$function$;

CREATE OR REPLACE FUNCTION public.aka_agent_control_facebook_campaign_update(
  p_staff_id bigint,
  p_organization_id bigint,
  p_campaign_id bigint,
  p_expected_updated_at timestamptz,
  p_campaign jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
SET statement_timeout TO '30s'
AS $function$
DECLARE
  v_access jsonb;
  v_row public.auto_campaigns%ROWTYPE;
  v_account_id bigint;
  v_secondary_id bigint;
  v_schedule timestamptz;
  v_extra jsonb;
  v_images jsonb;
  v_updated_at timestamptz;
BEGIN
  IF p_staff_id IS NULL OR p_staff_id <= 0 OR p_organization_id IS NULL OR p_organization_id <= 0
    OR p_campaign_id IS NULL OR p_campaign_id <= 0 THEN
    RAISE EXCEPTION 'invalid_control_identity';
  END IF;
  IF jsonb_typeof(COALESCE(p_campaign, '{}'::jsonb)) <> 'object' THEN
    RAISE EXCEPTION 'invalid_control_campaign_payload';
  END IF;
  v_access := private.aka_agent_web_facebook_form_access(p_staff_id, p_organization_id);
  IF COALESCE((v_access->>'enabled')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'facebook_form_disabled';
  END IF;

  SELECT campaign.* INTO v_row
  FROM public.auto_campaigns AS campaign
  WHERE campaign.id = p_campaign_id
    AND campaign.staff_id = p_staff_id
    AND campaign.organization_id = p_organization_id
    AND COALESCE(campaign.is_delete, false) = false
  FOR UPDATE OF campaign;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'campaign_not_found';
  END IF;
  IF NOT (v_access->'actionIds') @> to_jsonb(v_row.action_id) THEN
    RAISE EXCEPTION 'control_action_not_allowed';
  END IF;
  IF COALESCE(p_campaign->>'actionId', v_row.action_id) IS DISTINCT FROM v_row.action_id THEN
    RAISE EXCEPTION 'campaign_action_change_not_allowed';
  END IF;
  IF v_row.status IS DISTINCT FROM 'tạm dừng' THEN
    RAISE EXCEPTION 'campaign_not_paused';
  END IF;
  IF p_expected_updated_at IS NULL OR v_row.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'campaign_edit_conflict';
  END IF;
  IF v_row.runtime_claim_token IS NOT NULL OR v_row.runtime_unit_token IS NOT NULL THEN
    RAISE EXCEPTION 'campaign_running';
  END IF;
  -- V705: chiến dịch Nhóm data sửa được như Desktop; không đổi nguồn, không đổi tài khoản (nguồn gắn theo tài khoản).
  IF v_row.data_target_source_mode IS DISTINCT FROM 'direct'
    AND (v_row.data_target_source_mode IS DISTINCT FROM 'data_group' OR v_row.provisioning_state IS DISTINCT FROM 'ready') THEN
    RAISE EXCEPTION 'campaign_running';
  END IF;
  IF p_campaign ? 'dataGroupId' AND NULLIF(p_campaign->>'dataGroupId', '')::bigint IS DISTINCT FROM v_row.data_group_id THEN
    RAISE EXCEPTION 'data_group_source_change_not_allowed';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.auto_engine_leases AS lease
    WHERE lease.account_id = v_row.account_id
      AND lease.campaign_id = p_campaign_id
      AND lease.expires_at > now()
  ) THEN
    RAISE EXCEPTION 'campaign_running';
  END IF;

  v_account_id := COALESCE(NULLIF(p_campaign->>'accountId', '')::bigint, v_row.account_id);
  IF v_row.data_target_source_mode = 'data_group' AND v_account_id IS DISTINCT FROM v_row.account_id THEN
    RAISE EXCEPTION 'data_group_account_change_not_allowed';
  END IF;
  v_secondary_id := CASE WHEN p_campaign ? 'secondaryAccountId'
    THEN NULLIF(p_campaign->>'secondaryAccountId', '')::bigint ELSE v_row.secondary_account_id END;
  v_schedule := COALESCE(NULLIF(p_campaign->>'schedule', '')::timestamptz, v_row.schedule);
  IF v_schedule IS NULL THEN
    RAISE EXCEPTION 'invalid_campaign_schedule';
  END IF;
  v_extra := CASE WHEN jsonb_typeof(p_campaign->'extraSettings') = 'object' THEN p_campaign->'extraSettings'
    ELSE COALESCE(v_row.extra_settings, '{}'::jsonb) END;
  v_images := CASE WHEN jsonb_typeof(p_campaign->'images') = 'array' THEN p_campaign->'images'
    ELSE COALESCE(v_row.images, '[]'::jsonb) END;

  PERFORM private.aka_agent_web_facebook_validate_campaign(
    p_staff_id, p_organization_id, v_row.action_id, v_account_id, v_secondary_id, v_extra);

  UPDATE public.auto_campaigns
  SET name = CASE WHEN p_campaign ? 'name' AND NULLIF(btrim(p_campaign->>'name'), '') IS NOT NULL
        THEN left(btrim(p_campaign->>'name'), 500) ELSE name END,
      account_id = v_account_id,
      secondary_account_id = v_secondary_id,
      schedule = v_schedule,
      original_schedule = COALESCE(NULLIF(p_campaign->>'originalSchedule', '')::timestamptz, v_schedule),
      content = CASE WHEN p_campaign ? 'content' THEN COALESCE(p_campaign->>'content', '') ELSE content END,
      schedule_type = CASE WHEN p_campaign->>'scheduleType' IN ('daily', 'weekly', 'monthly')
        THEN p_campaign->>'scheduleType' ELSE schedule_type END,
      schedule_end_date = CASE WHEN p_campaign ? 'scheduleEndDate'
        THEN NULLIF(p_campaign->>'scheduleEndDate', '')::timestamptz ELSE schedule_end_date END,
      daily_stop_time = CASE WHEN p_campaign ? 'dailyStopTime'
        THEN NULLIF(p_campaign->>'dailyStopTime', '')::time ELSE daily_stop_time END,
      schedule_days = CASE WHEN p_campaign ? 'scheduleDays' THEN COALESCE(p_campaign->>'scheduleDays', '') ELSE schedule_days END,
      schedule_week_days = CASE WHEN p_campaign ? 'scheduleWeekDays'
        THEN COALESCE(p_campaign->>'scheduleWeekDays', '') ELSE schedule_week_days END,
      continue_next_day = CASE WHEN p_campaign ? 'continueNextDay'
        THEN COALESCE((p_campaign->>'continueNextDay')::boolean, false) ELSE continue_next_day END,
      refresh_data = CASE WHEN data_target_source_mode = 'data_group' THEN false
        WHEN p_campaign ? 'refreshData' THEN COALESCE((p_campaign->>'refreshData')::boolean, false) ELSE refresh_data END,
      extra_settings = v_extra,
      images = v_images,
      updated_at = clock_timestamp()
  WHERE id = p_campaign_id
  RETURNING updated_at INTO v_updated_at;

  RETURN jsonb_build_object('campaign_id', p_campaign_id, 'updated_at', v_updated_at);
END
$function$;

CREATE OR REPLACE FUNCTION public.aka_agent_control_facebook_campaign_append(
  p_staff_id bigint,
  p_organization_id bigint,
  p_campaign_id bigint,
  p_idempotency_key text,
  p_inputs jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
SET statement_timeout TO '60s'
AS $function$
DECLARE
  v_key text := NULLIF(btrim(COALESCE(p_idempotency_key, '')), '');
  v_access jsonb;
  v_status text;
  v_action_id text;
  v_existing integer := 0;
  v_inserted integer := 0;
  v_reopened boolean := false;
  v_mode text;
BEGIN
  IF p_staff_id IS NULL OR p_staff_id <= 0 OR p_organization_id IS NULL OR p_organization_id <= 0
    OR p_campaign_id IS NULL OR p_campaign_id <= 0 THEN
    RAISE EXCEPTION 'invalid_control_identity';
  END IF;
  IF v_key IS NULL OR length(v_key) > 200 THEN
    RAISE EXCEPTION 'invalid_idempotency_key';
  END IF;
  IF jsonb_typeof(COALESCE(p_inputs, '[]'::jsonb)) <> 'array'
    OR jsonb_array_length(COALESCE(p_inputs, '[]'::jsonb)) < 1
    OR jsonb_array_length(COALESCE(p_inputs, '[]'::jsonb)) > 5000 THEN
    RAISE EXCEPTION 'invalid_control_campaign_inputs';
  END IF;
  v_access := private.aka_agent_web_facebook_form_access(p_staff_id, p_organization_id);
  IF COALESCE((v_access->>'enabled')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'facebook_form_disabled';
  END IF;

  SELECT campaign.action_id INTO v_action_id
  FROM public.auto_campaigns AS campaign
  WHERE campaign.id = p_campaign_id
    AND campaign.staff_id = p_staff_id
    AND campaign.organization_id = p_organization_id
    AND COALESCE(campaign.is_delete, false) = false;
  IF NOT FOUND OR NOT (v_access->'actionIds') @> to_jsonb(v_action_id) THEN
    RETURN jsonb_build_object('inserted', 0, 'created', false, 'reason', 'not_found');
  END IF;

  PERFORM public.aka_agent_lock_campaign_input_serialization(p_campaign_id);

  SELECT campaign.status, campaign.data_target_source_mode INTO v_status, v_mode
  FROM public.auto_campaigns AS campaign
  WHERE campaign.id = p_campaign_id
    AND COALESCE(campaign.is_delete, false) = false
  FOR UPDATE OF campaign;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('inserted', 0, 'created', false, 'reason', 'not_found');
  END IF;
  -- V705: chiến dịch chạy bằng Nhóm data nhận data từ nhóm, không thêm trực tiếp (như Desktop).
  IF v_mode IS DISTINCT FROM 'direct' THEN
    RETURN jsonb_build_object('inserted', 0, 'created', false, 'reason', 'data_group');
  END IF;

  SELECT count(*)::integer INTO v_existing
  FROM public.auto_campaign_input_data
  WHERE campaign_id = p_campaign_id AND control_append_idempotency_key = v_key;
  IF v_existing > 0 THEN
    RETURN jsonb_build_object('inserted', v_existing, 'created', false);
  END IF;
  IF v_status = 'đang chạy' THEN
    RETURN jsonb_build_object('inserted', 0, 'created', false, 'reason', 'campaign_running');
  END IF;

  INSERT INTO public.auto_campaign_input_data (
    campaign_id, input_id, name, phone, uid, email, info1, info2, info3, info4, info5,
    status, note, schedule, is_delete, created_at, control_append_idempotency_key, control_append_row_index
  )
  SELECT
    p_campaign_id, NULL,
    NULLIF(item.value->>'name', ''), NULLIF(item.value->>'phone', ''), NULLIF(item.value->>'uid', ''),
    NULLIF(item.value->>'email', ''),
    NULLIF(item.value->>'info1', ''), NULLIF(item.value->>'info2', ''), NULLIF(item.value->>'info3', ''),
    NULLIF(item.value->>'info4', ''), NULLIF(item.value->>'info5', ''),
    'chờ xử lý', NULL, NULLIF(item.value->>'schedule', '')::timestamptz, false, now(),
    v_key, (item.ordinality - 1)::integer
  FROM jsonb_array_elements(p_inputs) WITH ORDINALITY AS item(value, ordinality)
  WHERE NULLIF(btrim(COALESCE(item.value->>'uid', '')), '') IS NOT NULL;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  -- Như Desktop (reopenCompletedCampaignAfterInputInsert): chiến dịch đã xong thì chạy lại cho data mới.
  IF v_inserted > 0 AND v_status = 'hoàn thành' THEN
    UPDATE public.auto_campaigns
    SET status = 'chờ xử lý', note = NULL, completed_at = NULL, updated_at = clock_timestamp()
    WHERE id = p_campaign_id AND status = 'hoàn thành';
    v_reopened := FOUND;
  ELSIF v_inserted > 0 THEN
    UPDATE public.auto_campaigns SET updated_at = clock_timestamp() WHERE id = p_campaign_id;
  END IF;

  RETURN jsonb_build_object('inserted', v_inserted, 'created', true, 'reopened', v_reopened);
END
$function$;


DO $postflight$
DECLARE
  v_md5 text;
  v_acl text;
BEGIN
  SELECT md5(pg_get_functiondef('public.aka_agent_control_facebook_campaign_create(bigint,bigint,text,jsonb,jsonb,text)'::regprocedure)) INTO v_md5;
  IF v_md5 IS DISTINCT FROM '7fda084cf848310b44fdc50f04a3b1f6' THEN RAISE EXCEPTION 'create sau v705 khác bản kiểm (md5 %)', v_md5; END IF;
  SELECT md5(pg_get_functiondef('public.aka_agent_control_facebook_campaign_update(bigint,bigint,bigint,timestamp with time zone,jsonb)'::regprocedure)) INTO v_md5;
  IF v_md5 IS DISTINCT FROM 'c7df152c9ccfc408193db7d97424886c' THEN RAISE EXCEPTION 'update sau v705 khác bản kiểm (md5 %)', v_md5; END IF;
  SELECT md5(pg_get_functiondef('public.aka_agent_control_facebook_campaign_append(bigint,bigint,bigint,text,jsonb)'::regprocedure)) INTO v_md5;
  IF v_md5 IS DISTINCT FROM '67ac5af3a932e0c4a308b94072533f56' THEN RAISE EXCEPTION 'append sau v705 khác bản kiểm (md5 %)', v_md5; END IF;
  -- CREATE OR REPLACE giữ quyền: vẫn chỉ service_role (và chủ hàm) được gọi.
  SELECT string_agg(DISTINCT pg_get_userbyid(acl.grantee), ',' ORDER BY pg_get_userbyid(acl.grantee)) INTO v_acl
  FROM pg_proc AS p CROSS JOIN LATERAL aclexplode(p.proacl) AS acl
  WHERE p.oid IN (
    'public.aka_agent_control_facebook_campaign_create(bigint,bigint,text,jsonb,jsonb,text)'::regprocedure,
    'public.aka_agent_control_facebook_campaign_update(bigint,bigint,bigint,timestamp with time zone,jsonb)'::regprocedure,
    'public.aka_agent_control_facebook_campaign_append(bigint,bigint,bigint,text,jsonb)'::regprocedure)
    AND acl.privilege_type = 'EXECUTE';
  IF v_acl IS DISTINCT FROM 'postgres,service_role' THEN RAISE EXCEPTION 'quyền sau v705 sai: %', v_acl; END IF;
END
$postflight$;

COMMIT;
