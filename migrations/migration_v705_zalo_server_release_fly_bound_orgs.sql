-- V705: App Server thả tổ chức mà Fly đã giữ sẵn mọi tài khoản Zalo Server. SINH TỪ scripts/build-v705-sql.cjs, không sửa tay.
-- Vì sao (02/12/2026): aka_agent_app_access_chat_organizations chỉ cho App Server bỏ qua tổ chức có dòng to_fly (V497), mà ChatApi
-- requestToFly bỏ qua tài khoản đã có binding Fly kèm phiên. Tổ chức mới (bật cờ sẵn từ V528) quét QR thẳng trên Fly nên không bao giờ
-- có dòng: 2289, 2291, 2356, 2418 (7 tài khoản, chiến dịch chạy 100% trên Fly) cùng 15 tổ chức bật cờ chưa có tài khoản Server bị App
-- Server giữ: đọc chiến dịch liên tục, bảo trì 00:00, và lúc khởi động recover đánh data Fly đang gửi thành "Dừng đột ngột…"
-- (data 19078149 của chiến dịch 65041, 11:43 VN 02/12; tin vẫn tới khách).
-- Thay hai hàm (giữ chữ ký, chủ sở hữu, quyền):
--   aka_agent_app_access_chat_organizations   trả thêm tổ chức aka_agent_zalo_server_flag_route đúng mà không còn tài khoản Server nào cần
--                                              chuyển phiên (điều kiện y như requestToFly; gồm tổ chức chưa có tài khoản Server)
--   recover_server_zalo_running_state          khi App Server gọi (service_role): bỏ qua tài khoản có binding Fly kèm phiên của tổ chức đi Fly
--                                              theo cờ / đã giao cho Fly; kết quả thêm accounts_skipped_on_fly. Fly / Desktop gọi thì như cũ.
-- Nguồn = pg_get_functiondef production 02/12/2026 (scripts/fixtures/zalo-server-fly-bound/live-functions-20261202.json):
--   chat_organizations 020a5b0a82d3354007feb3b769a5a62d → 264f240b093fb345c448e744ce1c2cd9
--   recover 48b966d5e98d8ac9125dc2ba918f1c64 → 176e4d5987a61a42f9bb0ad53cda236a
-- Hiệu lực: App Server thả tổ chức ở vòng rà kế tiếp (<= 60 giây), lúc thả gọi recover cho nhân viên đó (đã có guard mới). Chỉ hàm DB, không
-- build / deploy. CREATE OR REPLACE FUNCTION làm PostgREST nạp lại schema: apply ngoài giờ cao điểm. Gỡ: rollback_v705_zalo_server_release_fly_bound_orgs.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'migration_v705_zalo_server_release_fly_bound_orgs') THEN
      RAISE EXCEPTION 'migration_v705_zalo_server_release_fly_bound_orgs đã có trong sổ migration, không chạy lại';
    END IF;
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v705\_%' AND name <> 'migration_v705_zalo_server_release_fly_bound_orgs') THEN
      RAISE EXCEPTION 'Số V705 đã có migration khác trong sổ: đổi NUMBER trong scripts/build-v705-sql.cjs rồi sinh lại';
    END IF;
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.aka_agent_app_access_chat_organizations(bigint[])'))) = '264f240b093fb345c448e744ce1c2cd9' AND md5(pg_get_functiondef(to_regprocedure('public.recover_server_zalo_running_state(bigint,text,boolean)'))) = '176e4d5987a61a42f9bb0ad53cda236a' THEN
    RAISE EXCEPTION 'V705 đã chạy';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.aka_agent_app_access_chat_organizations(bigint[])'))) IS DISTINCT FROM '020a5b0a82d3354007feb3b769a5a62d' THEN
    RAISE EXCEPTION 'V705: chat_organizations khác bản mong đợi (%), dừng để đối chiếu', md5(pg_get_functiondef(to_regprocedure('public.aka_agent_app_access_chat_organizations(bigint[])')));
  END IF;
  IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_app_access_chat_organizations(bigint[])')) IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'V705: quyền của chat_organizations khác bản đã đọc (%)', (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_app_access_chat_organizations(bigint[])'));
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.recover_server_zalo_running_state(bigint,text,boolean)'))) IS DISTINCT FROM '48b966d5e98d8ac9125dc2ba918f1c64' THEN
    RAISE EXCEPTION 'V705: recover khác bản mong đợi (%), dừng để đối chiếu', md5(pg_get_functiondef(to_regprocedure('public.recover_server_zalo_running_state(bigint,text,boolean)')));
  END IF;
  IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public.recover_server_zalo_running_state(bigint,text,boolean)')) IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres,aka_message_ingest_owner=X/postgres,authenticator=X/postgres,cli_login_postgres=X/postgres,crm_interest_worker=X/postgres,dashboard_user=X/postgres,pg_checkpoint=X/postgres,pg_create_subscription=X/postgres,pg_database_owner=X/postgres,pg_execute_server_program=X/postgres,pg_maintain=X/postgres,pg_monitor=X/postgres,pg_read_all_data=X/postgres,pg_read_all_settings=X/postgres,pg_read_all_stats=X/postgres,pg_read_server_files=X/postgres,pg_signal_backend=X/postgres,pg_stat_scan_tables=X/postgres,pg_use_reserved_connections=X/postgres,pg_write_all_data=X/postgres,pg_write_server_files=X/postgres,pgbouncer=X/postgres,supabase_admin=X/postgres,supabase_auth_admin=X/postgres,supabase_etl_admin=X/postgres,supabase_functions_admin=X/postgres,supabase_privileged_role=X/postgres,supabase_read_only_user=X/postgres,supabase_realtime_admin=X/postgres,supabase_replication_admin=X/postgres,supabase_storage_admin=X/postgres}' THEN
    RAISE EXCEPTION 'V705: quyền của recover khác bản đã đọc (%)', (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public.recover_server_zalo_running_state(bigint,text,boolean)'));
  END IF;
END
$pre$;

CREATE OR REPLACE FUNCTION public.aka_agent_app_access_chat_organizations(p_orgs bigint[])
 RETURNS SETOF bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
  SELECT id FROM unnest(p_orgs) id WHERE public.aka_agent_app_access_separate(id)
    OR public.aka_agent_app_access_chat_runtime(id)
    OR EXISTS (
      SELECT 1 FROM private.auto_zalo_server_session_handoff AS handoff
       WHERE handoff.organization_id = id AND handoff.direction = 'to_fly'
    )
    -- Tổ chức đi Fly theo cờ mà không còn tài khoản Server nào cần chuyển phiên: tài khoản quét QR thẳng trên Fly
    -- (tổ chức mới bật cờ sẵn) hay chưa có tài khoản Server. ChatApi requestToFly không tạo dòng to_fly cho
    -- tài khoản đã có binding Fly kèm phiên, nên thiếu nhánh này thì App Server giữ các tổ chức đó mãi.
    OR (
      public.aka_agent_zalo_server_flag_route(id.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.auto_accounts AS account
        WHERE account.organization_id = id.id
          AND account.flatform_type = 'zalo'
          AND account.is_zalo_server = true
          AND account.is_zalo_show_web = false
          AND account.is_active = true
          AND account.is_delete = false
          AND account.staff_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM public.chat_zalo_account_organization AS binding
            WHERE binding.auto_account_id = account.id
              AND binding.organization_id = account.organization_id
              AND binding.is_active = true
              AND binding.session_ciphertext IS NOT NULL
              AND binding.session_format_version IS NOT NULL
          )
      )
    )
$function$;

CREATE OR REPLACE FUNCTION public.recover_server_zalo_running_state(p_staff_id bigint, p_expected_mode_revision text DEFAULT NULL::text, p_require_server_mode boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_accounts_reset integer := 0;
  v_campaigns_reset integer := 0;
  v_campaign_inputs_completed integer := 0;
  v_campaign_input_data_completed integer := 0;
  v_recovery_note constant text := 'Dừng đột ngột, không xác định kết quả; không tự thực hiện lại';
  v_organization_id bigint;
  v_capabilities record;
  v_campaign_id bigint;
  v_fly_accounts bigint[] := '{}'::bigint[];
BEGIN
  IF p_staff_id IS NULL OR p_staff_id <= 0 THEN
    RAISE EXCEPTION 'Staff ID must be a positive integer';
  END IF;

  SELECT staff.organization_id
  INTO v_organization_id
  FROM public.aka_agent_staff_runtime_scope(p_staff_id, 'update') AS staff
  WHERE staff.id = p_staff_id
  ;

  IF NOT FOUND OR v_organization_id IS NULL THEN
    RAISE EXCEPTION 'Staff % was not found', p_staff_id;
  END IF;

  PERFORM pg_advisory_xact_lock_shared(
    hashtextextended('aka-agent-zalo-runtime-entitlement-mutation', 0)
  );
  SELECT * INTO v_capabilities
  FROM public.resolve_organization_zalo_account_capabilities(v_organization_id);

  IF NULLIF(btrim(COALESCE(p_expected_mode_revision, '')), '') IS NOT NULL
    AND v_capabilities.capability_revision IS DISTINCT FROM btrim(p_expected_mode_revision)
  THEN
    RAISE EXCEPTION 'runtime_mode_revision_mismatch';
  END IF;

  IF COALESCE(p_require_server_mode, false) AND (
    NOT COALESCE(v_capabilities.server_enabled, false)
    OR NOT COALESCE(v_capabilities.qr_enabled, false)
    OR v_capabilities.entitlement_id IS NULL
    OR NULLIF(btrim(COALESCE(p_expected_mode_revision, '')), '') IS NULL
  ) THEN
    RAISE EXCEPTION 'runtime_mode_revision_mismatch';
  END IF;

  -- App Server (service_role) không dọn tài khoản Fly đang giữ: tài khoản Server có binding Fly kèm phiên mà tổ chức
  -- đi Fly theo cờ hoặc đã giao cho Fly. Tài khoản chưa có binding (đang chờ chép phiên) và tài khoản của tổ chức đã trả
  -- về VPS (tắt cờ) vẫn được dọn như cũ. Fly và Desktop gọi thì như cũ.
  IF current_user = 'service_role' THEN
    SELECT COALESCE(array_agg(account.id ORDER BY account.id), '{}'::bigint[])
    INTO v_fly_accounts
    FROM public.auto_accounts AS account
    WHERE account.staff_id = p_staff_id
      AND lower(btrim(COALESCE(account.flatform_type, ''))) = 'zalo'
      AND COALESCE(account.is_zalo_show_web, false) = false
      AND COALESCE(account.is_zalo_server, false) = true
      AND EXISTS (
            SELECT 1 FROM public.chat_zalo_account_organization AS binding
            WHERE binding.auto_account_id = account.id
              AND binding.organization_id = account.organization_id
              AND binding.is_active = true
              AND binding.session_ciphertext IS NOT NULL
              AND binding.session_format_version IS NOT NULL
          )
      AND (public.aka_agent_zalo_server_flag_route(account.organization_id)
        OR EXISTS (SELECT 1 FROM public.aka_agent_app_access_chat_organizations(ARRAY[account.organization_id])));
  END IF;

  -- Claims/finalizers serialize campaign/input rows through this barrier.
  -- Recovery can touch more than one campaign, so acquire the complete set in
  -- ascending ID order before its first child/campaign row mutation. The staff
  -- row lock above prevents a new runtime claim from entering while this
  -- candidate set is established.
  FOR v_campaign_id IN
    SELECT campaign.id
    FROM public.auto_campaigns AS campaign
    JOIN public.auto_accounts AS account ON account.id = campaign.account_id
    WHERE campaign.staff_id = p_staff_id
      AND COALESCE(campaign.is_delete, false) = false
      AND account.staff_id = p_staff_id
      AND lower(btrim(COALESCE(account.flatform_type, ''))) = 'zalo'
      AND COALESCE(account.is_zalo_show_web, false) = false
      AND COALESCE(account.is_zalo_server, false) = true
      AND COALESCE(account.is_delete, false) = false
      AND account.id <> ALL (v_fly_accounts)
      AND (
        campaign.status = 'đang chạy'
        OR EXISTS (
          SELECT 1
          FROM public.auto_campaign_inputs AS campaign_input
          WHERE campaign_input.campaign_id = campaign.id
            AND campaign_input.status = 'đang chạy'
            AND COALESCE(campaign_input.is_delete, false) = false
        )
        OR EXISTS (
          SELECT 1
          FROM public.auto_campaign_input_data AS input_data
          WHERE input_data.campaign_id = campaign.id
            AND input_data.status = 'đang chạy'
            AND COALESCE(input_data.is_delete, false) = false
        )
      )
    ORDER BY campaign.id
  LOOP
    PERFORM public.aka_agent_lock_campaign_input_serialization(v_campaign_id);
  END LOOP;

  -- Engine v2 trên VPS: lượt engine (runtime_target = 'server') còn mở của nhân viên không còn ai chạy (App Server khởi động / dừng runtime,
  -- Fly nhận tổ chức, Desktop nhận lại tài khoản sau khi VPS đã thả). Đóng từng lượt như hàm đóng lượt của engine trước khi bước dưới đánh
  -- dấu mọi data "đang chạy" là "hoàn thành": chưa ghi dấu "sắp gửi" thì về hàng đợi, đã ghi dấu thì hoàn thành, không gửi lại.
  PERFORM public.aka_agent_engine_close_server_runs_v1(p_staff_id);

  -- A recovery requested by Server may only mutate Server-subtype accounts.
  -- With p_require_server_mode=false this also cleans an interrupted Server
  -- account after its capability/entitlement expired, without touching local.
    UPDATE public.auto_campaign_input_data AS input_data
    SET status = 'hoàn thành', note = v_recovery_note
    FROM public.auto_campaigns AS campaign
    JOIN public.auto_accounts AS account ON account.id = campaign.account_id
    WHERE input_data.campaign_id = campaign.id
      AND campaign.staff_id = p_staff_id
      AND COALESCE(campaign.is_delete, false) = false
      AND account.staff_id = p_staff_id
      AND lower(btrim(COALESCE(account.flatform_type, ''))) = 'zalo'
      AND COALESCE(account.is_zalo_show_web, false) = false
      AND COALESCE(account.is_zalo_server, false) = true
      AND COALESCE(account.is_delete, false) = false
      AND account.id <> ALL (v_fly_accounts)
      AND input_data.status = 'đang chạy'
      AND COALESCE(input_data.is_delete, false) = false;
    GET DIAGNOSTICS v_campaign_input_data_completed = ROW_COUNT;

    UPDATE public.auto_campaign_inputs AS campaign_input
    SET status = 'hoàn thành', note = v_recovery_note
    FROM public.auto_campaigns AS campaign
    JOIN public.auto_accounts AS account ON account.id = campaign.account_id
    WHERE campaign_input.campaign_id = campaign.id
      AND campaign.staff_id = p_staff_id
      AND COALESCE(campaign.is_delete, false) = false
      AND account.staff_id = p_staff_id
      AND lower(btrim(COALESCE(account.flatform_type, ''))) = 'zalo'
      AND COALESCE(account.is_zalo_show_web, false) = false
      AND COALESCE(account.is_zalo_server, false) = true
      AND COALESCE(account.is_delete, false) = false
      AND account.id <> ALL (v_fly_accounts)
      AND campaign_input.status = 'đang chạy'
      AND COALESCE(campaign_input.is_delete, false) = false;
    GET DIAGNOSTICS v_campaign_inputs_completed = ROW_COUNT;

    UPDATE public.auto_campaigns AS campaign
    SET status = 'chờ xử lý', updated_at = now()
    FROM public.auto_accounts AS account
    WHERE campaign.account_id = account.id
      AND campaign.staff_id = p_staff_id
      AND COALESCE(campaign.is_delete, false) = false
      AND campaign.status = 'đang chạy'
      AND account.staff_id = p_staff_id
      AND lower(btrim(COALESCE(account.flatform_type, ''))) = 'zalo'
      AND COALESCE(account.is_zalo_show_web, false) = false
      AND COALESCE(account.is_zalo_server, false) = true
      AND COALESCE(account.is_delete, false) = false
      AND account.id <> ALL (v_fly_accounts);
    GET DIAGNOSTICS v_campaigns_reset = ROW_COUNT;

    UPDATE public.auto_accounts AS account
    SET status = 'chờ xử lý', updated_at = now()
    WHERE account.staff_id = p_staff_id
      AND lower(btrim(COALESCE(account.flatform_type, ''))) = 'zalo'
      AND COALESCE(account.is_zalo_show_web, false) = false
      AND COALESCE(account.is_zalo_server, false) = true
      AND COALESCE(account.is_delete, false) = false
      AND account.id <> ALL (v_fly_accounts)
      AND account.status = 'đang chạy';
  GET DIAGNOSTICS v_accounts_reset = ROW_COUNT;

  -- V497: App Server dừng runtime của nhân viên (đã ngắt mọi kết nối Zalo, rồi gọi hàm này với
  -- p_require_server_mode false) thì ghi mốc cho việc chép phiên sang Fly. Fly (aka_agent_chat_api) và lúc
  -- khởi động (p_require_server_mode true) không ghi. Lỗi ở bước ghi mốc không được làm hỏng việc dọn của VPS.
  IF current_user = 'service_role' AND NOT COALESCE(p_require_server_mode, false) THEN
    BEGIN
      PERFORM private.aka_agent_zalo_server_mark_vps_released(p_staff_id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'V497 mark_vps_released staff %: %', p_staff_id, SQLERRM;
    END;
  END IF;

  RETURN jsonb_build_object(
    'staff_id', p_staff_id,
    'accounts_reset', v_accounts_reset,
    'campaigns_reset', v_campaigns_reset,
    'campaign_inputs_completed', v_campaign_inputs_completed,
    'campaign_input_data_completed', v_campaign_input_data_completed,
    'accounts_skipped_on_fly', cardinality(v_fly_accounts)
  );
END;
$function$;

DO $post$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.aka_agent_app_access_chat_organizations(bigint[])'))) IS DISTINCT FROM '264f240b093fb345c448e744ce1c2cd9' THEN
    RAISE EXCEPTION 'V705: chat_organizations sau khi thay ra % thay vì 264f240b093fb345c448e744ce1c2cd9', md5(pg_get_functiondef(to_regprocedure('public.aka_agent_app_access_chat_organizations(bigint[])')));
  END IF;
  IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_app_access_chat_organizations(bigint[])')) IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'V705: quyền của chat_organizations bị đổi (%)', (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public.aka_agent_app_access_chat_organizations(bigint[])'));
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.recover_server_zalo_running_state(bigint,text,boolean)'))) IS DISTINCT FROM '176e4d5987a61a42f9bb0ad53cda236a' THEN
    RAISE EXCEPTION 'V705: recover sau khi thay ra % thay vì 176e4d5987a61a42f9bb0ad53cda236a', md5(pg_get_functiondef(to_regprocedure('public.recover_server_zalo_running_state(bigint,text,boolean)')));
  END IF;
  IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public.recover_server_zalo_running_state(bigint,text,boolean)')) IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres,aka_message_ingest_owner=X/postgres,authenticator=X/postgres,cli_login_postgres=X/postgres,crm_interest_worker=X/postgres,dashboard_user=X/postgres,pg_checkpoint=X/postgres,pg_create_subscription=X/postgres,pg_database_owner=X/postgres,pg_execute_server_program=X/postgres,pg_maintain=X/postgres,pg_monitor=X/postgres,pg_read_all_data=X/postgres,pg_read_all_settings=X/postgres,pg_read_all_stats=X/postgres,pg_read_server_files=X/postgres,pg_signal_backend=X/postgres,pg_stat_scan_tables=X/postgres,pg_use_reserved_connections=X/postgres,pg_write_all_data=X/postgres,pg_write_server_files=X/postgres,pgbouncer=X/postgres,supabase_admin=X/postgres,supabase_auth_admin=X/postgres,supabase_etl_admin=X/postgres,supabase_functions_admin=X/postgres,supabase_privileged_role=X/postgres,supabase_read_only_user=X/postgres,supabase_realtime_admin=X/postgres,supabase_replication_admin=X/postgres,supabase_storage_admin=X/postgres}' THEN
    RAISE EXCEPTION 'V705: quyền của recover bị đổi (%)', (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure('public.recover_server_zalo_running_state(bigint,text,boolean)'));
  END IF;
END
$post$;

COMMIT;
