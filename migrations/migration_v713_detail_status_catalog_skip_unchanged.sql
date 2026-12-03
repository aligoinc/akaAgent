-- V713 (03/12/2026): trigger aka_agent_enqueue_campaign_detail_automations (AFTER INSERT / UPDATE trên auto_campaign_details) không ghi lại
-- dòng danh mục trạng thái auto_campaign_action_detail_statuses khi dòng đó đã đúng. Trước đây mỗi dòng kết quả chạy INSERT … ON CONFLICT
-- DO NOTHING rồi UPDATE … SET updated_at lên đúng một dòng danh mục, kể cả khi không đổi gì; UPDATE giữ khoá dòng tới hết giao dịch ghi
-- kết quả nên mọi lần ghi cùng (loại chiến dịch, thao tác, trạng thái) của mọi khách xếp hàng chờ nhau, chờ quá trần (Desktop 3 giây)
-- là cả lần ghi kết quả bị huỷ (24 giờ tới 03/12/2026 16:30 VN: 83 lần quá giờ trong trigger, 65 lần ở hai câu danh mục).
-- Bản mới đọc trước (không khoá): dòng đã có, đang bật, cùng nhãn, đã có status_id (hoặc không có status_id nào để điền) thì bỏ qua;
-- mọi trường hợp khác chạy nguyên hai câu cũ. Mọi cột trừ updated_at cho kết quả như cũ; không nơi nào đọc updated_at của bảng này.
-- md5 pg_get_functiondef 8f00d3496adbc0f1a82c5261f7824018 → 482d22b8c28a1b2e8b025a2fe8eccdf4. Chủ, quyền, cấu hình, trigger giữ nguyên.
-- Sinh bằng: node scripts/build-v713-sql.cjs   Kiểm: scripts/detail-status-catalog-v713-smoke.cjs   Gỡ: migrations/rollback_v713_detail_status_catalog_skip_unchanged.sql
-- Thay thân hàm làm PostgREST nạp lại schema: apply ngoài giờ cao điểm.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $ledger$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v713\_%') THEN
      RAISE EXCEPTION 'V713 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
END $ledger$;
DO $pre$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_enqueue_campaign_detail_automations()');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '8f00d3496adbc0f1a82c5261f7824018' THEN
    RAISE EXCEPTION 'Thân public.aka_agent_enqueue_campaign_detail_automations khác bản đã đọc 03/12/2026, dừng (md5 %, cần 8f00d3496adbc0f1a82c5261f7824018)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của hàm khác bản đã đọc 03/12/2026: %', row_to_json(p);
  END IF;
END $pre$;
DO $trg$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.auto_campaign_details'::regclass
      AND tgname = 'trg_aka_agent_enqueue_campaign_detail_automations'
      AND tgfoid = to_regprocedure('public.aka_agent_enqueue_campaign_detail_automations()')
      AND tgenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'Trigger trg_aka_agent_enqueue_campaign_detail_automations không còn như bản đã đọc 03/12/2026, dừng';
  END IF;
END $trg$;

CREATE OR REPLACE FUNCTION public.aka_agent_enqueue_campaign_detail_automations()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_event_at timestamptz := clock_timestamp();
  v_reconcile_event_at text;
  v_is_reconcile boolean := false;
  v_enqueue_error text;
  v_observed_status text;
  v_old_observed_status text;
  v_source_action_id text;
  v_semantic_status_id bigint;
BEGIN
  v_is_reconcile := COALESCE(
    current_setting('aka_agent.automation_reconcile', true),
    ''
  ) = 'on';
  v_reconcile_event_at := NULLIF(
    current_setting('aka_agent.automation_event_at', true),
    ''
  );
  IF v_is_reconcile AND v_reconcile_event_at IS NOT NULL THEN
    BEGIN
      v_event_at := v_reconcile_event_at::timestamptz;
    EXCEPTION
      WHEN OTHERS THEN
        v_event_at := clock_timestamp();
    END;
  END IF;

  IF NEW.input_data_id IS NULL OR COALESCE(NEW.is_delete, false) THEN
    UPDATE public.auto_automation_enqueue_failures AS failure
    SET
      status = 'resolved',
      resolved_at = clock_timestamp(),
      last_error = NULL,
      updated_at = clock_timestamp()
    WHERE failure.source_campaign_detail_id = NEW.id
      AND failure.status = 'pending';
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
    AND NEW.status IS NOT DISTINCT FROM OLD.status
    AND NEW.action_code IS NOT DISTINCT FROM OLD.action_code
    AND NEW.is_delete IS NOT DISTINCT FROM OLD.is_delete
    AND NEW.sub_status_id IS NOT DISTINCT FROM OLD.sub_status_id
    AND NOT v_is_reconcile THEN
    RETURN NEW;
  END IF;

  -- Preserve old Email/SMS main-only conditions without changing saved rules
  -- or historical details. Explicit secondary filters keep their exact meaning.
  IF NEW.action_code IN ('email_send','sms_send') AND NEW.status_id IS NOT NULL AND NEW.sub_status_id IS NOT NULL THEN
    SELECT CASE WHEN NEW.status_id IS NOT NULL THEN CASE NEW.action_code
          WHEN 'email_send' THEN CASE s.code WHEN 'campaign_detail_viewed' THEN 'đã xem' WHEN 'campaign_detail_clicked' THEN 'đã click' END
          WHEN 'sms_send' THEN CASE s.code WHEN 'campaign_detail_sent' THEN 'đã gửi' WHEN 'campaign_detail_received' THEN 'đã nhận' WHEN 'campaign_detail_failed' THEN 'thất bại' END
        END END INTO v_observed_status
    FROM public.auto_status s WHERE s.id=NEW.sub_status_id AND s.component_type='campaign_detail';
  END IF;
  IF TG_OP='UPDATE' AND OLD.action_code IN ('email_send','sms_send') AND OLD.status_id IS NOT NULL AND OLD.sub_status_id IS NOT NULL THEN
    SELECT CASE WHEN OLD.status_id IS NOT NULL THEN CASE OLD.action_code
          WHEN 'email_send' THEN CASE s.code WHEN 'campaign_detail_viewed' THEN 'đã xem' WHEN 'campaign_detail_clicked' THEN 'đã click' END
          WHEN 'sms_send' THEN CASE s.code WHEN 'campaign_detail_sent' THEN 'đã gửi' WHEN 'campaign_detail_received' THEN 'đã nhận' WHEN 'campaign_detail_failed' THEN 'thất bại' END
        END END INTO v_old_observed_status
    FROM public.auto_status s WHERE s.id=OLD.sub_status_id AND s.component_type='campaign_detail';
  END IF;

  SELECT campaign.action_id
  INTO v_source_action_id
  FROM public.auto_campaigns AS campaign
  WHERE campaign.id = NEW.campaign_id
    AND COALESCE(campaign.is_delete, false) = false;

  IF v_source_action_id IS NULL THEN
    UPDATE public.auto_automation_enqueue_failures AS failure
    SET
      status = 'resolved',
      resolved_at = clock_timestamp(),
      last_error = 'source_campaign_missing_or_deleted',
      updated_at = clock_timestamp()
    WHERE failure.source_campaign_detail_id = NEW.id
      AND failure.status = 'pending';
    RETURN NEW;
  END IF;

  -- Keep the open-ended status catalog useful even before a rule selects a new
  -- runtime value. This is metadata-only and stays inside the protected outbox
  -- trigger subtransaction.
  BEGIN
    SELECT status_catalog.id
    INTO v_semantic_status_id
    FROM public.auto_status AS status_catalog
    WHERE status_catalog.component_type = 'campaign_detail'
      AND status_catalog.is_active = true
      AND status_catalog.is_delete = false
      AND ((NEW.status_id IS NOT NULL AND status_catalog.id=NEW.status_id)
        OR (NEW.status_id IS NULL AND (status_catalog.status_value=NEW.status
          OR (status_catalog.status_value IS NULL AND lower(status_catalog.name)=lower(NEW.status)))))
    ORDER BY status_catalog.sort_order, status_catalog.id
    LIMIT 1;

    -- A catalog row that already says exactly this needs no write. Writing it anyway (only to move
    -- updated_at) locked the shared row until the end of the result write, so every concurrent write of
    -- the same action + status waited on it. Missing, deleted, inactive or relabelled rows, and rows that
    -- can still take a semantic status, go through the original INSERT + UPDATE below.
    IF NOT EXISTS (
      SELECT 1
      FROM public.auto_campaign_action_detail_statuses AS status_mapping
      WHERE status_mapping.campaign_action_id = v_source_action_id
        AND status_mapping.action_code IS NOT DISTINCT FROM NEW.action_code
        AND lower(status_mapping.status_value) = lower(NEW.status)
        AND status_mapping.is_delete = false
        AND status_mapping.is_active = true
        AND status_mapping.label = NEW.status
        AND (status_mapping.status_id IS NOT NULL OR v_semantic_status_id IS NULL)
    ) THEN
      INSERT INTO public.auto_campaign_action_detail_statuses (
        campaign_action_id,
        action_code,
        status_id,
        status_value,
        label,
        is_active,
        is_delete,
        updated_at
      )
      VALUES (
        v_source_action_id,
        NEW.action_code,
        v_semantic_status_id,
        NEW.status,
        NEW.status,
        true,
        false,
        v_event_at
      )
      ON CONFLICT DO NOTHING;

      UPDATE public.auto_campaign_action_detail_statuses AS status_mapping
      SET
        is_active = true,
        label = NEW.status,
        status_id = COALESCE(status_mapping.status_id, v_semantic_status_id),
        updated_at = v_event_at
      WHERE status_mapping.campaign_action_id = v_source_action_id
        AND status_mapping.action_code IS NOT DISTINCT FROM NEW.action_code
        AND lower(status_mapping.status_value) = lower(NEW.status)
        AND status_mapping.is_delete = false;
    END IF;
  EXCEPTION
    WHEN OTHERS THEN
      RAISE WARNING
        'Automation status catalog update ignored for campaign detail %: %',
        NEW.id,
        SQLERRM;
  END;

  INSERT INTO public.auto_automation_detail (
    automation_id,
    parent_automation_detail_id,
    source_campaign_detail_id,
    source_campaign_input_data_id,
    source_campaign_id,
    source_account_id,
    source_action_id,
    source_action_code,
    source_status,
    target_campaign_id,
    target_account_id,
    target_action_id,
    data_type_code,
    data_value,
    source_input_snapshot,
    config_snapshot,
    target_contact_group_id,
    scheduled_at,
    status,
    next_attempt_at,
    last_error,
    processed_at,
    staff_id,
    organization_id,
    created_at,
    updated_at
  )
  SELECT
    automation.id,
    parent_execution.id,
    NEW.id,
    source_input.id,
    source_campaign.id,
    source_campaign.account_id,
    source_campaign.action_id,
    NEW.action_code,
    NEW.status,
    target_campaign.id,
    target_campaign.account_id,
    target_campaign.action_id,
    automation.data_type_code,
    NULLIF(btrim(CASE data_type.source_column
      WHEN 'phone' THEN source_input.phone
      WHEN 'email' THEN source_input.email
      ELSE source_input.uid
    END), ''),
    jsonb_strip_nulls(jsonb_build_object(
      'id', source_input.id,
      'campaign_id', source_input.campaign_id,
      'input_id', source_input.input_id,
      'name', source_input.name,
      'phone', source_input.phone,
      'phone_carrier', source_input.phone_carrier,
      'uid', source_input.uid,
      'email', source_input.email,
      'info1', source_input.info1,
      'info2', source_input.info2,
      'info3', source_input.info3,
      'info4', source_input.info4,
      'info5', source_input.info5,
      'content', source_input.content,
      'schedule', source_input.schedule,
      'created_at', source_input.created_at
    )),
    jsonb_build_object(
      'automation_id', automation.id,
      'automation_name', automation.name,
      'automation_action_id', automation.automation_action_id,
      'config_version', automation.config_version,
      'data_type_code', automation.data_type_code,
      'data_type_category_item_id', automation.data_type_category_item_id,
      'target_contact_type', target_mapping.target_contact_type,
      'target_contact_group_id', automation.target_contact_group_id,
      'schedule_mode', automation.schedule_mode,
      'delay_days', automation.delay_days,
      'delay_hours', automation.delay_hours,
      'fixed_at', automation.fixed_at,
      'target_campaign', jsonb_strip_nulls(jsonb_build_object(
        'id', target_campaign.id,
        'name', target_campaign.name,
        'action_id', target_campaign.action_id,
        'account_id', target_campaign.account_id,
        'status', target_campaign.status,
        'schedule', target_campaign.schedule,
        'original_schedule', target_campaign.original_schedule,
        'content', target_campaign.content,
        'extra_settings', target_campaign.extra_settings,
        'images', target_campaign.images
      ))
    ),
    automation.target_contact_group_id,
    CASE automation.schedule_mode
      WHEN 'after_delay' THEN v_event_at + make_interval(
        days => automation.delay_days,
        hours => automation.delay_hours
      )
      WHEN 'fixed_at' THEN automation.fixed_at
      ELSE v_event_at
    END,
    CASE
      WHEN automation.schedule_mode = 'fixed_at'
        AND v_event_at > automation.fixed_at THEN 'bỏ qua'
      WHEN NULLIF(btrim(CASE data_type.source_column
        WHEN 'phone' THEN source_input.phone
        WHEN 'email' THEN source_input.email
        ELSE source_input.uid
      END), '') IS NULL THEN 'bỏ qua'
      ELSE 'chờ xử lý'
    END,
    CASE automation.schedule_mode
      WHEN 'after_delay' THEN v_event_at + make_interval(
        days => automation.delay_days,
        hours => automation.delay_hours
      )
      WHEN 'fixed_at' THEN automation.fixed_at
      ELSE v_event_at
    END,
    CASE
      WHEN automation.schedule_mode = 'fixed_at'
        AND v_event_at > automation.fixed_at THEN 'fixed_schedule_expired'
      WHEN NULLIF(btrim(CASE data_type.source_column
        WHEN 'phone' THEN source_input.phone
        WHEN 'email' THEN source_input.email
        ELSE source_input.uid
      END), '') IS NULL THEN 'source_data_missing'
      ELSE NULL
    END,
    CASE
      WHEN automation.schedule_mode = 'fixed_at'
        AND v_event_at > automation.fixed_at THEN v_event_at
      WHEN NULLIF(btrim(CASE data_type.source_column
        WHEN 'phone' THEN source_input.phone
        WHEN 'email' THEN source_input.email
        ELSE source_input.uid
      END), '') IS NULL THEN v_event_at
      ELSE NULL
    END,
    automation.staff_id,
    automation.organization_id,
    v_event_at,
    v_event_at
  FROM public.auto_automation AS automation
  JOIN public.auto_automation_actions AS automation_action
    ON automation_action.id = automation.automation_action_id
  JOIN public.auto_automation_data_types AS data_type
    ON data_type.code = automation.data_type_code
  JOIN public.auto_campaigns AS source_campaign
    ON source_campaign.id = automation.source_campaign_id
  JOIN public.auto_campaign_input_data AS source_input
    ON source_input.id = NEW.input_data_id
   AND source_input.campaign_id = source_campaign.id
   AND COALESCE(source_input.is_delete, false) = false
  JOIN public.auto_campaigns AS target_campaign
    ON target_campaign.id = automation.target_campaign_id
   AND COALESCE(target_campaign.is_delete, false) = false
  JOIN public.auto_campaign_action_data_types AS source_mapping
    ON source_mapping.campaign_action_id = source_campaign.action_id
   AND source_mapping.data_type_code = automation.data_type_code
   AND source_mapping.can_source = true
   AND source_mapping.is_active = true
   AND source_mapping.is_delete = false
   AND (
     automation.data_type_category_item_id IS NULL
     OR (
       source_mapping.data_type_category_item_id =
         automation.data_type_category_item_id
       AND source_input.data_type_category_item_id =
         automation.data_type_category_item_id
     )
   )
  JOIN public.auto_campaign_action_data_types AS target_mapping
    ON target_mapping.campaign_action_id = target_campaign.action_id
   AND target_mapping.data_type_code = automation.data_type_code
   AND target_mapping.can_target = true
   AND target_mapping.is_active = true
   AND target_mapping.is_delete = false
   AND (
     automation.data_type_category_item_id IS NULL
     OR target_mapping.data_type_category_item_id =
       automation.data_type_category_item_id
   )
  LEFT JOIN public.auto_automation_detail AS parent_execution
    ON parent_execution.id = NEW.auto_automation_detail_id
   AND parent_execution.staff_id = automation.staff_id
   AND parent_execution.organization_id = automation.organization_id
  WHERE automation.source_campaign_id = NEW.campaign_id
    AND automation.is_active = true
    AND automation.is_delete = false
    AND automation.activated_at IS NOT NULL
    AND automation.activated_at <= v_event_at
    AND automation_action.id = 'campaign_detail_route'
    AND automation_action.is_available = true
    AND automation_action.is_active = true
    AND automation_action.is_delete = false
    AND source_campaign.staff_id = automation.staff_id
    AND source_campaign.organization_id = automation.organization_id
    AND target_campaign.staff_id = automation.staff_id
    AND target_campaign.organization_id = automation.organization_id
    AND EXISTS (
      SELECT 1
      FROM public.auto_automation_trigger_statuses AS trigger_status
      WHERE trigger_status.automation_id = automation.id
        AND ((
          lower(trigger_status.status_value) = lower(NEW.status)
        AND (trigger_status.sub_status_ids IS NULL OR NEW.sub_status_id=ANY(trigger_status.sub_status_ids))
        -- A secondary observation only wakes rules whose full condition has
        -- just become true. Preserve the existing failed-enqueue reconciliation.
        AND (TG_OP<>'UPDATE' OR v_is_reconcile OR (
          trigger_status.sub_status_ids IS NULL AND (
            NEW.status IS DISTINCT FROM OLD.status OR NEW.action_code IS DISTINCT FROM OLD.action_code
            OR NEW.is_delete IS DISTINCT FROM OLD.is_delete
          )
        ) OR (
          trigger_status.sub_status_ids IS NOT NULL AND NOT COALESCE(
            NOT COALESCE(OLD.is_delete,false)
            AND lower(trigger_status.status_value)=lower(OLD.status)
            AND (trigger_status.action_code IS NULL OR trigger_status.action_code IS NOT DISTINCT FROM OLD.action_code)
            AND OLD.sub_status_id=ANY(trigger_status.sub_status_ids),false
          )
        ))
        ) OR (
          trigger_status.sub_status_ids IS NULL
          AND v_observed_status IS NOT NULL
          AND lower(trigger_status.status_value)=v_observed_status
          AND (TG_OP<>'UPDATE' OR v_is_reconcile OR NOT COALESCE(
            NOT COALESCE(OLD.is_delete,false)
            AND (trigger_status.action_code IS NULL OR trigger_status.action_code IS NOT DISTINCT FROM OLD.action_code)
            AND (lower(trigger_status.status_value)=lower(OLD.status)
              OR lower(trigger_status.status_value)=v_old_observed_status),false))
        ))
        AND (
          trigger_status.action_code IS NULL
          OR trigger_status.action_code IS NOT DISTINCT FROM NEW.action_code
        )
    )
  ON CONFLICT (automation_id, source_campaign_detail_id) DO NOTHING;

  UPDATE public.auto_automation_enqueue_failures AS failure
  SET
    status = 'resolved',
    resolved_at = clock_timestamp(),
    last_error = NULL,
    updated_at = clock_timestamp()
  WHERE failure.source_campaign_detail_id = NEW.id
    AND failure.status = 'pending';

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    v_enqueue_error := SQLERRM;
    BEGIN
      INSERT INTO public.auto_automation_enqueue_failures (
        source_campaign_detail_id,
        source_campaign_id,
        source_status,
        source_action_code,
        source_is_delete,
        event_at,
        status,
        next_attempt_at,
        last_error,
        resolved_at,
        staff_id,
        organization_id,
        updated_at
      )
      SELECT
        NEW.id,
        campaign.id,
        NEW.status,
        NEW.action_code,
        COALESCE(NEW.is_delete, false),
        v_event_at,
        'pending',
        clock_timestamp(),
        left(v_enqueue_error, 2000),
        NULL,
        campaign.staff_id,
        campaign.organization_id,
        clock_timestamp()
      FROM public.auto_campaigns AS campaign
      WHERE campaign.id = NEW.campaign_id
      ON CONFLICT (source_campaign_detail_id) DO UPDATE SET
        source_campaign_id = EXCLUDED.source_campaign_id,
        source_status = EXCLUDED.source_status,
        source_action_code = EXCLUDED.source_action_code,
        source_is_delete = EXCLUDED.source_is_delete,
        event_at = EXCLUDED.event_at,
        status = 'pending',
        next_attempt_at = clock_timestamp(),
        last_error = EXCLUDED.last_error,
        resolved_at = NULL,
        staff_id = EXCLUDED.staff_id,
        organization_id = EXCLUDED.organization_id,
        updated_at = clock_timestamp();
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING
          'Automation enqueue failure could not be persisted for campaign detail %: %',
          NEW.id,
          SQLERRM;
    END;

    RAISE WARNING
      'Automation enqueue deferred for campaign detail %: %',
      NEW.id,
      v_enqueue_error;
    RETURN NEW;
END;
$function$
;

DO $post$
DECLARE
  v_oid regprocedure := to_regprocedure('public.aka_agent_enqueue_campaign_detail_automations()');
  v_md5 text := md5(pg_get_functiondef(v_oid));
  p record;
BEGIN
  IF v_md5 IS DISTINCT FROM '482d22b8c28a1b2e8b025a2fe8eccdf4' THEN
    RAISE EXCEPTION 'Thân mới không như bản sinh (md5 %, cần 482d22b8c28a1b2e8b025a2fe8eccdf4)', coalesce(v_md5, 'không có hàm');
  END IF;
  SELECT pg_get_userbyid(proowner) AS owner, prosecdef, provolatile, proconfig, proacl::text AS acl INTO p FROM pg_proc WHERE oid = v_oid;
  IF p.owner IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM true OR p.provolatile IS DISTINCT FROM 'v'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[] OR p.acl IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'Chủ / quyền / cấu hình của hàm khác bản đã đọc 03/12/2026: %', row_to_json(p);
  END IF;
END $post$;
COMMIT;
