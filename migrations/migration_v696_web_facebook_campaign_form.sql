-- v696: Tạo, sửa, thêm data chiến dịch Facebook từ form Facebook riêng của Web
-- (docs/WEB_FACEBOOK_CAMPAIGN_FORM_PLAN.md, docs/WEB_FACEBOOK_CAMPAIGN_FORM_V696.md).
--
-- Chiến dịch vẫn chạy trên app Desktop. Web chỉ ghi bản ghi; các hàm dưới đây kiểm lại ở DB
-- những gì form Desktop kiểm ở tiến trình chính: nhân viên + tài khoản cùng chủ, tài khoản
-- Facebook còn dùng, gói Facebook (sản phẩm 3/10) còn hạn, loại được mở, tài khoản phụ, Page.
--
-- Chỉ thêm đối tượng mới, không đổi hàm / bảng / quyền có sẵn:
-- 1. Thiết lập 'web.facebook_campaign_form' (mặc định tắt):
--    {"audience":"off"|"admin_akabiz"|"orgs"|"all","organizationIds":[…],"actionIds":[…]}.
--    Chỉ có tác dụng khi phần xem của V476 ('web.facebook_campaigns') bật cho tổ chức.
-- 2. private.aka_agent_web_facebook_form_access(staff, org) + bản public cho API (service_role).
-- 3. aka_agent_control_facebook_campaign_create: một chiến dịch cho một tài khoản, ghi chiến dịch
--    và data trong cùng giao dịch nên bộ lập lịch Desktop không thấy chiến dịch dở; khoá chống
--    gửi trùng theo control_idempotency_key như create_control_campaign.
-- 4. aka_agent_control_facebook_campaign_update: chỉ khi "tạm dừng", đúng updated_at mong đợi,
--    không còn claim / unit token và không còn lease engine của chiến dịch. Không đổi loại.
-- 5. aka_agent_control_facebook_campaign_append: thêm data (khoá chống gửi trùng theo dòng),
--    từ chối khi "đang chạy", mở lại chiến dịch "hoàn thành" như Desktop.
--
-- CREATE FUNCTION nên PostgREST nạp lại schema: apply ngoài giờ cao điểm.
-- Gỡ: migrations/rollback_v696_web_facebook_campaign_form.sql.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
BEGIN
  IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v696_%') THEN
    RAISE EXCEPTION 'v696 đã có trong sổ migration, không chạy lại';
  END IF;
  IF to_regprocedure('private.aka_agent_web_facebook_campaigns_policy(bigint)') IS NULL THEN
    RAISE EXCEPTION 'v696 cần V476 (private.aka_agent_web_facebook_campaigns_policy)';
  END IF;
  IF to_regprocedure('public.aka_agent_lock_campaign_input_serialization(bigint)') IS NULL THEN
    RAISE EXCEPTION 'v696 cần public.aka_agent_lock_campaign_input_serialization(bigint)';
  END IF;
END
$preflight$;

INSERT INTO public.auto_system_settings (key, value, description, is_secret, is_active)
VALUES (
  'web.facebook_campaign_form',
  '{"audience":"off","organizationIds":null,"actionIds":["facebook_group_post","facebook_timeline_post","facebook_comment_seeding_post","facebook_comment_seeding","facebook_join_group"]}',
  'Form Facebook trên Web (V696): tạo / sửa / thêm data chiến dịch Facebook chạy trên app Desktop. audience: off | admin_akabiz | orgs | all; organizationIds: danh sách tổ chức khi audience = orgs; actionIds: loại được tạo trên Web. Chỉ có tác dụng khi web.facebook_campaigns bật cho tổ chức.',
  false,
  true
)
ON CONFLICT (key) DO NOTHING;

-- Quyền dùng form Facebook của một nhân viên. Lỗi cấu hình luôn đóng tính năng.
CREATE FUNCTION private.aka_agent_web_facebook_form_access(p_staff_id bigint, p_organization_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_closed constant jsonb := jsonb_build_object('enabled', false, 'actionIds', '[]'::jsonb);
  v_raw text;
  v_value jsonb;
  v_audience text;
  v_orgs jsonb;
  v_actions jsonb;
  v_admin boolean;
  v_day_start timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh');
BEGIN
  IF p_staff_id IS NULL OR p_staff_id <= 0 OR p_organization_id IS NULL OR p_organization_id <= 0 THEN
    RETURN v_closed;
  END IF;
  IF COALESCE((private.aka_agent_web_facebook_campaigns_policy(p_organization_id)->>'enabled')::boolean, false) IS NOT TRUE THEN
    RETURN v_closed;
  END IF;
  SELECT setting.value INTO v_raw
  FROM public.auto_system_settings AS setting
  WHERE setting.key = 'web.facebook_campaign_form'
    AND setting.is_active IS TRUE
    AND setting.is_secret IS NOT TRUE;
  IF v_raw IS NULL OR NOT pg_input_is_valid(v_raw, 'jsonb') THEN
    RETURN v_closed;
  END IF;
  v_value := v_raw::jsonb;
  IF jsonb_typeof(v_value) IS DISTINCT FROM 'object' THEN
    RETURN v_closed;
  END IF;
  v_audience := v_value->>'audience';
  IF v_audience IS NULL OR v_audience NOT IN ('admin_akabiz', 'orgs', 'all') THEN
    RETURN v_closed;
  END IF;
  SELECT staff.is_admin_akabiz IS TRUE INTO v_admin
  FROM public.org_staff AS staff
  WHERE staff.id = p_staff_id AND staff.organization_id = p_organization_id AND staff.is_active IS TRUE;
  IF NOT FOUND THEN
    RETURN v_closed;
  END IF;
  IF v_audience = 'admin_akabiz' AND v_admin IS NOT TRUE THEN
    RETURN v_closed;
  END IF;
  IF v_audience = 'orgs' THEN
    v_orgs := v_value->'organizationIds';
    IF v_admin IS NOT TRUE
      AND (jsonb_typeof(v_orgs) IS DISTINCT FROM 'array' OR NOT v_orgs @> to_jsonb(p_organization_id)) THEN
      RETURN v_closed;
    END IF;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.org_organization_product AS entitlement
    WHERE entitlement.organization_id = p_organization_id
      AND entitlement.is_deleted = false
      AND entitlement.product_id IN (3, 10)
      AND entitlement.expiration_date >= v_day_start
  ) THEN
    RETURN v_closed;
  END IF;
  v_actions := v_value->'actionIds';
  IF jsonb_typeof(v_actions) IS DISTINCT FROM 'array' THEN
    RETURN v_closed;
  END IF;
  SELECT COALESCE(jsonb_agg(action.id ORDER BY action.id), '[]'::jsonb) INTO v_actions
  FROM public.auto_campaign_actions AS action
  WHERE action.flatform_type = 'facebook'
    AND COALESCE(action.is_active, true) = true
    AND COALESCE(action.is_delete, false) = false
    AND v_actions @> to_jsonb(action.id);
  RETURN jsonb_build_object('enabled', jsonb_array_length(v_actions) > 0, 'actionIds', v_actions);
END
$function$;
REVOKE ALL ON FUNCTION private.aka_agent_web_facebook_form_access(bigint, bigint) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.aka_agent_control_facebook_form_access(p_staff_id bigint, p_organization_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT private.aka_agent_web_facebook_form_access(p_staff_id, p_organization_id)
$function$;

-- Kiểm tài khoản Facebook, tài khoản phụ và Page của một bản cấu hình. Ném mã lỗi ngắn cho API.
CREATE FUNCTION private.aka_agent_web_facebook_validate_campaign(
  p_staff_id bigint, p_organization_id bigint, p_action_id text,
  p_account_id bigint, p_secondary_account_id bigint, p_extra jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_allow_secondary boolean;
  v_run_as_page boolean := COALESCE(p_extra->>'runAsPage', '') = 'true';
  v_page_uid text := btrim(COALESCE(p_extra->>'runAsPageUid', ''));
  v_page_name text := COALESCE(p_extra->>'runAsPageName', '');
BEGIN
  SELECT COALESCE(action.allow_secondary_account, false) INTO v_allow_secondary
  FROM public.auto_campaign_actions AS action
  WHERE action.id = p_action_id
    AND action.flatform_type = 'facebook'
    AND COALESCE(action.is_active, true) = true
    AND COALESCE(action.is_delete, false) = false;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'control_action_not_allowed';
  END IF;

  PERFORM 1
  FROM public.auto_accounts AS account
  WHERE account.id = p_account_id
    AND account.staff_id = p_staff_id
    AND account.organization_id = p_organization_id
    AND account.flatform_type = 'facebook'
    AND COALESCE(account.is_active, true) = true
    AND COALESCE(account.is_delete, false) = false
  FOR UPDATE OF account;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'control_account_not_found';
  END IF;

  IF p_secondary_account_id IS NOT NULL THEN
    IF v_allow_secondary IS NOT TRUE THEN
      RAISE EXCEPTION 'secondary_account_not_allowed';
    END IF;
    IF p_secondary_account_id = p_account_id OR v_run_as_page THEN
      RAISE EXCEPTION 'secondary_account_invalid';
    END IF;
    PERFORM 1
    FROM public.auto_accounts AS account
    WHERE account.id = p_secondary_account_id
      AND account.staff_id = p_staff_id
      AND account.organization_id = p_organization_id
      AND account.flatform_type = 'facebook'
      AND COALESCE(account.is_active, true) = true
      AND COALESCE(account.is_delete, false) = false;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'secondary_account_invalid';
    END IF;
  END IF;

  IF v_run_as_page THEN
    -- src/shared/facebookPageIdentity.ts của Desktop: 6 loại; bộ chạy kiểm lại đúng luật này mỗi lượt.
    IF p_action_id NOT IN ('facebook_join_group', 'facebook_comment_seeding', 'facebook_comment_seeding_post',
      'facebook_group_post', 'facebook_find_data_group', 'facebook_find_data_search') THEN
      RAISE EXCEPTION 'page_identity_not_supported';
    END IF;
    IF v_page_uid = '' OR v_page_name = '' THEN
      RAISE EXCEPTION 'page_identity_required';
    END IF;
    PERFORM 1
    FROM public.auto_account_contacts AS contact
    WHERE contact.account_id = p_account_id
      AND contact.contact_type = 'page'
      AND COALESCE(contact.is_delete, false) = false
      AND contact.uid = v_page_uid
      AND contact.name = v_page_name;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'page_identity_not_found';
    END IF;
  END IF;
END
$function$;
REVOKE ALL ON FUNCTION private.aka_agent_web_facebook_validate_campaign(bigint, bigint, text, bigint, bigint, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.aka_agent_control_facebook_campaign_create(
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
    COALESCE((p_campaign->>'refreshData')::boolean, false),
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

  RETURN jsonb_build_object('campaign_id', v_campaign_id, 'input_count', v_input_count,
    'created', true, 'updated_at', v_updated_at);
END
$function$;

CREATE FUNCTION public.aka_agent_control_facebook_campaign_update(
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
  IF v_row.runtime_claim_token IS NOT NULL OR v_row.runtime_unit_token IS NOT NULL
    OR v_row.data_target_source_mode IS DISTINCT FROM 'direct' THEN
    RAISE EXCEPTION 'campaign_running';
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
      refresh_data = CASE WHEN p_campaign ? 'refreshData'
        THEN COALESCE((p_campaign->>'refreshData')::boolean, false) ELSE refresh_data END,
      extra_settings = v_extra,
      images = v_images,
      updated_at = clock_timestamp()
  WHERE id = p_campaign_id
  RETURNING updated_at INTO v_updated_at;

  RETURN jsonb_build_object('campaign_id', p_campaign_id, 'updated_at', v_updated_at);
END
$function$;

CREATE FUNCTION public.aka_agent_control_facebook_campaign_append(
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

  SELECT campaign.status INTO v_status
  FROM public.auto_campaigns AS campaign
  WHERE campaign.id = p_campaign_id
    AND COALESCE(campaign.is_delete, false) = false
    AND campaign.data_target_source_mode = 'direct'
  FOR UPDATE OF campaign;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('inserted', 0, 'created', false, 'reason', 'not_found');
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

DO $acl$
DECLARE
  v_signature text;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.aka_agent_control_facebook_form_access(bigint,bigint)',
    'public.aka_agent_control_facebook_campaign_create(bigint,bigint,text,jsonb,jsonb,text)',
    'public.aka_agent_control_facebook_campaign_update(bigint,bigint,bigint,timestamp with time zone,jsonb)',
    'public.aka_agent_control_facebook_campaign_append(bigint,bigint,bigint,text,jsonb)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_signature);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aka_agent_desktop') THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM aka_agent_desktop', v_signature);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aka_agent_chat_api') THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM aka_agent_chat_api', v_signature);
    END IF;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', v_signature);
  END LOOP;
END
$acl$;

COMMIT;
