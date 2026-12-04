-- V723: ngày kết thúc đồng bộ Nhóm data trong chiến dịch (anh chốt 04/12/2026, docs/DATA_GROUP_SYNC_END_PLAN.md).
--
-- Chỉ thêm, không thay hàm nào đang có:
--   1. Hai cột trên auto_campaign_data_group_sources: sync_end_date (ngày theo giờ Việt Nam, NULL = chiến dịch cũ nhận như
--      hôm nay) và sync_once (bỏ tích lúc tạo: chỉ lấy data đang có trong nhóm).
--   2. Trigger: nguồn đã dừng được bật lại (bởi bất kỳ đường nào, kể cả app cũ) mà ngày đồng bộ đã qua / chỉ lấy một lần thì
--      tự đặt ngày mới = hôm nay + 30 ngày (câu 6 đã chốt).
--   3. RPC aka_agent_set_campaign_data_group_sync (lõi, service_role) + bản kèm tên đăng nhập / mật khẩu (Desktop, API Web).
--   4. Thủ tục private.aka_agent_data_group_sync_end_run + job pg_cron mỗi phút: dừng nguồn hết ngày / chỉ lấy một lần khi
--      nhóm không còn việc đẩy data đang chờ, rồi cho chiến dịch hết data "Hoàn thành"; hoàn thành cả chiến dịch đã dừng nguồn
--      mà còn nằm "chờ xử lý" (câu 8 đã chốt).
--
-- Không sửa hàm đẩy data: cả hai đường (đồng bộ và chạy nền V484) đã bỏ nguồn không còn 'baselining' / 'active'.
-- Có thêm cột + tạo hàm nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
-- Gỡ: migrations/rollback_v723_data_group_sync_end.sql.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $preflight$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v723_%') THEN
      RAISE EXCEPTION 'V723 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'auto_campaign_data_group_sources'
      AND column_name IN ('sync_end_date', 'sync_once')
  ) THEN
    RAISE EXCEPTION 'V723: auto_campaign_data_group_sources đã có cột sync_end_date / sync_once';
  END IF;
  IF to_regprocedure('public.aka_agent_stop_campaign_data_group_source(bigint,bigint,bigint,text,text)') IS NULL
    OR to_regprocedure('public.aka_agent_reactivate_campaign_data_group_source(bigint,bigint,bigint,text,text)') IS NULL
    OR to_regprocedure('public.aka_agent_internal_finalize_data_group_campaign_v219(bigint,bigint,bigint,text)') IS NULL
    OR to_regprocedure('public.aka_agent_internal_require_staff_tenant(bigint,bigint)') IS NULL
    OR to_regprocedure('public.aka_agent_lock_campaign_input_serialization(bigint)') IS NULL
    OR to_regprocedure('public.append_auto_campaign_log(bigint,bigint,text)') IS NULL
    OR to_regprocedure('public.auto_assert_automation_identity(bigint,bigint,text,text)') IS NULL
    OR to_regprocedure('private.aka_agent_assert_request_ownership(bigint,bigint,bigint)') IS NULL
    OR to_regclass('private.auto_data_group_route_jobs') IS NULL
  THEN
    RAISE EXCEPTION 'V723: thiếu hàm / bảng phụ thuộc';
  END IF;
  IF to_regprocedure('public.aka_agent_set_campaign_data_group_sync(bigint,bigint,bigint,boolean,date,boolean,text)') IS NOT NULL
    OR to_regprocedure('private.aka_agent_data_group_sync_end_run(integer,integer)') IS NOT NULL
    OR EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-data-group-sync-end')
  THEN
    RAISE EXCEPTION 'V723: hàm mới đã tồn tại';
  END IF;
END
$preflight$;

-- 1. Cột ------------------------------------------------------------------------------------------------------------------

ALTER TABLE public.auto_campaign_data_group_sources
  ADD COLUMN sync_end_date date,
  ADD COLUMN sync_once boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.auto_campaign_data_group_sources.sync_end_date IS
  'V723: ngày cuối cùng (giờ Việt Nam) nhận data mới từ nhóm. NULL = chiến dịch tạo trước V723, nhận như cũ.';
COMMENT ON COLUMN public.auto_campaign_data_group_sources.sync_once IS
  'V723: bỏ tích "Liên tục đồng bộ" lúc tạo: chỉ lấy data đang có trong nhóm, job dừng nguồn khi đã đẩy xong.';

-- Job chỉ đọc vài dòng nguồn đang nhận có hạn; bảng ~4.800 dòng nên chỉ mục rất nhỏ.
CREATE INDEX idx_auto_campaign_data_group_sources_sync_end
  ON public.auto_campaign_data_group_sources (sync_end_date)
  WHERE status = 'active' AND (sync_once OR sync_end_date IS NOT NULL);

-- 2. Hàm phụ ---------------------------------------------------------------------------------------------------------------

CREATE FUNCTION private.aka_agent_vn_today()
RETURNS date
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog'
AS $$ SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date $$;

-- Nhóm còn việc đẩy data chạy nền (V484) chưa xong: chưa được dừng nguồn, kẻo mất data vào nhóm trước mốc mà chưa kịp đẩy.
CREATE FUNCTION private.aka_agent_data_group_route_pending(p_group_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM private.auto_data_group_route_jobs AS job
    WHERE job.group_id = p_group_id AND job.status IN ('pending', 'running')
  )
$$;

-- Bật lại nguồn đã dừng mà ngày đồng bộ đã qua (hoặc chỉ lấy một lần): ngày mới = hôm nay + 30 ngày. App mới đặt ngày trước
-- khi bật lại nên không đi vào nhánh này; app cũ (chỉ gọi aka_agent_reactivate_campaign_data_group_source) thì đi vào.
CREATE FUNCTION private.aka_agent_data_group_source_sync_reopen()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  -- Tính tại chỗ (không gọi hàm private): trigger chạy bằng quyền của người cập nhật dòng.
  v_today date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
BEGIN
  IF OLD.status = 'stopped' AND NEW.status IN ('baselining', 'active')
    AND (NEW.sync_once OR (NEW.sync_end_date IS NOT NULL AND NEW.sync_end_date < v_today))
  THEN
    NEW.sync_once := false;
    NEW.sync_end_date := v_today + 30;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_aka_agent_data_group_source_sync_reopen
  BEFORE UPDATE OF status ON public.auto_campaign_data_group_sources
  FOR EACH ROW EXECUTE FUNCTION private.aka_agent_data_group_source_sync_reopen();

-- 3. RPC đặt / đổi đồng bộ -------------------------------------------------------------------------------------------------
--
-- p_sync_enabled = true : p_sync_end_date bắt buộc, từ hôm nay tới hôm nay + 365 (giờ Việt Nam). Không so với ngày kết thúc
--                         của chiến dịch (câu 11 đã chốt). Nguồn đang dừng mà không phải lần đầu (p_initial = false) thì bật lại
--                         (hộp "Nhận data mới trở lại", hoặc tích lại ở form Sửa).
-- p_sync_enabled = false: lần đầu (ngay sau khi gắn nguồn) = chỉ lấy data đang có trong nhóm; form Sửa = dừng nhận ngay như
--                         nút "Dừng nhận data mới".
-- Trả về nguyên dòng nguồn (như aka_agent_get_campaign_data_group_source).
CREATE FUNCTION public.aka_agent_set_campaign_data_group_sync(
  p_staff_id bigint,
  p_organization_id bigint,
  p_campaign_id bigint,
  p_sync_enabled boolean,
  p_sync_end_date date,
  p_initial boolean,
  p_request_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
SET statement_timeout TO '60s'
AS $function$
DECLARE
  v_source public.auto_campaign_data_group_sources%ROWTYPE;
  v_campaign public.auto_campaigns%ROWTYPE;
  v_today date := private.aka_agent_vn_today();
  v_request text := NULLIF(btrim(COALESCE(p_request_id, '')), '');
  v_runtime_target text := CASE
    WHEN NULLIF(btrim(COALESCE(
      current_setting('aka_agent.zalo_runtime_target', true), ''
    )), '') = 'desktop' THEN 'desktop'
    ELSE 'server'
  END;
BEGIN
  PERFORM public.aka_agent_internal_require_staff_tenant(p_staff_id, p_organization_id);
  IF v_request IS NULL OR length(v_request) > 450 OR p_sync_enabled IS NULL OR p_campaign_id IS NULL THEN
    RAISE EXCEPTION 'invalid_data_group_sync_request';
  END IF;
  IF p_sync_enabled THEN
    IF p_sync_end_date IS NULL THEN RAISE EXCEPTION 'data_group_sync_end_date_required'; END IF;
    IF p_sync_end_date < v_today THEN RAISE EXCEPTION 'data_group_sync_end_date_past'; END IF;
    IF p_sync_end_date > v_today + 365 THEN RAISE EXCEPTION 'data_group_sync_end_date_too_far'; END IF;
  END IF;

  -- Đọc khoá không giữ khoá, rồi khoá theo đúng thứ tự của aka_agent_reactivate_campaign_data_group_source:
  -- nhóm -> khoá nạp data của chiến dịch -> chiến dịch -> nguồn.
  SELECT source.* INTO v_source
  FROM public.auto_campaign_data_group_sources AS source
  WHERE source.campaign_id = p_campaign_id
    AND source.staff_id = p_staff_id
    AND source.organization_id = p_organization_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'campaign_data_group_source_not_found'; END IF;

  PERFORM contact_group.id
  FROM public.auto_account_contact_groups AS contact_group
  WHERE contact_group.id = v_source.group_id
    AND contact_group.organization_id = p_organization_id
    AND contact_group.purpose = 'data_group'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'data_group_not_found'; END IF;

  PERFORM public.aka_agent_lock_campaign_input_serialization(p_campaign_id);

  SELECT campaign.* INTO v_campaign
  FROM public.auto_campaigns AS campaign
  JOIN public.auto_accounts AS account ON account.id = campaign.account_id
  WHERE campaign.id = p_campaign_id
    AND campaign.staff_id = p_staff_id
    AND campaign.organization_id = p_organization_id
    AND account.staff_id = p_staff_id
    AND (account.organization_id IS NULL OR account.organization_id = p_organization_id)
    AND COALESCE(account.is_delete, false) = false
    AND (
      COALESCE(account.flatform_type, '') <> 'zalo'
      OR (
        account.organization_id = p_organization_id
        AND (
          (v_runtime_target = 'desktop' AND COALESCE(account.is_zalo_server, false) = false)
          OR (
            v_runtime_target = 'server'
            AND COALESCE(account.is_zalo_show_web, false) = false
            AND COALESCE(account.is_zalo_server, false) = true
          )
        )
      )
    )
  FOR UPDATE OF campaign, account;
  IF NOT FOUND THEN RAISE EXCEPTION 'data_group_campaign_not_found'; END IF;
  IF COALESCE(v_campaign.is_delete, false)
    OR v_campaign.data_target_source_mode IS DISTINCT FROM 'data_group'
    OR v_campaign.data_group_id IS DISTINCT FROM v_source.group_id
    OR (v_campaign.schedule_end_date IS NOT NULL AND v_campaign.schedule_end_date <= now())
  THEN
    RAISE EXCEPTION 'data_group_campaign_terminal';
  END IF;

  SELECT source.* INTO v_source
  FROM public.auto_campaign_data_group_sources AS source
  WHERE source.id = v_source.id AND source.campaign_id = p_campaign_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'campaign_data_group_source_changed'; END IF;

  IF p_sync_enabled THEN
    UPDATE public.auto_campaign_data_group_sources
    SET sync_end_date = p_sync_end_date, sync_once = false, updated_at = now()
    WHERE id = v_source.id
    RETURNING * INTO v_source;
    IF v_source.status = 'stopped' AND NOT COALESCE(p_initial, false) THEN
      -- Bật lại bằng đúng hàm của nút "Nhận data mới trở lại" (nạp lại nhóm, mở lại chiến dịch đã "hoàn thành").
      PERFORM public.aka_agent_reactivate_campaign_data_group_source(
        p_staff_id, p_organization_id, p_campaign_id, v_request || ':reactivate', 'sync_end_date'
      );
    END IF;
  ELSIF COALESCE(p_initial, false) THEN
    UPDATE public.auto_campaign_data_group_sources
    SET sync_once = true, sync_end_date = NULL, updated_at = now()
    WHERE id = v_source.id
    RETURNING * INTO v_source;
    -- Lần gắn nguồn vừa đẩy xong data đang có của nhóm (chạy đồng bộ) thì dừng ngay; còn đang chạy nền / gói chưa kích hoạt
    -- thì để job dừng khi đã đẩy xong.
    IF v_source.status = 'active' AND NOT private.aka_agent_data_group_route_pending(v_source.group_id) THEN
      UPDATE public.auto_campaign_data_group_sources
      SET status = 'stopped', stopped_at = now(), stop_reason = 'sync_once', updated_at = now()
      WHERE id = v_source.id
      RETURNING * INTO v_source;
    END IF;
  ELSIF v_source.status IN ('baselining', 'active') THEN
    PERFORM public.aka_agent_stop_campaign_data_group_source(
      p_staff_id, p_organization_id, p_campaign_id, v_request || ':stop', 'manual_stop'
    );
  END IF;

  SELECT source.* INTO v_source
  FROM public.auto_campaign_data_group_sources AS source
  WHERE source.id = v_source.id;
  RETURN to_jsonb(v_source);
END;
$function$;

-- Bản kèm tên đăng nhập / mật khẩu: Desktop (token phiên) và API Web (tài khoản Desktop). Chọn nơi chạy như
-- aka_agent_stop_campaign_data_group_source bản 7 tham số.
CREATE FUNCTION public.aka_agent_set_campaign_data_group_sync(
  p_staff_id bigint,
  p_organization_id bigint,
  p_campaign_id bigint,
  p_sync_enabled boolean,
  p_sync_end_date date,
  p_initial boolean,
  p_request_id text,
  p_auth_username text,
  p_auth_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
SET statement_timeout TO '60s'
AS $function$
DECLARE
  v_previous_target text := current_setting('aka_agent.zalo_runtime_target', true);
  v_runtime_target text := 'desktop';
  v_result jsonb;
BEGIN
  PERFORM private.aka_agent_assert_request_ownership(p_staff_id, NULL, p_campaign_id); -- Bind Desktop token before privileged work.

  PERFORM public.auto_assert_automation_identity(
    p_staff_id, p_organization_id, p_auth_username, p_auth_password
  );

  SELECT CASE
    WHEN lower(btrim(COALESCE(account.flatform_type, ''))) = 'zalo'
      AND COALESCE(account.is_zalo_show_web, false) = false
      AND COALESCE(account.is_zalo_server, false) = true
    THEN 'server'
    ELSE 'desktop'
  END
  INTO v_runtime_target
  FROM public.auto_campaigns AS campaign
  JOIN public.auto_accounts AS account
    ON account.id = campaign.account_id
   AND account.staff_id = campaign.staff_id
  WHERE campaign.id = p_campaign_id
    AND campaign.staff_id = p_staff_id
    AND campaign.organization_id = p_organization_id
    AND COALESCE(campaign.is_delete, false) = false
    AND (account.organization_id IS NULL OR account.organization_id = p_organization_id)
    AND COALESCE(account.is_delete, false) = false;

  v_runtime_target := COALESCE(v_runtime_target, 'desktop');
  PERFORM set_config('aka_agent.zalo_runtime_target', v_runtime_target, true);
  BEGIN
    v_result := public.aka_agent_set_campaign_data_group_sync(
      p_staff_id, p_organization_id, p_campaign_id, p_sync_enabled, p_sync_end_date, p_initial, p_request_id
    );
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('aka_agent.zalo_runtime_target', COALESCE(v_previous_target, ''), true);
    RAISE;
  END;
  PERFORM set_config('aka_agent.zalo_runtime_target', COALESCE(v_previous_target, ''), true);
  RETURN v_result;
END;
$function$;

-- 4. Job ------------------------------------------------------------------------------------------------------------------
--
-- Mỗi chiến dịch một giao dịch (COMMIT sau từng cái) nên khoá nạp data của chiến dịch chỉ giữ vài mili giây. COMMIT trong thủ
-- tục nên thủ tục không có mệnh đề SET và không SECURITY DEFINER (pg_cron chạy bằng postgres); mọi tên đều ghi rõ schema.
-- Khoá nào đang bận thì bỏ qua, lượt sau làm. Gặp lỗi ở một chiến dịch thì ghi WARNING rồi làm tiếp cái khác.
CREATE FUNCTION private.aka_agent_data_group_sync_log_prefix(p_campaign_id bigint)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'public'
AS $$
  -- Đúng dạng dòng lịch sử chạy của app (src/shared/campaignLogFormat.ts formatStoredCampaignLogLine):
  -- "HH:MM:SS DD/MM/YYYY - <tài khoản> - <chiến dịch> - <nội dung>".
  SELECT to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI:SS DD/MM/YYYY') || ' - '
    || concat_ws(' - ', NULLIF(btrim(COALESCE(account.name, '')), ''), NULLIF(btrim(COALESCE(campaign.name, '')), ''))
    || ' - '
  FROM public.auto_campaigns AS campaign
  LEFT JOIN public.auto_accounts AS account ON account.id = campaign.account_id
  WHERE campaign.id = p_campaign_id
$$;

CREATE PROCEDURE private.aka_agent_data_group_sync_end_run(p_limit integer DEFAULT 200, p_budget_ms integer DEFAULT 20000)
LANGUAGE plpgsql
AS $procedure$
DECLARE
  v_started timestamptz := clock_timestamp();
  v_budget interval := make_interval(secs => GREATEST(COALESCE(p_budget_ms, 20000), 1000) / 1000.0);
  v_limit integer := GREATEST(COALESCE(p_limit, 200), 1);
  v_today date := private.aka_agent_vn_today();
  v_candidate record;
  v_source public.auto_campaign_data_group_sources%ROWTYPE;
  v_campaign public.auto_campaigns%ROWTYPE;
  v_result jsonb;
  v_reason text;
  v_staff_active boolean;
BEGIN
  -- Phần 1: nguồn hết ngày đồng bộ / chỉ lấy một lần.
  FOR v_candidate IN
    SELECT source.id, source.campaign_id, source.group_id
    FROM public.auto_campaign_data_group_sources AS source
    WHERE source.status = 'active'
      AND (source.sync_once OR source.sync_end_date IS NOT NULL)
      AND (source.sync_once OR source.sync_end_date < v_today)
      AND NOT private.aka_agent_data_group_route_pending(source.group_id)
    ORDER BY source.id
    LIMIT v_limit
  LOOP
    EXIT WHEN clock_timestamp() - v_started > v_budget;
    <<one_source>>
    BEGIN
      PERFORM 1 FROM public.auto_account_contact_groups AS contact_group
      WHERE contact_group.id = v_candidate.group_id
      FOR UPDATE SKIP LOCKED;
      IF NOT FOUND THEN EXIT one_source; END IF;
      IF NOT pg_try_advisory_xact_lock(hashtextextended(
        'aka-agent-campaign-input-serialization:' || v_candidate.campaign_id::text, 0
      )) THEN
        EXIT one_source;
      END IF;
      SELECT campaign.* INTO v_campaign
      FROM public.auto_campaigns AS campaign
      WHERE campaign.id = v_candidate.campaign_id
      FOR UPDATE SKIP LOCKED;
      IF NOT FOUND THEN EXIT one_source; END IF;
      SELECT source.* INTO v_source
      FROM public.auto_campaign_data_group_sources AS source
      WHERE source.id = v_candidate.id
      FOR UPDATE SKIP LOCKED;
      IF NOT FOUND OR v_source.status <> 'active'
        OR NOT (v_source.sync_once OR (v_source.sync_end_date IS NOT NULL AND v_source.sync_end_date < v_today))
        OR private.aka_agent_data_group_route_pending(v_source.group_id)
      THEN
        EXIT one_source;
      END IF;

      v_reason := CASE WHEN v_source.sync_once THEN 'sync_once' ELSE 'sync_ended' END;
      UPDATE public.auto_campaign_data_group_sources
      SET status = 'stopped', stopped_at = now(), stop_reason = v_reason, updated_at = now()
      WHERE id = v_source.id;

      SELECT EXISTS (
        SELECT 1 FROM public.org_staff AS staff
        WHERE staff.id = v_campaign.staff_id AND staff.organization_id = v_campaign.organization_id
          AND staff.is_active = true
      ) INTO v_staff_active;
      IF COALESCE(v_campaign.is_delete, false) OR NOT v_staff_active THEN EXIT one_source; END IF;

      IF v_reason = 'sync_ended' THEN
        PERFORM public.append_auto_campaign_log(
          v_campaign.id, v_campaign.staff_id,
          private.aka_agent_data_group_sync_log_prefix(v_campaign.id)
            || '⏹ Đã dừng nhận data mới từ Nhóm data (hết ngày đồng bộ '
            || to_char(v_source.sync_end_date, 'DD/MM/YYYY') || ')'
        );
      END IF;
      v_result := public.aka_agent_internal_finalize_data_group_campaign_v219(
        v_campaign.staff_id, v_campaign.organization_id, v_campaign.id, NULL
      );
      IF COALESCE((v_result ->> 'completed')::boolean, false) AND v_campaign.status IS DISTINCT FROM 'hoàn thành' THEN
        PERFORM public.append_auto_campaign_log(
          v_campaign.id, v_campaign.staff_id,
          private.aka_agent_data_group_sync_log_prefix(v_campaign.id) || '✅ Hoàn thành chiến dịch'
        );
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'V723 sync end: source % campaign %: %', v_candidate.id, v_candidate.campaign_id, SQLERRM;
    END one_source;
    COMMIT;
    v_today := private.aka_agent_vn_today();
  END LOOP;

  -- Phần 2: chiến dịch đã dừng nhận data, đã gửi hết data mà còn nằm "chờ xử lý". Bộ cũ lẫn engine v2 chỉ gọi hàm kết thúc
  -- ở cuối một lượt đã chạy data, nên chiến dịch không còn data thì không ai cho nó hoàn thành (25 chiến dịch ngày 04/12).
  FOR v_candidate IN
    SELECT campaign.id
    FROM public.auto_campaigns AS campaign
    JOIN public.auto_campaign_data_group_sources AS source ON source.campaign_id = campaign.id
    JOIN public.org_staff AS staff
      ON staff.id = campaign.staff_id AND staff.organization_id = campaign.organization_id AND staff.is_active = true
    WHERE campaign.data_target_source_mode = 'data_group'
      AND campaign.status = 'chờ xử lý'
      AND COALESCE(campaign.is_delete, false) = false
      AND source.status = 'stopped'
      AND NOT EXISTS (
        SELECT 1 FROM public.auto_campaign_input_data AS input
        WHERE input.campaign_id = campaign.id
          AND COALESCE(input.is_delete, false) = false
          AND input.status IN ('chờ xử lý', 'đang chạy')
      )
    ORDER BY campaign.id
    LIMIT v_limit
  LOOP
    EXIT WHEN clock_timestamp() - v_started > v_budget;
    <<one_campaign>>
    BEGIN
      IF NOT pg_try_advisory_xact_lock(hashtextextended(
        'aka-agent-campaign-input-serialization:' || v_candidate.id::text, 0
      )) THEN
        EXIT one_campaign;
      END IF;
      SELECT campaign.* INTO v_campaign
      FROM public.auto_campaigns AS campaign
      WHERE campaign.id = v_candidate.id
      FOR UPDATE SKIP LOCKED;
      IF NOT FOUND OR v_campaign.status IS DISTINCT FROM 'chờ xử lý' THEN EXIT one_campaign; END IF;
      v_result := public.aka_agent_internal_finalize_data_group_campaign_v219(
        v_campaign.staff_id, v_campaign.organization_id, v_campaign.id, NULL
      );
      IF COALESCE((v_result ->> 'completed')::boolean, false) THEN
        PERFORM public.append_auto_campaign_log(
          v_campaign.id, v_campaign.staff_id,
          private.aka_agent_data_group_sync_log_prefix(v_campaign.id) || '✅ Hoàn thành chiến dịch'
        );
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'V723 sync end: finalize campaign %: %', v_candidate.id, SQLERRM;
    END one_campaign;
    COMMIT;
  END LOOP;
END;
$procedure$;

-- 5. Quyền -----------------------------------------------------------------------------------------------------------------

REVOKE ALL ON FUNCTION private.aka_agent_vn_today() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_data_group_route_pending(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_data_group_source_sync_reopen() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.aka_agent_data_group_sync_log_prefix(bigint) FROM PUBLIC;
REVOKE ALL ON PROCEDURE private.aka_agent_data_group_sync_end_run(integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.aka_agent_set_campaign_data_group_sync(bigint,bigint,bigint,boolean,date,boolean,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aka_agent_set_campaign_data_group_sync(bigint,bigint,bigint,boolean,date,boolean,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aka_agent_set_campaign_data_group_sync(bigint,bigint,bigint,boolean,date,boolean,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.aka_agent_set_campaign_data_group_sync(bigint,bigint,bigint,boolean,date,boolean,text,text,text) TO service_role, aka_agent_desktop;

-- 6. Lịch job --------------------------------------------------------------------------------------------------------------

SELECT cron.schedule(
  'aka-agent-data-group-sync-end',
  '* * * * *',
  'CALL private.aka_agent_data_group_sync_end_run(200, 20000)'
);

COMMIT;
